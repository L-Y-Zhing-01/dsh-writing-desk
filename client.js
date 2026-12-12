/**
 * 写作台 · 浏览器半边（DSH client module）
 *
 * 只做三件事：
 *   1. 在左侧栏注册「写作台」入口（sidebar.panellist）
 *   2. 在 main 面板里用 iframe 承载写作台 SPA（/writing-desk/）
 *   3. 把 DSH 的明暗主题与语言通过 postMessage 同步给 SPA
 *
 * 这样才能把主要的 UI 逻辑留在独立构建的 React SPA 里，
 * 避免把整个应用塞进 __ModuleLoader__ 的模块工厂。
 */
window.__ModuleLoader__.load({
  id: 'dsh-writing-desk',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement

    const PANEL = 'writing-desk'
    const BASE = '/writing-desk/'
    const frames = new Set()

    let scheme = 'light'
    let lang = 'zh'

    function post(frame) {
      if (!frame || !frame.contentWindow) return
      frame.contentWindow.postMessage({ type: 'writing-desk:theme', scheme }, location.origin)
      frame.contentWindow.postMessage({ type: 'writing-desk:locale', lang }, location.origin)
    }

    function postAll() {
      frames.forEach(post)
    }

    // 左侧栏图标：一册翻开的书 + 一支笔
    function WritingDeskIcon(props) {
      const s = (props && props.size) || 18
      return h(
        'svg',
        {
          width: s,
          height: s,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
        },
        h('path', { d: 'M3 5.5c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1z' }),
        h('path', { d: 'M12 6.5v13' }),
        h('path', { d: 'M17.5 4.5l2 2-7.5 8.5-2.6.6.6-2.6z' }),
      )
    }

    function WritingDeskPanel() {
      const ref = React.useRef(null)

      React.useEffect(() => {
        const frame = ref.current
        if (frame) frames.add(frame)
        return () => {
          if (frame) frames.delete(frame)
        }
      }, [])

      return h('iframe', {
        ref,
        src: `${BASE}?embed=1&scheme=${scheme}&lang=${lang}`,
        title: lang === 'en' ? 'Writing Desk' : '写作台',
        allow: 'clipboard-write',
        style: { width: '100%', height: '100%', border: 0, display: 'block', background: 'transparent' },
        onLoad: (event) => post(event.currentTarget),
      })
    }

    function apply(ctx) {
      if (!ctx || !ctx.slots) {
        console.error('[writing-desk] 缺少 slots 服务，侧栏入口未注册')
        return
      }

      // 主题：跟随 DSH 明暗
      ctx.inject(['theme'], (c) => {
        try {
          const push = (snap) => {
            const next = snap && snap.active && snap.active.colorScheme
            if (next === 'light' || next === 'dark') scheme = next
            postAll()
          }
          push(c.theme.getTheme())
          c.on('theme/change', push)
        } catch (error) {
          console.warn('[writing-desk] 主题同步失败', error)
        }
      })

      // 语言：跟随 DSH
      ctx.inject(['locale'], (c) => {
        try {
          const push = (snap) => {
            const next = snap && snap.active
            if (typeof next === 'string' && next) lang = next
            postAll()
          }
          push(c.locale.getSnapshot())
          c.on('locale/change', push)
        } catch (error) {
          console.warn('[writing-desk] 语言同步失败', error)
        }
      })

      // 左侧栏入口：id 必须与 main 面板的 key 一致
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          {
            name: 'sidebar.panellist',
            id: PANEL,
            order: 7,
            label: () => (lang === 'en' ? 'Writing Desk' : '写作台'),
          },
          WritingDeskIcon,
        ),
      )

      // 主面板：由上面的侧栏 id 派发
      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL }, WritingDeskPanel),
      )
    }

    exports.inject = ['slots']
    exports.apply = apply
    exports.PANEL = PANEL
    exports.BASE = BASE
    return module.exports
  },
})