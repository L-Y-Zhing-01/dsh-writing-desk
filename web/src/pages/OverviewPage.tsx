import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import { useApp } from '../app-context'
import { IconArrowRight, IconPlus, IconTarget, IconVoices } from '../icons'
import { dayKey, formatNumber, formatWords, relativeTime } from '../utils'
import { WritingCalendar } from '../components/WritingCalendar'
import type { Overview } from '../types'

function GoalRing({ value, goal }: { value: number; goal: number }) {
  const ratio = goal > 0 ? Math.min(1, value / goal) : 0
  const radius = 38
  const circumference = 2 * Math.PI * radius
  return (
    <div className="goal-ring" aria-label={`今日目标完成 ${Math.round(ratio * 100)}%`}>
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={radius} className="goal-ring-track" />
        <circle
          cx="48"
          cy="48"
          r={radius}
          className="goal-ring-fill"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - ratio)}
        />
      </svg>
      <div className="goal-ring-label">
        <strong>{Math.round(ratio * 100)}%</strong>
        <span>今日目标</span>
      </div>
    </div>
  )
}

export function OverviewPage() {
  const { overview, collections, settings, openCollection, setPage, refreshOverview } = useApp()
  const [daysByYear, setDaysByYear] = useState<Record<number, Overview['calendar']['days']>>(() =>
    overview ? { [overview.year]: overview.calendar.days } : {},
  )

  useEffect(() => {
    if (!overview) return
    setDaysByYear((current) => ({ ...current, [overview.year]: overview.calendar.days }))
  }, [overview])

  /**
   * 语气档案在别的页面增删后，概况里的数字必须跟着变。
   * 这里在每次进入概况页、以及窗口重新获得焦点时拉一次最新统计，
   * 比在全局状态里做轮询更省，也覆盖了「在外部改 _voices/ 目录」的情况。
   */
  useEffect(() => {
    void refreshOverview()
    const onFocus = () => void refreshOverview()
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refreshOverview()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refreshOverview])

  const ensureYear = useCallback(async (year: number) => {
    const result = await api.getOverview(year)
    setDaysByYear((current) => ({ ...current, [year]: result.calendar.days }))
  }, [])

  const recent = overview?.recent || []
  const counts = overview?.counts || { total: 0, serial: 0, completed: 0, chapters: 0, words: 0 }
  const todayWords = overview?.todayWords || 0
  const goal = overview?.goal || settings.writing.dailyGoal || 0

  const lastCollection = useMemo(() => {
    const id = recent[0]?.id
    return collections.find((item) => item.id === id) || collections[0]
  }, [collections, recent])

  return (
    <div className="page overview-page">
      <div className="page-head">
        <div>
          <h1>概况</h1>
          <p>今天也写一点。所有内容都在你的写作库里。</p>
        </div>
        <div className="page-head-actions">
          <button className="wd-btn secondary" type="button" onClick={() => setPage('works')}>
            <IconPlus size={15} />
            新建作品
          </button>
          {lastCollection && (
            <button className="wd-btn primary" type="button" onClick={() => openCollection(lastCollection.id)}>
              继续写作
              <IconArrowRight size={15} />
            </button>
          )}
        </div>
      </div>

      <div className="overview-layout">
        <div className="overview-main">
          <section className="wd-card today-card">
            <div className="today-copy">
              <span className="wd-eyebrow">今日写作</span>
              <div className="today-number">
                {formatNumber(todayWords)}
                <small>字</small>
              </div>
              <p>
                目标 {formatNumber(goal)} 字
                {goal > 0 && todayWords >= goal ? ' · 已达标' : goal > 0 ? ` · 还差 ${formatNumber(Math.max(0, goal - todayWords))} 字` : ''}
              </p>
            </div>
            <GoalRing value={todayWords} goal={goal} />
          </section>

          <section className="wd-card recent-card">
            <div className="wd-card-head">
              <h2>最近编辑</h2>
              <button className="wd-text-btn" type="button" onClick={() => setPage('works')}>
                全部作品
              </button>
            </div>
            {recent.length === 0 ? (
              <div className="empty-inline">
                <p>还没有作品集合。先建一本，写下第一章。</p>
                <button className="wd-btn secondary" type="button" onClick={() => setPage('works')}>
                  <IconPlus size={15} />
                  新建第一本书
                </button>
              </div>
            ) : (
              <ul className="recent-list">
                {recent.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="recent-row" onClick={() => openCollection(item.id)}>
                      <span className={`recent-dot ${item.status === 'completed' ? 'is-done' : ''}`} />
                      <span className="recent-name">
                        <strong>{item.name}</strong>
                        <span>
                          {item.lastChapterTitle ? `第 ${item.chapterCount} 章 · ${item.lastChapterTitle}` : '还没有章节'}
                        </span>
                      </span>
                      <span className="recent-meta">
                        <span>{formatWords(item.totalWords)}</span>
                        <span>{relativeTime(item.updatedAt)}</span>
                      </span>
                      <IconArrowRight size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="wd-card calendar-card overview-calendar">
            <div className="wd-card-head">
              <h2>打卡日历</h2>
              <span className="wd-hint">颜色越深，当天写得越多</span>
            </div>
            <WritingCalendar
              data={daysByYear}
              today={overview?.today || dayKey()}
              goal={goal}
              onNeedYear={ensureYear}
            />
          </section>
        </div>

        <aside className="overview-side">
          <section className="wd-card stat-card">
            <div className="stat-card-head">
              <h2>作品</h2>
              <span className="wd-pill quiet">{counts.total} 部</span>
            </div>
            <div className="stat-split">
              <div>
                <strong>{counts.serial}</strong>
                <span>连载中</span>
              </div>
              <div>
                <strong>{counts.completed}</strong>
                <span>已完结</span>
              </div>
            </div>
            <div className="stat-foot">
              <span>{formatNumber(counts.chapters)} 章</span>
              <span>{formatWords(counts.words)}</span>
            </div>
            <button className="wd-text-btn" type="button" onClick={() => setPage('works')}>
              管理作品
              <IconArrowRight size={14} />
            </button>
          </section>

          {/* 今日字数只在「今日写作」卡里出现一次，这里只讲节奏。 */}
          <section className="wd-card stat-card">
            <div className="stat-card-head">
              <h2>写作节奏</h2>
              <IconTarget size={16} />
            </div>
            <div className="stat-lines">
              <div>
                <span>连续打卡</span>
                <strong>{overview?.streak || 0} 天</strong>
              </div>
              <div>
                <span>本周</span>
                <strong>{formatNumber(overview?.weekWords || 0)} 字</strong>
              </div>
              <div>
                <span>本月</span>
                <strong>{formatNumber(overview?.monthWords || 0)} 字</strong>
              </div>
            </div>
          </section>

          <section className="wd-card stat-card">
            <div className="stat-card-head">
              <h2>语气档案</h2>
              <IconVoices size={16} />
            </div>
            <div className="voice-mini">
              <strong>{overview?.voices.count || 0}</strong>
              <span>{overview?.voices.defaultName ? `默认「${overview.voices.defaultName}」` : '还没有默认档案'}</span>
            </div>
            <button className="wd-text-btn" type="button" onClick={() => setPage('voices')}>
              {overview?.voices.count ? '管理档案' : '新建档案'}
              <IconArrowRight size={14} />
            </button>
          </section>
        </aside>
      </div>
    </div>
  )
}