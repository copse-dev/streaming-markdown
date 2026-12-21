/**
 * CommonMark-style inline emphasis via a delimiter stack (cmark architecture).
 * Shared by the at-rest renderer and the streaming hold logic.
 */
import { isEscapablePunctuation, trailingEntityHoldStart } from './backslash-escapes.ts'
import { activeConfig } from './config.ts'
import { rawHtmlTagHoldStart } from './escape.ts'
import { footnoteHoldStart } from './footnotes.ts'
import { getHtmlPolicy } from './html-policy.ts'
import { nextCodeSpan, scanCodeSpans } from './inline-code-spans.ts'
import { linkOrImageEndAt } from './inline-links.ts'
import { mathHoldStart } from './inline-math.ts'
import { getInlinePasses } from './inline-passes.ts'
import { strikethroughHoldStart } from './inline-strikethrough.ts'
import { type LinkReferenceMap } from './link-references.ts'
import { scanPendingSyntax } from './pending-links.ts'

// CommonMark 0.30+ flanking uses *Unicode* punctuation: general categories P
// and S (spec 354 — `£`/`€` count like `$`).
const UNICODE_PUNCTUATION_RE = /[\p{P}\p{S}]/u

/**
 * Opt-in override (default `null`) that excludes characters from the flanking
 * *punctuation* class — the seam the CJK entry (`@copse/streaming-markdown/cjk`,
 * `src/cjk.ts`) uses to treat full-width/ideographic punctuation as
 * non-punctuation so emphasis pairs around `「…」` / `。` the way CJK authors
 * expect (markdown-cjk-friendly). Left `null` in the default build, so Latin
 * output and the CommonMark/GFM conformance suites are byte-identical — the
 * predicate below short-circuits before ever calling it.
 */
/**
 * Hard-break sentinel inserted before emphasis runs (`\uFFFE`). A hard break
 * replaces a newline, so the sentinel must count as flanking whitespace —
 * otherwise a closer after punctuation (`?**` + hard break) fails CommonMark's
 * right-flanking check and the markers stay literal.
 */
const HARD_BREAK_SENTINEL = '\uFFFE'

function isFlankingWhitespace(ch: string): boolean {
  return ch === '' || ch === HARD_BREAK_SENTINEL || /\s/.test(ch)
}

function isFlankingPunctuation(ch: string): boolean {
  if (ch === '' || !UNICODE_PUNCTUATION_RE.test(ch)) return false
  const exclusion = activeConfig().flankingPunctuationExclusion
  if (exclusion != null && exclusion(ch)) return false
  return true
}

export function isLeftFlanking(prev: string, next: string): boolean {
  return (
    !isFlankingWhitespace(next) &&
    (!isFlankingPunctuation(next) || isFlankingWhitespace(prev) || isFlankingPunctuation(prev))
  )
}

export function isRightFlanking(prev: string, next: string): boolean {
  return (
    !isFlankingWhitespace(prev) &&
    (!isFlankingPunctuation(prev) || isFlankingWhitespace(next) || isFlankingPunctuation(next))
  )
}

interface DelimiterRun {
  char: '*' | '_'
  start: number
  end: number
  len: number
  canOpen: boolean
  canClose: boolean
}

function readDelimiterRun(
  s: string,
  i: number,
  limit: number,
  mask: boolean[],
): DelimiterRun | null {
  const ch = s[i]
  if (ch === undefined || (ch !== '*' && ch !== '_') || mask[i]) return null
  let j = i
  while (j < limit && s[j] === ch && !mask[j]) j++
  const len = j - i
  const prev = i > 0 ? (s[i - 1] ?? '') : ''
  const next = j < s.length ? (s[j] ?? '') : ''
  const lf = isLeftFlanking(prev, next)
  const rf = isRightFlanking(prev, next)
  const canOpen = ch === '*' ? lf : lf && (!rf || isFlankingPunctuation(prev))
  const canClose = ch === '*' ? rf : rf && (!lf || isFlankingPunctuation(next))
  return { char: ch, start: i, end: j, len, canOpen, canClose }
}

/**
 * Nearest opener for `ch`, skipping openers the `allowed` predicate rejects —
 * a closer whose sum-of-lengths rule forbids the nearest opener can still
 * match a deeper one (`*foo**bar*` → `<em>foo**bar</em>`, spec 412).
 */
function findMatchingOpener(
  stack: OpenDelimiter[],
  ch: '*' | '_',
  allowed?: (open: OpenDelimiter) => boolean,
): number {
  for (let t = stack.length - 1; t >= 0; t--) {
    const open = stack[t]
    if (open?.char === ch && (!allowed || allowed(open))) return t
  }
  return -1
}

interface OpenDelimiter {
  index: number
  char: '*' | '_'
  len: number
  canClose: boolean
}

