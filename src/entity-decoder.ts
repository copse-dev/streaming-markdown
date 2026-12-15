/**
 * HTML character-reference decoding (#594), as a pluggable backend.
 *
 * CommonMark decodes the full HTML5 named + numeric character-reference set, but
 * the full named table is ~2,100 entries — as a bundled trie it is ~23 KB gzip,
 * roughly half the core's transfer size, and models overwhelmingly emit only the
 * Latin-1 / typographic / math tail of it. So the default decoder here carries
 * the **252 classic HTML4 named references** (Latin-1 letters, punctuation,
 * currency, fractions, Greek, common math/arrows) plus *all* numeric references
 * (which need no table — they are algorithmic). That covers essentially every
 * entity real markdown contains at ~1 KB instead of ~23 KB.
 *
 * Hosts that need the full HTML5 set pass a decoder via `MarkdownConfig.entityDecoder`
 * (or install one process-wide with `setDefaultConfig({ entityDecoder })`):
 *   - `@copse/streaming-markdown/entities/full` — backed by `entities`
 *     (adds the full table to the bundle; opt in when you want it).
 *   - {@link browserEntityDecoder} — borrows the browser's own parser table via a
 *     detached `<textarea>`, so full coverage costs zero bundle bytes in the DOM.
 * Hosts that just need a few extra names extend the built-in map with
 * `MarkdownConfig.namedEntities` — no full decoder required.
 *
 * The named map values are the HTML5 code points (so `&lang;`/`&rang;` decode to
 * the mathematical angle brackets the full table produces, not their HTML4
 * predecessors); any name present in the built-in map therefore decodes
 * byte-identically to the full decoder.
 *
 * This module is a dependency-free leaf so the inline pipeline, the block
 * tokenizer, and the link/fence helpers can all share one decoder without import
 * cycles or pulling `entities` into the default bundle.
 */

import { activeConfig } from './config.ts'

/** Decodes HTML character references in `text` (strict: a trailing `;` is required). */
export type EntityDecoder = (text: string) => string

// Latin-1 and the Greek alphabet occupy consecutive Unicode positions.
// Split ranges at gaps (notably U+03A2) to keep each name aligned.
function range(first: number, names: string): Record<string, string> {
  const entries: Record<string, string> = {}
  for (const name of names.split(' ')) entries[name] = String.fromCharCode(first++)
  return entries
}

/**
 * The 252 classic HTML4 named references, mapped to their HTML5 code points.
 * This is the default decoder's named set — a spec-defined boundary that covers
 * Latin-1, Greek, and the common typographic/math/currency symbols.
 *
 * @internal Internal data table, not part of the stable v1 surface (#147) and
 * not exported from the package entry since 1.0. Its shape/contents may change;
 * extend the decoder with `MarkdownConfig.namedEntities` rather than reading
 * this directly.
 */
