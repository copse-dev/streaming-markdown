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
  // moveBefore also emits a childList removal. Count the actual native
  // operation on each original subtree separately from removal records.
  function track(host, nodes) {
    const observer = new MutationObserver(() => {})
    observer.observe(host, { subtree: true, childList: true, characterData: true })
    const moves = new Set()
    const insert = Node.prototype.insertBefore
    let reinserted = 0
    Node.prototype.insertBefore = function (node, before) {
      if (node.isConnected && node.parentNode !== this && nodes.some(t => node.contains(t))) reinserted++
      return insert.call(this, node, before)
    }
    const atomic = Element.prototype.moveBefore
    if (atomic) Element.prototype.moveBefore = function (node, before) {
      atomic.call(this, node, before)
      moves.add(node)
    }
    return {
      read() {
        const records = observer.takeRecords()
        const removals = records.flatMap(r => [...r.removedNodes])
          .filter(n => nodes.some(t => n.contains(t)))
        const trace = {
          reinserted,
          atomic: removals.filter(n => moves.has(n)).length,
          detached: removals.filter(n => !moves.has(n)).length,
          rewritten: records.some(r => r.type === 'characterData' && nodes.includes(r.target)),
        }
        moves.clear()
        reinserted = 0
        return { records, trace }
      },
      stop() {
        observer.disconnect()
        Node.prototype.insertBefore = insert
        if (atomic) Element.prototype.moveBefore = atomic
      },
    }
  }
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
      const tracker = track(host, [focus, middle, anchor])
      if (selection.toString() !== 'ield and guid') throw new Error('Invalid initial selection')
      for (const [method, input] of frames) {
        if (input !== undefined) source = input
        renderer[method](input)
        const { trace } = tracker.read()
        const same = p === host.querySelector('p') && field === p.querySelector('strong') &&
          guide === p.querySelector('em') && middle === field.nextSibling &&
          middle === guide.previousSibling && field.firstChild === focus && guide.firstChild === anchor &&
          anchor.isConnected && focus.isConnected && middle.isConnected &&
          anchor.data === 'guide' && focus.data === 'field' && middle.data === ' and '
        const selected = selection.anchorNode === anchor && selection.focusNode === focus &&
          selection.anchorOffset === 4 && selection.focusOffset === 1 &&
          selection.direction === 'backward' && selection.toString() === 'ield and guid'
        const html = host.querySelector('.stream-complete').innerHTML
        if (method === 'finish' && html !== api.renderMarkdown(source)) {
          throw new Error('Static output mismatch at ' + JSON.stringify(source))
        }
        results.push({ mode, method, source, same, selected, trace, html: host.innerHTML, visible: host.innerText })
      }
      tracker.stop()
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
    const tracker = track(host, [focus, middle, anchor])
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
      const { records, trace } = tracker.read()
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
      results.push({ mode, method, source, same, selected, withdrawn, trace,
        html: host.innerHTML, visible: host.innerText })
    }
    tracker.stop()
    selection.removeAllRanges()
    host.remove()
  }
  return results
}

