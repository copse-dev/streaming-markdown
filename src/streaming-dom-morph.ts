// Minimal DOM reconciliation for the committed-markdown subtree.
//
// Streaming re-renders the whole "safe prefix" of committed markdown whenever it
// grows, but assigning `container.innerHTML` tears down and rebuilds every node —
// including already-committed blocks that did not change. That full-subtree
// replacement is what makes pending→committed transitions jump: sibling blocks
// lose node identity, so a host cannot animate the promotion and the browser
// reflows the entire block.
//
// `morphInnerHtml` produces the *same* serialized output as `innerHTML = html`
// (so streaming convergence is unaffected) while preserving the identity of every
// node whose open tag and attributes are unchanged. A node is only reused when it
// is structurally interchangeable with its counterpart, which keeps the
// serialization byte-for-byte identical to a fresh parse.

import { FORMING_FENCE_PRE_CLASS } from './fence-handlers.ts'
import { updateCharacterData } from './streaming-text-dom.ts'
import { setPresanitizedHtml } from './html-sink.ts'
import type { SanitizedHtml } from './sanitize.ts'

const TEXT_NODE = 3
const ELEMENT_NODE = 1
const COMMENT_NODE = 8

function attributesEqual(a: Element, b: Element): boolean {
  const aAttrs = a.attributes
  const bAttrs = b.attributes
  if (aAttrs.length !== bAttrs.length) return false
  for (let i = 0; i < aAttrs.length; i++) {
    const aAttr = aAttrs[i]
    const bAttr = bAttrs[i]
    if (!aAttr || !bAttr) return false
    if (aAttr.name !== bAttr.name || aAttr.value !== bAttr.value) return false
  }
  return true
}

/**
 * `next` is `node` with {@link FORMING_FENCE_PRE_CLASS} dropped from its class
 * list and every other attribute unchanged: a forming fence (or math block)
 * nested in a committed list item / blockquote whose closing line just
 * committed. The motion contract makes that promotion class-only, so the element
 * keeps its identity and only its class attribute is synced.
 */
function isFormingPromotion(node: Element, next: Element): boolean {
  const cls = node.getAttribute('class')
  if (!cls) return false
  const rest = ` ${cls} `.replace(` ${FORMING_FENCE_PRE_CLASS} `, ' ').trim()
  if (rest === cls || next.getAttribute('class') !== (rest || null)) return false
  // Same attribute count (`class` dropped entirely when nothing is left) and
  // every other attribute unchanged.
  if (node.attributes.length !== next.attributes.length + (rest ? 0 : 1)) return false
  for (const attr of Array.from(next.attributes)) {
    if (attr.name !== 'class' && node.getAttribute(attr.name) !== attr.value) return false
  }
  return true
}

/**
 * Reusable iff the node can stand in for `next` without changing serialization:
 * same node type, and for elements the same tag and identical attribute list
 * (names, values, and order) — or a forming promotion ({@link isFormingPromotion}),
 * whose attributes the caller syncs. Children are reconciled separately.
 */
function canReuse(node: Node, next: Node): boolean {
  if (node.nodeType !== next.nodeType) return false
  if (node.nodeType === ELEMENT_NODE) {
    return (
      (node as Element).tagName === (next as Element).tagName &&
      (attributesEqual(node as Element, next as Element) ||
        isFormingPromotion(node as Element, next as Element))
    )
  }
  if (node.nodeType === TEXT_NODE) return true
  if (node.nodeType === COMMENT_NODE) return true
  /* c8 ignore start -- unreachable: rendered-markdown subtrees contain only
     element, text, and comment nodes; other node types never appear. */
  return false
  /* c8 ignore stop */
}

// Only the first newly appended element in this commit can be the open
// fence. A newline separator may be appended before it. Keep the candidate
// scoped to this root, including when a host callback renders another root.
const formingFences = new WeakMap<Node, Element>()

export function withFormingFence(root: Element, fence: Element, commit: () => void): void {
  formingFences.set(root, fence)
  try {
    commit()
  } finally {
    formingFences.delete(root)
  }
}

function promoteFence(parent: Element, next: Node): Element | undefined {
  const fence = formingFences.get(parent)
  if (!fence) return
  formingFences.delete(parent)
  if (!canReuse(fence, next)) return

  const selection = parent.ownerDocument.getSelection()
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection ?? {}
  // Even an atomic move can reset a live range. Never collapse multiple
  // ranges into one, or change a selection outside the moving subtree.
  const repair = selection?.rangeCount === 1 &&
    anchorNode?.nodeType === TEXT_NODE && focusNode?.nodeType === TEXT_NODE &&
    (fence.contains(anchorNode) || fence.contains(focusNode))
  if (typeof parent.moveBefore === 'function') parent.moveBefore(fence, null)
  else parent.appendChild(fence)
  if (repair && (selection.anchorNode !== anchorNode || selection.focusNode !== focusNode ||
      selection.anchorOffset !== anchorOffset || selection.focusOffset !== focusOffset)) {
    selection.setBaseAndExtent(anchorNode, anchorOffset!, focusNode, focusOffset!)
  }
  return fence
}

/**
 * Reconcile `parent`'s children in place so those from `offset` onward match
 * `template`'s children, reusing existing nodes wherever `canReuse` holds. Nodes
 * before `offset` are left untouched (used to protect a frozen prefix, #21).
 * Nodes taken from `template` are moved into `parent`; `template` is left
 * partially emptied and discarded by the caller.
 */
