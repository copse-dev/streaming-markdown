// A real-browser trace of user-visible behavior. HTML alone cannot reveal
// a subtree replacement, selection loss, or mutations in settled content.
function trace(api, frames, policy, linkReferences) {
  api.setDefaultConfig({
    trustedTypesPolicy: policy,
    sanitizerBackend: api.dompurifyBackend,
    linkReferences,
    footnotes: true,
    mathSyntax: true,
  })
  const host = document.body.appendChild(document.createElement('div'))
  const renderer = new api.StreamingMarkdownRenderer(host)
  const observer = new MutationObserver(() => {})
  const selection = window.getSelection()
  const ids = new WeakMap()
  let next = 0
  const id = node => {
    if (!node) return null
    if (!ids.has(node)) ids.set(node, next++)
    return ids.get(node)
  }
  const contents = node => Array.from(node.childNodes, child => [id(child), contents(child)])
  const selectionState = () => [
    id(selection.anchorNode), selection.anchorOffset,
    id(selection.focusNode), selection.focusOffset, selection.toString(),
  ]
  const log = []
  let anchor
  let heading
  try {
    renderer.update('# Fixed\n\nA settled paragraph.\n\n')
    heading = host.querySelector('h1')
    anchor = heading.firstChild
    selection.setBaseAndExtent(anchor, 1, anchor, 4)
    contents(host)
    observer.observe(host, {
      subtree: true, childList: true, characterDataOldValue: true, attributeOldValue: true,
    })
    let input
    let selected
    for (const [method, tail, focus, expected] of frames) {
      if (focus) {
        // Put a backwards selection inside the actual text about to change.
        // A rewrite may lose it in the shipping renderer. Compare that
        // behavior too, including the lifetime of the original text node.
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
        let node = walker.nextNode()
        while (node && !node.data.includes(focus)) node = walker.nextNode()
        if (!node) throw new Error('Missing visible selection target ' + focus)
        selected = node
        const at = selected.data.indexOf(focus)
        selection.setBaseAndExtent(selected, at + focus.length, selected, at)
        if (selection.toString() !== focus) throw new Error('Failed to select ' + focus)
      }
      try {
        if (tail === undefined) renderer[method]()
        else {
          input = '# Fixed\n\nA settled paragraph.\n\n' + tail
          renderer[method](input)
        }
      } catch (error) {
        throw new Error(JSON.stringify([linkReferences, method, input]) + ' ' + error)
      }
      const atRest = api.renderMarkdownUnsafe(input)
      if (expected !== undefined) {
        if (expected && !atRest.includes('title="Line &amp; more"')) {
          throw new Error('Missing title in the at-rest string')
        }
        const link = host.querySelector('a')
        const actual = link ? [link.getAttribute('href'), link.getAttribute('title')] : null
        if (JSON.stringify(expected) !== JSON.stringify(actual)) {
          throw new Error('Unexpected resolved link ' + JSON.stringify({ input, actual, expected }))
        }
      }
      if (host.querySelector('h1') !== heading || heading.firstChild !== anchor ||
          anchor.data !== 'Fixed' ||
          (!selected && (selection.anchorNode !== anchor || selection.toString() !== 'ixe'))) {
        throw new Error('Settled heading text or selection disturbed: ' + JSON.stringify([method, tail]))
      }
      const mutations = observer.takeRecords().map(record => [
        record.type, id(record.target), record.attributeName, record.oldValue,
        Array.from(record.addedNodes, id), Array.from(record.removedNodes, id),
      ])
      log.push([
        host.innerHTML, contents(host), selectionState(), mutations,
        selected && [id(selected), selected.isConnected, selected.data],
        api.renderStreamingMarkdown(input), atRest, host.innerText,
      ])
    }
    return log
  } finally {
    observer.disconnect()
    selection.removeAllRanges()
    host.remove()
  }
}

