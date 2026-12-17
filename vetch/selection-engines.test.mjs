import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright-core'

// Run inside the browser. Never reselect after a failed transition. The
// correction-only control starts with an already resolved link so every
// engine must preserve the original label even without atomic moves.
function exercise(api, backend, decorator) {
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
  // The definition is committed before its title arrives. A malformed
  // second line must leave the first line's destination and label alive.
  for (const mode of ['title', 'workspace', 'visible', 'workspace-visible', 'tail', 'workspace-tail']) {
    const decorated = mode.startsWith('workspace')
    const options = decorated ? { linkDecorator: decorator } : {}
    // The core sanitizer drops title. Also test a host that explicitly allows it.
    if (mode.endsWith('visible')) options.sanitizeExtension = { allowedAttr: ['title'] }
    const host = document.body.appendChild(document.createElement('div'))
    const renderer = new api.StreamingMarkdownRenderer(host, options)
    const intro = '# Fixed\n\nSee [**field** and *guide*][g].\n\nAfter.\n\n[g]: https://example.org/a'
    const base = intro + '\n'
    renderer.update(base)
    const h1 = host.querySelector('h1')
    const [paragraph, suffix] = host.querySelectorAll('p')
    const heading = h1.firstChild
    const after = suffix.firstChild
    const link = paragraph.querySelector('a')
    const field = link.querySelector('strong')
    const guide = link.querySelector('em')
    const focus = field.firstChild
    const anchor = guide.firstChild
    const middle = field.nextSibling
    const selection = getSelection()
    selection.setBaseAndExtent(anchor, 4, focus, 1)
    const observer = new MutationObserver(() => {})
    observer.observe(host, { subtree: true, childList: true, characterData: true })
    const stable = [heading, focus, middle, anchor, after]
    const frames = []
    if (mode.endsWith('tail')) {
      for (const tail of [' \t"guide 😀 &amp; more"  \n', '\t(new) dirty\n', " 'unfinished"]) {
        for (let i = 1; i <= tail.length; i++) {
          frames.push(['update', base + tail.slice(0, i)], ['finish'])
        }
        frames.push(['update', base], ['finish'])
      }
    } else {
      frames.push(['finish', intro + ' "inline"'], ['finish', intro.replace('/a', '/b') + " 'edited'"],
        ['update', base + ' '.repeat(64) + '"wide"\n'], ['finish'],
        ['update', base + ' "dirty" junk\n'], ['finish'], ['finish', intro])
    }
    let withdrawn = false
    let source = base
    for (const [method, input] of frames) {
      if (input !== undefined) source = input
      renderer[method](input)
      const records = observer.takeRecords()
      const disturbed = nodes => records.some(r =>
        nodes.includes(r.target) || [...r.removedNodes].some(n => nodes.some(t => n.contains(t))))
      if (disturbed([h1, heading, suffix, after]) || h1 !== host.querySelector('h1') ||
          suffix !== host.querySelectorAll('p')[1] || heading !== h1.firstChild || after !== suffix.firstChild ||
          heading.data !== 'Fixed' || after.data !== 'After.') {
        throw new Error('Changed committed sibling at ' + JSON.stringify(source))
      }
      // Closing a provisional title can put the whole definition back in
      // the pending tail. Then the link itself must disappear until finish.
      if (!host.querySelector('p a')) withdrawn = true
      if (input === intro + ' "inline"' && mode.endsWith('visible') &&
          host.querySelector('p a').title !== 'inline') throw new Error('Missing title')
      const same = (withdrawn || (!disturbed(stable) && host.querySelector('p a') === link)) &&
        stable.every(n => n.isConnected) &&
        paragraph === host.querySelector('p') && field === paragraph.querySelector('strong') &&
        guide === paragraph.querySelector('em') && field.firstChild === focus && guide.firstChild === anchor &&
        field.nextSibling === middle && guide.previousSibling === middle &&
        middle.data === ' and ' &&
        anchor.data === 'guide' && focus.data === 'field'
      const selected = selection.anchorNode === anchor && selection.focusNode === focus &&
        selection.anchorOffset === 4 && selection.focusOffset === 1 &&
        selection.direction === 'backward' && selection.toString() === 'ield and guid'
      if (method === 'finish' &&
          host.querySelector('.stream-complete').innerHTML !== api.renderMarkdown(source, options)) {
        throw new Error('Title output mismatch at ' + JSON.stringify(source))
      }
      results.push({ mode, method, source, same, selected, withdrawn,
        html: host.innerHTML, visible: host.innerText })
    }
    observer.disconnect()
    selection.removeAllRanges()
    host.remove()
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
      "import { appLinkDecorator } from '@copse/streaming-markdown/host/workspace'",
      'const exercise = ' + exercise.toString(),
      'window.run = () => [control, ts, port].map(api => exercise(api, dompurifyBackend, appLinkDecorator))',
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
      const titles = rows => rows.filter(r => r.mode === 'title' || r.mode === 'workspace' || r.mode.endsWith('visible'))
      assert.equal(titles(port).length, 28)
      assert.equal(port.filter(r => r.mode.endsWith('tail')).length, 216)
      assert.equal(port.length, 392)
      t.diagnostic(JSON.stringify({ titleFrames: titles(port).length, titleLosses: lost(titles(port)).length,
        controlTitleLosses: lost(titles(control)).length }))
      assert.deepEqual(lost(titles(port)).slice(0, 1), [])
      assert.deepEqual(lost(port.filter(r => r.withdrawn === false)).slice(0, 1), [])
      const tailLosses = failures.filter(r => r.mode.endsWith('tail'))
      t.diagnostic(JSON.stringify({ tailLosses: tailLosses.length, firstTailLoss: tailLosses[0]?.source }))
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