export const BUILTIN_NAMED_ENTITIES: Readonly<Record<string, string>> = Object.freeze({
  quot: '"',
  amp: '&',
  lt: '<',
  gt: '>',
  ...range(
    0xa0,
    'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg ' +
      'macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 ' +
      'frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave ' +
      'Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde ' +
      'Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute ' +
      'acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute ' +
      'icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave ' +
      'uacute ucirc uuml yacute thorn yuml',
  ),
  OElig: 'Œ',
  oelig: 'œ',
  Scaron: 'Š',
  scaron: 'š',
  Yuml: 'Ÿ',
  fnof: 'ƒ',
  circ: 'ˆ',
  tilde: '˜',
  ...range(
    0x391,
    'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho',
  ),
  ...range(0x3a3, 'Sigma Tau Upsilon Phi Chi Psi Omega'),
  ...range(
    0x3b1,
    'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron ' +
      'pi rho sigmaf sigma tau upsilon phi chi psi omega',
  ),
  thetasym: 'ϑ',
  upsih: 'ϒ',
  piv: 'ϖ',
  ensp: '\u2002',
  emsp: '\u2003',
  thinsp: '\u2009',
  ...range(0x200c, 'zwnj zwj lrm rlm'),
  ndash: '–',
  mdash: '—',
  lsquo: '‘',
  rsquo: '’',
  sbquo: '‚',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  dagger: '†',
  Dagger: '‡',
  bull: '•',
  hellip: '…',
  permil: '‰',
  prime: '′',
  Prime: '″',
  lsaquo: '‹',
  rsaquo: '›',
  oline: '‾',
  frasl: '⁄',
  euro: '€',
  image: 'ℑ',
  weierp: '℘',
  real: 'ℜ',
  trade: '™',
  alefsym: 'ℵ',
  ...range(0x2190, 'larr uarr rarr darr harr'),
  crarr: '↵',
  ...range(0x21d0, 'lArr uArr rArr dArr hArr'),
  forall: '∀',
  part: '∂',
  exist: '∃',
  empty: '∅',
  nabla: '∇',
  isin: '∈',
  notin: '∉',
  ni: '∋',
  prod: '∏',
  sum: '∑',
  minus: '−',
  lowast: '∗',
  radic: '√',
  prop: '∝',
  infin: '∞',
  ang: '∠',
  ...range(0x2227, 'and or cap cup int'),
  there4: '∴',
  sim: '∼',
  cong: '≅',
  asymp: '≈',
  ne: '≠',
  equiv: '≡',
  le: '≤',
  ge: '≥',
  sub: '⊂',
  sup: '⊃',
  nsub: '⊄',
  sube: '⊆',
  supe: '⊇',
  oplus: '⊕',
  otimes: '⊗',
  perp: '⊥',
  sdot: '⋅',
  ...range(0x2308, 'lceil rceil lfloor rfloor'),
  loz: '◊',
  spades: '♠',
  clubs: '♣',
  hearts: '♥',
  diams: '♦',
  lang: '⟨',
  rang: '⟩',
})

/**
 * HTML5 numeric-reference code-point sanitization: NUL and the C1 range remap to
 * their Windows-1252 replacements, surrogates and out-of-range values become
 * U+FFFD. Mirrors the algorithm in `entities`/`he` so numeric refs decode
 * identically to the full decoder (CommonMark spec #4, #25, #26).
 */
// Index by the low five bits. Unassigned positions retain the control itself.
const C1_REMAP = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'

function replaceCodePoint(codePoint: number): number {
  if (codePoint === 0 || (codePoint >= 0xd800 && codePoint <= 0xdfff) || codePoint > 0x10ffff)
    return 0xfffd
  return codePoint >= 0x80 && codePoint <= 0x9f ? C1_REMAP.charCodeAt(codePoint - 0x80) : codePoint
}

