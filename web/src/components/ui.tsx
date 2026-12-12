import type { ReactNode } from 'react'

/**
 * 通用 UI 原语。
 *
 * 这里只放跨页面复用、且不携带业务语义的小组件；业务组件留在各自的文件里。
 * 所有样式都走 `app.css` 的 `--brand` / `--line` 等变量，跟随主题自动切换。
 */

export interface TabItem<T extends string = string> {
  id: T
  label: ReactNode
}

export interface TabsProps<T extends string = string> {
  items: ReadonlyArray<TabItem<T>>
  value: T
  onChange: (id: T) => void
  /** 供读屏使用的分组名。 */
  ariaLabel?: string
  /** `underline`：底部一条指示线；`pill`：胶囊高亮。默认 `pill`。 */
  variant?: 'pill' | 'underline'
  /** 让每个标签等分剩余宽度。 */
  fill?: boolean
  className?: string
}

/**
 * 受控标签页。只负责渲染与键盘可达性，不持有内部状态。
 *
 * 使用方负责把 `value` 收敛到 `items` 里真实存在的 id，避免出现“选中项不在列表里”
 * 的空白态——`CanonRail` 里 `names` 标签就是这样映射到 `characters` 的。
 */
export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = 'pill',
  fill = false,
  className,
}: TabsProps<T>) {
  const classes = ['wd-tabs', `is-${variant}`]
  if (fill) classes.push('is-fill')
  if (className) classes.push(className)

  return (
    <div className={classes.join(' ')} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.id === value
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={active ? 'is-active' : undefined}
            onClick={() => {
              if (!active) onChange(item.id)
            }}
          >
            <span>{item.label}</span>
          </button>
        )
      })}
    </div>
  )
}
