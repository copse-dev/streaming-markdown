// From the repo root after test:vetch. Set VETCH_REFERENCE_DIST to shipping
// dist and VETCH_PREVIOUS_DIST to #332's staged dist. Timings are diagnostic.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

async function load(root) {
  const get = name => import(pathToFileURL(resolve(root, name + '.js')))
  const { withConfig } = await get('config')
  const { footnoteHoldStart } = await get('footnotes')
  return { withConfig, footnoteHoldStart }
}
assert.ok(process.env.VETCH_PREVIOUS_DIST, 'Set VETCH_PREVIOUS_DIST to the staged dist from #332')
const builds = [
  await load(process.env.VETCH_REFERENCE_DIST || 'dist'),
  await load(process.env.VETCH_PREVIOUS_DIST),
  await load('vetch/target/package/dist'),
]
const prefix = 'a'.repeat(4093)
const live = '[^' + 'a'.repeat(4094)
const long = 'a'.repeat(65533)
const mask = new Array(65536).fill(false)
const hidden = mask.slice()
hidden[4093] = true
const denseMask = new Array(4096).fill(true)
const cases = {
  plain: ['a'.repeat(4096)],
  last: [prefix + '[^x'],
  first: [live],
  longLast: [long + '[^x'],
  longLive: ['[^' + long + 'x'],
  appendLast: Array.from({ length: 64 }, (_, i) => prefix + '[^' + 'x'.repeat(i)),
  appendFirst: Array.from({ length: 64 }, (_, i) => live + 'x'.repeat(i)),
  edit: [live, live.slice(0, -1) + ']', live.slice(0, -2), live.slice(0, -1) + 'x'],
  maskFlip: ['[^' + prefix.slice(2) + '[^x', '[^' + prefix.slice(2) + '[^x'],
  escapes: ['\\'.repeat(4093) + '[^x', '\\'.repeat(4092) + '[^xy'],
  dense: ['[^a]'.repeat(1023) + '[^x'],
  allMasked: ['[^a]'.repeat(1024)],
  released: ['[^x ' + prefix],
}
console.log('median microseconds/call, 7 batches after warmup. shipping, #332, candidate')
for (const [name, inputs] of Object.entries(cases)) {
  const rounds = Math.ceil((name.startsWith('long') ? 100 : 1000) / inputs.length)
  const masks = inputs.map((_, i) => name === 'allMasked' ? denseMask : name === 'maskFlip' && i ? hidden : mask)
  const expected = inputs.map((s, i) => builds[0].footnoteHoldStart(s, masks[i]))
  const results = builds.map(({ withConfig, footnoteHoldStart }) => withConfig({}, () => {
    assert.deepEqual(inputs.map((s, i) => footnoteHoldStart(s, masks[i])), expected)
    const runs = []
    for (let pass = 0; pass < 8; pass++) {
      let sum = 0
      const start = performance.now()
      for (let k = 0; k < rounds; k++) {
        for (let i = 0; i < inputs.length; i++) sum += footnoteHoldStart(inputs[i], masks[i])
      }
      if (pass) runs.push((performance.now() - start) * 1000 / (rounds * inputs.length))
      assert.equal(sum, rounds * expected.reduce((a, b) => a + b, 0))
    }
    return runs.sort((a, b) => a - b)[3].toFixed(3)
  }))
  console.log(name, ...results)
}
