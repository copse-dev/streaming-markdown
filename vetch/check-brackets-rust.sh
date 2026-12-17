#!/usr/bin/env bash
# Both Aeneas and Vetch read the same focused LLBC. The complete package
# must also regenerate exactly, including the scanner and scalar runtime.
set -euo pipefail
cd "$(dirname "$0")"
vetch=$(cd "${VETCH_DIR:?set VETCH_DIR to the pinned Vetch checkout}" && pwd)
bundle=$(cd "${AENEAS_BUNDLE:?set AENEAS_BUNDLE to the pinned bundle}" && pwd)
[[ $("$bundle/aeneas" -version) == *"nightly-2026.12.06-7d2dc39"* ]] || {
  echo "Expected Aeneas nightly-2026.12.06-7d2dc39" >&2
  exit 1
}
bash generate.sh --check
export RUSTUP_TOOLCHAIN=nightly-2026-11-25
out=$(mktemp -d "$PWD/target/bracket-model.XXXXXX")
CARGO_PROFILE_DEV_OVERFLOW_CHECKS=true "$bundle/charon" cargo --preset=aeneas \
  --sysroot=default --no-dedup-serialized-ast \
  --start-from crate::reference_label::scan_reference_brackets --dest-file="$out/scanner.llbc"
node --input-type=module - "$out" <<'JS'
import { readFileSync, writeFileSync } from 'node:fs'
const bindings = JSON.parse(readFileSync('bindings.json', 'utf8'))
bindings.exports = { scan_reference_brackets: bindings.exports.scan_reference_brackets }
writeFileSync(process.argv[2] + '/bindings.json', JSON.stringify(bindings))
JS
"$vetch/target/emitter/debug/llbc-emit-js" "$out/scanner.llbc" "$out/focused.mjs" "$out/bindings.json"
"$bundle/aeneas" -backend lean "$out/scanner.llbc" -dest "$out" -namespace CopseModel
extract() {
  sed -n '/^function \$rust_scan_reference_brackets(/,/^}/p' "$1"
}
extract "$out/focused.mjs" > "$out/brackets.mjs"
extract generated/core.mjs > "$out/package.mjs"
cmp "$out/brackets.mjs" "$out/package.mjs"
cp Brackets.lean LabelBridge.lean "$out"
cd "$out"
lake="$bundle/backends/lean/.lake"
export LEAN_PATH="$out:$lake/build/lib/lean"
for dep in "$lake"/packages/*/.lake/build/lib/lean; do
  export LEAN_PATH="$LEAN_PATH:$dep"
done
for module in Scanner Brackets LabelBridge; do
  lean -DwarningAsError=true -o "$module.olean" "$out/$module.lean" | tee "$module.log"
done
grep -Fxq "'LabelBridge.extracted_agrees' depends on axioms: [propext, Classical.choice, Quot.sound]" LabelBridge.log
