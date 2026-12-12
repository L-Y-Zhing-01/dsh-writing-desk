import { useEffect, useMemo, useRef, useState } from 'react'
import type { Overview } from '../types'
import { dayKey, formatNumber, monthLabel } from '../utils'

type DayMap = Overview['calendar']['days']

interface CalendarProps {
  /** 已拉取到本地的按年日历数据。 */
  data: Record<number, DayMap>
  /** 服务器判定的“今天”，形如 2026-11-25。 */
  today: string
  goal: number
  /** 需要某一年数据时回调（翻页跨年时）。 */
  onNeedYear?: (year: number) => void | Promise<void>
}

interface Cursor {
  year: number
  month: number
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']
const DAYS_PER_VIEW = 42

function levelFor(words: number, goal: number): number {
  if (!words) return 0
  const ratio = words / Math.max(goal || 1, 1)
  return Math.min(4, Math.max(1, Math.ceil(ratio * 4)))
}

function parseKey(key: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (match) return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) }
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() }
}

function addMonths(cursor: Cursor, step: number): Cursor {
  const index = cursor.year * 12 + cursor.month + step
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 }
}

function monthIndex(cursor: Cursor): number {
  return cursor.year * 12 + cursor.month
}

function buildMonth(year: number, month: number): Array<{ key: string; day: number } | null> {
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const total = new Date(year, month + 1, 0).getDate()
  const cells: Array<{ key: string; day: number } | null> = []
  for (let index = 0; index < offset; index += 1) cells.push(null)
  for (let day = 1; day <= total; day += 1) {
    cells.push({ key: dayKey(new Date(year, month, day)), day })
  }
  while (cells.length < DAYS_PER_VIEW) cells.push(null)
  return cells
}

