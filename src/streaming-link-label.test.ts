import '../tests/setup-dom-jsdom.ts'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { renderStreamingInlinePending } from './render-pending-line.ts'
import { renderStreamingMarkdown, StreamingMarkdownRenderer } from './streaming.ts'
import { renderMarkdown, renderMarkdownUnsafe } from './renderer.ts'

describe('renderStreamingInlinePending (#617)', () => {
  it('shows the label of a bare opening bracket', () => {
    assert.equal(renderStreamingInlinePending('[Click here'), 'Click here')
    assert.equal(renderStreamingInlinePending('intro [Click here'), 'intro Click here')
  })

  it('shows label only for an opened-but-unclosed destination', () => {
    assert.equal(renderStreamingInlinePending('[Click here](http://exam'), 'Click here')
    assert.equal(renderStreamingInlinePending('[a](/partial'), 'a')
  })

  it('leaves a complete link untouched', () => {
    assert.equal(
      renderStreamingInlinePending('[Click here](https://example.com)'),
      '<a href="https://example.com">Click here</a>',
    )
  })

  it('only touches the trailing forming link, keeping earlier complete links', () => {
    assert.equal(renderStreamingInlinePending('see [a](/x) and [b'), 'see <a href="/x">a</a> and b')
    assert.equal(renderStreamingInlinePending('see [a](/x) and [b](/y'), 'see <a href="/x">a</a> and b')
  })

  it('waits one character at ] before restoring literal brackets', () => {
    assert.equal(renderStreamingInlinePending('array[0] index'), 'array[0] index')
    assert.equal(renderStreamingInlinePending('[ref]'), 'ref')
    assert.equal(renderStreamingInlinePending('[ref] '), '[ref] ')
  })

  it('ignores [ inside a code span or after a backslash', () => {
    assert.equal(renderStreamingInlinePending('use `arr[0]` here'), 'use <code>arr[0]</code> here')
    assert.equal(renderStreamingInlinePending('escaped \\[not a link'), 'escaped [not a link')
  })

  it('reveals image alt text without a broken <img>', () => {
    assert.equal(renderStreamingInlinePending('![diagram](/img'), 'diagram')
  })
})

