import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as tsBlocks from '../dist/block-tokenizer.js'
import * as portBlocks from './target/package/dist/block-tokenizer.js'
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

const oracle = resolve(process.env.VETCH_REFERENCE_DIST || 'dist', 'block-tokenizer.js')
const { tokenizeBlocks, collectFootnoteDefinitions } = await import(pathToFileURL(oracle))

test('footnote gaps, continuations and rewrites match fresh token and definition scans', t => {
  let frames = 0
  for (const gap of ['', '\n', ' \t\r\n\n', '\u00a0\n']) {
    for (const row of ['plain', '   outside', '    inside', '\t😀', '   \t# inner',
      '# head', '---', '1. list', '> quote', '~~~js', '$$', '[^A]: dup', '[r]: /x']) {
      const ts = new Reference()
      const port = new Port()
      const start = 'See[^a].\n\n[^a]: first 😀\r\nlazy\n' + gap
      const text = start + row + '\r\n\nEnd.\n'
      const check = source => {
        const notes = collectFootnoteDefinitions(source)
        for (const engine of [ts, port]) assert.deepEqual(engine.footnoteDefs(source), notes, source)
        const a = ts.advance(source)
        const b = port.advance(source)
        assert.deepEqual(a, b, source)
        assert.deepEqual(b.tokens, tokenizeBlocks(source), source)
        for (const engine of [ts, port]) assert.deepEqual(engine.footnoteDefs(source), notes, source)
        frames++
      }
      for (let i = 0; i <= text.length; i++) check(text.slice(0, i))
      check(start + '   outside\n')
      check(start + '\tcorrected\n[^A]: duplicate\n')
      check(start)
      check(text)
    }
  }
  t.diagnostic(frames + ' incremental footnote frames')
})

test('shared interrupts retain list, quote, table and definition precedence', t => {
  let frames = 0
  for (const start of ['1. first', '- first', '> first', 'a|b\n-|-',
    'first', '[r]: /url', '[^a]: first']) {
    for (const gap of ['\n', '\r\n\n']) {
      for (const line of ['> quote', '# hi', '- item', '2. other', '    3. item', '---',
        '~~~js', '$$', 'a|b\n-|-\n1|2', '[r]: /x', '[^a]: note', ' \ttext', '😀']) {
        const text = start + gap + line + '\r\n'
        for (let end = start.length; end <= text.length; end++) {
          const source = text.slice(0, end)
          const expected = tokenizeBlocks(source)
          assert.deepEqual(tsBlocks.tokenizeBlocks(source), expected, source)
          assert.deepEqual(portBlocks.tokenizeBlocks(source), expected, source)
          frames++
        }
      }
    }
  }
  t.diagnostic(frames + ' interrupt frames')
})

test('replacing a confirming block can reopen a container across blanks', t => {
  let frames = 0
  function compare(prefix, before, after) {
    const ts = new Reference()
    const port = new Port()
    ts.advance(prefix + before)
    port.advance(prefix + before)
    const source = prefix + after
    const result = port.advance(source)
    assert.deepEqual(result, ts.advance(source), source)
    assert.deepEqual(result.tokens, tokenizeBlocks(source), source)
    frames++
  }
  const heads = ['[^a]: one', '- one', '1. one', '> one', '    one']
  for (const head of [...heads, '*one*']) {
    for (const gap of ['\n\n', '\r\n \t\r\n', '\n\n\n']) {
      for (const before of ['# outside\n', 'outside\n', '   outside\n', '> outside\n', '---\n']) {
        for (const after of ['    more\n', '\tmore\n', '\n    more\n', '  more\n',
          '> more\n', '- more\n', '1. more\n', '']) {
          compare(head + gap, before, after)
        }
      }
    }
  }
  for (const head of heads) {
    for (const gap of ['\n\n', '\n\n\n']) {
      for (const kept of ['a|b\n', '| a | b |\n', '[a]:\n', '[a]: /\n',
        '[a]:\n <dest>\n', '> abc\n', 'a\n', '\tinner\n']) {
        for (const before of ['- | -\n', '|---|---|\n', '  <dest>\n', '  /x\n', '    more\n', '# more\n']) {
          for (const after of ['', 'outside\n', '    more\n', '---\n', 'more\n\nnext\n']) {
            compare(head + gap + kept, before, after)
          }
        }
      }
    }
  }
  assert.equal(frames, 3120)
  t.diagnostic(frames + ' container rewrites')
})
