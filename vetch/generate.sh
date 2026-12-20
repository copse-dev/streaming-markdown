#!/usr/bin/env bash
# Pinned, single-binary variant of Vetch tools/compile_crate.sh.
set -euo pipefail
cd "$(dirname "$0")"
vetch=$(cd "${VETCH_DIR:?set VETCH_DIR to a Vetch checkout}" && pwd)
bundle=$(cd "${AENEAS_BUNDLE:?set AENEAS_BUNDLE to the pinned Charon directory}" && pwd)
pin=a8641b283560497173e3e3f31e17ac4a2b9fa8e4
[[ $(git -C "$vetch" rev-parse HEAD) == "$pin" ]] || { echo "Expected Vetch $pin" >&2; exit 1; }
git -C "$vetch" diff --quiet HEAD -- emitter crates proof rust-toolchain.toml lean-toolchain
export RUSTUP_TOOLCHAIN=nightly-2026-11-25
[[ $("$bundle/charon" toolchain-version) == "$RUSTUP_TOOLCHAIN" ]]
[[ $("$bundle/charon" version) == *e24d723784bbaf54f33165d3b50ef1fe056de168* ]]
out=$PWD/target/emit
mkdir -p "$out"
cargo test --locked
CARGO_PROFILE_DEV_DEBUG=0 CARGO_INCREMENTAL=0 cargo build --locked --bin llbc-emit-js \
  --manifest-path "$vetch/emitter/Cargo.toml" --target-dir "$vetch/target/emitter"
(
  cd "$vetch"
  [[ $(lean --version) == *"version 4.36.0,"* ]]
  export LEAN_PATH="$out"
  for module in ScalarEmitter LlbcCheckedAdd ScalarBranching; do
    lean --root=proof -o "$out/$module.olean" "proof/$module.lean" > /dev/null
  done
  lean --run proof/ScalarEmitMain.lean > "$out/scalar.mjs"
)
CARGO_PROFILE_DEV_OVERFLOW_CHECKS=true "$bundle/charon" cargo --preset=aeneas \
  --sysroot=default --no-dedup-serialized-ast --dest-file="$out/core.llbc"
"$vetch/target/emitter/debug/llbc-emit-js" "$out/core.llbc" "$out/core.mjs" bindings.json
mkdir -p generated
for file in core.mjs core.d.mts scalar.mjs; do
  if [[ ${1:-} == --check ]]; then
    diff -u "generated/$file" "$out/$file"
  else
    cp "$out/$file" "generated/$file"
  fi
done
