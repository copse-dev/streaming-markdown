import type { LabelShield } from './link-references.ts'
import type { CodeSpanBoundary } from './inline-code-spans.ts'
import type { BlockToken } from './block-tokenizer.ts'
import { canExtendAcrossBlank, endsWithBlankLine } from './boundary-input.ts'
import type { DefinitionIndex, DefinitionState } from './definition-index.ts'

/** End of the final LF-terminated line, in JS string offsets. */
function lineEnd(content: string): number {
  return content.lastIndexOf('\n') + 1
}

/** Each renderer gets its own scanner. The default implementation is stateless. */
export function createLineScanner(): (content: string) => number {
  return lineEnd
}

function index<T>(): DefinitionIndex<T> {
  const sealed = new Map<string, T>()
  return {
    seal(label, value) {
      if (sealed.has(label)) return false
      sealed.set(label, value)
      return true
    },
    view(suffix) {
      const merged = new Map(sealed)
      for (const [label, value] of suffix) {
        if (!merged.has(label)) merged.set(label, value)
      }
      return merged
    },
  }
}

export function createDefinitions(): DefinitionState {
  return { links: index(), notes: index() }
}

/**
 * Walk `tokens` from `fromIdx`, returning the furthest safe boundary found:
 * the token count and source offset just past a qualifying complete blank.
 * Returns the input position when no further safe boundary exists.
 *
 * A complete `blank` whose nearest preceding non-blank kind cannot extend across
 * blanks is sealed at the tokenizer level and is safe immediately (paragraphs,
 * setext, tables, fences — see incremental-scan.ts). A complete `blank` after an
 * *extendable* kind (`list_item`/`indented_code`/`blockquote`/`footnote_def`) is
 * only *provisionally* safe (#111): that container can still grow backward across
 * the blank as long as the line after it is absent or unfrozen (an all-whitespace
 * tail can gain indentation and become an indented continuation; nothing has yet
 * proved the blank a real separator). Such a blank is promoted to a real boundary
 * only once a later **complete** (newline-terminated) non-blank token appears: a
 * terminated line downstream freezes every break decision up to it — the
 * container's extent can no longer change under append — so the intervening blank
 * is provably a separator. An open indented-code token can precede a
 * complete blank (CommonMark 85), so remember its kind even while open.
 * This keeps list-/blockquote-shaped streams O(n): once an
 * item/quote is followed by the next completed block it freezes, instead of
 * re-tokenizing the whole container from its top on every update.
 */
export function advanceSafeBoundary(
  source: string,
  tokens: BlockToken[],
  fromIdx: number,
  fromOffset: number,
  lastNonBlankKind: BlockToken['kind'] | null,
): { tokenCount: number; offset: number; lastNonBlankKind: BlockToken['kind'] | null } {
  let tokenCount = fromIdx
  let offset = fromOffset
  let lastKind = lastNonBlankKind
  // Furthest provisional boundary (a blank-line boundary after an extendable
  // kind) not yet confirmed by a downstream terminated block. Promoted in full
  // when one is seen.
  let pending: { tokenCount: number; offset: number } | null = null
  for (let i = fromIdx; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token) break
    if (token.kind === 'blank') {
      if (token.status !== 'complete') continue
      if (lastKind === null || !canExtendAcrossBlank(lastKind)) {
        // Tokenizer-sealed: safe immediately, and it supersedes any pending
        // extendable boundary before it.
        tokenCount = i + 1
        offset = token.end
        pending = null
      } else {
        // Provisionally safe: remember the furthest such blank; a later
        // complete non-blank token promotes it.
        pending = { tokenCount: i + 1, offset: token.end }
      }
      continue
    }
    // A terminated non-blank token freezes everything before it, so any pending
    // extendable boundary is now a proven separator.
    if (pending && token.status === 'complete') {
      tokenCount = pending.tokenCount
      offset = pending.offset
      pending = null
    }
    lastKind = token.kind
    // A complete extendable token can swallow its own trailing blank line
    // (ordered / loose list items, footnote defs) instead of leaving a separate
    // `blank` token. Its end sits on a blank-line boundary, so it is provisionally
    // safe on the same terms as a blank token — promoted once a later complete
    // token proves the container stopped there rather than folding onward.
    if (
      token.status === 'complete' &&
      canExtendAcrossBlank(token.kind) &&
      endsWithBlankLine(source, token.start, token.end)
    ) {
      pending = { tokenCount: i + 1, offset: token.end }
    }
  }
  return { tokenCount, offset, lastNonBlankKind: lastKind }
}

/** The returned string offset and column are both absolute. */
export function readIndent(text: string, i = 0, col = 0, strip = false) {
  while (i < text.length && (!strip || col < 4)) {
    if (text[i] === ' ') col++
    else if (text[i] === '\t') col += 4 - (col % 4)
    else break
    i++
  }
  return { i, col }
}

/** Next code span at or after `from`, or null when no opener remains. */
function nextCodeSpan(s: string, from: number): CodeSpanBoundary | null {
  let i = from
  while (i < s.length && s[i] !== '`') i++
  if (i >= s.length) return null

  let j = i
  while (j < s.length && s[j] === '`') j++
  const runLen = j - i

  let k = j
  while (k < s.length) {
    if (s[k] !== '`') {
      k++
      continue
    }
    let m = k
    while (m < s.length && s[m] === '`') m++
    if (m - k === runLen) {
      return { type: 'closed', open: i, contentStart: j, close: k, closeEnd: m, runLen }
    }
    k = m
  }
  return { type: 'unclosed', open: i, runLen }
}

