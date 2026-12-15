import type { BlockToken } from './block-tokenizer.ts'

/** Kinds whose token can absorb later lines across a blank run. */
export function canExtendAcrossBlank(kind: BlockToken['kind'] | null): boolean {
  // A footnote definition (#72) continues across a blank via a 4-column-
  // indented line (multi-paragraph content), like a list item.
  return (
    kind === 'list_item' ||
    kind === 'indented_code' ||
    kind === 'blockquote' ||
    kind === 'footnote_def'
  )
}

/**
 * Whether `source[start, end)` (a complete token) ends on a blank line — i.e. the
 * text just before its final newline is empty or all whitespace. Ordered/loose
 * list items (and footnote defs) swallow their trailing blank line into their own
 * token instead of leaving a separate `blank` token (the LLM-shaped numbered-list
 * divergence), so their end still sits on a blank-line boundary that no link-
 * reference definition or lazy continuation can span.
 */
export function endsWithBlankLine(source: string, start: number, end: number): boolean {
  if (end <= start || source[end - 1] !== '\n') return false
  for (let k = end - 2; k >= start && source[k] !== '\n'; k--) {
    const c = source[k]
    if (c !== ' ' && c !== '\t' && c !== '\r') return false
  }
  return true
}
