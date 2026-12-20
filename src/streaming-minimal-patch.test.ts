// Structural guard for issue #11: the incremental DOM emitter must make each
// pending→committed transition MINIMAL — it patches the committing block (or its
// stable committed ancestor) in place rather than tearing down and rebuilding the
// whole `.stream-complete` subtree. Sibling committed blocks must keep their node
// identity across a commit so a host can animate the promotion instead of
// reflowing every block.
//
// Proof strategy: capture live node references BEFORE a transition, feed the next
// chunk, then assert the same node instances survive (identity `===`), and that
// only the expected nodes were added/removed.
//
// A tag change (such as a pending heading becoming an h3) can still
// require a fresh element. A compatible forming fence only changes parent.
import '../tests/setup-dom-jsdom.ts'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { StreamingMarkdownRenderer } from './streaming.ts'
import { morphInnerHtml } from './streaming-dom-morph.ts'
import { asSanitizedHtml } from './sanitize.ts'

// morph accepts audited sanitizer-equivalent markup; these literals are
// hand-written test fixtures, asserted as such.
const html = asSanitizedHtml

function completeEl(host: HTMLElement): HTMLElement {
  const el = host.querySelector('.stream-complete')
  assert.ok(el instanceof HTMLElement, '.stream-complete host exists')
  return el
}

describe('streaming pending→committed transitions are minimal DOM patches', () => {
  it('heading promotion keeps committed sibling nodes (no full-subtree replace)', () => {
    const host = document.createElement('div')
    const r = new StreamingMarkdownRenderer(host)

    r.update('Committed intro.\n\n### Section')
    const complete = completeEl(host)
    const introBefore = complete.querySelector('p')
    const pending = complete.querySelector('.stream-pending-heading')
    assert.ok(introBefore, 'intro paragraph is committed')
    assert.equal(pending?.tagName, 'DIV', 'heading renders as a pending <div> before commit')

    // The heading line commits: `.stream-pending-heading` div → real <h3>.
    r.update('Committed intro.\n\n### Section\n\n')

    const introAfter = complete.querySelector('p')
    assert.equal(introAfter, introBefore, 'committed sibling <p> survives with the same node instance')
    assert.ok(complete.contains(introBefore), 'sibling stayed attached (subtree was patched, not rebuilt)')
    const heading = complete.querySelector('h3')
    assert.ok(heading, 'pending heading promoted to <h3>')
    assert.equal(heading?.textContent, 'Section')
    assert.equal(complete.querySelector('.stream-pending-heading'), null, 'pending chrome removed on commit')
  })

  it('first table row commit keeps the sibling and reuses the committed table node', () => {
    const host = document.createElement('div')
    const r = new StreamingMarkdownRenderer(host)

    // Header + separator committed, first body row still forming.
    r.update('Committed intro.\n\n| A | B |\n| - | - |\n| 1 | 2')
    const complete = completeEl(host)
    const introBefore = complete.querySelector('p')
    assert.ok(introBefore, 'intro paragraph is committed')

    // First body row commits.
    r.update('Committed intro.\n\n| A | B |\n| - | - |\n| 1 | 2 |\n')
    assert.equal(complete.querySelector('p'), introBefore, 'sibling <p> survives the first-row commit')
    const table = complete.querySelector('table')
    const firstRow = table?.querySelector('tbody tr')
    assert.ok(table, 'table committed')
    assert.equal(firstRow?.textContent, '12', 'first body row is committed')

    // A second row commits: the table + already-committed row must be reused,
    // with only the new <tr> appended — not a rebuilt table.
    r.update('Committed intro.\n\n| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n')
    assert.equal(complete.querySelector('table'), table, 'committed table node reused across row commits')
    const rows = table?.querySelectorAll('tbody tr')
    assert.equal(rows?.length, 2, 'both rows present')
    assert.equal(rows?.[0], firstRow, 'already-committed row keeps identity; only the new row was added')
    assert.equal(complete.querySelector('p'), introBefore, 'sibling <p> still the same node')
  })

  it('fenced-code close keeps the sibling and the closed fence gains hljs classes', () => {
    const host = document.createElement('div')
    const r = new StreamingMarkdownRenderer(host)

    // Fence still open (lives in the separate .stream-forming host).
    r.update('Committed intro.\n\n```js\nconst a = 1')
    const complete = completeEl(host)
    const introBefore = complete.querySelector('p')
    assert.ok(introBefore, 'intro paragraph is committed')
    assert.equal(complete.querySelector('pre'), null, 'open fence is not yet in .stream-complete')

    // Fence closes and commits, gaining highlight.js classes.
    r.update('Committed intro.\n\n```js\nconst a = 1\n```\n\n')
    assert.equal(complete.querySelector('p'), introBefore, 'sibling <p> survives the fence close')
    const code = complete.querySelector('pre > code')
    assert.ok(code, 'closed fence committed as <pre><code>')
    assert.match(code?.className ?? '', /hljs/, 'committed fence carries hljs classes')

    // A later commit must reuse the committed fence node (only the new block added).
    const pre = complete.querySelector('pre')
    r.update('Committed intro.\n\n```js\nconst a = 1\n```\n\nTail.\n\n')
    assert.equal(complete.querySelector('pre'), pre, 'committed fence <pre> reused across a later commit')
    assert.equal(complete.querySelector('p'), introBefore, 'sibling <p> still the same node')
  })

  it('paragraph soft-break: pending continuation lives inside the open <p> and merges on commit (#11)', () => {
    const host = document.createElement('div')
    const r = new StreamingMarkdownRenderer(host)

    r.update('Committed intro.\n\nline one\nline two part')
    const complete = completeEl(host)
    const introBefore = complete.querySelector('p')
    assert.ok(introBefore, 'intro paragraph is committed')
    const openP = complete.lastElementChild
    assert.equal(openP?.tagName, 'P', 'open paragraph is the trailing <p>')
    const span = openP?.querySelector('.stream-pending-paragraph-continuation')
    assert.ok(span, 'pending continuation renders INSIDE the open <p>, not as a sibling block')
    assert.equal(span?.textContent, 'line two part')
    assert.equal(
      span?.previousSibling?.textContent,
      '\n',
      'soft break precedes the span as paragraph text',
    )
    assert.equal(
      complete.querySelector(':scope > .stream-pending-block'),
      null,
      'no standalone pending block for a lazy continuation',
    )

    // The line commits: the continuation text merges into the same paragraph.
    r.update('Committed intro.\n\nline one\nline two part\n\n')
    assert.equal(complete.querySelector('p'), introBefore, 'committed sibling <p> keeps identity')
    const merged = complete.lastElementChild
    assert.equal(merged?.textContent, 'line one\nline two part', 'soft-break line merged into the paragraph')
    assert.equal(
      complete.querySelector('.stream-pending-paragraph-continuation'),
      null,
      'pending chrome removed on commit',
    )
  })

  it('list marker reveal keeps sibling list items and reuses the committed <ul>', () => {
    const host = document.createElement('div')
    const r = new StreamingMarkdownRenderer(host)

    // First item committed, second item still forming as a pending <li>.
    r.update('- first\n- second')
    const complete = completeEl(host)
    const list = complete.querySelector('ul')
    const firstItem = list?.querySelector('li')
    assert.ok(list, 'list committed')
    assert.equal(firstItem?.textContent, 'first', 'first item committed')

    // Second item commits (marker revealed as a real list row).
    r.update('- first\n- second\n')
    assert.equal(complete.querySelector('ul'), list, 'committed <ul> reused across the item commit')
    const items = list?.querySelectorAll('li')
    assert.equal(items?.length, 2, 'both items present')
    assert.equal(items?.[0], firstItem, 'already-committed <li> keeps identity; only the new item added')
  })
})

