import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import * as port from './target/package/dist/link-references.js'
import { setDefaultConfig } from './target/package/dist/config.js'
import { payloadEnd, referenceGapBytes } from './generated/core.mjs'

const reference = process.env.VETCH_REFERENCE_DIST || 'dist'
const source = name => import(pathToFileURL(resolve(reference, name + '.js')).href)
const original = await source('link-references')

test('title and destination boundaries match both host grammars at EOF and before tails', t => {
  let checks = 0
  function compare(tail) {
    const def = '  [ẞ]: ' + tail
    const inline = '😀[x](' + tail
    assert.deepEqual(port.parseLinkReferenceDefinitionAt(def, 2),
      original.parseLinkReferenceDefinitionAt(def, 2), JSON.stringify(def))
    assert.deepEqual(port.parseInlineLinkDestination(inline, 5),
      original.parseInlineLinkDestination(inline, 5), JSON.stringify(inline))
    checks++
  }
  const chars = ['\\', '(', ')', '<', '>', '"', "'", ' ', '\t', '\n', 'x']
  function walk(text, n) {
    for (const prefix of ['', '<', '/a "', "/a '", '/a (']) compare(prefix + text)
    if (n) for (const c of chars) walk(text + c, n - 1)
  }
  walk('', 3)
  for (const tail of [
    '<my path> "title &amp; more"\n',
    '<a\\>b> (line\n two)\n',
    '/a(b(c)d)e "nested" dirty\n',
    '/a\n  "title" dirty\n',
    '/a "first\n \t\nlast"\n',
    '/a "first\\\u2028last"\n',
    '/a (first\\\u2029last)\n',
    '/a "x\u2028y\u2029"\n',
    '/a "😀\ud829\udc22\ud83e"\n',
    '<\u013e\u0128\ud83e\udc3e>\n',
    '/a\\)b \'escaped\\\' title\')',
    '/a\\\nnext\t"tail"\n',
    '/a\t"continued\r\nline"\n',
  ]) {
    for (let i = 0; i <= tail.length; i++) compare(tail.slice(0, i))
  }
  for (const width of [63, 64, 65, 127, 128, 129, 65537]) {
    const body = 'x'.repeat(width - 2)
    compare('<' + body + '\\>z> "ok"')
    compare('/' + body + '(a)b)')
    compare('/a "' + body + '\\"end")')
    compare('/a "' + body + '\n \t\nend"')
  }
  t.diagnostic(checks + ' tails through both definition and inline entry points')
})

test('title decoding stays a host callback with the same inputs and order', async () => {
  const config = await source('config')
  const input = '[ẞ]: /doc "a\\! &part;"\n[SS]: /ignored \'ignored\'\n[g]: <x>\n  (next)\n'
  function run(api, set) {
    const calls = []
    set({ entityDecoder: text => {
      calls.push(text)
      return text.replace('&part;', 'chapter')
    } })
    try {
      return { rows: [...api.parseLinkReferenceDefinitions(input)], calls }
    } finally {
      set({})
    }
  }
  const actual = run(port, setDefaultConfig)
  assert.deepEqual(actual, run(original, config.setDefaultConfig))
  assert.equal(actual.rows[0][1].title, 'a! chapter')
  assert.equal(actual.calls.length, 3)
})

test('the emitted parser distinguishes incomplete windows from actual EOF', () => {
  const raw = new TextEncoder().encode('/open(')
  assert.deepEqual(payloadEnd(raw, false, false), { end: 0, more: true })
  assert.deepEqual(payloadEnd(raw, false, true), { end: 6, more: false })
  assert.deepEqual(payloadEnd(raw, true, false), { end: 0, more: false })
  assert.throws(() => payloadEnd([], false, true), TypeError)
  assert.throws(() => payloadEnd(raw, 1, true), TypeError)
  assert.throws(() => payloadEnd(raw, false, 0), TypeError)
})

test('reference gaps distinguish a projected edge from a clean definition end', () => {
  const bytes = new TextEncoder().encode(' \t\n  ')
  assert.deepEqual(referenceGapBytes(bytes, false), { width: 5, line: 3, more: true })
  assert.deepEqual(referenceGapBytes(bytes, true), { width: 5, line: 3, more: false })
  assert.throws(() => referenceGapBytes([], true), TypeError)
  assert.throws(() => referenceGapBytes(bytes, 1), TypeError)
})

test('a dirty next line keeps the destination while a dirty same line rejects it', async t => {
  let checks = 0
  for (const width of [0, 1, 63, 64, 65, 127, 128, 129, 65537]) {
    const spaces = ' '.repeat(width)
    for (const gap of [spaces, '\t' + spaces, spaces + '\n\t', '\n' + spaces,
      spaces + '\n \n', spaces + '\r\n', spaces + '\u0120', spaces + '\ud820']) {
      for (const tail of ['"title"', '(title) junk', "'unfinished", '"x" \t\nnext', '']) {
        for (const input of ['[g]:' + gap + '/one ' + tail, '[g]: /one' + gap + tail,
          '[g]: /one "t"' + gap + tail]) {
          const def = '😀\n' + input
          assert.deepEqual(port.parseLinkReferenceDefinitionAt(def, 3),
            original.parseLinkReferenceDefinitionAt(def, 3))
          checks++
        }
        const inline = '[/](/one' + gap + tail + ')'
        assert.deepEqual(port.parseInlineLinkDestination(inline, 3),
          original.parseInlineLinkDestination(inline, 3))
        checks++
      }
    }
  }
  t.diagnostic(checks + ' whitespace, encoding, EOF and projection comparisons')
})
