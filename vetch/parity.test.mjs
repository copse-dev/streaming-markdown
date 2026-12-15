import assert from 'node:assert/strict'
import test from 'node:test'
import '../tests/setup-dom-jsdom.ts'
import { loadCommonMarkSpec } from '../tests/commonmark/load-spec.ts'
import * as baseline from '@copse/streaming-markdown'
import { dompurifyBackend } from '@copse/streaming-markdown/sanitizers/dompurify'
import * as candidate from './target/package/dist/index.js'
import { splitAtLastNewline } from '../dist/streaming-split.js'
import { createDefinitions, createLineScanner } from './target/package/dist/stream-core.js'
import { IncrementalSourceScanner as Original } from '../dist/incremental-scan.js'
import { IncrementalSourceScanner as Port } from './target/package/dist/incremental-scan.js'
import {
  collectFootnoteDefinitions,
  collectLinkReferenceDefinitions,
} from '../dist/block-tokenizer.js'
import { advance, definitions, definitionSlot } from './generated/core.mjs'
import { streams, checkFrames, heldOutStreams } from './fixtures.mjs'

test('published entry points, partial structures, corrections and DOM identity', (t) => {
  assert.deepEqual(Object.keys(candidate), Object.keys(baseline))
  const count = checkFrames(
    { ...baseline, dompurifyBackend },
    { ...candidate, dompurifyBackend },
    [...streams(), ...heldOutStreams()],
  )
  t.diagnostic(count + ' updates')
})

test('every UTF-16 prefix agrees with the baseline split', () => {
  const enc = new TextEncoder()
  let checks = 0
  function go(parts) {
    const scan = createLineScanner()
    let units = 0,
      complete = 0,
      cumulative = ''
    for (const part of parts) {
      ;({ units, complete } = advance(enc.encode(part), units, complete))
      cumulative += part
      const expected = splitAtLastNewline(cumulative)
      assert.equal(scan(cumulative), expected.complete.length)
      assert.equal(units, cumulative.length)
      assert.deepEqual(
        { complete: cumulative.slice(0, complete), pending: cumulative.slice(complete) },
        expected,
      )
      checks++
    }
  }
  for (const text of [
    '',
    'hello',
    'a\n',
    'a\r\nb\n',
    '\n\ntext',
    '⠀\u0300\né😊 𠮷\n',
    'x\uD800\ny\uDC00\n',
    '\0\r\t\nxyz',
    'a'.repeat(4096) + '\n',
  ]) {
    for (let i = 0; i <= text.length; i++)
      if (text.length < 100 || i % 149 === 0) go([text.slice(0, i), text.slice(i)])
    go(text.split(''))
  }
  let r = 17
  const rand = () => (r = (Math.imul(1664525, r) + 1013904223) >>> 0)
  const alphabet = ['x', '\r', '\n', '𝒜', '\uD800', '\uDC00', 'π', '\u0301', '\uFEFF']
  for (let n = 0; n < 400; n++) {
    const text = Array.from({ length: rand() % 40 }, () => alphabet[rand() % alphabet.length]).join(
      '',
    )
    const chunks = []
    for (let i = 0; i < text.length;) {
      const end = i + 1 + (rand() % 5)
      chunks.push(text.slice(i, end))
      i = end
    }
    go(chunks)
  }
  assert.equal(checks, 7341)
  const scan = createLineScanner()
  for (const s of ['long\nline', 'same-size', '\n', '', 'a'.repeat(65535) + '😀\n\r']) {
    assert.equal(scan(s), splitAtLastNewline(s).complete.length)
  }
  assert.throws(() => advance(enc.encode('a'), 0xffffffff, 0), /Rust panic/)
})

test('ordered definition views and sealed deltas survive continuations and rewrites', (t) => {
  const old = new Original()
  const port = new Port()
  const text = [
    '[a]: /first "title"\n\n[^A]: first\n\n    continued\n\nend\n\n',
    '[A]: /ignored\n\n[^a]: ignored\n\nsettled\n\n',
    '[ß]: /sharp\n\n[SS]: /ss\n\n[\ud800]: /lone\n\n[�]: /replacement\n\n',
    '~~~\n[fake]: /fake\n[^fake]: fake\n~~~\n\n',
    '> [x]: /quoted\n\n[^B]: open\n\n    added\n\nend\n\n',
  ].join('')
  const frames = Array.from({ length: text.length }, (_, i) => text.slice(0, i + 1))
  frames.push(text, text.replace('/first', '/other'), text.slice(0, 12), '', text)
  let resets = 0
  let links = 0
  let notes = 0
  for (const frame of frames) {
    const expected = old.advance(frame)
    const actual = port.advance(frame)
    assert.deepEqual(actual, expected)
    for (const field of ['sealedLinkRefs', 'sealedFootnoteDefs']) {
      assert.deepEqual([...actual[field]], [...expected[field]])
    }
    assert.deepEqual([...port.linkRefs(frame)], [...collectLinkReferenceDefinitions(frame)])
    assert.deepEqual([...port.footnoteDefs(frame)], [...collectFootnoteDefinitions(frame)])
    if (actual.reset) resets++
    links += actual.sealedLinkRefs.size
    notes += actual.sealedFootnoteDefs.size
  }
  assert.ok(resets && links && notes)
  assert.equal(port.linkRefs(text).get('A').href, '/first')
  assert.equal(port.footnoteDefs(text).get('A').content, 'first\n\ncontinued')
  assert.equal(port.linkRefs(text).get('\ud800').href, '/lone')
  assert.equal(port.linkRefs(text).get('�').href, '/replacement')
  t.diagnostic(JSON.stringify({ frames: frames.length, resets, links, notes }))
})

test('persistent map tokens keep namespaces independent and reject malformed arguments', () => {
  const links = definitions()
  const notes = definitions()
  const seal = (index, label) => definitionSlot(index, label, true)
  assert.throws(() => definitionSlot(links, 'z', 1), TypeError)
  assert.equal(definitionSlot(links, 'z', false), 1)
  assert.equal(definitionSlot(links, 'a', false), 1)
  assert.equal(seal(links, 'z'), 1)
  assert.equal(seal(links, 'z'), 0)
  assert.equal(definitionSlot(links, 'z', false), 0)
  assert.equal(seal(links, 'a'), 2)
  assert.equal(seal(notes, 'a'), 1)
  assert.throws(() => seal(new Map(), 'x'), TypeError)
  assert.throws(() => seal(links, '\ud800'), TypeError)
  assert.equal(seal(links, 'x'), 3)
})

test('quoted keys preserve JS label identity and source order', () => {
  const { links } = createDefinitions()
  const labels = ['z', '\ud800', '\\ud800', '\ufffd', '\udc00', '__proto__', 'a', '😀', '\0']
  for (const label of labels) {
    assert.equal(links.seal(label, { href: label }), true)
    assert.equal(links.seal(label, { href: 'ignored' }), false)
  }
  assert.deepEqual([...links.view(new Map())], labels.map(label => [label, { href: label }]))
})

test('each CommonMark prefix preserves safe offsets, including open code before a blank', (t) => {
  let frames = 0
  for (const { markdown, example } of loadCommonMarkSpec()) {
    const original = new Original()
    const port = new Port()
    for (let end = 0; end <= markdown.length; end++) {
      const source = markdown.slice(0, end)
      assert.deepEqual(
        port.advance(source),
        original.advance(source),
        'example ' + example + ' cut ' + end,
      )
      frames++
    }
  }
  t.diagnostic(frames + ' prefixes')
})
