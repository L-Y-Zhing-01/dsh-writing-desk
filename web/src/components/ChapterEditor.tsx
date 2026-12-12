import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { CanonHighlight, setCanonTerms, type CanonKind, type CanonTerm } from '../editor/CanonHighlight'
import { textToHtml } from '../utils'
import type { EditorPrefs } from '../types'

export interface ChapterEditorHandle {
  /** 在正文中选中一段文字并滚动到可见位置；找不到返回 false。 */
  revealText: (text: string) => boolean
  /** 用新正文整体替换编辑器内容（保留 undo 之外的光标位置处理）。 */
  replaceAll: (text: string) => boolean
}

interface ChapterEditorProps {
  initialContent: string
  onChange: (text: string) => void
  editor: EditorPrefs
  terms: CanonTerm[]
  onCanonClick?: (target: { kind: CanonKind; id: string }) => void
  onQuickCreate?: (payload: { text: string; x: number; y: number; offset: number }) => void
}

const FONT_STACKS: Record<EditorPrefs['fontFamily'], string> = {
  songti: '"Source Han Serif SC", "Noto Serif SC", "Songti SC", SimSun, serif',
  heiti: '"Source Han Sans SC", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  kaiti: '"Kaiti SC", KaiTi, STKaiti, serif',
  custom: 'system-ui, sans-serif',
}

export const ChapterEditor = forwardRef<ChapterEditorHandle, ChapterEditorProps>(function ChapterEditor(
  { initialContent, onChange, editor, terms, onCanonClick, onQuickCreate },
  ref,
) {
  const instance = useEditor({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        codeBlock: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        horizontalRule: false,
      }),
      CanonHighlight.configure({ terms }),
    ],
    content: textToHtml(initialContent),
    autofocus: 'end',
    editorProps: {
      attributes: {
        class: 'wd-prose',
        spellcheck: 'false',
        'aria-label': '正文编辑器',
      },
    },
    onUpdate: ({ editor: current }) => {
      onChange(current.getText({ blockSeparator: '\n\n' }))
    },
  })

  useEffect(() => {
    if (instance) setCanonTerms(instance, terms)
  }, [instance, terms])

  useImperativeHandle(
    ref,
    () => ({
      revealText(raw: string) {
        if (!instance) return false
        const needle = String(raw || '')
          .replace(/^[\s“”"'「」『』…]+/u, '')
          .replace(/[\s“”"'「」『』…]+$/u, '')
        if (!needle) return false

        const chars: Array<{ pos: number; ch: string }> = []
        instance.state.doc.descendants((node, pos) => {
          if (node.isText && node.text) {
            for (let index = 0; index < node.text.length; index += 1) {
              chars.push({ pos: pos + index, ch: node.text[index] })
            }
          }
        })
        const haystack = chars.map((item) => item.ch).join('')
        const candidates = [needle, needle.slice(0, 16), needle.slice(0, 8)].filter(
          (item, index, list) => item.length >= 2 && list.indexOf(item) === index,
        )

        for (const candidate of candidates) {
          const index = haystack.indexOf(candidate)
          if (index < 0) continue
          const from = chars[index].pos
          const to = chars[index + candidate.length - 1].pos + 1
          instance.chain().focus().setTextSelection({ from, to }).scrollIntoView().run()
          return true
        }
        return false
      },
      replaceAll(raw: string) {
        if (!instance) return false
        instance.chain().setContent(textToHtml(raw), true).run()
        return true
      },
    }),
    [instance],
  )

  const style = {
    '--wd-prose-font': FONT_STACKS[editor.fontFamily],
    '--wd-prose-size': `${editor.fontSizePt}pt`,
    '--wd-prose-leading': String(editor.lineHeight),
    '--wd-prose-para': `${editor.paragraphSpacingEm}em`,
    '--wd-prose-measure': `${editor.measureEm}em`,
  } as CSSProperties

  function handleClick(event: ReactMouseEvent<HTMLDivElement>) {
    const target = (event.target as HTMLElement).closest('.canon-mark') as HTMLElement | null
    if (!target || !onCanonClick) return
    const id = target.dataset.canonId
    const kind = target.dataset.canonKind as CanonKind | undefined
    if (id && kind) onCanonClick({ kind, id })
  }

  function handleContextMenu(event: ReactMouseEvent<HTMLDivElement>) {
    if (!instance || !onQuickCreate) return
    const { from, to } = instance.state.selection
    if (from === to) return
    const text = instance.state.doc.textBetween(from, to, '\n\n').trim()
    if (!text) return
    const offset = instance.state.doc.textBetween(0, from, '\n\n', '\n').length
    event.preventDefault()
    onQuickCreate({ text, x: event.clientX, y: event.clientY, offset })
  }

  return (
    <div className="chapter-editor" style={style} onClick={handleClick} onContextMenu={handleContextMenu}>
      {instance ? (
        <EditorContent editor={instance} />
      ) : (
        <div className="editor-loading">编辑器加载中…</div>
      )}
    </div>
  )
})