describe('morphInnerHtml (minimal-patch primitive)', () => {
  it('reuses unchanged nodes and serializes identically to innerHTML assignment', () => {
    const el = document.createElement('div')
    morphInnerHtml(el, html('<p>one</p>\n<p>two</p>'))
    const first = el.children[0]
    const second = el.children[1]

    morphInnerHtml(el, html('<p>one</p>\n<p>two</p>\n<h3>three</h3>'))
    assert.equal(el.children[0], first, 'unchanged leading node reused')
    assert.equal(el.children[1], second, 'unchanged middle node reused')

    const fresh = document.createElement('div')
    fresh.innerHTML = '<p>one</p>\n<p>two</p>\n<h3>three</h3>'
    assert.equal(el.innerHTML, fresh.innerHTML, 'serialization identical to innerHTML = html')
  })

  it('replaces a node whose tag changes while keeping its siblings', () => {
    const el = document.createElement('div')
    morphInnerHtml(el, html('<p>keep</p>\n<div class="stream-pending-heading">x</div>'))
    const keep = el.children[0]

    morphInnerHtml(el, html('<p>keep</p>\n<h3>x</h3>'))
    assert.equal(el.children[0], keep, 'sibling preserved when the neighbour changes tag')
    assert.equal(el.children[1]?.tagName, 'H3', 'changed node replaced with the new tag')
  })

  it('replaces a node whose attributes change so serialization stays correct', () => {
    const el = document.createElement('div')
    morphInnerHtml(el, html('<ol><li>a</li></ol>'))
    morphInnerHtml(el, html('<ol start="2"><li>a</li></ol>'))
    assert.equal(el.innerHTML, '<ol start="2"><li>a</li></ol>', 'attribute change reflected exactly')
  })

  it('clears content when given empty html', () => {
    const el = document.createElement('div')
    morphInnerHtml(el, html('<p>x</p>'))
    morphInnerHtml(el, '')
    assert.equal(el.innerHTML, '', 'empty html empties the container')
  })
})

