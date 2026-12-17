import assert from 'node:assert/strict'
import test from 'node:test'
import * as original from '../dist/inline-code-spans.js'
import * as port from './target/package/dist/inline-code-spans.js'
import { pendingHoldIndex } from '../dist/inline-emphasis.js'
import { pendingHoldIndex as hold } from './target/package/dist/inline-emphasis.js'
import { encodeBackslashEscapes } from '../dist/backslash-escapes.js'
import { encodeBackslashEscapes as encode } from './target/package/dist/backslash-escapes.js'
import { createCodeSpanScanner } from './target/package/dist/stream-core.js'
import { codeSpan } from './generated/core.mjs'

test('whole matching runs, masks, holds and verbatim regions at every UTF-16 offset', (t) => {
  let checks = 0
  function compare(text) {
    const scan = createCodeSpanScanner(text)
    for (let i = text.length; i >= 0; i--) {
      const expected = original.nextCodeSpan(text, i)
      assert.deepEqual(scan(i), expected)
      assert.deepEqual(port.nextCodeSpan(text, i), expected)
      checks++
    }
    assert.deepEqual(port.scanCodeSpans(text), original.scanCodeSpans(text))
    assert.equal(port.renderInlineCode(text), original.renderInlineCode(text))
    assert.equal(hold(text), pendingHoldIndex(text))
    assert.equal(encode(text), encodeBackslashEscapes(text))
  }
  function visit(text) {
    compare(text)
    if (text.length < 5) {
      for (const ch of ['x', '`', '\n', '\u0160', '\ud860']) visit(text + ch)
    }
  }
  visit('')
  for (const text of [
    '😀\ud860\udc60`\udc60`\ud860`',
    '*``a`b\nc``* ``` `` d ` ``',
    '\\`x` <https://example.org/`a`> `\\*`',
    '`a` `b` ``c`` ```d``` ``z',
  ]) compare(text)
  t.diagnostic(checks + ' starting offsets')
})

test('wide runs and offsets beyond 16 bits remain exact', () => {
  const ticks = '`'.repeat(65537)
  const text = 'Š'.repeat(65536) + ticks + 'x' + ticks
  assert.deepEqual(port.nextCodeSpan(text, 0), {
    type: 'closed', open: 65536, contentStart: 131073,
    close: 131074, closeEnd: 196611, runLen: 65537,
  })
  assert.equal(port.nextCodeSpan(text.slice(0, -1), 0).type, 'unclosed')
})

test('emitted scanner validates the byte view and unsigned start', () => {
  assert.throws(() => codeSpan([96], 0))
  for (const from of [-1, 0.5, 2 ** 32]) assert.throws(() => codeSpan(Uint8Array.of(96), from))
  assert.deepEqual(codeSpan(Uint8Array.of(96), 0xffffffff), { open: 0, width: 0, close: 0 })
})

test('code masks keep private bytes across interleaved inline scans', async () => {
  const { bracketEnd } = await import('./target/package/dist/stream-core.js')
  for (const size of [32, 383, 384, 385]) {
    const text = '[^a]\x60\u2028\ud860\x60'.padEnd(size - 3, 'x') + '\x60z\x60'
    const scan = createCodeSpanScanner(text)
    assert.deepEqual(scan(0), original.nextCodeSpan(text, 0))
    // Both a second code mask and a link window run before the next query.
    assert.equal(createCodeSpanScanner('x'.repeat(size - 1) + '\x60')(0).type, 'unclosed')
    assert.equal(bracketEnd('[^label]' + 'x'.repeat(size), 1), 8)
    assert.deepEqual(scan(0), original.nextCodeSpan(text, 0))
    assert.deepEqual(scan(8), original.nextCodeSpan(text, 8))
  }
})
