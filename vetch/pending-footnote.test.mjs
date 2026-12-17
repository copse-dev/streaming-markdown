import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { resolve } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { holdOpen, holdStep } from './target/package/dist/generated/core.mjs'

async function load(root) {
  const from = name => import(pathToFileURL(resolve(root, name + '.js')))
  const { withConfig } = await from('config')
  const { footnoteHoldStart } = await from('footnotes')
  const { pendingHoldIndex } = await from('inline-emphasis')
  return { withConfig, footnoteHoldStart, pendingHoldIndex }
}
const original = await load(process.env.VETCH_REFERENCE_DIST || 'dist')
const current = await load('dist')
const emitted = await load('vetch/target/package/dist')

function* inputs() {
  const spaces = '\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
  yield* ['', '[', '[^', 'a[^b', '😀[^a', '[^a]', '[^a\\]', '[^x[^y', '[^x\\[^y',
    'a\\[^b', 'a\\\\[^b', 'a\\\\\\[^b', '[^x[[^y', '[^x [^a', '[^a]\n[^b',
    '[^\u0085', '[^\u200b', '\ud800[^\udfff', '\udc00[^😀', '[^a\r\nb', '\x60[^a\x60',
    '\\'.repeat(63) + '[^x', '\\'.repeat(64) + '[^y']
  for (const space of spaces) yield '[^a' + space + 'b'
  let seed = 42
  function rnd(n) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return (seed >>> 12) % n
  }
  const chars = ['[', '^', ']', 'a', '\\', ' ', '😀', '\ud800', '\udc00', '\u2028', '\u200b']
  for (let i = 0; i < 512; i++) {
    let text = ''
    for (let n = rnd(19); n; n--) text += chars[rnd(chars.length)]
    yield text
  }
}

function* rows() {
  for (const text of inputs()) {
    const none = new Array(text.length).fill(false)
    const thirds = none.map((_, i) => i % 3 === 0)
    const opens = none.map((_, i) => text[i] === '[')
    for (const mask of [none, thirds, thirds.map(x => !x), opens, opens.map(x => !x)]) yield { text, mask }
  }
}

function nativeSteps() {
  const exe = resolve(mkdtempSync('vetch/target/hold-'), 'native')
  function run(cmd, args, input) {
    const result = spawnSync(cmd, args, {
      env: { ...process.env, RUSTUP_TOOLCHAIN: 'nightly-2026-11-25' },
      input, maxBuffer: 16 * 1024 * 1024,
    })
    if (result.error) throw result.error
    assert.equal(result.status, 0, result.stderr.toString())
    return result.stdout
  }
  run('rustc', ['--edition=2021', '-O', '-C', 'overflow-checks=yes', 'vetch/hold-oracle.rs', '-o', exe])
  const records = []
  for (const { text, mask } of rows()) {
    const buf = Buffer.alloc(4 + 3 * text.length)
    buf.writeUInt32LE(text.length)
    for (let i = 0; i < text.length; i++) {
      buf.writeUInt16LE(text.charCodeAt(i), 4 + 3 * i)
      buf[6 + 3 * i] = Number(mask[i])
    }
    records.push(buf)
  }
  return run(exe, [], Buffer.concat(records))
}

function carry(text, mask, cut, step = holdStep) {
  let latest = 0, eligible = false, odd = false, at = 0
  for (const part of [text.slice(0, cut), text.slice(cut)]) {
    for (let i = 0; i < part.length; i++, at++) {
      ;({ latest, eligible, odd } = step(part.charCodeAt(i), at, mask[at], latest, eligible, odd))
    }
  }
  return latest
}

test('pending footnote preserves UTF-16 offsets at every prefix, mask and split', t => {
  const native = process.env.VETCH_NATIVE_HOLD === '1' ? nativeSteps() : null
  let partitions = 0, snapshots = 0
  assert.equal([...inputs()].length, 560)
  for (const { text, mask } of rows()) {
    for (let end = 0; end <= text.length; end++) {
      const prefix = text.slice(0, end)
      const expected = original.footnoteHoldStart(prefix, mask)
      for (const api of [original, current, emitted]) {
        assert.equal(api.footnoteHoldStart(prefix, mask), expected)
        assert.equal(api.withConfig({ footnotes: false }, () => api.footnoteHoldStart(prefix, mask)), end)
      }
      for (let cut = 0; cut <= end; cut++) {
        const latest = carry(prefix, mask, cut)
        if (native) assert.equal(native.readUInt32LE(partitions * 4), latest)
        assert.equal(latest ? latest - 1 : end, expected)
        const left = prefix.slice(0, cut)
        const before = original.footnoteHoldStart(left, mask)
        for (const footnotes of [true, false]) {
          const owner = { footnotes }
          const read = s => emitted.withConfig(owner, () => emitted.footnoteHoldStart(s, mask))
          assert.equal(read(left), footnotes ? before : cut)
          assert.equal(read(prefix), footnotes ? expected : end)
        }
        partitions++
      }
      snapshots++
    }
  }
  if (native) assert.equal(native.length, 4 * partitions)
  t.diagnostic(JSON.stringify({ snapshots, partitions, gatedReplays: 2 * partitions, native: Boolean(native) }))
})

