import { isEscapablePunctuation } from './backslash-escapes.ts'
import { nextCodeSpan, scanCodeSpans } from './inline-code-spans.ts'
import { scanInlineLinkDestination } from './link-references.ts'

export interface LinkSpan {
  start: number
  label: number
  close: number
  end: number
}

/**
 * Find code and links in source order. A bracket inside code is literal, and
 * a backtick inside a destination cannot start a code preview. Deciding the
 * boundary before committing any part of a URL also keeps it out of the
 * ordinary bare-autolink pass.
 */
export function scanPendingSyntax(text: string) {
  const spans: LinkSpan[] = []
  let forming = text.length
  if (!text.includes('[') && !text.includes('\\')) {
    const { mask, unresolvedAt } = scanCodeSpans(text)
    return { spans, forming, mask, limit: unresolvedAt ?? text.length }
  }

  const mask = new Array<boolean>(text.length).fill(false)
  const brackets: number[] = []
  const lastParen = text.lastIndexOf(')')
  let limit = text.length

  function record(open: number, close: number, end: number, incomplete: boolean): void {
    const start = text[open - 1] === '!' && !mask[open - 1] ? open - 1 : open
    spans.push({ start, label: open + 1, close, end })
    if (incomplete) forming = Math.min(forming, start)
    // Other inline holds (footnotes, extensions) can still own an open label.
    mask.fill(true, incomplete ? close : start, end)
  }

  for (let i = 0; i < limit; i++) {
    if (text[i] === '\\' && isEscapablePunctuation(text[i + 1] ?? '')) {
      mask[++i] = true
    } else if (text[i] === '`') {
      const span = nextCodeSpan(text, i)
      if (span?.type !== 'closed') {
        limit = i
        break
      }
      mask.fill(true, i, span.closeEnd)
      i = span.closeEnd - 1
    } else if (text[i] === '[') {
      brackets.push(i)
    } else if (text[i] === ']') {
      const open = brackets.pop()
      if (open === undefined) continue
      if (text[i + 1] === '(') {
        const dest = scanInlineLinkDestination(text, i + 1)
        // Even a malformed destination can autolink a partial URL as prose.
        // Wait for a closing parenthesis before falling back to literal text.
        if (dest === null && lastParen > i) continue
        if (!dest || dest === 'pending') {
          record(open, i, text.length, true)
          limit = i
          break
        }
        record(open, i, dest.end, false)
        i = dest.end - 1
      } else if (i === text.length - 1 && text[open + 1] !== '^' && !brackets.length) {
        // Wait one character before restoring literal or shortcut brackets.
        record(open, i, text.length, true)
      }
    }
  }
  const open = brackets[0]
  if (open !== undefined) record(open, limit, text.length, true)
  return { spans, forming, mask, limit }
}
