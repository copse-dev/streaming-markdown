import { decodeHtmlEntities } from './entity-decoder.ts'
import { canonicalizeEscapedPunctuation } from './backslash-escapes.ts'
import { activeConfig } from './config.ts'
import { hasUnescapedBrackets, linkPayloadEnd, referenceGap } from './stream-core.ts'

/**
 * Whether link reference definitions are active for the current render (default
 * on). Off, `[label]: /url` lines are ordinary paragraphs and reference-style
 * links stay literal; inline `[text](url)` links are unaffected.
 *
 * @internal Introspection getter that reads the ambient render config; outside
 * a render it returns the defaults. Not part of the stable v1 surface (#147) —
 * scope behaviour via `MarkdownConfig.linkReferences` instead. Not exported from the package entry since 1.0.
 */
export function isLinkReferencesEnabled(): boolean {
  return activeConfig().linkReferences !== false
}

/** Parsed link reference definition from block-level `[label]: destination`. */
export interface LinkReference {
  href: string
  title?: string
}

export type LinkReferenceMap = ReadonlyMap<string, LinkReference>

/**
 * CommonMark reference label normalization (whitespace + Unicode case fold).
 * The lower→upper round-trip approximates full case folding the way
 * commonmark.js does: `ẞ`.toLowerCase() is `ß` and `ß`.toUpperCase() is `SS`,
 * so `[ẞ]` matches a `[SS]` definition (spec 540).
 */
export function normalizeReferenceLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim().toLowerCase().toUpperCase()
}

/**
 * A valid CommonMark link label has at least one non-whitespace character and
 * no unescaped brackets, so neither a definition nor a reference is formed by
 * empty labels (`[]`), whitespace-only labels, or bracket-nesting labels like
 * `[foo]` inside `[[foo]]` / `[ref[bar]]` (spec 547, 548, 551, 552, 590).
 */
export function isValidReferenceLabel(raw: string): boolean {
  return raw.trim() !== '' && !hasUnescapedBrackets(raw)
}

/** Escape-aware label canonicalization (raw `\!` and PUA forms both → `!`). */
function decodeEscapes(text: string): string {
  return canonicalizeEscapedPunctuation(text)
}

