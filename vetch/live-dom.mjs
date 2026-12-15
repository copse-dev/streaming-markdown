// A real-browser trace of user-visible behavior. HTML alone cannot reveal
// a subtree replacement, selection loss, or mutations in settled content.
function trace(api, frames, policy, linkReferences, preserve) {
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
    let unselected
    let word
    let paragraph
    const settled = host.querySelector('p').firstChild
    for (const [method, tail, focus, expected] of frames) {
      // The escaped-label fixture leaves the selection in the heading.
      // Capture the literal Text before the link appears.
      if (!unselected) {
        unselected = Array.from(host.querySelectorAll('.stream-complete p:not(.stream-pending)')).find(
          p => p.firstChild?.nodeType === Node.TEXT_NODE && p.firstChild.data === '[text][label[1]]',
        )?.firstChild
      }
      if (focus && (!preserve || !selected)) {
        // Reproduce the old control's repeated selections. On the patched
        // renderer set it just once, before the first change to the link.
        const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
        let node = walker.nextNode()
        while (node && !node.data.includes(focus)) node = walker.nextNode()
        if (!node) throw new Error('Missing visible selection target ' + focus)
        selected = node
        paragraph = node.parentElement.closest('p')
        word = focus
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
      if (settled !== host.querySelector('p').firstChild) throw new Error('Settled paragraph replaced')
      if (preserve && selected) {
        const at = selected.data.indexOf(word)
        if (!selected.isConnected || !paragraph.contains(selected) || at < 0 ||
            selection.anchorNode !== selected || selection.focusNode !== selected ||
            selection.anchorOffset !== at + word.length || selection.focusOffset !== at ||
            selection.toString() !== word) {
          throw new Error('Lost label identity or backward selection ' + JSON.stringify([method, input]))
        }
      }
      // A rewind into a partial pending paragraph drops the entire
      // committed label. A later replacement starts a new lifetime.
      if (unselected && !host.querySelector('.stream-complete p:nth-of-type(2):not(.stream-pending)')) {
        unselected = undefined
      }
      const link = unselected && host.querySelector('a')
      if (preserve && link && link.firstChild !== unselected) {
        throw new Error('Detached label ' + JSON.stringify([method, input, unselected.data, link.outerHTML]))
      }
      const mutations = observer.takeRecords().map(record => [
        record.type, id(record.target), record.attributeName, record.oldValue,
        Array.from(record.addedNodes, id), Array.from(record.removedNodes, id),
      ])
      log.push([
        host.innerHTML, contents(host), selectionState(), mutations,
        selected && [id(selected), selected.isConnected, selected.data],
        api.renderStreamingMarkdown(input), atRest, host.innerText, link && link.firstChild === unselected,
      ])
    }
    return log
  } finally {
    observer.disconnect()
    selection.removeAllRanges()
    host.remove()
  }
}

export function compareLiveDom(baseline, candidate, cases, policy, shipping = false) {
  let steps = 0
  let mutations = 0
  let finishes = 0
  let selectedFrames = 0
  let retainedSelections = 0
  let controlLosses = 0
  let controlDetached = 0
  let unselectedFrames = 0
  for (const [name, frames, enabled = true] of cases) {
    const left = trace(baseline, frames, policy, enabled, !shipping)
    const right = trace(candidate, frames, policy, enabled, true)
    let diverged = false
    for (let i = 0; i < left.length; i++) {
      // Once shipping drops a label or its selection, subsequent trace IDs
      // and mutations no longer line up. Continue comparing all rendered
      // outputs and enforcing the stronger identity checks above.
      if (shipping && (left[i][8] === false || (left[i][4] && left[i][2][4] !== 'guide'))) {
        diverged = true
      }
      if (right[i][8]) unselectedFrames++
      for (const [channel, label] of [
        'markup', 'node lifetimes', 'selection', 'mutations', 'selected text node',
        'streaming string', 'at-rest string', 'visible text',
      ].entries()) {
        if (diverged && channel >= 1 && channel <= 4) continue
        if (JSON.stringify(left[i][channel]) !== JSON.stringify(right[i][channel])) {
          throw new Error(name + ' frame ' + i + ' differs in ' + label + ': ' + JSON.stringify(frames[i]))
        }
      }
      if (frames[i][0] === 'finish') finishes++
      if (left[i][4]) {
        selectedFrames++
        if (right[i][2][4] === 'guide') retainedSelections++
        if (left[i][2][4] !== 'guide') controlLosses++
        if (!left[i][4][1]) controlDetached++
      }
      steps++
      mutations += right[i][3].length
    }
  }
  return { steps, mutations, finishes, selectedFrames, retainedSelections, controlLosses, controlDetached, unselectedFrames }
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
  // Select once. Let the definition settle on a real newline, then
  // replace the destination, rewind to literal text and finish again.
  for (const widths of [[1], [2, 9, 3, 1], [100]]) {
    const body = '[ss]: /first\n\nMore.\n'
    const frames = [['update', intro]]
    for (let i = 0, j = 0; i < body.length; j++) {
      i += widths[j % widths.length]
      frames.push(['update', intro + body.slice(0, i), j ? undefined : 'guide'])
    }
    frames.push(['finish'], ['finish', intro + '[ss]: /other'], ['update', intro],
      ['finish', intro + '[ss]: /again'], ['finish'])
    streams.push(['one selection ' + widths, frames])
  }
  return streams
}