export function compareLiveDom(baseline, candidate, cases, policy) {
  let steps = 0
  let mutations = 0
  let finishes = 0
  let selectedFrames = 0
  let retainedSelections = 0
  for (const [name, frames, enabled = true] of cases) {
    const left = trace(baseline, frames, policy, enabled)
    const right = trace(candidate, frames, policy, enabled)
    for (let i = 0; i < left.length; i++) {
      for (const [channel, label] of [
        'markup', 'node lifetimes', 'selection', 'mutations', 'selected text node',
        'streaming string', 'at-rest string', 'visible text',
      ].entries()) {
        if (JSON.stringify(left[i][channel]) !== JSON.stringify(right[i][channel])) {
          throw new Error(name + ' frame ' + i + ' differs in ' + label + ': ' + JSON.stringify(frames[i]))
        }
      }
      if (frames[i][0] === 'finish') finishes++
      if (left[i][4]) {
        selectedFrames++
        if (left[i][2][4] === 'guide') retainedSelections++
      }
      steps++
      mutations += left[i][3].length
    }
  }
  return { steps, mutations, finishes, selectedFrames, retainedSelections }
}

export function liveCases() {
  const cases = [
    ['late references', '[the guide][g] and [^proof].\n\nNext sentence.\n\n[g]: /guide\n\n[^proof]: Note.\n'],
    ['unfinished syntax', 'A **strong** phrase, `code` and ~~strike~~.\n\n- item\n- second\n'],
    ['code and math', '~~~js\nconst count = 1\n~~~\n\n$$\na+b\n$$\n'],
    ['quote and table', '> [!NOTE]\n> First line.\n\n| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n'],
    ['unicode and line endings', 'É and 😀\r\n\r\n- 👩‍💻\n- café\r\n\r\n[next](/doc)\n'],
    ['reference escapes', '[text][label\\[1\\]]\n\n[label\\[1\\]]: /one "title"\n\n[label\\[1\\]]: /duplicate\n'],
  ]
  const streams = cases.flatMap(([name, body]) => [1, 5, 17].map(width => {
    const frames = []
    for (let i = 0; i < body.length; i += width) frames.push(['update', body.slice(0, i + width)])
    frames.push(['update', body], ['finish'], ['finish'], ['update', body + '\nAgain.'],
      ['update', body.slice(0, 11)], ['finish', body.replace('First', 'Revised')])
    return [name + ' width ' + width, frames]
  }))

  const intro = 'See [guide][SS] now.\n\nAfter.\n\n'
  const definition = '[ẞ]: </first>\n "Line &amp; more"'
  // The shipping at-rest string includes the title. Its sanitized live
  // link has only the href. Preserve each route's own behavior.
  const resolved = ['/first', null]
  for (const enabled of [true, false]) {
    // With link references off, a closing HTML tag is raw HTML. Use a
    // bare path so the control only exercises the extension switch.
    const full = intro + (enabled ? definition : definition.replace('</first>', '/first'))
    const corrected = full.replace('/first', '/other')
    streams.push(['selected late link ' + enabled, [
      ['update', intro],
      ['update', intro + (enabled ? '[ẞ]: </fi' : '[ẞ]: /fi'), 'guide'],
      ['update', full],
      ['finish', undefined, undefined, enabled ? resolved : null],
      ['finish', undefined, 'guide', enabled ? resolved : null],
      ['update', full + '\n\n[ss]: /duplicate\n\n', 'guide'],
      ['finish', undefined, undefined, enabled ? resolved : null],
      ['finish', corrected, 'guide', enabled ? ['/other', null] : null],
      ['update', intro, 'guide'],
      ['finish', undefined, undefined, null],
    ], enabled])
  }
  // Stop at every UTF-16 boundary, then resume the same instance. In
  // particular a tentative destination at EOF may later acquire a title.
  for (const body of [
    '[ẞ]: <./a b> "one\n two"',
    '[SS]: /a(b)c\n (a\\)b)',
    '[ss]: /a "title" dirty',
    '[SS]: /a\n "title" dirty',
    '[SS]: /a "😀\n \t\nend"',
    'Also [here](<./x y> "a\\\"b").',
  ]) {
    const frames = [['update', intro]]
    for (let i = 0; i <= body.length; i++) {
      frames.push(['update', intro + body.slice(0, i), 'guide'], ['finish'])
    }
    streams.push(['EOF ' + body, frames])
  }
  return streams
}
