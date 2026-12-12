/**
 * 可选依赖的加载器。
 *
 * 写作台在「导出 / 导入语气样本」时才需要 DOCX 解析，其它功能都用不到。
 * 把这类依赖改成运行时按需加载，好处是：
 *   - 插件装到没装该依赖的环境里，其它功能仍然可用，只在真的用到时给出一条明确提示；
 *   - 不会因为一个可选包缺失，让整个 Host 半边加载失败。
 *
 * 加载结果按进程缓存，避免每上传一次就 try/catch 一遍。
 */

const cache = new Map()

async function loadOnce(specifier) {
  if (cache.has(specifier)) return cache.get(specifier)
  let mod = null
  try {
    mod = await import(specifier)
  } catch {
    mod = null
  }
  const resolved = mod ? (mod.default ?? mod) : null
  cache.set(specifier, resolved)
  return resolved
}

/** 返回 mammoth 模块，未安装时返回 null。 */
export function loadMammoth() {
  return loadOnce('mammoth')
}
