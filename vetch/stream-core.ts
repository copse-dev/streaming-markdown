import type { LabelShield } from './link-references.ts'
import type { CodeSpanBoundary } from './inline-code-spans.ts'
import type { BlockToken } from './block-tokenizer.ts'
import { canExtendAcrossBlank, endsWithBlankLine } from './boundary-input.ts'
import type { DefinitionIndex, DefinitionState } from './definition-index.ts'

import { renderOwner } from './config.ts'
import { classifyFenceBytes, advance, codeSpan, definitions, definitionSlot, holdLive, holdOpen, indent, labelStep, listMarker, payloadEnd, referenceGapBytes, safePrefix, scanReferenceBrackets, thematicBreak } from './generated/core.mjs'

export { footnoteEnd } from './generated/core.mjs'

const encoder = new TextEncoder()

/** Holds only the last input to this split, which may be an open block slice. */
export function createLineScanner(): (content: string) => number {
  let previous = ''
  let units = 0
  let complete = 0
  return (content) => {
    // An open block may change its start, shrink or be corrected in place.
    if (!content.startsWith(previous)) units = complete = 0
    // Bound temporary allocations. Encoding across a surrogate seam still
    // accounts for one UTF-16 offset per half. Slice only the original input.
    while (units < content.length) {
      const chunk = encoder.encode(content.slice(units, units + 65536))
      ;({ units, complete } = advance(chunk, units, complete))
    }
    previous = content
    return complete
  }
}

// The Rust map owns the normalized label index. The host keeps typed
// payloads in source order, independently of the map's sort order.
function index<T>(): DefinitionIndex<T> {
  const labels = definitions()
  // Quote every key before the &str boundary so unpaired UTF-16 surrogates
  // remain distinct from literal escapes and replacement characters.
  const slot = (label: string, commit: boolean) => definitionSlot(labels, JSON.stringify(label), commit)
  const rows: Array<[string, T]> = []
  return {
    seal(label, value) {
      const handle = slot(label, true)
      if (!handle) return false
      rows[handle - 1] = [label, value]
      return true
    },
    view(suffix) {
      const merged = new Map(rows)
      for (const [label, value] of suffix) {
        if (slot(label, false)) merged.set(label, value)
      }
      return merged
    },
  }
}

export function createDefinitions(): DefinitionState {
  return { links: index(), notes: index() }
}

// Wire tags for boundary.rs. Zero-filled entries represent incomplete tokens.
const AFTER_EXTENDABLE = 1
const AFTER_ORDINARY = 2
const BLOCK = 3
const BLOCK_WITH_BLANK = 4

// Send only the re-tokenized suffix. Keep offsets in the original JS string.
export function advanceSafeBoundary(
  source: string,
  tokens: BlockToken[],
  fromIdx: number,
  fromOffset: number,
  lastNonBlankKind: BlockToken['kind'] | null,
) {
  const events = new Uint8Array(tokens.length - fromIdx)
  for (let i = fromIdx; i < tokens.length; i++) {
    const token = tokens[i]!
    // Open indented code can precede a complete blank (CommonMark 85).
    if (token.kind !== 'blank') lastNonBlankKind = token.kind
    if (token.status !== 'complete') continue
    const extendable = canExtendAcrossBlank(lastNonBlankKind)
    if (token.kind === 'blank') events[i - fromIdx] = extendable ? AFTER_EXTENDABLE : AFTER_ORDINARY
    else
      events[i - fromIdx] =
        extendable && endsWithBlankLine(source, token.start, token.end) ? BLOCK_WITH_BLANK : BLOCK
  }
  const tokenCount = fromIdx + safePrefix(events)
  return { tokenCount, offset: tokens[tokenCount - 1]?.end ?? fromOffset, lastNonBlankKind }
}

/** Encode bounded windows only when indentation is present. The Rust scan
 * stops at the first non-ASCII-space/tab, so consumed bytes are JS units. */
export function readIndent(text: string, i = 0, col = 0, strip = false) {
  while (text[i] === ' ' || text[i] === '\t') {
    const chunk = encoder.encode(text.slice(i, i + (strip ? 4 : 64)))
    const end = indent(chunk, col, strip)
    i += end.consumed
    col = end.col
    if (strip) break
  }
  return { i, col }
}

/** One byte per UTF-16 unit, shared only within this pass. Clamping keeps
 * U+0160 and unpaired surrogates with low byte 0x60 distinct from ASCII.
 * Slice the original text. No decoded or normalized copy reaches the host. */
export function createCodeSpanScanner(text: string) {
  let bytes: Uint8Array | undefined
  return (from: number): CodeSpanBoundary | null => {
    if (!bytes) {
      if (!text.includes('`')) return null
      const units = new Uint8ClampedArray(text.length)
      for (let i = 0; i < text.length; i++) units[i] = text.charCodeAt(i)
      bytes = new Uint8Array(units.buffer)
    }
    const { open, width: runLen, close } = codeSpan(bytes, from)
    if (!runLen) return null
    if (!close) return { type: 'unclosed', open, runLen }
    return {
      type: 'closed',
      open,
      contentStart: open + runLen,
      close,
      closeEnd: close + runLen,
      runLen,
    }
  }
}

function markerStart(line: string): number {
  let i = 0
  while (i < 3 && line[i] === ' ') i++
  return i
}

export function isThematicBreak(line: string): boolean {
  const i = markerStart(line)
  const first = line.charCodeAt(i)
  return (first === 45 || first === 42 || first === 95)
    && thematicBreak(encoder.encode(line.slice(i)))
}

// Tokenization often asks about the same marker several times. Cache one
// confirmed ASCII prefix including the separator, never the line's content.
// End-of-line markers cannot be cached as prefixes: "1." is not "1.x".
let markerPrefix = ''
let lastMarker: Readonly<ReturnType<typeof listMarker>> | undefined

