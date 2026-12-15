import assert from 'node:assert/strict'
import test from 'node:test'
import { isThematicBreak as original } from '../dist/stream-core.js'
import { isThematicBreak as port } from './target/package/dist/stream-core.js'
import { tokenizeBlocks as rustTokens } from './target/package/dist/block-tokenizer.js'
import { tokenizeBlocks as tsTokens } from '../dist/block-tokenizer.js'
import { thematicBreak } from './generated/core.mjs'

test('thematic breaks agree on ambiguous markers and exact whitespace', (t) => {
  const markers = ['-', '*', '_', ' ', '\t', '+', '\r', '\n', '\u00a0', '😀', '\ud800']
  let checked = 0
  function compare(s) {
    assert.equal(port(s), original(s), JSON.stringify(s))
    checked++
  }
  function visit(s, depth) {
    compare(s)
    if (depth) for (const ch of markers) visit(s + ch, depth - 1)
  }
  visit('', 4)
  for (const marker of ['-', '*', '_']) {
    for (const lead of ['', ' ', '  ', '   ', '    ', '\t', ' \t']) {
      for (const sep of ['', ' ', ' \t', '\u2028', '\ufeff', '\r', '\r\n', '\ud800']) {
        for (const tail of ['', ' \t', '+', '\n', '\u00a0', '\r', '\u2029']) {
          const s = lead + [marker, marker, marker].join(sep) + tail
          compare(s)
          for (const doc of [s, 'title\n' + s + '\n', '> ' + s + '\n', '- a\n' + s + '\n']) {
            assert.deepEqual(rustTokens(doc), tsTokens(doc), JSON.stringify(doc))
          }
        }
      }
    }
    compare(marker.repeat(65537))
    compare(marker.repeat(65537) + 'x')
  }
  t.diagnostic(checked + ' classifier comparisons')
})

test('the emitted classifier admits only checked byte arrays', () => {
  assert.equal(thematicBreak(Uint8Array.of(42, 9, 42, 42)), true)
  assert.throws(() => thematicBreak([42, 42, 42]), TypeError)
})
