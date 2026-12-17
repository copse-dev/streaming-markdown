# Opt-in Rust streaming core

The normal `npm run build` uses the TypeScript implementation in
`src/stream-core.ts`. The private staging build substitutes just that module
and adds Vetch's emitted ES modules. Both builds use Copse's existing entry
points, config and tests. No runtime flag, Wasm, compiler or new dependency
is required by the consumer. To switch back, use the normal package.

## Run the comparison

From the package root with the locked dependencies installed and Node 21+
(tested with 24.22.1), run the following in order. The GFM fixture download
is optional for offline runs. Omitting it on a new checkout skips GFM.

```sh
npm run check:gfm-spec
npm run typecheck
npm run test:vetch
npm test
npm --prefix vetch/target/package test
npm run size
npm --prefix vetch/target/package run size
E2E_REQUIRE_BROWSER=1 npm run test:e2e
E2E_REQUIRE_BROWSER=1 npm --prefix vetch/target/package run test:e2e
npm run test:vetch:browser
```

`test:vetch` rebuilds both copies and compares each update in jsdom.
It also compares scanner events at every CommonMark prefix, three seeded
partitions per example and rewrites of lists, code, quotes and footnotes.
The scanner assertions include the exact sealed tokens, offsets, reset
signals and ordered definition views. The preview tests alternate snapshots
and clear returned maps to check that the next seal still reports the correct
delta. They cover both namespaces, duplicate labels and unpaired surrogates.
The inline tests compare every start offset on short inputs, including
backtick runs and lone surrogates. They also compare masks, pending holds,
escape handling and rendered code. Long runs check the 16-bit boundary.
For pending footnotes, set `VETCH_NATIVE_HOLD=1` with `npm run test:vetch`
to compare the native forward fold, Rust predicates, emitted adapter and
shipping scanner. Tests split every prefix under five masks and both gates.
At each update the adapter finds literal candidates again. Rust checks the
current opener mask and backslash parity. Only the last eligible opener
matters because a later release also invalidates every earlier one.
A weak key for the current render owner remembers one checked label prefix.
The adapter compares UTF-16 units exactly before resuming. A mismatch starts
at the selected opener's label. Configuration, EOF and callbacks stay in the
host. Literal search and prefix comparison can still cost linear time.

For scanner timings, set `VETCH_REFERENCE_DIST` to shipping `dist` and
`VETCH_PREVIOUS_DIST` to the staged `dist` from #332. Then run
`node vetch/bench-pending-footnote.mjs` after building both local entries.

Reference-label tests cover bracket escape parity, UTF-16 edge cases and
whitespace, bounded chunk seams, first-wins definitions and exact URLs.
The payload tests compare both the definition and inline-link paths, including
escapes, EOF, split delimiters, long inputs and custom entity decoder calls.

To use an independent oracle, set `VETCH_REFERENCE_DIST` to the absolute
`dist` directory of an unmodified TypeScript checkout before running
`npm run test:vetch` and `npm run test:vetch:selection`. Then run
`node vetch/check-footnotes.mjs` from the package root with the pinned
Rust toolchain installed. It enumerates all four line kinds through seven
events, checks native Rust against the original first token, and runs the
staged module at every event boundary. The held-out tests separately split
the original strings, including CRLF, surrogate pairs and indentation.

With the same independent build, `node vetch/check-normalization.mjs`
compares native Rust, the staged JS module and the shipping keys. The two
Rust paths take raw UTF-16 units. The corpus includes every unit, lone
surrogates, split pairs, escaped punctuation and case expansions.

For a standalone opt-in build, run `npm run build:vetch`. It recreates
`vetch/target/package` from source. For a local consumer test, run
`(cd vetch/target/package && npm pack --pack-destination ..)`. The private
package keeps the same name and version. Do not distribute it as a release.

The browser checks use Playwright's Chromium or `CHROMIUM_BIN`. The two
copies on the differential page share a host-supplied Trusted Types policy
because the CSP permits each policy name once. Each separate e2e run also
exercises the package default policy. Tests compare exact streamed strings,
at-rest HTML, live DOM and the identity of a settled heading while streaming. They also
compare repeated finish calls, resuming and replacing the finished text.
The live DOM suite additionally compares every mutation, DOM node lifetime
and selection across real updates, including late definitions, footnotes,
fences, math, tables and rewinds. It requires the settled heading text and
selection to survive independently in both builds. Separate scenarios place
a backwards selection inside the visible reference before a definition arrives.
On both patched builds the test selects once and checks the original Text,
its paragraph, both selection endpoints and the selected word on every
update and finish. Separate traces exercise a resolved link changing its
destination, rewinding to literal text, and resuming after EOF at every
UTF-16 prefix of six payloads. The escaped-label case keeps the selection
in a heading while following the committed label node through resolution.

