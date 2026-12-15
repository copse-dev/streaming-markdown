import type { BlockToken } from './block-tokenizer.ts'
import type { FootnoteDefinition } from './footnotes.ts'
import type { LinkReference } from './link-references.ts'

export interface DefinitionIndex<T> {
  /** True only on the first sealed occurrence in this namespace. */
  seal(label: string, value: T): boolean
  /** A detached, insertion-ordered view. Suffix entries remain provisional. */
  view(suffix: ReadonlyMap<string, T>): ReadonlyMap<string, T>
}

export interface DefinitionState {
  links: DefinitionIndex<LinkReference>
  notes: DefinitionIndex<FootnoteDefinition>
}

export type Collector<T> = (source: string, tokens?: BlockToken[]) => ReadonlyMap<string, T>

export function sealDefinitions<T>(
  index: DefinitionIndex<T>,
  source: string,
  sealed: BlockToken[],
  collect: Collector<T>,
): ReadonlyMap<string, T> {
  const delta = new Map<string, T>()
  if (sealed.length) {
    for (const [label, value] of collect(source, sealed)) {
      if (index.seal(label, value)) delta.set(label, value)
    }
  }
  return delta
}
