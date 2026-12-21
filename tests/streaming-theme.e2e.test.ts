// Exercise the shipped theme in Chromium. jsdom has no line layout or animations.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { findChromium, hasPlaywright, launchTTBrowser } from './tt-browser-harness.ts'

declare const SM: typeof import('../src/index.ts') & {
  dompurifyBackend: (typeof import('../src/sanitize-dompurify.ts'))['dompurifyBackend']
}

const chromiumPath = findChromium()
const skip = !hasPlaywright() ? 'playwright-core unavailable' : !chromiumPath ? 'Chromium unavailable' : false
if (skip && process.env['E2E_REQUIRE_BROWSER']) throw new Error(skip)

test('default theme keeps words and leading blocks in place without replaying a fade', { skip }, async () => {
  assert.ok(chromiumPath)
  const css = await build({ entryPoints: ['styles/default.css'], bundle: true, write: false })
  const theme = css.outputFiles[0]?.text
  assert.ok(theme)
  const browser = await launchTTBrowser(chromiumPath)
  try {
    const page = await browser.newBundlePage(null)
    const result = await page.evaluate((theme) => {
      const style = document.createElement('style')
      style.textContent = theme
      document.head.append(style)
      document.body.style.textWrapStyle = 'pretty'
      const host = document.createElement('div')
      host.className = 'streaming-markdown'
      // Contain margins and make the wrap point independent of system font widths.
      host.style.cssText = 'display: flow-root; font: 16px monospace; width: 20.5ch'
      document.body.append(host)
      const config = { sanitizerBackend: SM.dompurifyBackend }
      const top = (selector: string) => {
        const block = host.querySelector(selector)
        if (!block) throw new Error('Missing ' + selector)
        return block.getBoundingClientRect().top - host.getBoundingClientRect().top
      }
      const animated = new Set<string>()
      const checkAnimation = () => {
        for (const el of host.querySelectorAll('.stream-complete *')) {
          if (getComputedStyle(el).animationName !== 'none') animated.add(el.tagName)
        }
      }
      const blocks = [
        ['- First', 'li'],
        ['1. First', 'li'],
        ['> First', 'blockquote p'],
        ['| A | B |\n| - | - |\n| 1 | 2 |', 'tbody tr'],
      ] as const
      const positions = []
      for (const [source, selector] of blocks) {
        const renderer = new SM.StreamingMarkdownRenderer(host, config)
        renderer.update(source)
        const pending = top(selector)
        renderer.update(source + '\n\n')
        const committed = top(selector)
        checkAnimation()
        renderer.finish()
        const finished = top(selector)
        host.innerHTML = SM.renderMarkdown(source, config)
        positions.push({ source, tops: [pending, committed, finished, top(selector)] })
      }
      // "now" fits at the end of the first line. Inherited pretty wrapping
      // can pull it down to join the single letter on the next line.
      const wordTop = () => {
        const text = host.querySelector('p')?.firstChild
        if (!(text instanceof Text)) throw new Error('Missing paragraph')
        const range = document.createRange()
        range.setStart(text, text.data.indexOf('now'))
        range.setEnd(text, text.data.indexOf('now') + 3)
        return range.getBoundingClientRect().top - host.getBoundingClientRect().top
      }
      const stream = new SM.StreamingMarkdownRenderer(host, config)
      const line = 'Alpha beta gamma now'
      stream.update(line)
      const words = [wordTop()]
      stream.update(line + ' z')
      words.push(wordTop())
      stream.finish()
      words.push(wordTop())
      host.innerHTML = SM.renderMarkdown(line + ' z', config)
      words.push(wordTop())
      return { positions, words, animated: [...animated] }
    }, theme)
    for (const { source, tops } of result.positions) {
      assert.equal(new Set(tops).size, 1, `Block moved for ${source} (${tops.join(', ')})`)
    }
    assert.equal(new Set(result.words).size, 1, `Word moved (${result.words.join(', ')})`)
    assert.deepEqual(result.animated, [])
  } finally {
    await browser.close()
  }
})
