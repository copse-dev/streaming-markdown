import { alertTitle, alertTypeFromMarker, isFormingAlertMarker } from './alerts.ts'
import {
  ATX_HEADING_CAPTURE_RE,
  BLOCKQUOTE_DETECT_RE,
  stripAtxClosingHashes,
  stripBlockquoteMarker,
} from './block-patterns.ts'
import {
  isAmbiguousBlockLine,
  isLazyListContinuation,
  listItemContentColumn,
} from './block-tokenizer.ts'
import { decodeSafeMarkdownEntities, escapeHtml } from './escape.ts'
import { isPendingFootnoteDefLine } from './footnotes.ts'
import { nextCodeSpan } from './inline-code-spans.ts'
import { pendingHoldIndex, pendingInlineText, scanPendingInline } from './inline-emphasis.ts'
import { renderProseInline } from './render-prose-inline.ts'

/** Document-level list marker (CommonMark: up to 3 spaces). */
const TOP_LEVEL_LIST_MARKER_RE = /^ {0,3}(?:(?:[-*+])(?:\s|$)|(?:\d{1,9}[.)]\s))/
/** Marker typed but missing required whitespace (`-item` / `+item`). A leading `*word` can be emphasis. */
function isIncompleteListMarkerPrefix(pending: string): boolean {
  return /^ {0,3}-(?=[^\s-\n])/.test(pending) || /^ {0,3}\+(?=[^\s\n])/.test(pending)
}

function matchPendingListMarker(pending: string): RegExpMatchArray | null {
  return pending.match(TOP_LEVEL_LIST_MARKER_RE)
}

function dedentLazyContinuation(text: string, itemFirstLine: string): string {
  const col = listItemContentColumn(itemFirstLine)
  return text
    .split('\n')
    .map((line) => {
      const indent = line.match(/^ */)?.[0].length ?? 0
      return line.slice(Math.min(indent, col))
    })
    .join('\n')
}

/** Strip up to three leading spaces per line (CommonMark paragraph normalization). */
export function stripParagraphIndent(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/^ {0,3}(?=\S)/, ''))
    .join('\n')
}

export function pendingListMarkerLength(pending: string): number | null {
  const match = matchPendingListMarker(pending)
  return match ? match[0].length : null
}

export function pendingListOrderedMarker(pending: string): string | null {
  const match = pending.match(/^ {0,3}(\d{1,9})[.)]\s/)
  return match?.[1] ?? null
}

/** Leading spaces before a list marker on the pending line (0 = document-level item). */
export function listPendingIndent(pending: string): number {
  return pending.match(/^ */)?.[0].length ?? 0
}

export function pendingAtxHeadingLevel(pending: string): number | null {
  const match = pending.match(ATX_HEADING_CAPTURE_RE)
  return match?.[1] ? match[1].length : null
}

function pendingAtxHeadingTitle(pending: string): string {
  const match = pending.match(ATX_HEADING_CAPTURE_RE)
  if (!match?.[1]) return ''
  return stripAtxClosingHashes((match[2] ?? '').trimEnd())
}

export function isPendingBlockquoteLine(pending: string): boolean {
  return BLOCKQUOTE_DETECT_RE.test(pending)
}

function pendingBlockquoteBody(pending: string): string {
  return stripBlockquoteMarker(pending)
}

export function isListContinuationPending(
  pending: string,
  openListItemFirstLine?: string,
): boolean {
  return (
    openListItemFirstLine !== undefined &&
    openListItemFirstLine !== '' &&
    isLazyListContinuation(openListItemFirstLine, pending)
  )
}

/**
 * True when {@link renderPendingLine} takes its final plain-paragraph branch:
 * no list / heading / blockquote / footnote / ambiguous handling touches the
 * text, so the output is exactly
 * `renderStreamingInlinePending(stripParagraphIndent(pending))`.
 * Must mirror the branch order in {@link renderPendingLine} — the streaming
 * pending fast path (streaming.ts) relies on this to prove a frame renders as
 * plain prose before appending characters to the DOM without a re-render.
 */
