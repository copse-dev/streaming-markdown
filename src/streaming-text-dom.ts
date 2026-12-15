// Append without replacing the existing character data. Range endpoints in
// the previous text (for example a user's selection) must stay where they are.
export function updateCharacterData(node: CharacterData, value: string): void {
  const previous = node.data
  if (previous === value) return
  if (value.startsWith(previous)) {
    node.appendData(value.slice(previous.length))
    return
  }

  // A late Markdown decision or caller edit can change existing text.
  // Patch only the changing span so unaffected range endpoints survive.
  let start = 0
  const shortest = Math.min(previous.length, value.length)
  while (start < shortest && previous[start] === value[start]) start++
  let oldEnd = previous.length
  let newEnd = value.length
  while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === value[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  node.replaceData(start, oldEnd - start, value.slice(start, newEnd))
}

export function syncPlainText(parent: Element, value: string): void {
  const first = parent.firstChild
  if (first && first.nodeType === 3 && !first.nextSibling && value !== '') {
    updateCharacterData(first as Text, value)
  } else if (parent.textContent !== value || (first && value === '')) {
    parent.textContent = value
  }
}