export function readListMarker(line: string) {
  if (lastMarker && line.startsWith(markerPrefix)) return lastMarker
  const first = line.charCodeAt(markerStart(line))
  if (!(first >= 48 && first <= 57 || first === 45 || first === 42 || first === 43)) return null
  const result = listMarker(encoder.encode(line.slice(0, 14)))
  if (!result.end) return null
  if (line.length > result.end) {
    markerPrefix = line.slice(0, result.end + 1)
    lastMarker = result
  }
  return result
}

// Short candidates use private scratch storage. The emitted Rust call is
// synchronous and callback-free; only the bytes written for this label count.
const referenceBytes = new Uint8Array(384)

// Zero initial depth asks for any unescaped bracket in raw label content.
export function hasUnescapedBrackets(raw: string): boolean {
  return !!bracketEnd(raw, 0, undefined, 0)
}

// Feed disjoint windows, carrying nesting and escape state across each seam.
// Ranges supplied by the inline host are sorted. Mask their syntax without
// moving any offsets, including when a range straddles two windows.
export function bracketEnd(source: string, start: number, shields: LabelShield[] = [], depth = 1): number {
  let escaped = false
  let cursor = 0
  const size = 64
  while (start < source.length) {
    const bytes = linkWindow(source, start, size)
    for (; cursor < shields.length; cursor++) {
      const range = shields[cursor]!
      if (range.start >= start + size) break
      if (range.end > start) bytes.fill(0, Math.max(0, range.start - start), range.end - start)
      if (range.end > start + size) break
    }
    const result = scanReferenceBrackets(bytes, depth, escaped)
    if (result.end) return start + result.end
    depth = result.depth
    escaped = result.escaped
    start += size
  }
  return 0
}

/** Rust decides delimiter width and validity. Keep only the host's exact
 * ECMAScript whitespace mapping and original UTF-16 slicing here. */
export function classifyFence(line: string): { start: number; width: number; closing: boolean } | null {
  const start = markerStart(line)
  const marker = line[start]
  if ((marker !== '`' && marker !== '~') || line[start + 1] !== marker || line[start + 2] !== marker) {
    return null
  }
  const wire = line.replace(/[^\S \n]/gu, '\t')
  const result = classifyFenceBytes(encoder.encode(wire))
  return result.width ? result : null
}

// Share the short, callback-free projection across link scanners. Preserve
// UTF-16 offsets and keep non-ASCII units distinct from ASCII delimiters.
function linkWindow(source: string, start: number, size: number): Uint8Array {
  const n = Math.min(size, source.length - start)
  const bytes = n <= referenceBytes.length ? referenceBytes.subarray(0, n) : new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const c = source.charCodeAt(start + i)
    bytes[i] = c === 0x2028 || c === 0x2029 ? 13 : Math.min(c, 255)
  }
  return bytes
}

/** Grow only for an open token, never for the rest of the document. */
export function linkPayloadEnd(source: string, start: number, title: boolean): number | null {
  for (let size = 64; ; size *= 2) {
    const { end, more } = payloadEnd(linkWindow(source, start, size), title, start + size >= source.length)
    if (!more) return end ? start + end : null
  }
}

export function referenceGap(source: string, start: number) {
  for (let size = 64; ; size *= 2) {
    const { width, line, more } = referenceGapBytes(linkWindow(source, start, size), start + size >= source.length)
    if (!more) return { end: start + width, line: line || start === source.length ? start + line : null }
  }
}

// Rust recognizes ECMAScript whitespace and decides when to insert a
// separator. Copy whole non-space runs so paired and lone surrogates
// survive without allocating a separate string for every code unit.
export function collapseLabel(label: string): string {
  let key = ''
  let state = 0
  let start = 0
  for (let i = 0; i < label.length; i++) {
    state = labelStep(state, label.charCodeAt(i))
    if (state < 2) {
      if (start < i) key += label.slice(start, i)
      start = i + 1
    } else if (state === 3) key += ' '
  }
  return key + label.slice(start)
}

// Resolve candidates right to left against this mask. Only the last eligible
// opener matters. Earlier ones are released by the same closing unit.
// Weak keys scope the checked suffix to the current renderer.
const checked = new WeakMap<object, string>()
export function pendingFootnote(s: string, mask: boolean[]): number {
  // The first search skips plain text and avoids a backward walk of
  // the entire label for a single opener. Two "[^"s cannot overlap.
  let at = s.indexOf('[^')
  if (at < 0) return s.length
  if (s.includes('[^', at + 2)) at = s.lastIndexOf('[^')
  for (;;) {
    let start = at
    while (start && s.charCodeAt(start - 1) === 92) start--
    if (holdOpen(!!mask[at], at - start)) break
    if (!at || (at = s.lastIndexOf('[^', at - 1)) < 0) return s.length
  }
  // This prefix carries only the absence of a release. It is independent
  // of the selected opener, its offset, masks and preceding slash parity.
  const tail = s.slice(at + 2)
  const previous = (renderOwner && checked.get(renderOwner)) || ''
  // Leave the last unit for the transition on rewinds and in-place
  // corrections. Appends resume exactly at the checked cursor.
  let i = Math.min(previous.length, Math.max(0, tail.length - 1))
  if (previous.slice(0, i) !== tail.slice(0, i)) i = 0
  while (i < tail.length && holdLive(tail.charCodeAt(i))) i++
  // A single unit is always rechecked on repeat. Avoid displacing a
  // longer witness with a short alternative exposed by a mask change.
  if (renderOwner && i > 1) checked.set(renderOwner, tail.slice(0, i))
  return i === tail.length ? at : s.length
}
