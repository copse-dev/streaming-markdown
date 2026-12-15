import assert from 'node:assert/strict'
import test from 'node:test'
import * as baseline from '../dist/link-references.js'
import * as port from './target/package/dist/link-references.js'
import { scanReferenceBrackets } from './generated/core.mjs'

test('reference labels preserve escape parity and ECMAScript whitespace', (t) => {
  const syntax = /(?:\\[\s\S]|[^\\[\]])*(?:\\$)?/y
  const expected = (label) => label.trim() !== '' && syntax.exec(label)?.[0] === label
  let count = 0
  const alphabet = ['[', ']', '\\', 'a', '\r', '\u00a0', '😺', '\udbff', '\udc5d']
  function check(label) {
    syntax.lastIndex = 0
    const valid = expected(label)
    assert.equal(baseline.isValidReferenceLabel(label), valid, JSON.stringify(label))
    assert.equal(port.isValidReferenceLabel(label), valid, JSON.stringify(label))
    count++
  }
  function walk(label, remaining) {
    check(label)
    if (remaining) for (const char of alphabet) walk(label + char, remaining - 1)
  }
  walk('', 5)
  for (const label of ['\ufeff', '\u2028', '\\'.repeat(65536) + ']', '\\'.repeat(65537) + ']', '😀'.repeat(33000) + '\\[']) {
    check(label)
  }
  assert.throws(() => scanReferenceBrackets([], 0, false), TypeError)
  assert.throws(() => scanReferenceBrackets(Uint8Array.of(91), 1, 1), TypeError)
  const scratch = Uint8Array.of(97, 91)
  assert.equal(scanReferenceBrackets(scratch, 1, false), 0)
  assert.equal(scanReferenceBrackets(scratch, 3, false), 3)
  const escaped = 'ó'.repeat(122) + '\\['
  check(escaped + ']')
  check(escaped)
  check(escaped + 'a'.repeat(4))
  check(escaped + 'a'.repeat(5))
  const seam = 'a'.repeat(65535) + '\\'
  assert.equal(port.isValidReferenceLabel(seam + '['), true)
  assert.equal(port.isValidReferenceLabel(seam + '😀['), false)
  assert.equal(port.isValidReferenceLabel(seam.slice(1) + '😀['), false)
  t.diagnostic(`${count} label cases per build`)
})

test('definition labels and resolved URLs match across the shared parser boundary', () => {
  const source = String.raw`[ok\[]: /literal
[bad[nest]]: /unresolved
[ok✨]: /astral
[ok✨]: /ignored
[id]: <https://example.test/a> "continued title"`
  assert.deepEqual(port.parseLinkReferenceDefinitions(source), baseline.parseLinkReferenceDefinitions(source))
  assert.equal(port.parseLinkReferenceDefinitions(source).size, 3)
})