// Keep the committed text selected while each UTF-16 prefix of the
// definition alternates between a live update and EOF, including CRLF.
function bracketCases(api, backend, enforce) {
  api.setDefaultConfig({ linkReferences: true, sanitizerBackend: backend })
  const results = []
  for (const [key, definition = key] of [
    ['key'], ['a'.repeat(63) + '\\]😀'], ['x'.repeat(62) + '😀\\[z'],
    ['Straẞe 😀', ' \tSTRASSE\u00a0 \t😀  '],
    ['a\\] \tİ', 'A\\]\u2003i\u0307'],
    ['ΟΣ\u202fﬃ', '\ufeffος\t FFI'],
    ['x'.repeat(63) + '\\[y  😀', 'X'.repeat(63) + '\\[Y\u3000😀'],
  ]) {
    const base = '# Stable\n\nBefore [**outer *inner* end** and `gu]ide`][' + key + '] after.\n\nPinned.\n\n'
    const tail = '[' + definition + ']: /guide\r\n  "chapter 😀"\r\n'
    const host = document.body.appendChild(document.createElement('div'))
    const renderer = new api.StreamingMarkdownRenderer(host)
    renderer.update(base)
    const heading = host.querySelector('h1').firstChild
    const [p, suffix] = host.querySelectorAll('p')
    const focus = p.querySelector('strong em').firstChild
    const anchor = p.querySelector('code').firstChild
    const pinned = suffix.firstChild
    const selection = getSelection()
    selection.setBaseAndExtent(anchor, 4, focus, 1)
    const observer = new MutationObserver(() => {})
    observer.observe(host, { subtree: true, characterData: true, childList: true })
    let source = base
    function step(method, input) {
      if (input !== undefined) source = input
      renderer[method](input)
      const writes = observer.takeRecords().some(r =>
        [focus, anchor, heading, pinned].includes(r.target) ||
        [...r.removedNodes].some(n => n.contains(heading) || n.contains(pinned)))
      const same = host.querySelector('strong em')?.firstChild === focus &&
        host.querySelector('code')?.firstChild === anchor && host.querySelector('h1')?.firstChild === heading &&
        host.querySelectorAll('p')[1]?.firstChild === pinned && host.querySelector('p') === p &&
        selection.anchorNode === anchor && selection.focusNode === focus &&
        selection.anchorOffset === 4 && selection.focusOffset === 1 &&
        selection.direction === 'backward' && selection.toString() === 'nner end and gu]i'
      if (enforce && (!same || writes)) throw new Error('Changed nested label at ' + JSON.stringify(source))
      if (method === 'finish' && host.querySelector('.stream-complete').innerHTML !== api.renderMarkdown(source)) {
        throw new Error('Wrong nested output at ' + JSON.stringify(source))
      }
      results.push([host.innerHTML, host.innerText])
    }
    for (let i = 1; i <= tail.length; i++) {
      step('update', base + tail.slice(0, i))
      step('finish')
    }
    step('finish', base + tail.replace('/guide', '/two'))
    if (host.querySelector('p a')?.getAttribute('href') !== '/two') throw new Error('Unresolved ' + key)
    if (key !== definition) {
      step('finish', base + tail + '[' + key + ']: /shadow\n')
      if (host.querySelector('p a')?.getAttribute('href') !== '/guide') throw new Error('Shadowed first key')
      step('finish', base + '[missing]: /other\n')
      if (host.querySelector('p a')) throw new Error('Stale key after correction')
    }
    step('update', base)
    step('finish')
    if (host.querySelector('p a')) throw new Error('Stale link after rewind')
    step('finish', base + tail)
    step('finish')
    observer.disconnect()
    selection.removeAllRanges()
    host.remove()
  }
  return results
}

