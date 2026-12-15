// A real-browser trace of user-visible behavior. HTML alone cannot reveal
// a subtree replacement, selection loss, or mutations in settled content.
function trace(api, frames, policy) {
  api.setDefaultConfig({
    trustedTypesPolicy: policy,
    sanitizerBackend: api.dompurifyBackend,
    linkReferences: true,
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
    for (const [method, tail] of frames) {
      if (tail === undefined) renderer[method]()
      else renderer[method]('# Fixed\n\nA settled paragraph.\n\n' + tail)
      if (host.querySelector('h1') !== heading || heading.firstChild !== anchor ||
          anchor.data !== 'Fixed' || selection.anchorNode !== anchor || selection.toString() !== 'ixe') {
        throw new Error('Settled heading text or selection disturbed: ' + JSON.stringify([method, tail]))
      }
      const mutations = observer.takeRecords().map(record => [
        record.type, id(record.target), record.attributeName, record.oldValue,
        Array.from(record.addedNodes, id), Array.from(record.removedNodes, id),
      ])
      log.push([host.innerHTML, contents(host), selectionState(), mutations])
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
  for (const [name, frames] of cases) {
    const left = trace(baseline, frames, policy)
    const right = trace(candidate, frames, policy)
    for (let i = 0; i < left.length; i++) {
      for (const [channel, label] of ['markup', 'node lifetimes', 'selection', 'mutations'].entries()) {
        if (JSON.stringify(left[i][channel]) !== JSON.stringify(right[i][channel])) {
          throw new Error(name + ' frame ' + i + ' differs in ' + label + ': ' + JSON.stringify(frames[i]))
        }
      }
      steps++
      mutations += left[i][3].length
    }
  }
  return { steps, mutations }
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
  return cases.flatMap(([name, body]) => [1, 5, 17].map(width => {
    const frames = []
    for (let i = 0; i < body.length; i += width) frames.push(['update', body.slice(0, i + width)])
    frames.push(['update', body], ['finish'], ['finish'], ['update', body + '\nAgain.'],
      ['update', body.slice(0, 11)], ['finish', body.replace('First', 'Revised')])
    return [name + ' width ' + width, frames]
  }))
}