test('the original rejects wrong offsets, ignored spaces, ignored masks and broken slash parity', () => {
  const mutants = [
    (c, i, ...args) => holdStep(c, i + 1, ...args),
    (c, ...args) => holdStep(/\s/.test(String.fromCharCode(c)) ? 97 : c, ...args),
    (c, i, mask, ...args) => holdStep(c, i, false, ...args),
    (...args) => ({ ...holdStep(...args), odd: args[0] === 92 }),
  ]
  for (const mutant of mutants) {
    const witness = [...rows()].find(({ text, mask }) => {
      const held = carry(text, mask, 1, mutant)
      return (held ? held - 1 : text.length) !== original.footnoteHoldStart(text, mask)
    })
    assert.ok(witness)
  }
  assert.throws(() => holdStep(91, -1, false, 0, false, false), RangeError)
  assert.throws(() => holdStep(91, 0, 0, 0, false, false), TypeError)
})

test('real code masks and inline callbacks survive appends, edits and rewinds', t => {
  function trace(api, footnotes) {
    const frames = []
    const pass = {
      name: 'hold-probe', stage: 'before-links', apply: value => value,
      holdStart(s, mask) {
        frames.push([s, mask.slice()])
        const at = s.indexOf('@')
        return at < 0 ? s.length : at
      },
    }
    api.withConfig({ footnotes, inlinePasses: [pass] }, () => {
      for (const text of ['a[^b', 'a\x60[^b', 'a\x60[^b\x60', 'a\x60[^b\x60[^😀', 'a\\[^b',
        'a\\\\[^b', 'a[^b]', 'a[^b @', 'a@[^b', '**open [^', '~~a[^b', 'a[^b', '']) {
        frames.push(api.pendingHoldIndex(text))
      }
    })
    return frames
  }
  for (const enabled of [true, false]) {
    const oracle = trace(original, enabled)
    assert.ok(oracle.some(Array.isArray))
    for (const api of [current, emitted]) assert.deepEqual(trace(api, enabled), oracle)
    t.diagnostic(oracle.length + ' callback and hold observations')
  }
})

test('cursor reads only the remaining units and is private to a render owner', t => {
  const a = {}, b = {}
  const tail = 'x'.repeat(4096)
  const mask = []
  // Observe the real adapter at its UTF-16 boundary, leaving each value intact.
  const getter = t.mock.method(String.prototype, 'charCodeAt')
  function reads(s, owner = a) {
    getter.mock.resetCalls()
    const actual = emitted.withConfig(owner, () => emitted.footnoteHoldStart('[^' + s, mask))
    const count = getter.mock.calls.filter(c => c.this === s).length
    assert.equal(actual, original.footnoteHoldStart('[^' + s, mask))
    return count
  }
  assert.equal(reads(tail), tail.length)
  assert.equal(reads(tail + 'ab'), 2)
  assert.equal(reads(tail + 'a]'), 1)
  assert.equal(reads(tail), 1)
  assert.equal(reads(tail, b), tail.length)
  assert.equal(reads('x '.padEnd(4096, 'x')), 2)
  assert.equal(reads('yyy '.padEnd(4096, 'x')), 4)
  assert.equal(reads(tail + 'a', b), 1)
  assert.equal(reads(tail + 'a'), tail.length + 1)
  assert.equal(reads('y'.repeat(64), b), 64)
  emitted.withConfig(a, () => {
    assert.throws(() => emitted.withConfig(b, () => { throw Error('nested') }), /nested/)
    getter.mock.resetCalls()
    emitted.footnoteHoldStart('[^' + tail + 'ab', mask)
    assert.equal(getter.mock.calls.filter(c => c.this === tail + 'ab').length, 1)
  })
})

test('mask changes, edits and rewinds revalidate the last eligible opener', t => {
  const owner = {}, mask = []
  let frames = 0
  function check(s) {
    const actual = emitted.withConfig(owner, () => emitted.footnoteHoldStart(s, mask))
    assert.equal(actual, original.footnoteHoldStart(s, mask))
    frames++
  }
  for (const text of inputs()) {
    // The mask is deliberately reused and changed in place. The prefix is
    // valid on its own even when a cut splits a surrogate or slash run.
    const s = '[^abc' + text + '[^xyz'
    mask.fill(false)
    check(s)
    mask[s.length - 5] = true
    check(s)
    mask[0] = true
    check(s)
    mask[s.length - 5] = false
    check(s)
    check(s.slice(0, -3))
    check(s.slice(0, -3) + 'x\u2028z')
    check(s.slice(0, -3) + 'xy]')
    check(s)
  }
  t.diagnostic(frames + ' cursor decisions')
})

test('opener parity covers the u32 high bit, upper bound and guards', () => {
  for (const n of [0, 1, 2, 3, 65535, 65536, 0x7fffffff, 0x80000000, 0xfffffffe, 0xffffffff]) {
    assert.equal(holdOpen(false, n), n % 2 === 0)
    assert.equal(holdOpen(true, n), false)
  }
  assert.throws(() => holdOpen(0, 0), TypeError)
  for (const n of [-1, 0.5, 2 ** 32]) assert.throws(() => holdOpen(false, n), RangeError)
})