interface DelimiterMatch {
  openIndex: number
  closeIndex: number
  openLen: number
  closeLen: number
  openRunLen: number
  char: '*' | '_'
}

/** True when a matched emphasis span includes an internal newline. */
export function emphasisSpansNewline(s: string): boolean {
  const { mask } = scanCodeSpans(s)
  const matches = walkEmphasisDelimiters(s, s.length, mask).matches
  return matches.some((m) => s.slice(m.openIndex, m.closeIndex + m.closeLen).includes('\n'))
}

function emphasisMatchAllowed(
  open: OpenDelimiter,
  closeLen: number,
  canOpen: boolean,
  canClose: boolean,
): boolean {
  if (!(canOpen || canClose)) return true
  if (closeLen % 3 === 0) return true
  return (open.len + closeLen) % 3 !== 0
}

function handleCloseRemainder(
  s: string,
  stack: OpenDelimiter[],
  matches: DelimiterMatch[],
  ch: '*' | '_',
  closeStart: number,
  used: number,
  closeLen: number,
): void {
  const remainder = closeLen - used
  if (remainder <= 0) return
  const remIndex = closeStart + used
  const remPrev = remIndex > 0 ? (s[remIndex - 1] ?? '') : ''
  const remNext = remIndex + remainder < s.length ? (s[remIndex + remainder] ?? '') : ''
  const remLf = isLeftFlanking(remPrev, remNext)
  const remRf = isRightFlanking(remPrev, remNext)
  const remCanOpen =
    ch === '*' ? remLf : remLf && (!remRf || isFlankingPunctuation(remPrev))
  const remCanClose = ch === '*' ? remRf : remRf && (!remLf || isFlankingPunctuation(remNext))

  const remMatched = remCanClose
    ? findMatchingOpener(stack, ch, (open) =>
        emphasisMatchAllowed(open, remainder, remCanOpen, open.canClose),
      )
    : -1
  const remOpen = remMatched >= 0 ? stack[remMatched] : undefined
  if (remOpen) {
    const remOpenRunLen = remOpen.len
    const remUsed = Math.min(remOpen.len, remainder)
    const remPrefix = remOpenRunLen - remUsed
    // `remOpen` was chosen by findMatchingOpener under this exact
    // emphasisMatchAllowed(open, remainder, remCanOpen, open.canClose) predicate,
    // so the match is always allowed here — no re-check needed.
    matches.push({
      openIndex: remOpen.index + remPrefix,
      closeIndex: remIndex,
      openLen: remUsed,
      closeLen: remUsed,
      openRunLen: remOpenRunLen,
      char: ch,
    })
    stack.length = remMatched
    if (remPrefix > 0) {
      stack.push({
        index: remOpen.index,
        char: ch,
        len: remPrefix,
        canClose: remOpen.canClose,
      })
    }
    const remRemainder = remainder - remUsed
    if (remRemainder > 0 && remCanOpen) {
      stack.push({
        index: remIndex + remUsed,
        char: ch,
        len: remRemainder,
        canClose: remRf,
      })
    }
  } else if (remCanOpen) {
    stack.push({ index: remIndex, char: ch, len: remainder, canClose: remRf })
  }
}

function walkEmphasisDelimiters(
  s: string,
  limit: number,
  mask: boolean[],
): { matches: DelimiterMatch[]; stack: OpenDelimiter[] } {
  const matches: DelimiterMatch[] = []
  const stack: OpenDelimiter[] = []
  let i = 0

  while (i < limit) {
    const run = readDelimiterRun(s, i, limit, mask)
    if (!run) {
      i++
      continue
    }
    const { char: ch, start, end: j, len, canOpen, canClose } = run

    const matched = canClose
      ? findMatchingOpener(stack, ch, (open) =>
          emphasisMatchAllowed(open, len, canOpen, open.canClose),
        )
      : -1
    const open = matched >= 0 ? stack[matched] : undefined

    if (open) {
      const openRunLen = open.len
      const used = Math.min(open.len, len)
      const remainingPrefixLen = openRunLen - used

      matches.push({
        openIndex: open.index + remainingPrefixLen,
        closeIndex: start,
        openLen: used,
        closeLen: used,
        openRunLen,
        char: ch,
      })

      stack.length = matched
      if (remainingPrefixLen > 0) {
        stack.push({
          index: open.index,
          char: ch,
          len: remainingPrefixLen,
          canClose: open.canClose,
        })
      }

      handleCloseRemainder(s, stack, matches, ch, start, used, len)
    } else if (canOpen) {
      stack.push({ index: start, char: ch, len, canClose })
    }
    i = j
  }

  return { matches, stack }
}

function trailingDelimiterStart(s: string, mask: boolean[]): number {
  let tStart = s.length
  while (tStart > 0 && (s[tStart - 1] === '*' || s[tStart - 1] === '_') && !mask[tStart - 1]) {
    tStart--
  }
  return tStart
}