// A late definition can absorb previously tentative blank lines. Select
// inside the citing paragraph once, before any of the definitions arrive.
function footnoteCases(api, backend, control) {
  const out = []
  for (const [footnotes, key, folded] of [[true, 'a', 'A'], [false, 'a', 'A'], [true, 'Straẞe', 'STRASSE']]) {
    api.setDefaultConfig({ linkReferences: true, footnotes, mathSyntax: true, sanitizerBackend: backend })
    const intro = '# Fixed\n\nSee **field** and *guide* here[^' + key + '] and again[^' + folded + '].\n\nPinned.\n\n'
    const host = document.body.appendChild(document.createElement('div'))
    const renderer = new api.StreamingMarkdownRenderer(host)
    renderer.update(intro)
    const [para, after] = host.querySelectorAll('p')
    const fixed = host.querySelector('h1').firstChild
    const pinned = after.firstChild
    const focus = para.querySelector('strong').firstChild
    const anchor = para.querySelector('em').firstChild
    const selection = getSelection()
    selection.setBaseAndExtent(anchor, 4, focus, 1)
    const nodes = [fixed, pinned, focus, anchor]
    const observer = new MutationObserver(() => {})
    observer.observe(host, { childList: true, characterData: true, subtree: true })
    let source = intro
    const frame = (method, tail) => {
      if (tail !== undefined) source = intro + tail
      renderer[method](tail === undefined ? undefined : source)
      const changed = observer.takeRecords().some(r => nodes.includes(r.target) ||
        [...r.removedNodes].some(child => nodes.some(n => child.contains(n))))
      if (changed || !nodes.every(n => n.isConnected) || host.querySelector('p') !== para ||
          host.querySelectorAll('p')[1] !== after || selection.anchorNode !== anchor ||
          selection.focusNode !== focus || selection.anchorOffset !== 4 || selection.focusOffset !== 1 ||
          selection.direction !== 'backward' || selection.toString() !== 'ield and guid') {
        throw new Error('Changed citation selection or stable text ' + JSON.stringify([footnotes, method, source]))
      }
      const complete = host.querySelector('.stream-complete').innerHTML
      const expected = method === 'finish' ? api.renderMarkdown(source) : null
      const stale = expected !== null && complete !== expected
      // The old scanner can retain a sealed note after its confirming
      // line changes. Compare this one control against its fresh output.
      if (stale && !(control && footnotes && tail === first + '\n\tcorrected\n' &&
          complete.includes('<pre><code>corrected') && expected.includes('<p>corrected'))) {
        throw new Error('Wrong footnote output at ' + JSON.stringify([source, footnotes, control]))
      }
      out.push({ html: host.innerHTML, visible: host.innerText, expected, stale })
    }
    const first = '[^' + folded + ']: first 😀\r\n'
    for (const tail of [first + 'lazy\n\n \t\n   \tsecond\n\nStop.\n',
      first + '\n   outside\n[^' + key + ']: duplicate\n', first + '\n    # inner\n# interrupt\n']) {
      for (let i = 1; i <= tail.length; i++) {
        frame('update', tail.slice(0, i))
        frame('finish')
      }
      frame('finish', first + '\n\tcorrected\n')
      if (!control && footnotes !== Boolean(host.querySelector('section.footnotes')?.textContent.includes('corrected'))) {
        throw new Error('Wrong continuation ownership')
      }
      frame('update', '')
      frame('finish')
      if (host.querySelector('section.footnotes')) throw new Error('Stale section after rewind')
    }
    observer.disconnect()
    selection.removeAllRanges()
    host.remove()
  }
  return out
}

