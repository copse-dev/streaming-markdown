import '../tests/setup-dom-jsdom.ts'
import { it } from 'node:test'
import assert from 'node:assert/strict'
import { StreamingMarkdownRenderer } from './streaming.ts'

// jsdom does not yet supply atomic moves. Exercise the offset translation
// here, then verify native moveBefore and real selections in Chromium.
it('retains a plain reference label on resolve, href correction, rewind and finish', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const renderer = new StreamingMarkdownRenderer(host)
  const selection = document.getSelection()!
  const before = Object.getOwnPropertyDescriptor(Element.prototype, 'moveBefore')
  if (!before) {
    Object.defineProperty(Element.prototype, 'moveBefore', {
      configurable: true,
      value: Element.prototype.insertBefore,
    })
  }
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
    if (!before) Reflect.deleteProperty(Element.prototype, 'moveBefore')
  }
})