it('preserves settled text and the selection while prose and a fence stream', () => {
  const host = document.createElement('div')
  const renderer = new StreamingMarkdownRenderer(host)
  const prefix = '# Field notes\n\n'
  renderer.update(prefix + 'first')
  const heading = host.querySelector('h1')!
  const headingText = heading.firstChild!
  const prose = host.querySelector('p')!
  const proseText = prose.firstChild!
  const range = document.createRange()
  range.setStart(proseText, 1)
  range.setEnd(proseText, 4)
  renderer.update(prefix + 'first second')
  assert.equal(prose.firstChild, proseText)
  assert.equal(range.toString(), 'irs')

  const fence = prefix + 'first second\n\n\x60\x60\x60\nline'
  renderer.update(fence)
  const code = host.querySelector('.stream-forming code')!
  const line = code.firstChild!
  renderer.update(fence + ' two')
  assert.equal(code.firstChild, line)
  renderer.update(fence + ' two\n\x60\x60\x60\n')
  renderer.finish()
  assert.equal(host.querySelector('h1'), heading)
  assert.equal(heading.firstChild, headingText)
  assert.equal(headingText.textContent, 'Field notes')
  assert.equal(host.querySelector('.stream-complete code')?.textContent, 'line two\n')
})

// Top-level fences move between two different hosts. A live range anchored
// in settled source must follow the original Text, including at bare EOF.
for (const [name, open, body, close, selector] of [
  ['plain', '```', 'first second', '```', 'code'],
  ['highlighted', '```ts', 'const x = 1', '```', 'code .hljs-keyword'],
  ['Mermaid', '```mermaid', 'graph TD', '```', 'pre.mermaid'],
  ['math', '```math', 'alpha + x', '```', 'pre.math'],
  ['display math', '$$', 'alpha + x', '$$', 'pre.math'],
] as const) {
  for (const terminal of ['close', 'finish']) {
    it(`keeps the selected ${name} text on ${terminal}`, () => {
      const host = document.body.appendChild(document.createElement('div'))
      const renderer = new StreamingMarkdownRenderer(host, {
        mathSyntax: true,
        ...(name === 'highlighted' ? {} : { codeHighlighter: null }),
      })
      const source = '# Fixed\n\n' + open + '\n' + body
      const closed = source + '\n' + close
      const selection = document.getSelection()!
      try {
        renderer.update(terminal === 'close' ? closed.slice(0, -1) : source)
        const heading = host.querySelector('h1')!.firstChild
        const text = host.querySelector('.stream-forming ' + selector)!.firstChild!
        selection.setBaseAndExtent(text, 4, text, 1)
        const selected = selection.toString()
        assert.equal(selected.length, 3)
        if (terminal === 'close') renderer.update(closed)
        else renderer.finish()
        for (const settle of [false, true]) {
          if (settle) renderer.finish()
          assert.equal(host.querySelector('h1')!.firstChild, heading)
          assert.equal(host.querySelector('.stream-complete ' + selector)!.firstChild, text)
          assert.equal(selection.anchorNode, text)
          assert.equal(selection.focusNode, text)
          assert.equal(selection.anchorOffset, 4)
          assert.equal(selection.focusOffset, 1)
          assert.equal(selection.toString(), selected)
        }
      } finally {
        selection.removeAllRanges()
        host.remove()
      }
    })
  }
}

it('does not adopt an unrelated fence after a snapshot replacement', () => {
  const host = document.createElement('div')
  const renderer = new StreamingMarkdownRenderer(host)
  renderer.update('```\nfirst')
  const original = host.querySelector('code')!.firstChild
  renderer.finish('```\nsecond\n```')
  assert.notEqual(host.querySelector('code')!.firstChild, original)
  assert.equal(host.querySelector('code')!.textContent, 'second\n')
})

it('promotes only the first new fence and preserves a selection into the heading', () => {
  const host = document.body.appendChild(document.createElement('div'))
  const renderer = new StreamingMarkdownRenderer(host, { codeHighlighter: null })
  const selection = document.getSelection()!
  try {
    const prefix = '# Title\n\n```\nfirst'
    renderer.update(prefix)
    const heading = host.querySelector('h1')!.firstChild!
    const text = host.querySelector('code')!.firstChild!
    selection.setBaseAndExtent(text, 4, heading, 1)
    renderer.update(prefix + '\n```\n\n```\nfirst\n```\n')
    const fences = host.querySelectorAll('.stream-complete code')
    assert.equal(fences.length, 2)
    assert.equal(fences[0]!.firstChild, text)
    assert.notEqual(fences[1]!.firstChild, text)
    assert.equal(selection.anchorNode, text)
    assert.equal(selection.focusNode, heading)
    assert.equal(selection.anchorOffset, 4)
    assert.equal(selection.focusOffset, 1)
  } finally {
    selection.removeAllRanges()
    host.remove()
  }
})