// Keep an earlier citation selected as the active tail acquires a code
// mask, closes, rewinds, or provides a definition for that citation.
function pendingFootnoteCases(api, backend) {
  const results = []
  for (const footnotes of [true, false]) {
    const calls = []
    const pass = {
      name: 'pending-note-control', apply: value => value,
      holdStart(text, mask) {
        calls.push([text, mask.slice()])
        const at = text.indexOf('@')
        return at < 0 ? text.length : at
      },
    }
    const options = { footnotes, linkReferences: true, sanitizerBackend: backend, inlinePasses: [pass] }
    const base = '# Fixed\n\nSee **field** and *guide* here[^a].\n\nPinned.\n\nTyping '
    const host = document.body.appendChild(document.createElement('div'))
    const renderer = new api.StreamingMarkdownRenderer(host, options)
    renderer.update(base)
    const [p, suffix] = host.querySelectorAll('p')
    const anchor = p.querySelector('em').firstChild
    const focus = p.querySelector('strong').firstChild
    const stable = [anchor, focus, p.firstChild, p.querySelector('strong').nextSibling, suffix.firstChild, host.querySelector('h1').firstChild]
    const sel = getSelection()
    sel.setBaseAndExtent(anchor, 4, focus, 1)
    const observer = new MutationObserver(() => {})
    observer.observe(host, { subtree: true, characterData: true, childList: true })
    const frame = (method, tail) => {
      const source = base + tail
      calls.length = 0
      renderer[method](method === 'update' ? source : undefined)
      const changed = observer.takeRecords().some(r => stable.includes(r.target) ||
        [...r.removedNodes].some(n => stable.some(text => n.contains(text))))
      if (changed || !stable.every(n => n.isConnected) || host.querySelector('p') !== p ||
          anchor !== p.querySelector('em').firstChild || focus !== p.querySelector('strong').firstChild ||
          sel.anchorNode !== anchor || sel.focusNode !== focus || sel.anchorOffset !== 4 ||
          sel.focusOffset !== 1 || sel.direction !== 'backward' || sel.toString() !== 'ield and guid') {
        throw new Error('Changed selection or committed text ' + JSON.stringify([footnotes, method, tail]))
      }
      results.push([host.innerHTML, host.innerText, calls.slice()])
      if (method === 'finish' && host.querySelector('.stream-complete').innerHTML !== api.renderMarkdown(source, options)) {
        throw new Error('Incorrect pending footnote finish ' + JSON.stringify([footnotes, tail]))
      }
    }
    for (const tail of ['[^a]\n\n[^a]: late 😀', '\\[^a', '\\\\[^a', '[^a\\]', '[^a[^b',
      '\x60[^a\x60[^b', '[^😀\u2028b', '[^\u200b]', 'a@[^b', '[^a\r\n', '[^a\uFEFFb']) {
      // First stream without settling. Then exercise EOF at every cut.
      for (let end = 0; end <= tail.length; end++) frame('update', tail.slice(0, end))
      frame('finish', tail)
      for (let end = 0; end <= tail.length; end++) {
        frame('update', tail.slice(0, end))
        frame('finish', tail.slice(0, end))
      }
    }
    for (const tail of ['[^a', '[^b', '\x60[^b', '\x60[^b\x60', '\x60[^b', '\\[^b', '[^', '', '[^a]']) {
      frame('update', tail)
    }
    frame('finish', '[^a]')
    // Same visible prefix with a newly masked inner opener, a closing
    // delimiter, a corrected run of slashes and a definition at EOF.
    const long = '[^' + 'a'.repeat(4096)
    for (const tail of [long, long + 'b', long + ']', long + '\u00a0', long.slice(0, -1),
      long + '\x60[^inner', long + '\x60[^inner\x60', long + '\x60[^inner', long + '\\[^inner',
      long + '\\\\[^inner', long + '\\\\[^inner]', '[^a]', '[^a]\n\n[^a]: final']) {
      frame('update', tail)
    }
    frame('finish', '[^a]\n\n[^a]: final')
    observer.disconnect()
    sel.removeAllRanges()
    host.remove()
  }
  return results
}

// The same confirming-token guard applies to lists and indented code.
// An ordered list can reopen even if the first line of a table is unchanged.
function containerCases(api, backend, control) {
  api.setDefaultConfig({ linkReferences: true, sanitizerBackend: backend })
  const results = []
  for (const head of ['1. one', '- one', '    one', '> one']) {
    for (const method of ['update', 'finish']) {
      const prefix = 'See **field** and *guide* here.\n\n' + head + '\n\n'
      const host = document.body.appendChild(document.createElement('div'))
      const renderer = new api.StreamingMarkdownRenderer(host)
      renderer.update(prefix + '# outside\n')
      const sel = getSelection()
      const anchor = host.querySelector('em').firstChild
      const focus = host.querySelector('strong').firstChild
      sel.setBaseAndExtent(anchor, 4, focus, 1)
      const observer = new MutationObserver(() => {})
      observer.observe(host, { childList: true, characterData: true, subtree: true })
      for (const tail of ['    more\n', '# outside\n', '\tmore\n', '', 'a|b\n- | -\n', 'a|b\n']) {
        const source = prefix + tail
        renderer[method](source)
        const live = host.innerHTML
        if (method === 'update') renderer.finish()
        const expected = api.renderMarkdown(source)
        const stale = host.querySelector('.stream-complete').innerHTML !== expected
        const changed = observer.takeRecords().some(r => [anchor, focus].includes(r.target) ||
          [...r.removedNodes].some(node => node.contains(anchor) || node.contains(focus)))
        if ((!control && stale) || changed || !anchor.isConnected || !focus.isConnected ||
            sel.anchorNode !== anchor || sel.focusNode !== focus || sel.direction !== 'backward' ||
            sel.anchorOffset !== 4 || sel.focusOffset !== 1 || sel.toString() !== 'ield and guid') {
          throw new Error('Container correction failed ' + JSON.stringify({ source, method, control, stale }))
        }
        results.push({ live, html: host.innerHTML, expected, stale })
      }
      observer.disconnect()
      sel.removeAllRanges()
      host.remove()
    }
  }
  return results
}