export function isPlainParagraphPendingLine(
  pending: string,
  openListItemFirstLine?: string,
): boolean {
  return (
    pending !== '' &&
    !isListContinuationPending(pending, openListItemFirstLine) &&
    matchPendingListMarker(pending) === null &&
    !isIncompleteListMarkerPrefix(pending) &&
    !isPendingFootnoteDefLine(pending) &&
    pendingAtxHeadingLevel(pending) === null &&
    !isPendingBlockquoteLine(pending) &&
    !isAmbiguousBlockLine(pending)
  )
}

/** Escape open code as an opaque preview, including any markdown markers. */
function formingInlineCodeHtml(held: string): string {
  const span = nextCodeSpan(held, 0)
  if (!span || span.type !== 'unclosed' || span.open !== 0) return ''
  const content = held.slice(span.open + span.runLen).replace(/\n/g, ' ')
  if (content === '') return ''
  return `<code class="stream-forming-inline-code">${escapeHtml(content)}</code>`
}

/** Keep undecided prose and labels inert until their real delimiters arrive. */
export function renderStreamingInlinePending(text: string): string {
  const scan = scanPendingInline(text)
  const prefix = text.slice(0, scan.hold)
  const preview = pendingInlineText(text, scan)
  return (
    (prefix ? renderProseInline(prefix) : '') +
    escapeHtml(decodeSafeMarkdownEntities(preview)) +
    formingInlineCodeHtml(text.slice(scan.previewEnd))
  )
}

export interface RenderPendingLineOptions {
  openListItemFirstLine?: string
}

/**
 * Render the safe visible portion of a streaming pending tail. Block constructs
 * (lists, tables, headings) stay out of the DOM until their line/block completes;
 * list lines still resolve inline emphasis so `**` does not flash literally.
 */
export function renderPendingLine(pending: string, options: RenderPendingLineOptions = {}): string {
  if (!pending) return ''

  const { openListItemFirstLine } = options

  if (isListContinuationPending(pending, openListItemFirstLine)) {
    return renderStreamingInlinePending(dedentLazyContinuation(pending, openListItemFirstLine ?? ''))
  }

  const listMatch = matchPendingListMarker(pending)
  if (listMatch) return renderStreamingInlinePending(pending.slice(listMatch[0].length))

  if (isIncompleteListMarkerPrefix(pending)) {
    return ''
  }

  // A footnote definition never renders in place — its content commits into
  // the trailing footnotes section — so hold the whole pending line/block
  // (`[^la`, `[^label]`, `[^label]: content…`) instead of flashing it (#72).
  if (isPendingFootnoteDefLine(pending)) {
    return ''
  }

  if (pendingAtxHeadingLevel(pending) !== null) {
    return renderStreamingInlinePending(pendingAtxHeadingTitle(pending))
  }

  if (isPendingBlockquoteLine(pending)) {
    const body = pendingBlockquoteBody(pending)
    // GitHub alerts (#72): a complete `[!NOTE]` marker classifies the pending
    // quote (the emitters add the alert classes and wrap this title in
    // `<p class="markdown-alert-title">`); a still-forming `[!NOT` holds so no
    // partial marker flashes literally.
    const alertType = alertTypeFromMarker(body)
    if (alertType) return escapeHtml(alertTitle(alertType))
    if (isFormingAlertMarker(body)) return ''
    if (!body.trim()) return ''
    return renderStreamingInlinePending(body)
  }

  if (isAmbiguousBlockLine(pending)) {
    const hold = pendingHoldIndex(pending)
    const visible = pending.slice(0, hold)
    const formingCode = formingInlineCodeHtml(pending.slice(hold))
    if (!visible && !formingCode) return ''
    return escapeHtml(decodeSafeMarkdownEntities(visible)) + formingCode
  }

  return renderStreamingInlinePending(stripParagraphIndent(pending))
}