Both builds share the DOM adapter. Native `Element.moveBefore` lets it
move a label without disconnecting it. Chromium and Firefox reset range
endpoints during that move, so the adapter restores the original anchor and
focus in their original order. One formatted label is supported when its
contents are already complete sibling nodes between the bracket text nodes
and match the sanitized link children exactly. The same nodes move back on
rewind. Corrections to href or title reuse the existing link if the rendered
contents and all other attribute values match. This works without atomic
movement. A change in host routing attributes still replaces the link.

On engines without atomic moves the adapter uses `insertBefore` on the
same nodes. This briefly disconnects them. For a formatted label it restores
a single range only when a moved subtree contains an original endpoint,
both original Text nodes are connected and the move disturbed the selection.
The other endpoint can be in a different paragraph. For a plain label the
same Text must also lose or regain the literal brackets and surrounding
text, so offsets are translated only for a selection inside the label.

Multiple links, partial text at the edges of formatted labels, changed label
content and multi-range selections still use positional reconciliation.
The guarantee starts at committed text and ends if the paragraph is deleted.

### Cross-engine checks

After comparing the two builds, install the browsers matching Playwright
and run the following from the package root.

```sh
npx --no-install playwright-core install firefox webkit chromium
npm run test:vetch:selection
```

The test sets a backward selection from offset 4 in the italic word to
offset 1 in the bold word. It holds references to both original text nodes,
the intervening text and both formatting elements. One example starts with
`See [**field** and *guide*][g] now.\n\nAfter.\n\n` and appends
`[g]: /one` a character at a time. Finish, correct to `/two`, rewind to
the original paragraph, finish, append the definition with a newline and
finish twice. Repeat with the link at either or both paragraph edges.

The late-title cases start with
`# Fixed\n\nSee [**field** and *guide*][g].\n\nAfter.\n\n[g]: https://example.org/a\n`.
They cover neutral and workspace decoration, both with the default sanitizer
(which drops title) and a host explicitly allowing title. The heading and
suffix paragraph must retain their text and element identities at every step.
A mutation observer also rejects removal or rewriting of those text nodes.

All 392 frames compare serialized DOM and visible text to the control.
Every finish also compares to static output. The 28 title correction frames
and 16 href edits require both original endpoints on every engine.
Appending ` \t"guide 😀 &amp; more"` one UTF-16 unit at a time temporarily
withdraws the link at the closing quote, before a terminating newline.
Finish resolves it again. Original label nodes, backward endpoints and
direction must survive every frame, including this transition.

The harness compares child-list removal records with calls to native
`moveBefore` and `insertBefore`. Atomic moves also emit removal records.
In WebKit 27.2 the 44 transitions each reinsert three original siblings.
Chromium and Firefox use 132 atomic moves and also run the same 392 frames
with `moveBefore` disabled. The test rejects character-data writes to the
three formatted label texts. Separate cases check forward selections,
cross-paragraph selections, carets, plain text and zero selection writes
for unrelated selections, empty selections and changed labels.

An additional 457 frames select backward from a code span containing a
literal `]` into emphasis nested in bold. Each UTF-16 prefix of a late
definition gets both an update and a finish. The cases split escaped
brackets, surrogate pairs and CRLF, then change the destination, rewind
and finish twice. They check Text identity and writes independently of
the static and live output comparisons.

### Independent TypeScript comparison

To run the comparisons against an independent build, set
`VETCH_REFERENCE_DIST` to that build's dist directory. For example, after
running `npm run test:vetch`, build a clean checkout of the shipping version
with its locked dependencies and run the following from this checkout.

```sh
export VETCH_REFERENCE_DIST=/path/to/clean-checkout/dist
node --import tsx --test vetch/payload.test.mjs
npm run test:vetch:browser
npm run test:vetch:selection
```

The normal comparison uses the package's TypeScript build and compares
every trace channel. When comparing with an earlier shipping build, the
harness reports frames with lost selections or disconnected selected text.
After the first observed loss in a scenario, mutation sequences and generated
node IDs can differ. It continues to check HTML, visible text and both string
routes against the control and enforces label identity and selection on the
patched side. A missing module in an explicitly selected directory fails
the test. This exercises the public
browser renderer, not the Electron application or its host decorations.

## Regenerate

