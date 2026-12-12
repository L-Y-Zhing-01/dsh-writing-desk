import { Extension } from '@tiptap/core'
import type { Editor } from '@tiptap/react'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export type CanonKind = 'character' | 'world' | 'foreshadow'

export interface CanonTerm {
  id: string
  kind: CanonKind
  label: string
}

const canonHighlightKey = new PluginKey('canonHighlight')

function buildDecorations(doc: Parameters<typeof DecorationSet.create>[0], terms: CanonTerm[]): DecorationSet {
  const sorted = terms
    .filter((term) => term.label && term.label.trim().length >= 2)
    .sort((a, b) => b.label.length - a.label.length)
  const decorations: Decoration[] = []

  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return
    const text = node.text
    const ranges: Array<{ from: number; to: number; term: CanonTerm }> = []

    for (const term of sorted) {
      let index = text.indexOf(term.label)
      while (index >= 0) {
        ranges.push({
          from: pos + index,
          to: pos + index + term.label.length,
          term,
        })
        index = text.indexOf(term.label, index + term.label.length)
      }
    }

    ranges.sort((a, b) => a.from - b.from || b.to - a.to)
    const accepted: typeof ranges = []
    for (const range of ranges) {
      if (accepted.some((item) => range.from < item.to && range.to > item.from)) continue
      accepted.push(range)
    }

    for (const range of accepted) {
      decorations.push(
        Decoration.inline(range.from, range.to, {
          class: `canon-mark canon-${range.term.kind}`,
          'data-canon-id': range.term.id,
          'data-canon-kind': range.term.kind,
          title: range.term.label,
        } as never),
      )
    }
  })

  return DecorationSet.create(doc, decorations)
}

export const CanonHighlight = Extension.create<{ terms: CanonTerm[] }>({
  name: 'canonHighlight',

  addOptions() {
    return { terms: [] }
  },

  addProseMirrorPlugins() {
    const options = this.options
    return [
      new Plugin({
        key: canonHighlightKey,
        state: {
          init: (_config, state) => buildDecorations(state.doc, options.terms),
          apply: (tr, old, _oldState, newState) => {
            const next = tr.getMeta(canonHighlightKey) as CanonTerm[] | undefined
            if (next) return buildDecorations(newState.doc, next)
            if (tr.docChanged) return buildDecorations(newState.doc, options.terms)
            return old
          },
        },
        props: {
          decorations(state) {
            return canonHighlightKey.getState(state)
          },
        },
      }),
    ]
  },
})

export function setCanonTerms(editor: Editor, terms: CanonTerm[]) {
  editor.view.dispatch(editor.state.tr.setMeta(canonHighlightKey, terms))
}