describe('streaming link label end to end (#617)', () => {
  it('shows the label with no literal bracket or link for a bare [label', () => {
    const html = renderStreamingMarkdown('[Click here')
    assert.match(html, /Click here/)
    assert.doesNotMatch(html, /\[Click/)
    assert.doesNotMatch(html, /<a\b/)
  })

  it('shows label only while the URL is incomplete — no clickable partial href', () => {
    const html = renderStreamingMarkdown('[Click here](http://exam')
    assert.match(html, /Click here/)
    assert.doesNotMatch(html, /<a\b/)
    assert.doesNotMatch(html, /http:\/\/exam/)
  })

  it('upgrades to a real link once the URL completes', () => {
    const html = renderStreamingMarkdown('[Click here](https://example.com)')
    assert.match(html, /<a [^>]*href="https:\/\/example\.com"/)
    assert.match(html, />Click here<\/a>/)
  })

  it('does not flash a broken autolink for the partial URL across the whole stream', () => {
    const full = '[Click here](https://example.com)'
    for (let cut = 1; cut < full.length; cut++) {
      const html = renderStreamingMarkdown(full.slice(0, cut))
      // No <a> should appear until the closing ) arrives (last char).
      assert.doesNotMatch(
        html,
        /<a\b/,
        `unexpected link at prefix ${JSON.stringify(full.slice(0, cut))}`,
      )
    }
  })

  it('committed output (after newline) matches the at-rest render', () => {
    const streamed = renderStreamingMarkdown('[Click here](https://example.com)\n\n')
    const atRest = renderMarkdownUnsafe('[Click here](https://example.com)')
    // Both should contain the same anchor markup once committed.
    assert.match(streamed, /<a [^>]*href="https:\/\/example\.com"[^>]*>Click here<\/a>/)
    assert.match(atRest, /<a [^>]*href="https:\/\/example\.com"[^>]*>Click here<\/a>/)
  })
})

/** A blank frame passes a negative "no syntax" assertion. Check the actual words too. */
function checkPrefixes(source: string, check: (el: HTMLElement, prefix: string) => void): void {
  const host = document.createElement('div')
  const renderer = new StreamingMarkdownRenderer(host)
  const frame = document.createElement('div')
  for (let i = 0; i <= source.length; i++) {
    const prefix = source.slice(0, i)
    frame.innerHTML = renderStreamingMarkdown(prefix)
    renderer.update(prefix)
    check(frame, prefix)
    check(host, prefix)
  }
  renderer.finish()
  assert.equal(host.querySelector('.stream-complete')?.innerHTML, renderMarkdown(source))
}

describe('pending emphasis and links', () => {
  it('reveals prose and label as they arrive, even through the first closing star', () => {
    const source = '**See [the docs](https://example.com)**'
    checkPrefixes(source, (el, prefix) => {
      assert.equal(el.textContent, prefix.slice(2, 6) + prefix.slice(7, 15), prefix)
      if (prefix === source) {
        assert.equal(el.querySelector('strong > a')?.getAttribute('href'), 'https://example.com')
      } else {
        assert.equal(el.querySelector('strong, em, a, img'), null, prefix)
        assert.doesNotMatch(el.innerHTML, /https:|href=|src=/)
      }
    })
  })

  for (const [source, selector] of [
    ['**[docs](/x)**', 'strong > a'],
    ['*See [docs](/x)*', 'em > a'],
    ['***See [docs](/x)***', 'em > strong > a'],
    ['__See [docs](/x)__', 'strong > a'],
    ['**See *the [docs](/x)***', 'strong > em > a'],
    ['**See _[docs](/x)_**', 'strong > em > a'],
    ['**See [*docs*](/x)**', 'strong > a > em'],
    ['**See [**docs**](/x)**', 'strong > a > strong'],
    ['[**docs**](/x)', 'a > strong'],
  ] as const) {
    it(`keeps delimiters in their own scope in ${source}`, () => {
      checkPrefixes(source, (el, prefix) => {
        const expected = prefix.split(']')[0]?.replace(/[*_\[]/g, '')
        assert.equal(el.textContent, expected, prefix)
        if (!prefix.includes(')')) assert.equal(el.querySelector('a'), null, prefix)
        if (prefix === source) assert.equal(el.querySelector(selector)?.textContent, 'docs')
      })
    })
  }

  for (const [label, dest, visible] of [
    ['the [API] docs', 'https://example.com/a_b', 'the [API] docs'],
    ['a \\] b', 'https://example.com/a(b)c', 'a ] b'],
    ['`arr[1]` docs', 'https://example.com/a\\)b', 'arr[1] docs'],
    ['title', 'https://example.com "title (v1)"', 'title'],
    ['docs', 'https://example.com/*file', 'docs'],
    ['docs', 'https://example.com/`path', 'docs'],
    ['docs', 'https://example.com/?a=[^hello', 'docs'],
    ['docs', '<https://example.com/a b>', 'docs'],
  ] as const) {
    it(`keeps the entire destination hidden while streaming [${label}](${dest})`, () => {
      const source = `See [${label}](${dest})`
      checkPrefixes(source, (el, prefix) => {
        if (prefix.length === source.length) {
          assert.equal(el.querySelector('a')?.textContent, visible)
        } else {
          assert.equal(el.querySelector('a'), null, prefix)
          assert.doesNotMatch(el.innerHTML, /https:/)
        }
        if (prefix.length >= label.length + 5) assert.equal(el.textContent, 'See ' + visible, prefix)
      })
    })
  }

  it('defers angle autolinks inside a destination until the final parenthesis', () => {
    const source = 'See [docs](<https://example.com/a(b)>)'
    const settled = document.createElement('div')
    settled.innerHTML = renderMarkdown(source)
    checkPrefixes(source, (el, prefix) => {
      if (prefix === source) {
        assert.equal(el.querySelector('p')?.innerHTML, settled.querySelector('p')?.innerHTML)
      } else if (prefix.includes(']')) {
        assert.equal(el.textContent, 'See docs')
        assert.equal(el.querySelector('a'), null)
      }
    })
  })

  it('does not reparse a preview as an autolink or raw HTML', () => {
    for (const source of [
      '[https://example.com](https://exa',
      '**See [https://example.com',
      '**<i>hi</i>',
    ]) {
      checkPrefixes(source, (el) => assert.equal(el.querySelector('a, i'), null))
    }
  })

  it('never starts a code preview inside an unfinished destination', () => {
    const source = 'See [docs](https://example.com/`private'
    checkPrefixes(source, (el, prefix) => {
      if (prefix.includes(']')) assert.equal(el.textContent, 'See docs')
      assert.equal(el.querySelector('code, a'), null)
    })
  })

  it('keeps punctuation in the destination opaque to math holds', () => {
    const html = renderStreamingMarkdown('See [docs](https://example.com/$x)', { mathSyntax: true })
    assert.match(html, /<a href="https:\/\/example\.com\/\$x">docs<\/a>/)
  })

  it('waits for a malformed destination to close before falling back to prose', () => {
    checkPrefixes('See [docs](https://example.com/path_ and', (el, prefix) => {
      if (prefix.includes(']')) assert.equal(el.textContent, 'See docs', prefix)
      assert.equal(el.querySelector('a'), null, prefix)
    })
    const prose = '[a](not a link) continues'
    assert.equal(renderStreamingInlinePending(prose), prose)
  })

  it('uses the same preview inside pending blocks', () => {
    for (const marker of ['- ', '# ', '> ']) {
      const html = renderStreamingMarkdown(marker + '**See [docs](https://exa')
      assert.match(html, />See docs</)
      assert.doesNotMatch(html, /<a\b|https:|\*\*|\[/)
    }
  })

  it('keeps completed markup before a new trailing delimiter', () => {
    checkPrefixes('**done**_more_', (el, prefix) => {
      assert.equal(el.textContent, prefix.slice(2, 6) + prefix.slice(9, 13))
      if (prefix.startsWith('**done**')) assert.equal(el.querySelector('strong')?.textContent, 'done')
    })
  })

  it('preserves literal underscores, escapes and code in the held prose', () => {
    assert.equal(
      renderStreamingInlinePending('**Use a_b \\* and `[x](y)`'),
      'Use a_b * and [x](y)',
    )
  })

  it('keeps the preview in the same paragraph and drops it on correction', () => {
    const host = document.createElement('div')
    const renderer = new StreamingMarkdownRenderer(host)
    for (const text of [
      'Intro **See [docs](https://exa',
      'Intro **See [docs](/x)**',
      'Intro **See [docs',
    ]) {
      renderer.update(text)
      assert.equal(host.querySelectorAll('p').length, 1)
      assert.equal(host.querySelector('p')?.textContent, 'Intro See docs')
      assert.equal(host.querySelectorAll('a').length, text.endsWith('**') ? 1 : 0)
    }
    renderer.update('Intro only')
    assert.equal(host.textContent, 'Intro only')
  })
})
