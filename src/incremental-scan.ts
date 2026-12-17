// Incremental block tokenization + definition scanning (#30), and the
// sealed-block event stream of ADR 0004 Phase 1 (`advance`).
//
// Streaming used to re-run three pure-string scans on every update:
// `tokenizeBlocks` over the full content, and the link-reference / footnote
// definition collections over the committed prefix on every commit. Each is
// O(prefix) per call, which keeps total streaming cost Θ(n²) even after the
// DOM layer became O(tail) per commit (issue #21 limitation K).
//
// `IncrementalSourceScanner` makes both scans resume from a saved offset. The
// stream is append-only in the common case, so everything before a *safe
// boundary* can never re-tokenize differently:
//
//   A safe boundary sits at the end of a COMPLETE `blank` token. When the
//   nearest preceding non-blank token is not a `list_item`, `indented_code`,
//   `blockquote`, or `footnote_def` — the kinds whose single token can extend
//   backward across blank lines (an indented continuation joins the previous
//   list item; indented code merges across blanks; blockquote/footnote tokens
//   continue across blank runs) — the blank is sealed by the tokenizer and safe
//   immediately: lazy paragraph continuation, setext underlines, and table rows
//   cannot cross a blank line, and an open fence swallows blank lines into its
//   own token so no blank *token* can exist inside one.
//
//   After one of those extendable kinds the blank is only safe once a later
//   COMPLETE (newline-terminated) non-blank token appears (#111). While the
//   extendable container is still the open tail, an append can retroactively
//   pull the blank into it (a loose-list interior blank, a lazy continuation,
//   an indented-code gap), so freezing there would diverge from a fresh scan.
//   A terminated block downstream freezes every earlier break decision, proving
//   the blank a real separator — so long lists/quotes stop re-tokenizing from
//   their container top on every update while interior blanks stay correct.
//
// Tokenizing the suffix from a safe boundary therefore yields byte-identical
// tokens to tokenizing the whole string and slicing — verified exhaustively by
// the equivalence tests. Link-reference definitions cannot span a blank line
// either (CommonMark), and `collectLinkReferenceDefinitions` tokenizes its
// input from a line start, so the definition map is the cached prefix map
// merged first-definition-wins (#544) with a suffix scan.
//
// Rewrites (message regeneration/edit) are caught the same way the frozen DOM
// guards them: the retained safe prefix must remain a byte prefix of the new
// source (a memcmp), else the cache resets and the scan starts over — correct,
// just not incremental for that update.
import {
  collectFootnoteDefinitions,
  collectLinkReferenceDefinitions,
  tokenizeBlocks,
  type BlockToken,
} from './block-tokenizer.ts'
import { canExtendAcrossBlank } from './boundary-input.ts'
import { advanceSafeBoundary, createDefinitions } from './stream-core.ts'
import { sealDefinitions, type Collector, type DefinitionIndex } from './definition-index.ts'
import { type FootnoteDefinitionMap } from './footnotes.ts'
import { type LinkReferenceMap } from './link-references.ts'

/**
 * One {@link IncrementalSourceScanner.advance} step — the sealed-block event
 * stream of ADR 0004 Phase 1. Everything before the safe boundary is *sealed*:
 * no future append can re-tokenize it differently, so a consumer may act on it
 * exactly once (render-once, definition collection, …). Everything after it is
 * *forming* and is replayed on every advance.
 *
 * Within one append-only stream the events are monotone: each token is
 * reported in `sealed` exactly once, in document order, and `formingFrom`
 * never retreats. A non-append snapshot (rewrite/retreat) sets `reset` — all
 * previously emitted events are void and the consumer must rebuild.
 */
export interface ScanAdvance {
  /**
   * All tokens of the snapshot — byte-identical to `tokenizeBlocks(source)`.
   * The array is the scanner's live buffer, valid only until the next
   * `advance`/`tokenize` call on the same scanner (which truncates and extends
   * it in place — copying it per update was a measured super-linear
   * long-document term, ADR 0004 Phase 3). Slice it to retain a snapshot; the
   * token OBJECTS are immutable and safe to hold.
   */
  tokens: BlockToken[]
  /** Tokens sealed by THIS advance (fire-once, document order). */
  sealed: BlockToken[]
  /** Index into {@link tokens} where the forming (unsealed) region begins. */
  formingFrom: number
  /** Link-reference definitions sealed by this advance (labels new to the sealed map). */
  sealedLinkRefs: LinkReferenceMap
  /** Footnote definitions sealed by this advance (labels new to the sealed map). */
  sealedFootnoteDefs: FootnoteDefinitionMap
  /** The snapshot was not an append of the previous one; the cache restarted. */
  reset: boolean
  /**
   * Source offset of the safe boundary AFTER this advance. Contract for
   * consumers (ADR 0004 Phase 2): every future `advance` on this scanner
   * either byte-verifies that its source still begins with these
   * `verifiedUpTo` bytes, or reports `reset: true`. A renderer whose frozen
   * boundary sits at or below this offset can therefore trust its frozen
   * source across the next non-reset advance without re-running its own
   * O(prefix) byte comparison — the per-update prefix check becomes the
   * scanner's, paid once.
   */
  verifiedUpTo: number
}

