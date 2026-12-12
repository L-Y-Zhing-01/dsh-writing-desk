import { createHandler } from './server.js'
import { TOOLS } from './tools.js'

export const name = 'writing-desk'
export const inject = ['webServer']

/**
 * 写作台 Host 半边：
 *   - /writing-desk/       静态页（React SPA）
 *   - /writing-desk/api/*  设置、写作库、语气档案、AI
 *   - writing_desk_status  给主对话的只读状态工具（tools 服务存在时）
 */
export function apply(ctx) {
  const handler = createHandler(ctx)
  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'prefix',
      path: '/writing-desk',
      handler,
    }),
  )

  const tools = typeof ctx.get === 'function' ? ctx.get('tools') : undefined
  if (tools && typeof tools.register === 'function') {
    for (const tool of TOOLS) {
      ctx.effect(() => tools.register(tool))
    }
  }
}