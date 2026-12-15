import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright-core'

// Run inside the browser. Never reselect after a failed transition. The
// correction-only control starts with an already resolved link so every
// engine must preserve the original label even without atomic moves.
function exercise(api, backend) {
  api.setDefaultConfig({ linkReferences: true, sanitizerBackend: backend })
  const results = []
  for (const [before, after] of [['See ', ' now.'], ['', ''], ['See ', ''], ['', ' now.']]) {
    const intro = before + '[**field** and *guide*][g]' + after + '\n\nAfter.\n\n'
    const first = intro + '[g]: /one'
    const second = intro + '[g]: /two'
    for (const mode of ['correction', 'EOF', 'newline']) {
      const host = document.body.appendChild(document.createElement('div'))
      const renderer = new api.StreamingMarkdownRenderer(host)
      const selection = getSelection()
      const frames = []
      let source = mode === 'correction' ? first : intro
      if (mode === 'correction') {
        renderer.finish(source)
        frames.push(['finish', second], ['finish'], ['update', second + '\n\n'], ['finish'])
      } else {
        renderer.update(source)
        for (let i = intro.length + 1; i <= first.length; i++) {
          frames.push(['update', first.slice(0, i)])
        }
        if (mode === 'newline') frames.push(['update', first + '\n'])
        frames.push(['finish'], ['finish', second], ['update', intro], ['finish'],
          ['update', first + '\n'], ['finish'], ['finish'])
      }
      const p = host.querySelector('p')
      const field = p.querySelector('strong')
      const guide = p.querySelector('em')
      const focus = field.firstChild
      const anchor = guide.firstChild
      const middle = field.nextSibling
      selection.setBaseAndExtent(anchor, 4, focus, 1)
      if (selection.toString() !== 'ield and guid') throw new Error('Invalid initial selection')
      for (const [method, input] of frames) {
        if (input !== undefined) source = input
        renderer[method](input)
        const same = p === host.querySelector('p') && field === p.querySelector('strong') &&
          guide === p.querySelector('em') && middle === field.nextSibling &&
          middle === guide.previousSibling && field.firstChild === focus && guide.firstChild === anchor &&
          anchor.isConnected && focus.isConnected && middle.isConnected &&
          anchor.data === 'guide' && focus.data === 'field' && middle.data === ' and '
        const selected = selection.anchorNode === anchor && selection.focusNode === focus &&
          selection.anchorOffset === 4 && selection.focusOffset === 1 &&
          selection.toString() === 'ield and guid'
        const html = host.querySelector('.stream-complete').innerHTML
        if (method === 'finish' && html !== api.renderMarkdown(source)) {
          throw new Error('Static output mismatch at ' + JSON.stringify(source))
        }
        results.push({ mode, method, source, same, selected, html: host.innerHTML, visible: host.innerText })
      }
      selection.removeAllRanges()
      host.remove()
    }
  }
  return results
}

const reference = resolve(process.env.VETCH_REFERENCE_DIST || 'dist', 'index.js')
const bundle = await build({
  stdin: {
    contents: [
      'import * as control from ' + JSON.stringify(reference),
      "import * as ts from '@copse/streaming-markdown'",
      "import * as port from './vetch/target/package/dist/index.js'",
      "import { dompurifyBackend } from '@copse/streaming-markdown/sanitizers/dompurify'",
      'const exercise = ' + exercise.toString(),
      'window.run = () => [control, ts, port].map(api => exercise(api, dompurifyBackend))',
    ].join('\n'),
    resolveDir: process.cwd(),
  },
  bundle: true, minify: true, write: false, platform: 'browser',
})

for (const engine of [firefox, webkit, chromium]) {
  test(engine.name() + ' formatted reference output and backward selection', async t => {
    const browser = await engine.launch()
    try {
      const page = await browser.newPage()
      await page.addScriptTag({ content: bundle.outputFiles[0].text })
      const atomic = await page.evaluate(() => typeof Element.prototype.moveBefore === 'function')
      const [control, ts, port] = await page.evaluate(() => window.run())
      assert.deepEqual(port, ts)
      const output = ({ mode, method, source, html, visible }) => [mode, method, source, html, visible]
      assert.deepEqual(port.map(output), control.map(output))
      const lost = rows => rows.filter(r => !r.same || !r.selected)
      const corrections = port.filter(r => r.mode === 'correction')
      assert.equal(corrections.length, 16)
      assert.deepEqual(lost(corrections), [])
      const failures = lost(port)
      t.diagnostic(JSON.stringify({
        version: browser.version(), atomic, frames: port.length, finishes: port.filter(r => r.method === 'finish').length,
        controlLosses: lost(control).length, losses: failures.length,
        firstLoss: failures.length && [failures[0].method, failures[0].source],
      }))
      assert.equal(port.length, 148)
      await t.test('late resolution and rewind keep both original endpoints', sub => {
        // All frames have already run. Report a missing browser capability
        // separately from passing href edits and static output parity.
        if (!atomic && failures.length) {
          sub.todo('No Element.moveBefore. ' + failures.length + ' frames lost identity or selection.')
        }
        assert.equal(failures.length, 0)
      })
    } finally {
      await browser.close()
    }
  })
}
