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
 * whose attributes the caller syncs. An href-only change can also reuse a
 * link with the same rendered label. Children are reconciled separately.
 */
function canReuse(node: Node, next: Node): boolean {
  if (node.nodeType !== next.nodeType) return false
  if (node.nodeType === ELEMENT_NODE) {
    const live = node as Element
    const target = next as Element
    return (
      live.tagName === target.tagName &&
      (attributesEqual(live, target) ||
        isFormingPromotion(live, target) ||
        (live.tagName === 'A' &&
          live.attributes.length === 1 && live.hasAttribute('href') &&
          target.attributes.length === 1 && target.hasAttribute('href') &&
          live.innerHTML === target.innerHTML))
    )
  }
  if (node.nodeType === TEXT_NODE) return true
  if (node.nodeType === COMMENT_NODE) return true
  /* c8 ignore start -- unreachable: rendered-markdown subtrees contain only
     element, text, and comment nodes; other node types never appear. */
  return false
  /* c8 ignore stop */
}

/**
 * A late definition turns one literal paragraph into text + link + text.
 * Resuming after finish can undo that decision. Move the label Text
 * atomically between the two shapes. Even an atomic move resets live Range
 * endpoints in Chromium and Firefox. Restore both in their original order.
 * Only the sanitized template supplies the new structure and attributes.
 */
function keepLinkLabel(parent: Element, template: Element): boolean {
  const opening = parent.firstElementChild?.tagName !== 'A'
  const plain = opening ? parent : template
  const rich = opening ? template : parent
  const link = rich.firstElementChild
  if (link?.tagName !== 'A' || link.nextElementSibling || rich.childNodes.length > 3 ||
      !parent.moveBefore) return false
  const selection = parent.ownerDocument.getSelection()
  // A formatted label can already be a run of intact siblings between
  // the literal opening and closing brackets. Align that run before the
  // ordinary morph patches the two surrounding text nodes.
  if (plain.firstElementChild && selection) {
    if (!plain.firstChild?.nodeValue?.endsWith('[') ||
        !plain.lastChild?.nodeValue?.startsWith(']')) return false
    const run = Array.from(plain.childNodes).slice(1, -1)
    if (run.length !== link.childNodes.length ||
        !run.every((node, i) => node.isEqualNode(link.childNodes[i]!))) return false
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
    // The literal paragraph has bracket text on both sides. Align the
    // edges even for a standalone link or a link at a paragraph boundary.
    if (!link.previousSibling) opening ? parent.firstChild!.remove() : parent.prepend('')
    if (!link.nextSibling) opening ? parent.lastChild!.remove() : parent.append('')
    if (opening) {
      const target = parent.insertBefore(link.cloneNode(false) as Element, run[0]!)
      for (const node of run) target.moveBefore(node, null)
    } else {
      while (link.firstChild) parent.moveBefore(link.firstChild, link)
      link.remove()
    }
    if (anchorNode?.nodeType === TEXT_NODE && focusNode?.nodeType === TEXT_NODE &&
        parent.contains(anchorNode) && parent.contains(focusNode)) {
      selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
    }
    // Continue the positional morph. The children are now aligned.
    return false
  }
  const label = link.firstChild as Text | null
  const literal = plain.firstChild as Text | null
  if (label?.nodeType !== TEXT_NODE || label.nextSibling ||
      literal?.nodeType !== TEXT_NODE || literal.nextSibling) return false
  const prefix = link.previousSibling?.textContent ?? ''
  if (!literal.data.startsWith(prefix + '[' + label.data + ']')) return false
  const start = prefix.length + 1
  const delta = opening ? -start : start
  const text = opening ? literal : label
  const selected = selection?.anchorNode === text && selection.focusNode === text
  // Never move an endpoint away from a different word or across nodes.
  if (!selected && (selection?.anchorNode === text || selection?.focusNode === text)) return false
  const anchor = selected ? selection.anchorOffset + delta : 0
  const focus = selected ? selection.focusOffset + delta : 0
  if (opening && (Math.min(anchor, focus) < 0 || Math.max(anchor, focus) > label.length)) return false
  if (opening) {
    label.remove()
    parent.append(...Array.from(template.childNodes))
    link.moveBefore(text, null)
    text.data = label.data
  } else {
    parent.moveBefore(text, null)
    while (parent.firstChild !== text) parent.firstChild!.remove()
    text.data = literal.data
  }
  if (selected) selection.setBaseAndExtent(text, anchor, text, focus)
  return true
}

/**
 * Reconcile `parent`'s children in place so those from `offset` onward match
 * `template`'s children, reusing existing nodes wherever `canReuse` holds. Nodes
 * before `offset` are left untouched (used to protect a frozen prefix, #21).
 * Nodes taken from `template` are moved into `parent`; `template` is left
 * partially emptied and discarded by the caller.
 */
function morphChildren(parent: Node, template: Node, offset = 0, trimTrailing = true): void {
  if (!offset && trimTrailing && (parent as Element).tagName === 'P' &&
      keepLinkLabel(parent as Element, template as Element)) return
  const nextChildren = Array.from(template.childNodes)
  for (let i = 0; i < nextChildren.length; i++) {
    const next = nextChildren[i]
    if (!next) continue
    const current = parent.childNodes[offset + i]
    if (!current) {
      parent.appendChild(next)
      continue
    }
    if (canReuse(current, next)) {
      if (current.nodeType === ELEMENT_NODE) {
        // A no-op unless canReuse accepted a forming promotion or an href edit.
        syncAttributes(current as Element, next as Element)
        morphChildren(current, next)
      } else if (current.nodeType === TEXT_NODE || current.nodeType === COMMENT_NODE) {
        if ((current as CharacterData).data !== (next as CharacterData).data) {
          ;(current as CharacterData).data = (next as CharacterData).data
        }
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