/** Backslash escapes in link destinations (CommonMark: any ASCII punctuation). */
function decodeDestinationEscapes(text: string): string {
  return text.replace(/\\([!"#$%&'()*+,-./:;<=>?@[\\\]^_`{|}~])/g, '$1')
}

export function decodeHtmlCharRefs(text: string): string {
  // Numeric + named character references, semicolon required (CommonMark).
  // Named coverage is the pluggable set from entity-decoder.ts (HTML4 by
  // default, full HTML5 when a host registers a decoder). Escaped-at-source
  // markup is re-encoded by the caller.
  return decodeHtmlEntities(text)
}

/**
 * Percent-encode an already-decoded href for HTML output (preserves existing
 * %XX sequences). Split out from {@link encodeHrefForOutput} so callers that
 * validate an href's scheme can decode once, check the decoded form, then
 * encode — without a second {@link decodeHtmlCharRefs} pass re-hiding a
 * dangerous scheme behind double-encoded entities (`&amp;#x6a;avascript:`).
 */
export function percentEncodeHref(decoded: string): string {
  let out = ''
  for (let i = 0; i < decoded.length; i++) {
    const ch = decoded.charAt(i)
    if (ch === '%' && /^%[0-9A-Fa-f]{2}/.test(decoded.slice(i, i + 3))) {
      out += decoded.slice(i, i + 3)
      i += 2
      continue
    }
    const cp = ch.codePointAt(0)
    if (cp === undefined) continue
    if (cp < 0x80 && /[A-Za-z0-9\-._~:/?#@!$&'()*+,;=]/.test(ch)) {
      out += ch
    } else {
      out += encodeURIComponent(ch)
    }
  }
  return out
}

/** Decode HTML character references then percent-encode an href for output. */
export function encodeHrefForOutput(href: string): string {
  return percentEncodeHref(decodeHtmlCharRefs(href))
}

/** A blank line — the one thing neither a label, a title, nor a whitespace gap may span. */
const BLANK_LINE_RE = /\n[ \t]*\n/

/**
 * Parse a link title delimited by `"…"`, `'…'`, or `(…)` starting exactly at
 * `at`. Titles may span lines but not blank lines (spec 197).
 */
function parseTitleToken(source: string, at: number): { title: string; end: number } | null {
  const end = linkPayloadEnd(source, at, true)
  if (end === null) return null
  return { title: decodeHtmlCharRefs(decodeDestinationEscapes(source.slice(at + 1, end - 1))), end }
}

/** Parse a link destination (angle-bracketed or bare) with no title attached. */
function parseBareDestination(source: string, start: number): { href: string; end: number } | null {
  const end = linkPayloadEnd(source, start, false)
  if (end === null) return null
  const trim = source[start] === '<' ? 1 : 0
  return { href: decodeDestinationEscapes(source.slice(start + trim, end - trim)), end }
}

function parseBracketedLabel(source: string, start: number): { label: string; end: number } | null {
  if (source[start] !== '[') return null
  let i = start + 1
  let depth = 1
  while (i < source.length && depth > 0) {
    const ch = source[i]
    if (ch === '\\' && i + 1 < source.length) {
      i += 2
      continue
    }
    if (ch === '[') depth++
    else if (ch === ']') depth--
    i++
  }
  if (depth !== 0) return null
  const label = source.slice(start + 1, i - 1)
  return { label, end: i }
}

/** One parsed definition plus the offset just past its final line. */
export interface LinkReferenceDefinitionSpan {
  label: string
  href: string
  title?: string
  /** Offset just past the definition's final newline (or EOF). */
  end: number
}

/**
 * Parse one link reference definition anchored at `start` — the `[` that opens
 * the label. The caller is responsible for the line-start / up-to-3-spaces
 * indent rule. Implements the spec construct: label + `:` (immediately),
 * destination optionally on the next line, optional whitespace-separated title
 * that may span lines but not blank lines, and nothing but whitespace after
 * the construct on its final line (#209). A title that fails those rules on
 * its own line falls back to a destination-only definition (spec 207); on the
 * destination's line it invalidates the whole definition (spec 197/201).
 */
export function parseLinkReferenceDefinitionAt(
  source: string,
  start: number,
): LinkReferenceDefinitionSpan | null {
  const labelPart = parseBracketedLabel(source, start)
  if (!labelPart || BLANK_LINE_RE.test(labelPart.label)) return null
  if (source[labelPart.end] !== ':') return null
  const dest = parseBareDestination(source, referenceGap(source, labelPart.end + 1).end)
  if (!dest) return null

  const gap = referenceGap(source, dest.end)
  if (gap.end !== dest.end) {
    const title = parseTitleToken(source, gap.end)
    if (title) {
      const end = referenceGap(source, title.end).line
      if (end !== null) return { label: labelPart.label, href: dest.href, title: title.title, end }
    }
  }
  // A malformed title on its own line can leave a complete destination
  // behind. Same-line junk has no clean line end to roll back to.
  if (gap.line === null) return null
  return { label: labelPart.label, href: dest.href, end: gap.line }
}

/**
 * Scan text for link reference definitions. First definition wins for a
 * normalized label (#544). This is a raw line-anchored scan with no block
 * context — callers that need fences/paragraph-continuation awareness use
 * `collectLinkReferenceDefinitions` (block-tokenizer.ts), which applies this
 * scanner per `link_ref_def` block.
 */
export function parseLinkReferenceDefinitions(source: string): LinkReferenceMap {
  const refs = new Map<string, LinkReference>()
  let lineStart = 0
  while (lineStart < source.length) {
    let i = lineStart
    let indent = 0
    while (source[i] === ' ' && indent < 4) {
      i++
      indent++
    }
    if (indent <= 3 && source[i] === '[') {
      const def = parseLinkReferenceDefinitionAt(source, i)
      if (def && isValidReferenceLabel(def.label)) {
        const key = normalizeReferenceLabel(decodeEscapes(def.label))
        if (!refs.has(key)) {
          const entry: LinkReference = { href: def.href }
          if (def.title !== undefined) entry.title = def.title
          refs.set(key, entry)
        }
        lineStart = def.end
        continue
      }
    }
    const nl = source.indexOf('\n', lineStart)
    if (nl === -1) break
    lineStart = nl + 1
  }
  return refs
}

export function lookupLinkReference(
  refs: LinkReferenceMap,
  label: string,
): LinkReference | undefined {
  if (!isValidReferenceLabel(label)) return undefined
  return refs.get(normalizeReferenceLabel(decodeEscapes(label)))
}

// Unlike a title gap, padding inside parentheses can cross multiple LFs.
function skipInlinePadding(source: string, i: number): number {
  while (source[i] === ' ' || source[i] === '\t' || source[i] === '\n') i++
  return i
}

/** Parse inline destination inside `(...)` after a link label. */
export function parseInlineLinkDestination(
  source: string,
  openParenIndex: number,
): { href: string; end: number; title?: string } | null {
  if (source[openParenIndex] !== '(') return null
  const j = skipInlinePadding(source, openParenIndex + 1)
  if (source[j] === ')') return { href: '', end: j + 1 }
  const dest = parseBareDestination(source, j)
  if (!dest) return null
  let end = dest.end
  let title: string | undefined
  const gap = referenceGap(source, dest.end).end
  if (gap !== dest.end) {
    const titlePart = parseTitleToken(source, gap)
    if (titlePart) {
      title = titlePart.title
      end = titlePart.end
    }
  }
  end = skipInlinePadding(source, end)
  if (source[end] !== ')') return null
  return {
    href: dest.href,
    end: end + 1,
    ...(title !== undefined ? { title } : {}),
  }
}

/** Parse second label in `[text][ref]` form; `[]` uses the first label. */
export function parseReferenceLabel(
  source: string,
  openBracketIndex: number,
  fallbackLabel: string,
): { label: string; end: number } | null {
  if (source[openBracketIndex] !== '[') return null
  if (source[openBracketIndex + 1] === ']') {
    return { label: fallbackLabel, end: openBracketIndex + 2 }
  }
  const parsed = parseBracketedLabel(source, openBracketIndex)
  if (!parsed) return null
  return { label: parsed.label, end: parsed.end }
}

export { parseBracketedLabel, decodeEscapes }
