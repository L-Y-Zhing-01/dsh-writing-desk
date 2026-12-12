import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

/**
 * 把 `web/` 下的静态资源（favicon 等）原样复制进构建产物。
 *
 * Vite 只会处理 `index.html` 直接引用的资源与 `public/` 目录；
 * 这个项目把页面放在 `web/` 里而不是 `web/public/`，所以这里显式补一份，
 * 免得构建后 favicon 404。新增静态资源时加进 ASSETS 即可。
 */
const ASSETS = ['favicon.svg']

// ESM 里没有 __dirname；这里从 import.meta.url 推出来，避免依赖运行器注入。
const here = path.dirname(fileURLToPath(import.meta.url))

function copyStaticAssets() {
  return {
    name: 'writing-desk:copy-static-assets',
    apply: 'build' as const,
    async closeBundle() {
      const from = path.resolve(here, 'web')
      const to = path.resolve(here, 'web/dist')
      await mkdir(to, { recursive: true })
      for (const name of ASSETS) {
        try {
          await copyFile(path.join(from, name), path.join(to, name))
        } catch {
          // 资源可选：缺失时跳过，不阻断构建。
        }
      }
    },
  }
}

export default defineConfig({
  root: 'web',
  base: '/writing-desk/',
  plugins: [react(), copyStaticAssets()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    // 单页应用只有一个入口，拆包收益有限；调高上限避免每次构建都刷警告。
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/writing-desk/api': {
        target: 'http://127.0.0.1:5174',
        changeOrigin: true,
        // Host 已被代理改成 127.0.0.1:5174；Origin 同步改掉，Host 判定才能通过。
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('origin', 'http://127.0.0.1:5174')
          })
        },
      },
    },
  },
})