function wrapEmphasis(inner: string, openLen: number, closeLen: number): string {
  const used = Math.min(openLen, closeLen)
  if (used === 0) return inner
  let out = inner
  let remaining = used
  while (remaining >= 2) {
    out = `<strong>${out}</strong>`
    remaining -= 2
  }
  if (remaining >= 1) {
    out = `<em>${out}</em>`
  }
  return out
}

function matchEnd(m: DelimiterMatch): number {
  return m.closeIndex + m.closeLen
}

function isNestedIn(child: DelimiterMatch, parent: DelimiterMatch): boolean {
  const childEnd = matchEnd(child)
  const parentEnd = matchEnd(parent)
  if (childEnd > parentEnd) return false
  if (child.openIndex >= parent.openIndex && childEnd <= parentEnd) return true
  return child.openIndex < parent.openIndex && childEnd > parent.openIndex
}

function findRootMatches(matches: DelimiterMatch[]): DelimiterMatch[] {
  const sorted = [...matches].sort((a, b) => matchEnd(b) - matchEnd(a) || a.openIndex - b.openIndex)
  const roots: DelimiterMatch[] = []
  for (const m of sorted) {
    if (!roots.some((root) => isNestedIn(m, root))) roots.push(m)
  }
  return roots.sort((a, b) => a.openIndex - b.openIndex)
}

function assembleMatch(s: string, m: DelimiterMatch, allMatches: DelimiterMatch[]): string {
  const contentStart = m.openIndex + m.openLen
  const contentEnd = m.closeIndex
  // Only the DIRECT children — the roots within m's descendants. Filtering to
  // every descendant would also emit each grandchild here, so it renders once
  // inside its real parent and again directly under m (spec 418/432).
  const descendants = allMatches.filter((c) => c !== m && isNestedIn(c, m))
  const children = findRootMatches(descendants)

  let out = ''
  let cursor = contentStart
  for (const child of children) {
    out += s.slice(cursor, child.openIndex)
    out += assembleMatch(s, child, allMatches)
    cursor = matchEnd(child)
  }
  out += s.slice(cursor, contentEnd)
  return wrapEmphasis(out.replace(/\n/g, ' '), m.openLen, m.closeLen)
}

/**
 * Extend `mask` over every complete link/image span. A link's label is its own
 * inline scope (the label renderer runs emphasis inside it separately), and its
 * destination is not inline text at all — so no delimiter read here may sit
 * inside a link, and none may pair across a link boundary (spec 474/522/535).
 * Exported for the inline-math pass, which needs the same protection so a `$`
 * inside a destination (`[a](/x?p=$q$)`) never opens math (#70).
 */
export function maskLinkSpans(s: string, mask: boolean[], linkRefs: LinkReferenceMap): boolean[] {
  let extended: boolean[] | null = null
  let i = 0
  while (i < s.length) {
    if (mask[i]) {
      i++
      continue
    }
    if (s[i] === '[' || (s[i] === '!' && s[i + 1] === '[')) {
      const end = linkOrImageEndAt(s, i, linkRefs)
      if (end !== null) {
        extended ??= [...mask]
        for (let k = i; k < end; k++) extended[k] = true
        i = end
        continue
      }
    }
    i++
  }
  return extended ?? mask
}

function renderEmphasisSegment(s: string, mask: boolean[], linkRefs: LinkReferenceMap): string {
  const matches = walkEmphasisDelimiters(s, s.length, maskLinkSpans(s, mask, linkRefs)).matches
  if (matches.length === 0) return s

  // Every match is a root or nested inside one (findRootMatches), so every
  // delimiter run lives within some root span. Roots are emitted and advanced
  // past wholesale below, so the plain-text gaps between them never contain a
  // matched delimiter — no per-character skip bookkeeping is required.
  const roots = findRootMatches(matches)

  let out = ''
  let i = 0
  let rootIdx = 0
  while (i < s.length) {
    const root = roots[rootIdx]
    if (root && i === root.openIndex) {
      out += assembleMatch(s, root, matches)
      i = matchEnd(root)
      rootIdx++
      continue
    }
    const next = root ? root.openIndex : s.length
    out += s.slice(i, next)
    i = next
  }
  return out
}

/**
 * Resolve `*`/`_` emphasis in a plain-text segment (may include `\n` for soft
 * breaks). Code spans in the source should already be rendered as `<code>`.
 */
export function renderEmphasisDelimiters(
  s: string,
  linkRefs: LinkReferenceMap = new Map(),
): string {
  const { mask } = scanCodeSpans(s)
  return renderEmphasisSegment(s, mask, linkRefs)
}

