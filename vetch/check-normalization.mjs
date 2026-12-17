// Run after test:vetch with an independent, clean TypeScript dist.
// Both Rust paths read unmodified UTF-16 units. Only the host
// performs case conversion, always on the entire collapsed label.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { labelStep } from './target/package/dist/generated/core.mjs'
import { normalizeReferenceLabel } from './target/package/dist/link-references.js'

const reference = process.env.VETCH_REFERENCE_DIST
assert.ok(reference, 'Set VETCH_REFERENCE_DIST to a clean TypeScript build')
const original = await import(pathToFileURL(resolve(reference, 'link-references.js')))
const exe = resolve(mkdtempSync('vetch/target/normalize-'), 'native')
function run(program, args, input) {
  const result = spawnSync(program, args, { input, maxBuffer: 8 * 1024 * 1024 })
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr.toString())
  return result.stdout
}
run('rustc', ['+nightly-2026-11-25', '--edition=2021', '-O', '-C', 'overflow-checks=yes',
  'vetch/normalization-oracle.rs', '-o', exe])
const cases = []
for (let code = 0; code < 65536; code++) {
  const ch = String.fromCharCode(code)
  cases.push(ch + 'a' + ch + ch + 'b' + ch)
}
const start = cases.length
function enumerate(label, n) {
  cases.push(label)
  if (n) for (const unit of ['\t', 'ß', '\u00a0', '\ud801', '\udc00', '\\', ']']) {
    enumerate(label + unit, n - 1)
  }
}
enumerate('', 5)
for (const raw of [' Straße\tẞ', 'ΟΣ \nﬃ', 'a\\]\u2028İ', 'e\u0301  é', ' a\u200b  \u0085 ',
  'x'.repeat(63) + '\\[ \t😀', '\ufeff\u3000', 'a\uE05D  b', 'foo \ud800 \udfff']) {
  cases.push(raw, original.decodeEscapes(raw))
}
const words = []
for (const label of cases) {
  words.push(0x10000)
  for (let i = 0; i < label.length; i++) words.push(label.charCodeAt(i))
}
const input = Buffer.alloc(words.length * 4)
words.forEach((word, i) => input.writeUInt32LE(word, i * 4))
const native = run(exe, [], input)
assert.equal(native.length, words.length)
let offset = 0
let cuts = 0
for (const [index, label] of cases.entries()) {
  assert.equal(native[offset++], 0)
  const collapsed = label.replace(/\s+/g, ' ').trim()
  const expected = original.normalizeReferenceLabel(label)
  assert.equal(normalizeReferenceLabel(label), expected)
  // All internal seams for the adversarial corpus, including split pairs.
  for (let split = index < start ? label.length : 0; split <= label.length; split++) {
    let state = 0
    let key = ''
    let pos = offset
    for (const chunk of [label.slice(0, split), label.slice(split)]) {
      for (let i = 0; i < chunk.length; i++) {
        state = labelStep(state, chunk.charCodeAt(i))
        assert.equal(state, native[pos++])
        if (state === 3) key += ' '
        if (state >= 2) key += chunk[i]
      }
    }
    assert.equal(key, collapsed)
    assert.equal(key.toLowerCase().toUpperCase(), expected, JSON.stringify(label))
    cuts++
  }
  offset += label.length
}
assert.equal(offset, native.length)
console.log({ labels: cases.length, nativeSteps: words.length - cases.length, emittedPartitions: cuts })