export function createCodeSpanScanner(text: string) {
  return (from: number) => nextCodeSpan(text, from)
}

// A blank run belongs to the definition only once an indented line follows.
export function footnoteEnd(accepted: number, index: number, kind: number): number {
  if (kind === 0) return accepted
  if (kind === 1 || (kind === 2 && index === accepted)) return index + 1
  return 0
}

const THEMATIC_BREAK_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/

/** Match a CommonMark thematic break in an already split line. */
export function isThematicBreak(line: string): boolean {
  return THEMATIC_BREAK_RE.test(line)
}

// Only space, tab and end of line delimit a list marker. NBSP is content.
const LIST_MARKER_RE = /^ {0,3}(?:(\d{1,9})([.)])|([-*+]))(?=[ \t]|$)/

export function readListMarker(line: string) {
  const marker = LIST_MARKER_RE.exec(line)
  if (!marker) return null
  return {
    end: marker[0].length,
    delimiter: (marker[2] ?? marker[3]!).charCodeAt(0),
    number: marker[1] ? Number(marker[1]) : 0,
  }
}

// Start just after the opener. Zero means the label is still open at EOF.
export function bracketEnd(source: string, start: number, shields?: LabelShield[]): number {
  let depth = 1
  let cursor = 0
  let i = start
  while (i < source.length) {
    const shield = shields?.[cursor]
    if (shield && i >= shield.start) {
      i = Math.max(i, shield.end)
      cursor++
      continue
    }
    const ch = source[i++]
    if (ch === '\\') i++
    else if (ch === '[') depth++
    else if (ch === ']' && --depth === 0) return i
  }
  return 0
}

/** True if `[` or `]` appears unescaped in the label content (a backslash escapes the next char). */
export function hasUnescapedBrackets(raw: string): boolean {
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (ch === '\\') {
      i++
      continue
    }
    if (ch === '[' || ch === ']') return true
  }
  return false
}


// Reference regex for the normal TypeScript build (CommonMark 146).
const FENCE_OPEN_RE = /^ {0,3}(?:(`{3,})([^\n`]*)|(~{3,})([^\n]*?))\s*$/

export function classifyFence(line: string): { start: number; width: number; closing: boolean } | null {
  const match = FENCE_OPEN_RE.exec(line)
  const run = match?.[1] ?? match?.[3]
  if (!run) return null
  const start = line.indexOf(run[0]!)
  return { start, width: run.length, closing: line.slice(start + run.length).trim() === '' }
}

const TITLE_TOKEN_RES = [/^"((?:\\.|[^"\\])*)"/, /^'((?:\\.|[^'\\])*)'/, /^\(((?:\\.|[^()\\])*)\)/]

/** Exclusive UTF-16 end of a destination or a delimited title. */
export function linkPayloadEnd(source: string, start: number, title: boolean): number | null {
  if (title) {
    const slice = source.slice(start)
    for (const re of TITLE_TOKEN_RES) {
      const m = re.exec(slice)
      if (m?.[1] !== undefined) {
        if (/\n[ \t]*\n/.test(m[1])) return null
        return start + m[0].length
      }
    }
    return null
  }
  if (source[start] === '<') {
    let i = start + 1
    while (i < source.length) {
      if (source[i] === '\n') return null
      if (source[i] === '\\' && i + 1 < source.length) {
        i += 2
        continue
      }
      if (source[i] === '>') {
        return i + 1
      }
      i++
    }
    return null
  }

  let i = start
  let parenDepth = 0
  while (i < source.length) {
    const ch = source[i]
    if (ch === '\\' && i + 1 < source.length) {
      i += 2
      continue
    }
    if (ch === '(') parenDepth++
    else if (ch === ')') {
      if (parenDepth > 0) parenDepth--
      else break
    } else if (ch === ' ' || ch === '\n' || ch === '\t') {
      // Whitespace ends a bare destination; inside parentheses it means the
      // parens can never balance, so the destination is invalid.
      if (parenDepth > 0) return null
      break
    }
    i++
  }
  return i === start ? null : i
}

/** A title may follow one LF. A destination alone ends at the first LF or EOF. */
export function referenceGap(source: string, start: number) {
  let end = start
  let line = null
  while (end < source.length) {
    const ch = source[end]
    if (ch === '\n' && line === null) line = end + 1
    else if (ch !== ' ' && ch !== '\t') break
    end++
  }
  return { end, line: line ?? (end === source.length ? end : null) }
}

export function collapseLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim()
}

export function pendingFootnote(s: string, mask: boolean[]): number {
  for (let i = s.length - 2; i >= 0; i--) {
    if (s[i] !== '[' || s[i + 1] !== '^' || mask[i]) continue
    let backslashes = 0
    for (let k = i - 1; k >= 0 && s[k] === '\\'; k--) backslashes++
    if (backslashes % 2 === 1) continue // escaped `\[` is literal
    // Forming while no `]` closed the label and no whitespace invalidated it.
    return /[\s\]]/.test(s.slice(i + 2)) ? s.length : i
  }
  return s.length
}