/** The commit boundary is separate from the end of readable pending text. */
export function scanPendingInline(s: string) {
  const { mask, limit, forming, spans } = scanPendingSyntax(s)
  let cut = limit
  const entityStart = trailingEntityHoldStart(s)
  if (entityStart < cut && !mask[entityStart]) cut = entityStart

  // Inline math (#70): a half-open `$x+` / `\(a` holds like a half-open `~~`.
  cut = Math.min(cut, mathHoldStart(s, mask))

  // A half-typed footnote reference (`[^lab`) holds like a half-open `~~` so
  // the bracket syntax never flashes raw before it closes (#72).
  cut = Math.min(cut, footnoteHoldStart(s, mask))

  // Raw-HTML passthrough (#600): a still-forming trailing tag (`<div class="`)
  // holds until its `>` arrives, so a real element reveals atomically instead
  // of flashing escaped tag source. Escape mode keeps today's behavior (the
  // half-typed tag renders as literal `&lt;div…` text), so this is gated off.
  if (getHtmlPolicy() === 'passthrough') {
    cut = Math.min(cut, rawHtmlTagHoldStart(s, mask))
  }

  // Registered inline passes contribute their own holds (#53), composing the
  // same way the strikethrough hold does — a half-open `[@doe` or `==foo`
  // truncates the visible tail instead of flashing raw syntax.
  for (const pass of getInlinePasses()) {
    if (pass.holdStart) cut = Math.min(cut, pass.holdStart(s, mask))
  }

  // Like the settled renderer, walk outer delimiters with links masked.
  // Only emphasis and forming links may preview past their commit boundary.
  if (forming < s.length) mask.fill(true, forming)
  cut = Math.min(cut, strikethroughHoldStart(s, mask))
  const { stack, matches } = walkEmphasisDelimiters(s, cut, mask)
  // In **done**_ only the last underscore is undecided. Never cut through
  // a closing run consumed by an earlier match, including a shared ***.
  const last = matches.at(-1)
  const trailing = Math.max(trailingDelimiterStart(s, mask), last ? matchEnd(last) : 0)
  const hold = Math.min(cut, stack[0]?.index ?? s.length, trailing, forming)
  return { hold, previewEnd: cut, spans, forming }
}

/** Index up to which a streaming inline run can use the ordinary renderer. */
export function pendingHoldIndex(s: string): number {
  return scanPendingInline(s).hold
}

/**
 * Plain text only. Drop link syntax before reading the remaining delimiter
 * runs. In particular, never feed the label back through the autolink pass.
 */
export function pendingInlineText(s: string, scan: ReturnType<typeof scanPendingInline>): string {
  const { hold, previewEnd, spans } = scan
  if (hold >= previewEnd) return ''
  const hidden = new Array<boolean>(previewEnd).fill(false)
  for (const span of spans) {
    hidden.fill(true, span.start, span.label)
    hidden.fill(true, span.close, span.end)
  }
  let text = ''
  for (let i = hold; i < previewEnd; ) {
    if (hidden[i]) {
      i++
      continue
    }
    const ch = s[i]
    if (ch === '\\' && i + 1 < previewEnd && isEscapablePunctuation(s[i + 1] ?? '')) {
      text += s[i + 1]
      i += 2
      continue
    }
    if (ch === '`') {
      const span = nextCodeSpan(s, i)
      if (span?.type === 'closed') {
        text += s.slice(span.contentStart, span.close)
        i = span.closeEnd
        continue
      }
    }
    const run = readDelimiterRun(s, i, previewEnd, hidden)
    if (run) {
      if (!run.canOpen && !run.canClose && run.end < previewEnd) text += s.slice(i, run.end)
      i = run.end
      continue
    }
    text += ch
    i++
  }
  return text
}

export const INLINE_HTML_SHIELD_RE = /(<code>[\s\S]*?<\/code>|<a\b[\s\S]*?<\/a>|<img\b[^>]*>)/g

/** Mask every character inside rendered inline HTML (`<code>`, `<a>`, `<img>`). */
function inlineHtmlMask(text: string): boolean[] {
  const mask = new Array<boolean>(text.length).fill(false)
  for (const match of text.matchAll(INLINE_HTML_SHIELD_RE)) {
    for (let i = match.index; i < match.index + match[0].length; i++) mask[i] = true
  }
  return mask
}

/**
 * Apply delimiter-stack emphasis around existing inline HTML (`<code>`, `<a>`,
 * `<img>`). The HTML is masked so its interior delimiters never pair, but an
 * emphasis run still spans across it — so `*a `x` b*` and `[*foo `#`*](/uri)`
 * resolve like CommonMark instead of leaving literal `*` on either side of the
 * shield (spec examples 478/479/516). Matches flanking rules across soft breaks.
 */
export function renderEmphasisOutsideInlineHtml(
  text: string,
  linkRefs: LinkReferenceMap = new Map(),
): string {
  return renderEmphasisSegment(text, inlineHtmlMask(text), linkRefs)
}