function morphChildren(parent: Node, template: Node, offset = 0, trimTrailing = true): void {
  const nextChildren = Array.from(template.childNodes)
  for (let i = 0; i < nextChildren.length; i++) {
    const next = nextChildren[i]
    if (!next) continue
    const current = parent.childNodes[offset + i] ??
      (next.nodeType === ELEMENT_NODE ? promoteFence(parent as Element, next) : undefined)
    if (!current) {
      parent.appendChild(next)
      continue
    }
    if (canReuse(current, next)) {
      if (current.nodeType === ELEMENT_NODE) {
        // A no-op unless canReuse accepted a forming promotion.
        syncAttributes(current as Element, next as Element)
        morphChildren(current, next)
      } else if (current.nodeType === TEXT_NODE || current.nodeType === COMMENT_NODE) {
        updateCharacterData(current as CharacterData, (next as CharacterData).data)
      }
    } else {
      // A reused slot must be replaced in place; a fresh append (no current)
      // was handled above, so `current` exists here. Range morphs (`trim
      // Trailing` false) rely on positional replacement never shifting later
      // siblings.
      parent.replaceChild(next, current)
    }
  }
  if (trimTrailing) {
    while (parent.childNodes.length > offset + nextChildren.length) {
      parent.lastChild?.remove()
    }
  }
}

/**
 * Set `container`'s contents to `html`, reusing existing nodes where possible so
 * unchanged blocks keep their identity across the update. The resulting
 * serialization is identical to `container.innerHTML = html`.
 */
export function morphInnerHtml(container: HTMLElement, html: SanitizedHtml | ''): void {
  // Reconcile the whole child list. `morphInnerHtmlFrom(_, 0, '')` trims every
  // child (equivalent to `replaceChildren()`), so the empty case needs no
  // special-casing here.
  morphInnerHtmlFrom(container, 0, html)
}

/**
 * Like {@link morphInnerHtml} but reconciles only the children from `startIndex`
 * onward, leaving the first `startIndex` children (a frozen prefix) untouched.
 * The resulting serialization of the `[startIndex, …)` region is identical to
 * having assigned that region via `innerHTML` (#21). Returns the parse's
 * top-level node count — after the reconcile (which trims trailing leftovers)
 * the container holds exactly `startIndex + count` children, so the caller can
 * memoize the region's extent without a second, count-only parse (mirrors
 * {@link morphInnerHtmlRangeFrom}; ADR 0004 Phase 2).
 */
export function morphInnerHtmlFrom(
  container: HTMLElement,
  startIndex: number,
  html: SanitizedHtml | '',
): number {
  if (html === '') {
    while (container.childNodes.length > startIndex) container.lastChild?.remove()
    return 0
  }
  // Shallow-clone the container so `html` parses in an identical context to
  // `container.innerHTML = html`, guaranteeing byte-identical serialization.
  // Callers pass sanitized markup; the sink helper only routes the assignment
  // through the Trusted Types policy when one is active.
  const template = container.cloneNode(false) as HTMLElement
  setPresanitizedHtml(template, html)
  const count = template.childNodes.length
  morphChildren(container, template, startIndex)
  return count
}

/**
 * Reconcile only the children at `[startIndex, startIndex + N)` against
 * `html`'s parse — N being the parse's top-level node count, which is
 * returned — leaving both the prefix AND any later siblings untouched (the
 * caller reconciles the following range itself). Splitting a commit into a
 * delta range morph and a tail morph lets the delta parse exactly once: the
 * morph template doubles as the frozen node count (#21 gap C), which
 * previously cost a second, count-only parse of the sanitized delta on every
 * commit.
 */
export function morphInnerHtmlRangeFrom(
  container: HTMLElement,
  startIndex: number,
  html: SanitizedHtml | '',
): number {
  if (html === '') return 0
  const template = container.cloneNode(false) as HTMLElement
  setPresanitizedHtml(template, html)
  const count = template.childNodes.length
  morphChildren(container, template, startIndex, false)
  return count
}

/**
 * Reconcile `el`'s children from `offset` onward against `template`'s children,
 * leaving the first `offset` children untouched. Used for intra-list freezing
 * (#29): the frozen `<li>` prefix of a still-growing `<ul>` is never touched,
 * only the items after it are reconciled. Nodes are moved out of `template`.
 */
export function morphElementChildrenFrom(el: Element, template: Element, offset: number): void {
  morphChildren(el, template, offset)
}

/**
 * Make `el`'s attribute list byte-identical (names, values, and order) to
 * `template`'s, without touching children. A shared streaming list element can
 * legitimately change attributes while its frozen items must not be re-rendered
 * — e.g. `<ul>` gaining `class="contains-task-list"` when a later item adds a
 * checkbox (#29).
 */
export function syncAttributes(el: Element, template: Element): void {
  if (attributesEqual(el, template)) return
  while (el.attributes.length > 0) {
    const attr = el.attributes[0]
    if (!attr) break
    el.removeAttribute(attr.name)
  }
  for (let i = 0; i < template.attributes.length; i++) {
    const attr = template.attributes[i]
    if (attr) el.setAttribute(attr.name, attr.value)
  }
}
