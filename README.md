# dsh-writing-desk

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/dsh-%5E0.2.3--alpha.2-4b5563.svg)](#安装)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)

DeepSeek Harness 的本地写作工作台插件。以「作品集合」为单位管理长篇小说：
章节与章纲、角色/设定/伏笔、语气档案，并在此基础上提供 AI 续写与审核。

所有稿件以**普通文件夹 + Markdown** 存在你自己的磁盘上，可直接备份、同步或换编辑器打开。

## 能做什么

- 侧栏「写作台」入口 + 主面板 SPA（iframe）
- 按作品集合保存到本地文件夹；JSON 元数据 + Markdown 正文
- 概况 / 我的作品 / 工作流 / 语气档案
- 正文审核命令：语气、章纲、角色一致性、去 AI 味、伏笔；结果在可拖动浮动窗中查看
- 润色：一键预览整章润色结果并替换；选中文字右键可只润色选中段落
- 点击检查出的问题条目，正文自动滚动并选中对应原句，便于就地修改
- 设置 → 审核技能与模型：7 个技能（5 个审核 + 润色、续写）可改名、改说明、改指令，也可单独指定模型；保存为自定义版本，默认技能可恢复
- 模型池从 DSH 读取，支持本地模型；可设全局模型，也可为每个技能单独指定模型
- 续写本章：弹窗预览，结合上一章章纲/结尾 + 本章章纲/已写内容，约束本章总字数
- 正文高亮角色/设定/伏笔；选中文字右键新建资料；点击高亮在资料区看详情
- 角色与设定支持自定义分组，组头可一键重命名；角色卡支持目标、技能字段
- 伏笔状态区分待埋/未回收/已回收，关联埋设/回收章节；可从正文反向提取章纲，结果直接写入并保存到本章章纲
- 正文保存时自动删除空行（一段一行），复制或导出到发布后台不会多出空行

## 截图

| 概况 | 工作流 |
| --- | --- |
| ![概况](docs/screenshots/overview.png) | ![工作流](docs/screenshots/workflow.png) |

| 我的作品 | 语气档案 |
| --- | --- |
| ![我的作品](docs/screenshots/works.png) | ![语气档案](docs/screenshots/voices.png) |

详细功能、数据布局与限制见 [docs/DETAIL.md](docs/DETAIL.md)。

## 安装

**方式一（推荐）**：DSH → 设置 → 插件 → 添加本地目录，选择本仓库目录。

**方式二**：命令行

```bash
git clone https://github.com/L-Y-Zhing-01/dsh-writing-desk.git
cd dsh-writing-desk
pnpm install && pnpm build
dsh plugin --profile desktop add .
```

装好后左栏会出现「写作台」图标。首次使用请先在「概况」页选择写作库文件夹。

> Host 半边（`lib/`）改动需要重启 DSH；只改浏览器半边刷新页面即可。

## 开发

```bash
pnpm install
pnpm build            # 构建 web/dist
pnpm test             # Host / 文件层测试
pnpm serve            # 本地预览（无模型）
MOCK_AI=1 pnpm serve  # 本地预览 + mock 模型
pnpm dev:web          # Vite 开发模式（API 代理到 5174）
```

## 目录

```
lib/            Host 半边（Node ESM）
client.js       浏览器半边（侧栏 + main + iframe）
web/            React SPA 源码与构建产物 dist/
tests/          Host API 测试
```

## 安装

在 DSH 设置 → 插件 → 添加本地目录，或：

```bash
dsh plugin --profile desktop add H:/path/dsh-writing-desk
```

Host 改动需要重启 DSH；浏览器半边改动刷新页面即可。

## 可移植性

这个插件不绑定具体机器或账号，换机器时只需重新 `pnpm install` 并构建：

- **写作库**由用户自己选，默认 `~/Documents/写作台`，app 内可改；不写死在代码里。
- **插件数据**放在 `$DSH_HOME/plugin-data/writing-desk/`，`DSH_HOME` 缺省回落到 `~/.dsh`。
- **模型/供应商**一律从 DSH 的 `agentDefaultModel` 与 `llm.listProviders()` 读取，没有硬编码的 provider、model 或 base URL。
- **`engines.dsh`** 用当前运行版本作下界（`^0.2.3-alpha.2`），换 DSH 版本时按需调整。
- **DOCX 解析**（`mammoth`）是可选依赖：没装时只影响 `.docx` 上传，其它功能照常，并给出明确提示。

## 重建说明

本仓库的源码曾整体丢失，现有内容是从 DSH 的会话记录（`~/.dsh/sessions/` 里的
zstd 转录，包含历次 `write` / `edit` / `read` 调用）按时间线重放恢复的，
随后补齐了重放无法覆盖的部分并重新验证：

- 补回 `web/src/components/ui.tsx`（`Tabs` 等基础组件）与其样式；
- 补回 `CanonData.groupOrder` 的类型、`lib/canon.js` 的持久化，以及 `CanonOptions` 下拉候选；
- 补齐资料栏改成「分组 + 行」视图后缺的 `canon-row` / `canon-dot` / `canon-toolbar` 等样式；
- 修正 `web.fetch` 结果字段（`body.content`）、`engines.dsh` 版本范围与 `dsh.client.immediately`。

校验方式：`tsc --noEmit`、`pnpm test`（55 项）、`pnpm build`，以及覆盖建/读/改/删全链路的
接口流程检查与真实浏览器四页渲染。`.recovered/` 只存放恢复与校验用的脚本，不参与打包。