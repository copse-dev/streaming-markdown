// Run after generate:vetch -- --check. The proof only models the emitted
// bracket function on valid input, not the full module or JS runtime.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { scanReferenceBrackets } from './generated/core.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const generated = join(root, 'generated')
const target = join(root, 'target')
mkdirSync(target, { recursive: true })
const dir = mkdtempSync(join(target, 'check-brackets-'))
const file = join(dir, 'Brackets.lean')
copyFileSync(join(root, 'Brackets.lean'), file)
const source = readFileSync(join(generated, 'core.mjs'), 'utf8')
const [fragment] = source.match(/^function \$rust_scan_reference_brackets\([^\n]*\n[\s\S]*?^}\n/m) ?? []
assert.ok(fragment)
assert.ok(source.includes('$rust_scan_reference_brackets as scanReferenceBrackets'))

function check(js) {
  writeFileSync(join(dir, 'brackets.mjs'), js)
  const res = spawnSync('lean', ['-DwarningAsError=true', file], { cwd: dir, encoding: 'utf8' })
  if (res.error) throw res.error
  return { status: res.status, log: res.stdout + res.stderr }
}
const good = check(fragment)
assert.equal(good.status, 0, good.log)
assert.doesNotMatch(good.log, /sorryAx|ofReduceBool/)
console.log(good.log.trim())

// Change one byte in the escape test. Both the text check and a concrete
// call to the actual mutated JS must distinguish it from the real build.
const mutant = fragment.replace('byte === 92', 'byte === 90')
assert.notEqual(mutant, fragment)
copyFileSync(join(generated, 'scalar.mjs'), join(dir, 'scalar.mjs'))
const js = join(dir, 'mutant.mjs')
writeFileSync(js, source.replace(fragment, () => mutant))
const badScan = (await import(pathToFileURL(js))).scanReferenceBrackets
const bytes = Uint8Array.of(92, 93)
assert.deepEqual(scanReferenceBrackets(bytes, 1, false), { end: 0, depth: 1, escaped: false })
assert.deepEqual(badScan(bytes, 1, false), { end: 2, depth: 0, escaped: false })
const bad = check(mutant)
assert.notEqual(bad.status, 0)
assert.match(bad.log, /Tactic .*rfl.* failed[\s\S]*emit body[\s\S]*actual/, bad.log)
console.log('Rejected the changed escape byte. The mutant closed at 2 on [92, 93].')
