import assert from 'node:assert/strict'
import test from 'node:test'
import * as reference from '../dist/block-patterns.js'
import * as port from './target/package/dist/block-patterns.js'
import { indent } from './generated/core.mjs'

test('absolute tab stops, four-column stripping and UTF-16 window boundaries', (t) => {
  let cases = 0
  function compare(prefix) {
    // An independent oracle. Every tab advances to the next stop, even
    // when the previous run ended exactly on one.
    const segments = prefix.split('\t')
    const spaces = segments.pop().length
    let width = 0
    for (const segment of segments) width += 4 * (1 + Math.floor(segment.length / 4))
    width += spaces
    const line = prefix + '😀\ud800\tX'
    for (const api of [reference, port]) {
      assert.equal(api.leadingIndentWidth(line), width)
      assert.equal(api.stripFourColumnIndent(line), line.replace(/^ {0,3}\t|^ {0,4}/, ''))
      assert.equal(api.expandLeadingTabs(line), ' '.repeat(width) + '😀\ud800\tX')
    }
    for (const marker of ['-', '1.', '23)', '123456789.']) {
      const item = prefix + marker + '\t \tword'
      assert.equal(port.expandListPrefixTabs(item), reference.expandListPrefixTabs(item))
    }
    const quote = '  >' + line
    assert.equal(port.stripBlockquoteMarker(quote), reference.stripBlockquoteMarker(quote))
    cases++
  }
  function visit(prefix) {
    compare(prefix)
    if (prefix.length < 9) {
      visit(prefix + ' ')
      visit(prefix + '\t')
    }
  }
  visit('')
  for (const n of [63, 64, 65, 127, 128, 129, 65537]) compare(' '.repeat(n) + '\t  ')
  t.diagnostic(cases + ' prefixes')
})

test('the emitted indent boundary checks arguments and absolute column overflow', () => {
  const tab = Uint8Array.of(9)
  assert.deepEqual(indent(tab, 0x7fffffff, false), { consumed: 1, col: 0x80000000 })
  assert.throws(() => indent(tab, 0xffffffff, false), /Rust panic/)
  assert.throws(() => indent(tab, -1, false), RangeError)
  assert.throws(() => indent([9], 0, true), TypeError)
  assert.throws(() => indent(tab, 0, 0), TypeError)
})
