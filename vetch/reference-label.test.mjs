import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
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
  assert.throws(() => scanReferenceBrackets(scratch, -1, false), RangeError)
  assert.deepEqual(scanReferenceBrackets(scratch, 1, false), { end: 0, depth: 2, escaped: false })
  assert.equal(scanReferenceBrackets(scratch, 0, false).end, 2)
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

test('balanced label boundaries match the original at every escape and window seam', async t => {
  const ref = name => import(pathToFileURL(resolve(process.env.VETCH_REFERENCE_DIST || 'dist', name + '.js')))
  const original = await ref('link-references')
  const inline = await ref('inline-links')
  const emitted = await import('./target/package/dist/inline-links.js')
  const current = await import('../dist/inline-links.js')
  let count = 0
  function check(body) {
    const text = '😀[' + body
    const expected = original.parseBracketedLabel(text, 2)
    for (const parser of [baseline, port]) assert.deepEqual(parser.parseBracketedLabel(text, 2), expected)
    count++
  }
  function walk(body, remaining) {
    check(body)
    if (remaining) for (const c of ['[', ']', '\\', 'x', '😀', '\udc5d']) walk(body + c, remaining - 1)
  }
  walk('', 5)
  for (const n of [0, 1, 62, 63, 64, 65, 126, 127, 128, 129, 65535]) {
    const pad = 'a'.repeat(n)
    for (const tail of ['\\]]', '\\\\[]]', '[\\[]]', '😀]', '\ud85b\\\udc5d]', '[[x]y]', '\\\n]', '[]\\']) {
      for (let i = 0; i <= tail.length; i++) check(pad + tail.slice(0, i))
    }
    for (const shield of ['<code>]' + '['.repeat(130) + '</code>', '<a href="]">[</a>', '<img alt="]" />']) {
      const text = 'P [' + pad + shield + 'x](url)'
      const expected = inline.linkOrImageEndAt(text, 2)
      assert.equal(current.linkOrImageEndAt(text, 2), expected)
      assert.equal(emitted.linkOrImageEndAt(text, 2), expected)
    }
  }
  check('['.repeat(65536) + ']'.repeat(65537))
  t.diagnostic(count + ' balanced-label comparisons per build and 33 opaque inline cases')
})
