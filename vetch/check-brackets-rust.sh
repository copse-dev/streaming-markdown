#!/usr/bin/env bash
# The checked package and Aeneas read the same full LLBC. The theorems
# cover only the bracket loop and the footnote opener predicate.
set -euo pipefail
cd "$(dirname "$0")"
bundle=$(cd "${AENEAS_BUNDLE:?set AENEAS_BUNDLE to the pinned bundle}" && pwd)
[[ $("$bundle/aeneas" -version) == *"nightly-2026.12.06-7d2dc39"* ]] || {
  echo "Expected Aeneas nightly-2026.12.06-7d2dc39" >&2
  exit 1
}
bash generate.sh --check
out=$(mktemp -d "$PWD/target/bracket-model.XXXXXX")
"$bundle/aeneas" -backend lean "$PWD/target/emit/core.llbc" -dest "$out" -namespace CopseModel
sed -n '/^function \$rust_scan_reference_brackets(/,/^}/p' generated/core.mjs > "$out/brackets.mjs"
sed -n '/^function \$rust_hold_open(/,/^}/p' generated/core.mjs > "$out/opener.mjs"
cp Brackets.lean LabelBridge.lean Opener.lean "$out"
cd "$out"
lake="$bundle/backends/lean/.lake"
export LEAN_PATH="$out:$lake/build/lib/lean"
for dep in "$lake"/packages/*/.lake/build/lib/lean; do
  export LEAN_PATH="$LEAN_PATH:$dep"
done
for module in Core Brackets LabelBridge Opener; do
  lean -DwarningAsError=true -o "$module.olean" "$out/$module.lean" | tee "$module.log"
done
grep -Fxq "'LabelBridge.extracted_agrees' depends on axioms: [propext, Classical.choice, Quot.sound]" LabelBridge.log
grep -Fxq "'Opener.extracted_agrees' depends on axioms: [propext, Classical.choice, Quot.sound]" Opener.log

# The changed mask accepts one backslash. Reject even a one-byte drift.
mkdir negative
cp Opener.lean negative/
sed 's/slashes \& 1/slashes \& 2/' opener.mjs > negative/opener.mjs
if lean -DwarningAsError=true "$out/negative/Opener.lean" >negative/rejected.log 2>&1; then
  echo 'Opener proof accepted the changed mask' >&2
  exit 1
fi
grep -q 'rfl.*failed' negative/rejected.log