The emitted JS is checked in, so both builds and all comparison tests
work with the package dependencies alone. Regeneration currently requires
the unpublished string-keyed BTreeMap change in
[Vetch](https://github.com/jonathanKingston/vetch) at
`a8641b283560497173e3e3f31e17ac4a2b9fa8e4` (based on `b92b024a`).
This is a draft dependency. A fresh upstream Vetch clone cannot regenerate
these artifacts until that compiler change is available. The native Rust
tests run independently with `cargo test --locked --manifest-path vetch/Cargo.toml`.

Follow that revision's quickstart for Rust nightly 2026-11-25, Lean 4.36.0 and the Aeneas bundle
with Charon `e24d723784bbaf54f33165d3b50ef1fe056de168`.

```sh
export VETCH_DIR=/path/to/vetch
export AENEAS_BUNDLE=/path/to/directory/containing/charon
npm run generate:vetch -- --check
```

This runs native Rust tests and compares the generated module, TypeScript
declarations and scalar runtime byte for byte. Omit `-- --check` to update
the checked-in artifacts after a Rust change. Run the comparison above again.
These are executable checks. This integration has no end-to-end Lean proof.

### Optional Lean check for the bracket loop

With Lean 4.36.0 on PATH, run `node vetch/check-brackets.mjs` after the
regeneration check. It extracts the complete emitted
`$rust_scan_reference_brackets` function and loads it with `include_str`.
`Brackets.lean` defines a small program with a printer and interpreter.
The kernel checks that the printer reproduces the extracted text exactly
and that interpreting this program agrees with a recursive specification
on every finite input list, initial depth and escape flag. This includes
the first matching delimiter, unfinished input and checked depth overflow.

The theorem assumes valid arguments after the guards, stable bytes, exact
integer operations within u32 bounds and the specified scalar helpers.
The JS engine, Rust extraction, host projection, chunk assembly and DOM
behavior remain outside it. The negative check changes the escape test
from 92 to 90 in a disposable copy. The mutated JS closes at offset two
on bytes `[92, 93]` at depth one with no pending escape. The original
stays open, and the mutated function fails the kernel's text equality.

### Connection to extracted Rust

With the pinned tools above, Aeneas nightly-2026.12.06-7d2dc39 and its
Lean backend dependencies built under `$AENEAS_BUNDLE/backends/lean/.lake`,
run `bash vetch/check-brackets-rust.sh`. The script checks the full generated
package and feeds the exact same full Charon LLBC to Aeneas and Vetch.
It loads the emitted bracket function from the checked package and checks
`LabelBridge.extracted_agrees` against the extracted Rust model.

On every byte slice of length at most `u32::MAX`, every initial u32 depth
and either escape flag, both models agree on the end, depth and escape
flag or checked overflow. The proof distinguishes overflow from other
errors and divergence. Both theorems use only `propext`, `Classical.choice`
and `Quot.sound`. Charon and Aeneas extraction, JS execution and scalar
helpers, byte projection, chunk assembly, footnotes and rendering remain
outside the proof. The generated crate elaborates with external string and
map declarations. These operations are axioms in the model. Neither bracket
theorem depends on them. Elaboration alone establishes no parser equivalence.

The same check runs `Opener.extracted_agrees` on the emitted footnote
opener function. For each valid Boolean mask and u32 slash count, the
extracted Rust predicate and the interpreter for its byte-matched JS agree
that an opener must be unmasked and preceded by an even run. This assumes
the specified JS bitwise semantics and successful primitive guards. It does
not cover how the adapter finds candidates, builds masks or reuses a cursor.
Changing the emitted bit mask from 1 to 2 must fail the exact-text check.

## State and limits

* Each DOM renderer retains its previous line-split input. The string path
  starts fresh. A changed prefix restarts the scan. Only LF seals a line,
  including in CRLF. An isolated CR stays pending. The host encodes at most
  65,536 JS code units per chunk. Rust counts UTF-16 units in valid UTF-8
  from TextEncoder. The host slices the original string, preserving lone and
  split surrogates. State offsets and insertion counters are checked u32.
* The block tokenizer reads indentation through the core. Rust advances
  spaces and tabs to four-column stops from an absolute starting column.
  Only the leading ASCII whitespace contributes to the consumed count.
  The host encodes windows of up to 64 UTF-16 units, or four when stripping
  a code indentation level. Text after the run is sliced from the original
  string. The fast path for a line without indentation needs no encoding.
* The Rust inline scanner finds the first complete backtick run at or
  after the requested offset and the next run of the same width. Zero
  width means no opener. Zero close with a positive width means the run
  is still open. A lookup can start inside a run. The host projects one
  clamped byte per UTF-16 code unit only when the text contains a backtick.
  This uses the same conversion as link windows, including projecting
  U+2028 and U+2029 to CR. Only ASCII backticks affect a code run.
  Each pass owns its bytes across lookups, independent of link scratch space.
  Clamping avoids treating a non-ASCII low byte as punctuation. Escapes,
  autolink priority, masking and slicing the original text remain in the
  host. An unfinished span can be rescanned after an edit.
* The tokenizer checks thematic breaks in Rust after the host identifies a
  candidate line and skips at most three ASCII spaces. Rust checks that at
  least three identical markers appear and only ASCII spaces or tabs separate
  them. The tokenizer still owns block precedence, including setext headings,
  list interruptions and preserving provisional lines while streaming.
* One list-marker classifier replaces four tokenizer patterns. Rust reads at
  most the first 14 UTF-16 units, enough for three leading spaces, nine
  digits, a marker and its following separator. Marker consumption is ASCII
  only. The adapter remembers one valid marker-plus-space/tab prefix, never
  retaining the rest of the line or reusing a marker that ended at EOF.
  The host still determines whether the rest is empty, expands
  indentation beyond the marker and decides what can interrupt a paragraph.
* For each scanner pass the host classifies only the unsealed suffix in
  a fresh Uint8Array, one byte per token. It remembers the preceding
  nonblank kind even when open code precedes a blank (CommonMark 85).
  Rust tracks the last candidate and safe token counts. A blank after
  a list item, indented code, quote or footnote waits for a complete
  nonblank, including when the block absorbed its trailing blank. The
  returned count indexes the original tokens for exact JS offsets.
* A footnote starts with a nonzero exclusive end. Rust keeps that end
  through tentative blanks, advances through an indented continuation,
  and accepts lazy text only with no intervening blank. Zero stops the
  scan. TypeScript classifies each line, slices content and builds tokens.
  Each sealed block that can extend across blanks depends on the token
  that confirmed the break. Both builds guard this first forming token on
  rewrites without sealing it. The entire token matters because removing
  a table separator alone can reopen an ordered list. A change to any part
  of that token can now trigger a conservative scanner reset. Append-only
  snapshots keep the same offsets and use one prefix comparison.
  The browser test retains a shipping counterexample. Replacing three
  spaces before outside text with a tab can leave that text in a separate
  code block at finish. In that frame the oracle is the shipping build's
  fresh render. Both candidates must put the text inside the footnote.
* Each scanner owns independent Rust `BTreeMap<String, u32>` indexes for
  references and footnotes. Each generated token refers to a private JS Map
  in the emitting module. Only lookup, membership and updates are used.
  Ordered traversal of a Rust BTreeMap is outside the compiler subset.
  The first sealed definition gets a one-based insertion handle. A duplicate
  returns zero. Checked addition precedes insertion. Actual capacity also
  depends on JS string, Map, array and memory limits.
* Rust classifies the 25 ECMAScript whitespace and line terminator units.
  The state starts at zero, holds an internal gap at one, copies at two
  and inserts a space before copying at three. A trailing gap never emits.
  The host slices the original runs and applies the shipping whole-string
  lower-then-upper case conversion. It still handles escaped punctuation
  and entity callbacks before key normalization. No Unicode normalization
  form or locale conversion is added.
* The host uses JSON string quoting for every normalized label. This keeps
  lone surrogates, literal escapes and the replacement character distinct
  at Vetch's checked `&str` boundary, which uses `String.prototype.isWellFormed`.
  Typed payloads remain in host arrays in insertion order.
* Rewriting a sealed prefix replaces both indexes. For each distinct
  suffix key, Rust's `definition_slot` checks whether an earlier sealed
  label shadows it. Preview mode returns zero for a shadowed label and
  the next available handle otherwise, without reserving a slot. Only
  commit mode inserts it. The host uses the preview result as a predicate
  and builds a detached Map in source order. Each view copies all sealed
  rows and quotes the suffix keys. Normalization, token collection and
  deduplication within the suffix remain TypeScript.
* Rust balances bracketed labels in references, inline links and images.
  Depth one starts after the opener. Depth zero checks raw label content
  for either unescaped bracket. Each disjoint window carries at most 64
  UTF-16 units. The scanner returns the exclusive end relative to that
  window, or zero with the next depth and pending escape flag. The host
  passes a byte per unit using the same projection as destinations. It
  masks rendered code, autolink and image ranges only on the inline route.
  The sorted range cursor advances once per range. The original JS string
  supplies the returned text and JavaScript keeps the whitespace rule.
* Rust scans the destination and title boundaries for reference definitions
  and inline links. A zero end is invalid unless the scanner requests a
  longer prefix. The host starts with up to 64 UTF-16 units and doubles
  on demand. Total projection work is linear in the token length plus
  the initial window. A clamped byte per unit preserves ASCII delimiters.
  U+2028 and U+2029 map to CR for JavaScript's escaped title rule. Only the
  original string is sliced. Windows up to 384 units reuse a private buffer
  during synchronous calls. No callback runs with a borrowed window.
* Rust scans gaps before a reference destination and before a possible
  title. It returns both the gap width (at most one LF) and the first clean
  line end. A zero line means a dirty tail except for empty input at EOF.
  A window ending inside whitespace requests more input. This lets the
  host keep the destination on a malformed next-line title but reject a
  dirty same-line title. Escape decoding, entity callbacks and inline
  padding remain in TypeScript. The bare destination EOF rule follows the shipping parser,
  including open parentheses that would fail with trailing whitespace.

## Related work

* [Copse #126](https://github.com/copse-dev/streaming-markdown/pull/126)
  introduced the provisional boundary rule for lists and blockquotes.
* [Vetch #166](https://github.com/jonathanKingston/vetch/pull/166) proves
  chunk independence for a separate heading-marker counter.
* [Vetch #350](https://github.com/jonathanKingston/vetch/pull/350) is the
  merged base for String, Vec and Option handling in the default emitter.
* [Vetch #344](https://github.com/jonathanKingston/vetch/pull/344) is a
  separate experimental CommonMark parser. Its block, inline and reference
  cases are useful comparisons. Its bounded word storage and whole-document
  render do not implement the incremental Copse API.
* [Vetch #352](https://github.com/jonathanKingston/vetch/pull/352) covers byte
  vectors and [#357](https://github.com/jonathanKingston/vetch/pull/357)
  covers closures and Option combinators. Neither is needed for this build.

## Remaining TypeScript parser transitions

| Risk | State still in TypeScript | Failure to guard against |
| --- | --- | --- |
| High | Snapshot invalidation, sealing events and active-tail restart | A correction reopens a committed definition or leaves stale offsets. |
| High | Definition starts, escapes, Unicode casing, duplicate order and payload ownership | A late duplicate changes which reference or footnote resolves. |
| High | List indentation, lazy quote continuation and paragraph interruption | A partial marker changes a preceding container or setext heading. |
| High | Inline pending links, emphasis, strike and footnote holds | Escapes, code spans or EOF release the wrong text. |
| Medium | Table delimiter lookahead, math and extension switches | A partial row or optional syntax changes block precedence. |

## Port checklist

- [x] Incremental LF boundary and UTF-16 offsets in emitted JS.
- [x] Rust-owned label indexes and first-wins handles for both definition kinds.
- [x] Promote safe blank boundaries over the unsealed suffix in Rust.
- [x] Decide footnote continuation across tentative blank runs in Rust.
- [x] Count indentation and strip four columns for code, footnotes, quotes and lists.
- [x] Match closed and pending inline code delimiters in Rust.
- [x] Track unfinished inline footnote references in Rust.
- [x] Classify thematic breaks without changing setext or list precedence.
- [x] Classify ordered and bullet list markers, including streaming prefixes.
- [x] Recognize opening and closing backtick/tilde fences in Rust. The host
      maps ECMAScript whitespace, slices info strings, and retains language
      decoding and rendering.
- [ ] Move remaining block and inline tokenization and token classification into Rust.
- [x] Check provisional labels against the sealed indexes in Rust without mutation.
- [x] Balance nested labels and carry escape state in the emitted scanner.
- [x] Scan reference and inline destinations and titles with the emitted parser.
- [x] Scan reference whitespace and title rollback boundaries in Rust.
- [x] Collapse label whitespace and discard leading and trailing gaps in Rust.
- [ ] Move remaining definition parsing, within-suffix deduplication and payload storage.
      Preserve the host's Unicode casing and escape rules.
- [ ] Port string rendering and escaping with the same conformance baselines.
- [ ] Emit typed DOM updates. Keep DOM lifecycle, React and callback execution in host adapters.
- [ ] Port extension decisions for tables, alerts, math, diagrams and highlighting.
- [x] Run differential, browser, full suite and existing size gates for this slice.
      Repeat at each step. No budget increase is assumed.
