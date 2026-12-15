import { parseOpenFenceContent } from './block-patterns.ts'
import { FORMING_FENCE_PRE_CLASS, getFenceHandler } from './fence-handlers.ts'
import { firstDirectChild } from './dom-scan.ts'
import { fenceCodeClass, highlightFenceCode } from './highlight.ts'
import { renderFencedBlock } from './render-blocks.ts'
import { sanitizeRenderedMarkdown } from './sanitize.ts'
import { setSanitizedHtml } from './html-sink.ts'
import { morphElementChildrenFrom } from './streaming-dom-morph.ts'

function syncSanitizedChildren(el: Element, html: string): void {
  // Keep the configured sanitizer and Trusted Types sink, but parse off-DOM
  // and reconcile rather than replacing the visible children on every chunk.
  const template = el.cloneNode(false) as Element
  setSanitizedHtml(template, html)
  morphElementChildrenFrom(el, template, 0)
}

/** Build forming-fence HTML for the string streaming API. */
export function buildFormingFenceHtml(source: string): string {
  const parsed = parseOpenFenceContent(source)
  if (!parsed) return ''
  return sanitizeRenderedMarkdown(renderFencedBlock(parsed.lang, parsed.code, true))
}

/** Forward-pass DOM updates for a fenced code block still streaming. */
export function syncFormingFenceDom(container: HTMLElement, source: string): void {
  const parsed = parseOpenFenceContent(source)
  if (!parsed) {
    container.replaceChildren()
    return
  }

  const { lang, code } = parsed
  const handler = getFenceHandler(lang)
  if (handler) {
    if (handler.forming?.sync) {
      handler.forming.sync(container, code, lang)
      return
    }
    // Without a handler-specific sync, reconcile its sanitized markup.
    syncSanitizedChildren(container, renderFencedBlock(lang, code, true))
    return
  }

  // The forming <pre> is only ever created as a direct child (below), and its
  // <code> as the <pre>'s first child — direct scans, no selector engine (the
  // fence path runs per update while a code block streams).
  let pre = firstDirectChild(container, 'PRE', FORMING_FENCE_PRE_CLASS) as HTMLPreElement | null
  if (!pre) {
    container.replaceChildren()
    pre = document.createElement('pre')
    pre.className = FORMING_FENCE_PRE_CLASS
    const codeEl = document.createElement('code')
    pre.append(codeEl)
    container.append(pre)
  }
  const first = pre.firstElementChild
  const codeEl = first && first.tagName === 'CODE' ? first : null
  if (codeEl) {
    codeEl.className = fenceCodeClass(lang)
    syncSanitizedChildren(codeEl, highlightFenceCode(code, lang))
  }
}

export function clearFormingFenceDom(container: HTMLElement): void {
  container.replaceChildren()
}
