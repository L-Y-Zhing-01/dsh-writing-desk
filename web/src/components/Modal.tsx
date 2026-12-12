import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { IconClose } from '../icons'

interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
  /** 打开右下角拖拽手柄，允许手动调整卡片尺寸。 */
  resizable?: boolean
  /** 默认高度；配合 resizable 使用。 */
  height?: number
  /** 记住该卡片上次调整后的尺寸。 */
  sizeKey?: string
}

interface ModalSize {
  w: number
  h: number
}

const MIN_WIDTH = 440
const MIN_HEIGHT = 360

function readSize(key?: string): ModalSize | null {
  if (!key) return null
  try {
    const raw = window.localStorage.getItem(`wd:modal-size:${key}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ModalSize>
    if (
      typeof parsed.w === 'number' &&
      typeof parsed.h === 'number' &&
      Number.isFinite(parsed.w) &&
      Number.isFinite(parsed.h)
    ) {
      return { w: parsed.w, h: parsed.h }
    }
  } catch {
    // 本地存储不可用或内容损坏时退回默认尺寸。
  }
  return null
}

function storeSize(key: string | undefined, size: ModalSize | null) {
  if (!key) return
  try {
    if (size) window.localStorage.setItem(`wd:modal-size:${key}`, JSON.stringify(size))
    else window.localStorage.removeItem(`wd:modal-size:${key}`)
  } catch {
    // 忽略存储失败。
  }
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  width = 560,
  resizable = false,
  height,
  sizeKey,
}: ModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null)
  const onCloseRef = useRef(onClose)
  const [size, setSize] = useState<ModalSize | null>(() => readSize(sizeKey))

  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  useEffect(() => {
    setSize(readSize(sizeKey))
  }, [sizeKey])

  useEffect(() => {
    if (!open) return
    const dialog = modalRef.current
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const focusables = () =>
      dialog
        ? Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
            ),
          ).filter((element) => element.offsetParent !== null)
        : []

    if (dialog && !dialog.contains(document.activeElement)) {
      const preferred =
        dialog.querySelector<HTMLElement>('input:not([disabled]), textarea:not([disabled]), select:not([disabled])') ||
        dialog
      preferred.focus()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current()
        return
      }
      if (event.key !== 'Tab' || !dialog) return
      const list = focusables()
      if (list.length === 0) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = list[0]
      const last = list[list.length - 1]
      const active = document.activeElement
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (active === last || !dialog.contains(active))) {
        event.preventDefault()
        first.focus()
      }
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener('keydown', onKeyDown)
      previousFocus?.focus?.()
    }
  }, [open])

  function startResize(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault()
    event.stopPropagation()
    const element = modalRef.current
    if (!element) return
    const rect = element.getBoundingClientRect()
    const origin = { x: event.clientX, y: event.clientY, w: rect.width, h: rect.height }
    let latest: ModalSize = { w: Math.round(rect.width), h: Math.round(rect.height) }

    const onMove = (moveEvent: PointerEvent) => {
      const maxWidth = Math.max(MIN_WIDTH, window.innerWidth - 24)
      const maxHeight = Math.max(MIN_HEIGHT, window.innerHeight - 32)
      latest = {
        w: Math.min(maxWidth, Math.max(MIN_WIDTH, Math.round(origin.w + moveEvent.clientX - origin.x))),
        h: Math.min(maxHeight, Math.max(MIN_HEIGHT, Math.round(origin.h + moveEvent.clientY - origin.y))),
      }
      setSize(latest)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      storeSize(sizeKey, latest)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  function resetSize() {
    setSize(null)
    storeSize(sizeKey, null)
  }

  if (!open) return null

  const style: CSSProperties = { width: size ? size.w : width }
  if (resizable) style.height = size ? size.h : height

  return (
    <div
      className="wd-modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={modalRef}
        className={`wd-modal${resizable ? ' is-resizable' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        style={style}
      >
        <div className="wd-modal-head">
          <h2>{title}</h2>
          <button className="wd-icon-btn" type="button" onClick={onClose} aria-label="关闭">
            <IconClose size={18} />
          </button>
        </div>
        <div className="wd-modal-body">{children}</div>
        {footer && <div className="wd-modal-foot">{footer}</div>}
        {resizable ? (
          <div
            className="wd-modal-grip"
            role="separator"
            aria-label="拖动调整窗口大小"
            title="拖动调整大小，双击恢复默认"
            onPointerDown={startResize}
            onDoubleClick={resetSize}
          />
        ) : null}
      </div>
    </div>
  )
}