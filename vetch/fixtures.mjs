// Each frame is the entire message, just like StreamingMarkdownRenderer.update.
export function streams() {
  const anchor = '# Fixed\n\n'
  const cases = []
  for (const text of [
    'first\r\nsecond 😁\r\nlast\r',
    '1.\tfirst\n\t-\tnested\n\n>\t\tcode\n\n',
    '[^i]: first\n\n  \tsecond &Alpha; &#128;\n\n[^i]\n',
    '    Foo\n    ---\n\n    Foo\n---\n',
    'é\ud800\n\udc00 𝒜\n\n',
    'text *emphasis* and `code` [link](https://example.org)\n',
    'start *``a`b\nc``* \\`x` Š\ud860\udc60`z`\n',
    '<https://example.org/`x`> and `` a ` `` end\n',
    '- one\n  continued\n- two\n\n',
    '> [!NOTE]\n> quote\n> more\n\n',
    '~~~js\nconst value = 2\n~~~\n',
    '| a | b |\n|---|---|\n| 1 | 2 |\n',
    '[x][A] and [^a]\n\n[a]: /first "title"\n\n[^A]: note\n\n    second\n\nend\n',
  ]) {
    for (const width of [1, 7, text.length]) {
      const frames = [anchor]
      for (let i = 0; i < text.length; i += width) frames.push(anchor + text.slice(0, i + width))
      cases.push(frames)
    }
  }
  cases.push(
    ['', 'word\nrest', 'word\nrest', 'edit\nrest', 'edit', '', 'new\n'].map(
      (tail) => anchor + tail,
    ),
  )
  cases.push(
    ['[a]: /one\n\n', '[a]: /one\n\n[a]\n', '[a]: /two\n\n[a]\n', '[a]\n'].map(
      (tail) => anchor + tail,
    ),
  )
  cases.push(
    ['a `', 'a `x`', 'a `x``', 'a ``x``', 'a ``y``', 'a `', 'a `z`\n\nend'].map(
      (tail) => anchor + tail,
    ),
  )
  const definitions = '[a]: /first "a"\n\n[^A]: note\n\nend\n\n'
  cases.push(
    [
      definitions,
      definitions + '[A]: /ignored\n\n[^a]: ignored\n\nend\n\n',
      definitions + '[A] and [^a]\n',
      definitions.replace('/first', '/corrected') + '[a] and [^A]\n',
      'only [a] and [^a]\n',
    ].map((tail) => anchor + tail),
  )
  return cases
}

// Shared unchanged by jsdom and real browser checks.
export function checkFrames(baseline, candidate, cases, trustedTypesPolicy) {
  for (const api of [baseline, candidate]) {
    api.setDefaultConfig({
      trustedTypesPolicy,
      sanitizerBackend: api.dompurifyBackend,
      linkReferences: true,
      footnotes: true,
    })
  }
  let updates = 0
  for (const frames of cases) {
    const hosts = [document.createElement('div'), document.createElement('div')]
    document.body.append(...hosts)
    const renderers = [baseline, candidate].map(
      (api, i) => new api.StreamingMarkdownRenderer(hosts[i]),
    )
    const headings = []
    for (const frame of frames) {
      for (const [i, renderer] of renderers.entries()) {
        renderer.update(frame)
        const heading = hosts[i].querySelector('h1')
        if (heading?.textContent !== 'Fixed' || (headings[i] && heading !== headings[i])) {
          throw new Error('Settled heading replaced at ' + JSON.stringify(frame))
        }
        headings[i] = heading
      }
      for (const method of ['renderStreamingMarkdown', 'renderMarkdownUnsafe']) {
        if (baseline[method](frame) !== candidate[method](frame))
          throw new Error(method + ' at ' + JSON.stringify(frame))
      }
      if (hosts[0].innerHTML !== hosts[1].innerHTML)
        throw new Error('DOM at ' + JSON.stringify(frame))
      updates++
    }
    // A completed stream can still be resumed or corrected by the host.
    const tail = frames.at(-1)
    for (const [method, input] of [
      ['finish', undefined],
      ['finish', undefined],
      ['update', tail + '\n\n> \tresumed'],
      ['finish', '# Fixed\n\n1.\tcorrected'],
    ]) {
      for (const renderer of renderers) renderer[method](input)
      if (hosts[0].innerHTML !== hosts[1].innerHTML)
        throw new Error(method + ' after ' + JSON.stringify(tail))
      updates++
    }
    for (const host of hosts) host.remove()
  }
  return updates
}

// Separate from the fixed-width examples. Repeat a snapshot, edit a sealed
// prefix, rewind into a blank run and append again on the same renderer.
export function heldOutStreams() {
  const anchor = '# Fixed\n\n'
  const cases = []
  for (const body of [
    '~~``a`b``~~ and ``` c\r\nd ``` [`link`](/url)\n',
    'See [guide][SS] and [page](/a(b)c "next").\n\n[ẞ]: <./guide name>\n "a &amp; b"\n\n',
    '[z] and [^z]\n\n[z]: /a\\)b (one\\)two)\n\n[^z]: [z]\n\n[Z]: /ignored\n',
    '1. α\n\n   continued\n\n2. 😀\n\nsettled\n\n',
    '    code\r\n\t\r\n    more\r\n\r\nend\n\n',
    '> quote\n>\n> continuation\n\n\nnext\n\n',
    '[^r]: one\n\n    two\n\n[x]: /a\n\n[x] and [^r]\n',
  ]) {
    for (const widths of [[2, 9, 1, 3], [11, 4, 1, 1, 6]]) {
      const frames = [anchor]
      let i = 0
      for (let end = 0; end < body.length;) {
        end += widths[i++ % widths.length]
        frames.push(anchor + body.slice(0, end))
      }
      frames.push(anchor + body, anchor + 'edited\n\n' + body, anchor + '\n', anchor + body)
      cases.push(frames)
    }
  }
  return cases
}
