import assert from 'node:assert/strict'
import test from 'node:test'
import { createDefinitions as original } from '../dist/stream-core.js'
import { createDefinitions as port } from './target/package/dist/stream-core.js'
import { IncrementalSourceScanner } from './target/package/dist/incremental-scan.js'
import {
  collectFootnoteDefinitions,
  collectLinkReferenceDefinitions,
} from '../dist/block-tokenizer.js'

test('interleaved views never reserve a label, alter order or share mutable maps', (t) => {
  const expected = original()
  const actual = port()
  const labels = ['z', '__proto__', 'a', 'ß', 'SS', '\udc00', '\ud800', '\\ud800', '�', '', '😁', '\0']
  let views = 0
  for (let i = 0; i < labels.length; i++) {
    for (const name of ['links', 'notes']) {
      const key = labels[name === 'links' ? i : labels.length - 1 - i]
      const value = (s) => name === 'links' ? { href: s } : { content: s }
      for (const suffix of [labels, labels.slice().reverse(), [key], []]) {
        const rows = new Map(suffix.map((s) => [s, value('preview ' + s)]))
        const view = actual[name].view(rows)
        assert.deepEqual([...view], [...expected[name].view(rows)])
        view.clear()
        views++
      }
      for (const table of [expected[name], actual[name]]) {
        assert.equal(table.seal(key, value('sealed ' + key)), true)
        assert.equal(table.seal(key, value('duplicate')), false)
      }
      assert.deepEqual([...actual[name].view(new Map())], [...expected[name].view(new Map())])
    }
  }
  t.diagnostic(views + ' detached views')
})

test('alternate snapshots preserve the next delta and reuse the latest tokens', (t) => {
  const scanner = new IncrementalSourceScanner()
  const fixed = '[a]: /first\n\n[^a]: first\n\nend\n\n'
  const tail = '[A]: /shadow\n\n[^A]: shadow\n\n[b]: /next\n\n[^b]: next\n\nend\n\n'
  let checks = 0
  for (let i = 0; i <= tail.length; i++) {
    const live = fixed + tail.slice(0, i)
    scanner.advance(live)
    const before = scanner.prefixChecks
    for (const source of [live, fixed + 'edit\n', fixed.replaceAll('first', 'other'), live]) {
      assert.deepEqual([...scanner.linkRefs(source)], [...collectLinkReferenceDefinitions(source)])
      assert.deepEqual([...scanner.footnoteDefs(source)], [...collectFootnoteDefinitions(source)])
      checks++
    }
    assert.equal(scanner.prefixChecks, before + 4)
  }
  const last = scanner.advance(fixed + tail + '[c]: /last\n\n[^c]: last\n\nend\n\n')
  assert.deepEqual([...last.sealedLinkRefs.keys()], ['C'])
  assert.deepEqual([...last.sealedFootnoteDefs.keys()], ['C'])
  t.diagnostic(checks + ' snapshots')
})