/**
 * Incremental tokenizer + definition scanner for one growing source string
 * (the raw stream, or the committed prefix). Feed it monotonically growing
 * snapshots via {@link tokenize} or {@link advance}; non-append-only snapshots
 * are detected and reset the cache.
 */
export class IncrementalSourceScanner {
  #tokens: BlockToken[] = []
  /** Cached tokens `[0, safeTokenCount)` are final for any future suffix. */
  #safeTokenCount = 0
  /** Source offset of the safe boundary; scans resume here. */
  #safeOffset = 0
  /** Rewrites must preserve the sealed prefix and any confirming token. */
  #guardEnd = 0
  #safePrefix = ''
  /** Nearest non-blank kind before the safe boundary (boundary-rule input). */
  #lastNonBlankKind: BlockToken['kind'] | null = null
  /** First-wins definitions found in the sealed prefix [0, safeOffset). */
  #definitions = createDefinitions()
  /**
   * The exact source of the latest {@link advance} — lets the definition views
   * ({@link linkRefs} / {@link footnoteDefs}) reuse `tokens` for their suffix
   * scans instead of re-tokenizing the tail a second (and third) time per
   * commit, which showed up in the #154 code-block scaling guard.
   */
  #lastSource = ''
  /**
   * Diagnostic: total characters actually re-tokenized across all calls. The
   * #30 invariant is that this stays O(n) over a whole append-only stream —
   * a deterministic, timing-free regression test reads it.
   */
  scannedChars = 0
  /**
   * Diagnostic: number of full-prefix rewrite-guard comparisons (`startsWith`)
   * actually executed. The long-document invariant (ADR 0004 Phase 3) is at
   * most ONE per scanner call — the definition views must ride {@link advance}'s
   * verification via the `source === lastSource` identity fast path instead of
   * re-running their own. Each check is O(prefix), so a second one per call
   * showed up as a super-linear term on multi-hundred-kB streams.
   */
  prefixChecks = 0
  /** Diagnostic: total bytes those rewrite-guard comparisons scanned (informational). */
  prefixBytesCompared = 0
  /**
   * Diagnostic: suffix tokens built across all advances. O(new bytes) per
   * append-only stream while the safe boundary tracks the tail — the token
   * companion to {@link scannedChars}, read by the Phase 3 doubling guard.
   */
  suffixTokensScanned = 0