// Independent controls use the same public entry and real native Selection.
// Count writes so a redundant restoration of an unrelated range also fails.
function controls(api, backend) {
  api.setDefaultConfig({ linkReferences: true, sanitizerBackend: backend })
  const intro = 'See [**field** and *guide*][g].\n\nAfter.\n\n'
  const full = intro + '[g]: /one'
  const results = []
  for (const mode of ['outside', 'empty', 'changed', 'forward', 'cross', 'caret', 'plain']) {
    const host = document.body.appendChild(document.createElement('div'))
    const renderer = new api.StreamingMarkdownRenderer(host)
    const plain = mode === 'plain'
    const start = plain ? intro.replace('**field** and *guide*', 'guide') : intro
    renderer.update(start)
    const [p, suffix] = host.querySelectorAll('p')
    const other = suffix.firstChild
    const first = plain ? p.firstChild : p.querySelector('strong').firstChild
    const last = plain ? first : p.querySelector('em').firstChild
    const selection = getSelection()
    const [anchor, a, focus, f] = {
      outside: [other, 4, other, 1],
      empty: [],
      changed: [last, 4, first, 1],
      forward: [first, 1, last, 4],
      cross: [other, 4, first, 1],
      caret: [first, 2, first, 2],
      plain: [first, 9, first, 6],
    }[mode]
    if (anchor) selection.setBaseAndExtent(anchor, a, focus, f)
    const direction = selection.direction
    const native = Selection.prototype.setBaseAndExtent
    let writes = 0
    Selection.prototype.setBaseAndExtent = function (...args) {
      writes++
      return native.apply(this, args)
    }
    try {
      const resolved = mode === 'changed' ? full.replace('field', 'new') : start + '[g]: /one'
      for (const source of [resolved, start]) {
        renderer.finish(source)
        if (host.querySelector('.stream-complete').innerHTML !== api.renderMarkdown(source)) {
          throw new Error('Wrong control HTML for ' + mode)
        }
        if (mode === 'changed') break
        if (!anchor) {
          if (selection.rangeCount) throw new Error('Created a selection')
        } else {
          const delta = plain && source === resolved ? 5 : 0
          if (selection.anchorNode !== anchor || selection.focusNode !== focus ||
              selection.anchorOffset !== a - delta || selection.focusOffset !== f - delta ||
              selection.direction !== direction || !anchor.isConnected || !focus.isConnected) {
            throw new Error('Lost control endpoints for ' + mode)
          }
        }
      }
      if (['outside', 'empty', 'changed'].includes(mode) && writes) {
        throw new Error('Unexpected selection write for ' + mode)
      }
      results.push({ mode, writes })
    } finally {
      Selection.prototype.setBaseAndExtent = native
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
      "import { appLinkDecorator } from '@copse/streaming-markdown/host/workspace'",
      'const exercise = ' + exercise.toString(),
      'const bracketCases = ' + bracketCases.toString(),
      'window.brackets = () => [control, ts, port].map((api, i) => bracketCases(api, dompurifyBackend, i !== 0))',
      'const footnoteCases = ' + footnoteCases.toString(),
      'window.notes = () => [control, ts, port].map((api, i) => footnoteCases(api, dompurifyBackend, i === 0))',
      'const pendingFootnoteCases = ' + pendingFootnoteCases.toString(),
      'window.holds = () => [control, ts, port].map(api => pendingFootnoteCases(api, dompurifyBackend))',
      'const containerCases = ' + containerCases.toString(),
      'window.containers = () => [control, ts, port].map((api, i) => containerCases(api, dompurifyBackend, i === 0))',
      'const controls = ' + controls.toString(),
      'window.check = () => [ts, port].map(api => controls(api, dompurifyBackend))',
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
      assert.deepEqual(failures.slice(0, 1), [])
      const count = (rows, key) => rows.reduce((sum, r) => sum + r.trace[key], 0)
      const nativeMoves = count(port, 'atomic')
      const detaches = count(port, 'detached')
      t.diagnostic(JSON.stringify({ nativeMoves, detaches, rewritten: count(port, 'rewritten'),
        detachFrames: port.filter(r => r.trace.detached).length, controlDetaches: count(control, 'detached') }))
      assert.equal(count(port, 'rewritten'), 0)
      assert.equal(atomic ? detaches : nativeMoves, 0)
      // Each change of parent moves the same three original siblings.
      assert.equal(nativeMoves + detaches, 44 * 3)
      for (const { trace } of port) assert.equal(trace.detached, trace.reinserted)
      const [original, current, nested] = await page.evaluate(() => window.brackets())
      assert.deepEqual(nested, original)
      assert.deepEqual(nested, current)
      t.diagnostic(nested.length + ' nested label frames')
      const [notes, tsNotes, emittedNotes] = await page.evaluate(() => window.notes())
      assert.deepEqual(emittedNotes, tsNotes)
      assert.equal(notes.length, emittedNotes.length)
      notes.forEach((frame, i) => {
        if (frame.stale) assert.equal(emittedNotes[i].expected, frame.expected)
        else assert.deepEqual(emittedNotes[i], frame)
      })
      t.diagnostic(notes.length + ' footnote frames, stale controls ' + notes.filter(f => f.stale).length)
      const [holds, tsHolds, portHolds] = await page.evaluate(() => window.holds())
      assert.deepEqual(portHolds, tsHolds)
      assert.deepEqual(portHolds, holds)
      assert.ok(portHolds.some(frame => frame[2].length))
      t.diagnostic(portHolds.length + ' pending footnote frames')
      const [prior, currentBlocks, emittedBlocks] = await page.evaluate(() => window.containers())
      assert.deepEqual(emittedBlocks, currentBlocks)
      assert.deepEqual(emittedBlocks.map(f => f.expected), prior.map(f => f.expected))
      t.diagnostic(prior.length + ' container frames, stale controls ' + prior.filter(f => f.stale).length)
      const [tsChecks, portChecks] = await page.evaluate(() => window.check())
      assert.deepEqual(portChecks, tsChecks)
      t.diagnostic(JSON.stringify(portChecks))
      if (atomic) {
        // Exercise the fallback in the other engines too, without shimming
        // the DOM operation. The page is discarded immediately afterwards.
        const fallback = await page.evaluate(() => {
          Element.prototype.moveBefore = undefined
          return window.run()[2]
        })
        assert.deepEqual(fallback.map(output), port.map(output))
        assert.deepEqual(lost(fallback).slice(0, 1), [])
        assert.equal(count(fallback, 'detached'), 44 * 3)
        assert.equal(count(fallback, 'rewritten'), 0)
        for (const { trace } of fallback) assert.equal(trace.detached, trace.reinserted)
      }
    } finally {
      await browser.close()
    }
  })
}
