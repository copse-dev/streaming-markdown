import assert from 'node:assert/strict'
import test from 'node:test'
import { loadCommonMarkSpec } from '../tests/commonmark/load-spec.ts'
import { IncrementalSourceScanner as Reference } from '../dist/incremental-scan.js'
import { IncrementalSourceScanner as Port } from './target/package/dist/incremental-scan.js'
import { heldOutStreams } from './fixtures.mjs'

test('irregular chunking preserves seal, rewind and definition events', (t) => {
  let frames = 0
  let resets = 0
  function compare(snapshots) {
    const original = new Reference()
    const port = new Port()
    for (const source of snapshots) {
      const expected = original.advance(source)
      const actual = port.advance(source)
      assert.deepEqual(actual, expected, source)
      assert.deepEqual([...port.linkRefs(source)], [...original.linkRefs(source)], source)
      assert.deepEqual([...port.footnoteDefs(source)], [...original.footnoteDefs(source)], source)
      frames++
      if (actual.reset) resets++
    }
  }
  for (const frames of heldOutStreams()) compare(frames)
  const corpus = loadCommonMarkSpec()
  for (const { markdown, example } of corpus) {
    for (const seed of [0x96c01, 0x5ed93, 0x77d11]) {
      let state = seed ^ example
      const snapshots = []
      for (let end = 0; end < markdown.length;) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        end += 1 + (state % 13)
        snapshots.push(markdown.slice(0, end))
      }
      compare(snapshots)
    }
  }
  assert.ok(resets > 0)
  t.diagnostic(JSON.stringify({ examples: corpus.length, frames, resets }))
})
