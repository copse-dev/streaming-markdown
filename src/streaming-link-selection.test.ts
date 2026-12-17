import '../tests/setup-dom-jsdom.ts'
import { it } from 'node:test'
import assert from 'node:assert/strict'
import { StreamingMarkdownRenderer } from './streaming.ts'

// Use jsdom's own insertBefore path without a moveBefore shim. The engine
// tests separately trace native atomic moves and transient removals.
it('retains a plain reference label on resolve, href correction, rewind and finish', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const renderer = new StreamingMarkdownRenderer(host)
  const selection = document.getSelection()!
  try {
    const text = 'See [guide][g] now.\n\nAfter.\n\n'
    const full = text + '[g]: /one'
    renderer.update(text)
    const para = host.querySelector('p')!
    const label = para.firstChild!
    selection.setBaseAndExtent(label, 9, label, 6)
    const check = (start: number, href: string | null) => {
      assert.equal(host.querySelector('p'), para)
      assert.equal(label, href ? para.querySelector('a')!.firstChild : para.firstChild)
      assert.equal(para.querySelector('a')?.getAttribute('href') ?? null, href)
      assert.equal(selection.anchorNode, label)
      assert.equal(selection.focusNode, label)
      assert.equal(selection.anchorOffset, start + 3)
      assert.equal(selection.focusOffset, start)
      assert.equal(selection.toString(), 'uid')
    }
    renderer.update(full)
    check(6, null)
    renderer.finish()
    check(1, '/one')
    renderer.finish(full.replace('/one', '/two'))
    check(1, '/two')
    renderer.update(text)
    check(6, null)
    renderer.update(full + '\n\n')
    check(1, '/one')
    selection.removeAllRanges()
    renderer.finish(text)
    assert.equal(para.firstChild, label)
    renderer.finish(full)
    assert.equal(para.querySelector('a')!.firstChild, label)
    assert.equal(selection.rangeCount, 0)
  } finally {
    selection.removeAllRanges()
    host.remove()
  }
})

it('retains the formatted label and both backward endpoints across a late definition', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const selection = document.getSelection()!
  try {
    const renderer = new StreamingMarkdownRenderer(host)
    const intro = '[**field** and *guide*][g]\n\nAfter.\n\n'
    const full = intro + '[g]: /one'
    renderer.update(intro)
    const para = host.querySelector('p')!
    const anchor = para.querySelector('em')!.firstChild!
    const focus = para.querySelector('strong')!.firstChild!
    const middle = focus.parentNode!.nextSibling
    selection.setBaseAndExtent(anchor, 4, focus, 1)
    for (const value of [full, full.replace('/one', '/two'), intro, full]) {
      renderer.finish(value)
      assert.equal(para.querySelector('em')!.firstChild, anchor)
      assert.equal(para.querySelector('strong')!.firstChild, focus)
      assert.equal(focus.parentNode!.nextSibling, middle)
      assert.equal(selection.anchorNode, anchor)
      assert.equal(selection.focusNode, focus)
      assert.equal(selection.anchorOffset, 4)
      assert.equal(selection.focusOffset, 1)
      assert.equal(selection.toString(), 'ield and guid')
    }
    // A changed label is not interchangeable with the old subtree.
    renderer.finish(intro.replace('field', 'new'))
    assert.equal(para.innerHTML, '[<strong>new</strong> and <em>guide</em>][g]')
  } finally {
    selection.removeAllRanges()
    host.remove()
  }
})

it('keeps both original endpoints on href edits without requiring atomic moves', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const renderer = new StreamingMarkdownRenderer(host)
  const selection = document.getSelection()!
  try {
    const full = 'See [**field** and *guide*][g] now.\n\n[g]: /one'
    renderer.finish(full)
    const anchor = host.querySelector('em')!.firstChild!
    const focus = host.querySelector('strong')!.firstChild!
    selection.setBaseAndExtent(anchor, 4, focus, 1)
    renderer.finish(full.replace('/one', '/two'))
    assert.equal(host.querySelector('a')!.getAttribute('href'), '/two')
    assert.equal(selection.anchorNode, anchor)
    assert.equal(selection.focusNode, focus)
    assert.equal(selection.toString(), 'ield and guid')
  } finally {
    selection.removeAllRanges()
    host.remove()
  }
})

it('keeps a selected label through a late title but replaces changed host decoration', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const selection = document.getSelection()!
  const renderer = new StreamingMarkdownRenderer(host, {
    sanitizeExtension: { allowedAttr: ['title'] },
    linkDecorator: ({ href, title }) =>
      (href === '/two' ? ' target="_blank"' : '') + (title ? ' title="chapter"' : ''),
  })
  const intro = '# Fixed\n\nRead [guide][g].\n\nAfter.\n\n[g]: '
  try {
    renderer.update(intro + '/one\n')
    const link = host.querySelector('a')!
    const label = link.firstChild!
    selection.setBaseAndExtent(label, 4, label, 1)
    for (const [tail, title] of [
      ['/one\n  "chapter"\n', 'chapter'],
      ['/one\n  "chapter" junk\n', null],
      ['/one "chapter"', 'chapter'],
    ] as const) {
      renderer.finish(intro + tail)
      assert.equal(host.querySelector('a'), link)
      assert.equal(link.getAttribute('title'), title)
      assert.equal(link.firstChild, label)
      assert.equal(selection.anchorNode, label)
      assert.equal(selection.focusNode, label)
      assert.equal(selection.anchorOffset, 4)
      assert.equal(selection.focusOffset, 1)
      assert.equal(selection.toString(), 'uid')
    }
    renderer.finish(intro + '/two')
    assert.notEqual(host.querySelector('a'), link)
    assert.equal(host.querySelector('a')!.getAttribute('target'), '_blank')
  } finally {
    selection.removeAllRanges()
    host.remove()
  }
})

it('retains a backward selection from an untouched paragraph into the moved label', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const renderer = new StreamingMarkdownRenderer(host)
  const selection = document.getSelection()!
  try {
    const start = 'See [**field** and *guide*][g].\n\nAfter.\n\n'
    renderer.update(start)
    const focus = host.querySelector('strong')!.firstChild!
    const anchor = host.querySelectorAll('p')[1]!.firstChild!
    selection.setBaseAndExtent(anchor, 4, focus, 1)
    for (const source of [start + '[g]: /one', start]) {
      renderer.finish(source)
      assert.equal(host.querySelector('strong')!.firstChild, focus)
      assert.equal(host.querySelectorAll('p')[1]!.firstChild, anchor)
      assert.equal(selection.anchorNode, anchor)
      assert.equal(selection.focusNode, focus)
      assert.equal(selection.anchorOffset, 4)
      assert.equal(selection.focusOffset, 1)
    }
  } finally {
    selection.removeAllRanges()
    host.remove()
  }
})