function sumMonth(days: DayMap | undefined, year: number, month: number): number {
  if (!days) return 0
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}`
  let total = 0
  for (const [key, value] of Object.entries(days)) {
    if (key.startsWith(prefix)) total += value?.words || 0
  }
  return total
}

export function WritingCalendar({ data, today, goal, onNeedYear }: CalendarProps) {
  const todayParts = useMemo(() => parseKey(today), [today])
  const [cursor, setCursor] = useState<Cursor>({ year: todayParts.year, month: todayParts.month })
  const [selected, setSelected] = useState<string | null>(today)
  const [flip, setFlip] = useState<'next' | 'prev' | null>(null)
  const flipTimer = useRef<number | null>(null)
  const wheelLock = useRef(0)
  const stepRef = useRef<(offset: number) => void>(() => {})
  const requestedYears = useRef(new Set<number>())
  const stageRef = useRef<HTMLDivElement | null>(null)

  // 跨天后跟随服务器日期。
  useEffect(() => {
    setCursor({ year: todayParts.year, month: todayParts.month })
    setSelected(today)
  }, [todayParts.year, todayParts.month, today])

  useEffect(() => {
    return () => {
      if (flipTimer.current) window.clearTimeout(flipTimer.current)
    }
  }, [])

  // 翻到还没缓存的年份时向上一级要数据。
  useEffect(() => {
    const year = cursor.year
    if (data[year] || !onNeedYear || requestedYears.current.has(year)) return
    requestedYears.current.add(year)
    const result = onNeedYear(year)
    if (result && typeof (result as Promise<void>).then === 'function') {
      void (result as Promise<void>)
        .catch(() => undefined)
        .finally(() => requestedYears.current.delete(year))
    }
  }, [cursor.year, data, onNeedYear])

  const days = data[cursor.year] || {}
  const cells = useMemo(() => buildMonth(cursor.year, cursor.month), [cursor.year, cursor.month])
  const prevCursor = addMonths(cursor, -1)
  const nextCursor = addMonths(cursor, 1)
  const prevCells = useMemo(() => buildMonth(prevCursor.year, prevCursor.month), [prevCursor.year, prevCursor.month])
  const nextCells = useMemo(() => buildMonth(nextCursor.year, nextCursor.month), [nextCursor.year, nextCursor.month])
  const monthWords = useMemo(() => sumMonth(days, cursor.year, cursor.month), [days, cursor.year, cursor.month])
  const prevWords = sumMonth(data[prevCursor.year], prevCursor.year, prevCursor.month)
  const nextWords = sumMonth(data[nextCursor.year], nextCursor.year, nextCursor.month)
  const selectedWords = selected ? days[selected]?.words || 0 : 0

  function flipTo(target: Cursor) {
    const direction = monthIndex(target) >= monthIndex(cursor) ? 'next' : 'prev'
    setFlip(direction)
    setCursor(target)
    const includesToday = target.year === todayParts.year && target.month === todayParts.month
    setSelected(includesToday ? today : null)
    if (flipTimer.current) window.clearTimeout(flipTimer.current)
    flipTimer.current = window.setTimeout(() => setFlip(null), 340)
  }

  function stepBy(offset: number) {
    if (!offset) return
    flipTo(addMonths(cursor, offset))
  }

  useEffect(() => {
    stepRef.current = stepBy
  })

  // 滚轮翻页（用非 passive 监听，避免整页跟着滚）。
  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
      if (Math.abs(delta) < 6) return
      // 日历没完整露出来时先把滚动让给页面。
      const rect = element.getBoundingClientRect()
      if (rect.top < 0 || rect.bottom > window.innerHeight) return
      event.preventDefault()
      const now = Date.now()
      if (now - wheelLock.current < 420) return
      wheelLock.current = now
      stepRef.current(delta > 0 ? 1 : -1)
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [])

  function goToday() {
    const target = { year: todayParts.year, month: todayParts.month }
    if (monthIndex(target) !== monthIndex(cursor)) flipTo(target)
    setSelected(today)
  }

  function renderMini(cellsToRender: Array<{ key: string; day: number } | null>, year: number, month: number) {
    const monthDays = data[year] || {}
    return (
      <span className="cal-mini" aria-hidden="true">
        {cellsToRender.map((cell, index) =>
          cell ? (
            <span
              key={cell.key}
              className={`cal-mini-cell level-${levelFor(monthDays[cell.key]?.words || 0, goal)}`}
            />
          ) : (
            <span key={`${year}-${month}-e${index}`} className="cal-mini-cell is-empty" />
          ),
        )}
      </span>
    )
  }

  return (
    <div className="writing-calendar">
      <div ref={stageRef} className={`cal-stage${flip ? ` is-${flip}` : ''}`}>
        <button
          className="cal-side is-prev"
          type="button"
          onClick={() => stepBy(-1)}
          aria-label={`上个月 ${prevCursor.year} 年 ${prevCursor.month + 1} 月`}
          title={`查看 ${prevCursor.year} 年 ${prevCursor.month + 1} 月`}
        >
          <span className="cal-side-title">{monthLabel(prevCursor.month)}</span>
          {renderMini(prevCells, prevCursor.year, prevCursor.month)}
          <span className="cal-side-sum">{formatNumber(prevWords)} 字</span>
        </button>

        <div
          className={`cal-center${flip ? ` is-${flip}` : ''}`}
          key={`${cursor.year}-${cursor.month}`}
        >
          <div className="cal-center-head">
            <div className="cal-nav">
              <button className="cal-nav-btn" type="button" onClick={() => stepBy(-1)} aria-label="上个月">
                ‹
              </button>
              <strong>
                {cursor.year} 年 {cursor.month + 1} 月
              </strong>
              <button className="cal-nav-btn" type="button" onClick={() => stepBy(1)} aria-label="下个月">
                ›
              </button>
            </div>
            <div className="cal-head-side">
              <span className="cal-month-sum">本月 {formatNumber(monthWords)} 字</span>
              <button className="cal-today-btn" type="button" onClick={goToday} title="回到今天">
                今天
              </button>
            </div>
          </div>
          <div className="cal-weekdays">
            {WEEKDAYS.map((label) => (
              <span key={label}>{label}</span>
            ))}
          </div>
          <div className="cal-days">
            {cells.map((cell, index) => {
              if (!cell) return <span key={`empty-${index}`} className="cal-day is-empty" />
              const words = days[cell.key]?.words || 0
              const classes = [
                'cal-day',
                `level-${levelFor(words, goal)}`,
                cell.key === today ? 'is-today' : '',
                cell.key === selected ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ')
              return (
                <button
                  key={cell.key}
                  type="button"
                  className={classes}
                  title={`${cell.key} · ${formatNumber(words)} 字`}
                  aria-label={`${cell.key}，${formatNumber(words)} 字${cell.key === today ? '，今天' : ''}`}
                  onClick={() => setSelected(cell.key)}
                >
                  <span className="cal-day-num">{cell.day}</span>
                  {words > 0 ? <span className="cal-day-words">{formatNumber(words)}</span> : null}
                </button>
              )
            })}
          </div>
        </div>

        <button
          className="cal-side is-next"
          type="button"
          onClick={() => stepBy(1)}
          aria-label={`下个月 ${nextCursor.year} 年 ${nextCursor.month + 1} 月`}
          title={`查看 ${nextCursor.year} 年 ${nextCursor.month + 1} 月`}
        >
          <span className="cal-side-title">{monthLabel(nextCursor.month)}</span>
          {renderMini(nextCells, nextCursor.year, nextCursor.month)}
          <span className="cal-side-sum">{formatNumber(nextWords)} 字</span>
        </button>
      </div>

      <div className="cal-foot">
        <span className="cal-legend">
          少
          <i className="level-0" />
          <i className="level-1" />
          <i className="level-2" />
          <i className="level-3" />
          <i className="level-4" />
          多
          <span className="cal-wheel-hint">滚轮翻页</span>
        </span>
        <span className="cal-selected">
          {selected ? `${selected} · ${formatNumber(selectedWords)} 字` : '点击日期查看当天字数'}
        </span>
      </div>
    </div>
  )
}