  #resetCache(): void {
    this.#tokens = []
    this.#safeTokenCount = 0
    this.#safeOffset = 0
    this.#guardEnd = 0
    this.#safePrefix = ''
    this.#lastNonBlankKind = null
    this.#definitions = createDefinitions()
    this.#lastSource = ''
  }

  /**
   * Tokenize `source`, reusing every token before the safe boundary. The
   * result is byte-identical to `tokenizeBlocks(source)`.
   */
  tokenize(source: string): BlockToken[] {
    return this.advance(source).tokens
  }

  /**
   * Tokenize `source` and report the sealed-block delta (ADR 0004 Phase 1).
   * `tokens` is byte-identical to `tokenizeBlocks(source)`; `sealed` are the
   * tokens the safe boundary advanced past since the previous call, together
   * with the definitions those tokens sealed. See {@link ScanAdvance} for the
   * monotonicity contract.
   */
  advance(source: string): ScanAdvance {
    let reset = false
    this.prefixChecks++
    // `guardEnd` === `safePrefix.length` by invariant — counting via the int
    // field, because reading `.length` off the sliced string here measured a
    // 55% Chromium slowdown (it knocks `startsWith` off its fast path).
    this.prefixBytesCompared += this.#guardEnd
    if (!source.startsWith(this.#safePrefix)) {
      this.#resetCache()
      reset = true
    }

    const suffix = source.slice(this.#safeOffset)
    this.scannedChars += suffix.length
    const suffixTokens = tokenizeBlocks(suffix)
    this.suffixTokensScanned += suffixTokens.length
    // Rebuild IN PLACE: truncate to the sealed prefix and append the shifted
    // suffix. `slice(0, safeTokenCount).concat(...)` here copied every sealed
    // token object reference per update — O(total blocks) churn per update,
    // one of the measured super-linear long-document terms (ADR 0004 Phase 3).
    // The returned array is therefore only valid until the next
    // `advance`/`tokenize` call (see {@link ScanAdvance.tokens}).
    const tokens = this.#tokens
    tokens.length = this.#safeTokenCount
    if (this.#safeOffset === 0) {
      for (const t of suffixTokens) tokens.push(t)
    } else {
      for (const t of suffixTokens) {
        tokens.push({
          kind: t.kind,
          status: t.status,
          start: t.start + this.#safeOffset,
          end: t.end + this.#safeOffset,
        })
      }
    }

    // Advance the safe boundary for the NEXT call, folding the newly-safe
    // region's link-reference and footnote definitions into the cached maps
    // (first-wins; both cut points are blank boundaries, which no definition
    // can span — a footnote def that COULD extend across the blank blocks the
    // boundary from advancing in the first place, see canExtendAcrossBlank).
    const advanced = advanceSafeBoundary(
      source,
      tokens,
      this.#safeTokenCount,
      this.#safeOffset,
      this.#lastNonBlankKind,
    )
    // These tokens have absolute offsets. Reuse the same slice for the
    // event and both collectors, including the empty-delta fast path.
    const sealed = tokens.slice(this.#safeTokenCount, advanced.tokenCount)
    const sealedLinkRefs = sealDefinitions(
      this.#definitions.links,
      source,
      sealed,
      collectLinkReferenceDefinitions,
    )
    const sealedFootnoteDefs = sealDefinitions(
      this.#definitions.notes,
      source,
      sealed,
      collectFootnoteDefinitions,
    )
    this.#safeTokenCount = advanced.tokenCount
    this.#safeOffset = advanced.offset
    this.#lastNonBlankKind = advanced.lastNonBlankKind
    // NOTE: a `safePrefix += delta` rope here measured ~2× WORSE at 400 kB —
    // `startsWith` flattens the rope (an O(prefix) copy + allocation per
    // update), while V8's `slice` is an O(1) SlicedString view. Keep the slice.
    if (sealed.length) {
      // The token proving that a container ended can itself be edited into
      // a continuation. A table may depend on its second line.
      // Guard the entire first forming token until the boundary advances.
      let i = sealed.length - 1
      while (sealed[i]?.kind === 'blank') i--
      this.#guardEnd = canExtendAcrossBlank(sealed[i]?.kind ?? null)
        ? tokens[this.#safeTokenCount]!.end
        : this.#safeOffset
      this.#safePrefix = source.slice(0, this.#guardEnd)
    }
    this.#tokens = tokens
    this.#lastSource = source
    return {
      tokens,
      sealed,
      formingFrom: this.#safeTokenCount,
      sealedLinkRefs,
      sealedFootnoteDefs,
      reset,
      verifiedUpTo: this.#safeOffset,
    }
  }

  // Reuse the latest tokenization. For alternate snapshots verify the
  // sealed prefix once, then scan only the suffix or fall back to a full
  // scan on mismatch. Neither path mutates the incremental scanner.
  #definitionView<T>(
    source: string,
    index: DefinitionIndex<T>,
    collect: Collector<T>,
  ): ReadonlyMap<string, T> {
    if (source === this.#lastSource) {
      return index.view(collect(source, this.#tokens.slice(this.#safeTokenCount)))
    }
    this.prefixChecks++
    this.prefixBytesCompared += this.#guardEnd
    if (!source.startsWith(this.#safePrefix)) return collect(source)
    return index.view(collect(source.slice(this.#safeOffset)))
  }

  /** First-wins link references in source order, including the forming suffix. */
  linkRefs(source: string): LinkReferenceMap {
    return this.#definitionView(source, this.#definitions.links, collectLinkReferenceDefinitions)
  }

  /** First-wins footnotes in source order, including the forming suffix. */
  footnoteDefs(source: string): FootnoteDefinitionMap {
    return this.#definitionView(source, this.#definitions.notes, collectFootnoteDefinitions)
  }
}
