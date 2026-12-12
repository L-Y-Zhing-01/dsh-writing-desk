# 贡献指南

欢迎提 Issue 和 Pull Request。

## 开发环境

```bash
pnpm install
pnpm dev:web     # Vite 开发服务器（5173），API 代理到 5174
pnpm serve       # 本地起 Host 半边（5174），配合 dev:web 用
```

`MOCK_AI=1 pnpm serve` 会启用 mock 模型，方便在没有任何模型凭据时调试 AI 相关界面。

## 提交前请自查

```bash
pnpm typecheck   # tsc --noEmit
pnpm test        # node --test，当前 55 项
pnpm build       # vite build，产物在 web/dist
```

三条都要通过。`web/dist` 是**提交进仓库**的——DSH 安装后直接加载这个目录，
所以改了前端源码之后必须重新 `pnpm build` 并一并提交，否则别人装到的还是旧界面。

## 代码约定

- **Host 半边（`lib/`）**：纯 Node ESM，不引入浏览器 API。错误统一用 `AppError`
  （`code` / `message` / `status`），对外由 `server.js` 转成 JSON 响应。
- **浏览器半边（`web/src/`）**：React + TypeScript，样式全部写在
  `web/src/styles/app.css`，通过 CSS 变量取主题色，不要在组件里写死颜色。
- **样式复用**：优先复用已有的 `.wd-*` 基础类；同一个选择器不要在两处重复声明，
  需要微调就用修饰类（例如 `.is-active`）。
- **不要硬编码**：写作库路径、模型、供应商一律从设置或 DSH 读取。
  新增用户可见文案时，保持中文简洁、面向写作者。

## 数据兼容

写作库是**用户自己的文件夹**，里面的 `collection.json`、`chapters/index.json`、
`canon/*.json` 都会长期存在。改结构时：

- 读取要容忍旧数据（缺字段给默认值，不要直接报错）；
- 写入保持向后兼容，必要时升 `schemaVersion` 并写迁移；
- 不要删除或重命名已有的落盘文件，已有稿件不能因为升级而读不出来。

## 提交信息

用 `<type>: <简述>` 的形式，type 取 `feat` / `fix` / `refactor` / `docs` / `test` / `chore`。
正文里说明**为什么**改，不只是改了什么。