/** A complete numeric or named reference (semicolon required, mirrors the parser's candidate grammar). */
const ENTITY_TOKEN_RE = /&(?:#[0-9]{1,7};|#[xX][0-9a-fA-F]{1,6};|[a-zA-Z][a-zA-Z0-9]{0,31};)/g

/** Decode a numeric reference token (`&#123;` / `&#xAb;`) already known to match the grammar. */
function decodeNumeric(token: string): string {
  const isHex = token[2] === 'x' || token[2] === 'X'
  const digits = token.slice(isHex ? 3 : 2, -1)
  const codePoint = parseInt(digits, isHex ? 16 : 10)
  return String.fromCodePoint(replaceCodePoint(codePoint))
}

/**
 * Strict reference decoder parameterized by a named-reference resolver. Only
 * complete `&…;` tokens reach the resolver, so a named resolver never sees a
 * semicolon-less legacy reference — the shared guarantee that lets both the
 * built-in map and the lenient browser parser decode strictly (CommonMark).
 */
function decodeStrictWith(text: string, resolveNamed: (name: string) => string | undefined): string {
  if (text.indexOf('&') === -1) return text
  return text.replace(ENTITY_TOKEN_RE, (token) => {
    if (token[1] === '#') return decodeNumeric(token)
    return resolveNamed(token.slice(1, -1)) ?? token
  })
}

// The effective named set is `BUILTIN ⊕ config.namedEntities`; rebuild it once per
// distinct `config.namedEntities` value (the decode runs on link/fence/escape text).
let cachedNamedSource: Record<string, string> | undefined
let cachedEffective: Record<string, string> = BUILTIN_NAMED_ENTITIES
function effectiveNamed(): Record<string, string> {
  const source = activeConfig().namedEntities
  if (!source) return BUILTIN_NAMED_ENTITIES
  if (source !== cachedNamedSource) {
    cachedNamedSource = source
    cachedEffective = { ...BUILTIN_NAMED_ENTITIES, ...source }
  }
  return cachedEffective
}

function builtinDecode(text: string): string {
  const named = effectiveNamed()
  return decodeStrictWith(text, (name) => named[name])
}

/**
 * Decode HTML character references in `text`, strictly (a trailing `;` is
 * required, per CommonMark). Routes through the render's `entityDecoder` config
 * (e.g. the full `entities` table or {@link browserEntityDecoder}) when set, else
 * the built-in numeric + HTML4-named decoder. The parser's link, fence, and
 * escape passes call this.
 */
export function decodeHtmlEntities(text: string): string {
  return (activeConfig().entityDecoder ?? builtinDecode)(text)
}

/**
 * The render's `entityDecoder` config, or `null` when using the built-in.
 *
 * @internal Introspection getter that reads the ambient render config; outside
 * a render it returns the defaults. Not part of the stable v1 surface (#147) —
 * scope behaviour via `MarkdownConfig.entityDecoder` instead. Not exported from the package entry since 1.0.
 */
export function getEntityDecoder(): EntityDecoder | null {
  return activeConfig().entityDecoder ?? null
}

/**
 * The effective named set the built-in decoder uses for the current render
 * (built-in HTML4 ⊕ the render's `namedEntities` config).
 *
 * @internal Introspection getter that reads the ambient render config; outside
 * a render it returns the defaults. Not part of the stable v1 surface (#147) —
 * scope behaviour via `MarkdownConfig.namedEntities` instead. Not exported from the package entry since 1.0.
 */
export function getNamedEntities(): Readonly<Record<string, string>> {
  return { ...effectiveNamed() }
}

let sharedTextarea: { innerHTML: string; value: string } | null = null

/** Decode `&name;` via the browser's own parser table, or `undefined` if unknown. */
function decodeNamedViaDom(name: string): string | undefined {
  const doc = (globalThis as { document?: Document }).document
  if (!doc) {
    throw new Error(
      'browserEntityDecoder requires a DOM document; use the `entities/full` decoder outside the browser.',
    )
  }
  const ta = (sharedTextarea ??= doc.createElement('textarea'))
  const token = `&${name};`
  // Detached <textarea>, decode-only: `token` is a strict `&name;` reference
  // (regex-bounded letters/digits) that cannot contain markup, and `.value` below
  // is read as text, never re-injected as HTML.
  ta.innerHTML = token // html-sink-exempt: detached textarea, decode-only (see above)
  const decoded = ta.value
  // The browser also decodes semicolon-less *legacy* prefixes (`&notaname;` →
  // `¬aname;`), so an unchanged result is not the only failure mode. A genuine
  // complete named reference is consumed whole and never leaves the trailing
  // `;`; a partial legacy decode always does. Reject anything still bearing it.
  return decoded.endsWith(';') ? undefined : decoded
}

/**
 * A full-HTML5 decoder that borrows the browser's built-in character-reference
 * table through a detached `<textarea>` — full named coverage at zero bundle
 * cost, for DOM hosts. Pass it via `MarkdownConfig.entityDecoder` (or
 * `setDefaultConfig({ entityDecoder: browserEntityDecoder })`).
 * It stays strict because only complete `&name;` tokens are handed to the parser,
 * so the browser's semicolon-less legacy decoding never triggers. Throws if
 * called without a `document`.
 */
export function browserEntityDecoder(text: string): string {
  return decodeStrictWith(text, decodeNamedViaDom)
}
