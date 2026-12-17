// After npm run test:vetch, compare native Rust and the staged ES module
// to the original tokenizer. Every prefix is itself in the corpus.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { footnoteEnd } from './target/package/dist/generated/core.mjs'

const reference = process.env.VETCH_REFERENCE_DIST
assert.ok(reference, 'Set VETCH_REFERENCE_DIST to a clean TypeScript build')
const { tokenizeBlocks } = await import(pathToFileURL(resolve(reference, 'block-tokenizer.js')))
const exe = resolve(mkdtempSync('vetch/target/notes-'), 'native')
function run(command, args, input) {
  const result = spawnSync(command, args, { input, encoding: 'utf8' })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr)
  return result.stdout
}
run('rustc', ['+nightly-2026-11-25', '--edition=2021', '-O', '-C', 'overflow-checks=yes',
  'vetch/footnote-oracle.rs', '-o', exe])
const rows = [' \t\n', '   \t😀\n', 'lazy\n', '# stop\n']
const cases = []
function enumerate(prefix) {
  cases.push(prefix)
  if (prefix.length < 7) rows.forEach((_, k) => enumerate(prefix + k))
}
enumerate('')
const native = run(exe, [], cases.join('\n') + '\n').trim().split('\n').map(Number)
assert.equal(native.length, cases.length)
let cuts = 0
for (const [i, tags] of cases.entries()) {
  const text = '[^a]: one\n' + [...tags].map(k => rows[k]).join('')
  const [first] = tokenizeBlocks(text)
  assert.equal(first.kind, 'footnote_def')
  const expected = text.slice(0, first.end).split('\n').length - 1
  assert.equal(native[i], expected, tags)
  for (let cut = 0; cut <= tags.length; cut++) {
    let end = 1
    let line = 1
    scan: for (const chunk of [tags.slice(0, cut), tags.slice(cut)]) {
      for (const k of chunk) {
        const next = footnoteEnd(end, line++, Number(k))
        if (!next) break scan
        end = next
      }
    }
    assert.equal(end, expected, tags + ' split at ' + cut)
    cuts++
  }
}
console.log({ native: cases.length, emittedSplits: cuts })
