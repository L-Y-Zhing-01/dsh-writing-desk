# 变更记录

格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循语义化版本。

## [0.6.0] - 2026-12-13

对齐 DSH `0.3.0-rc.1`。此前的 `0.5.9` 声明 `engines.dsh: ^0.2.3-alpha.2`，
在 0.3 上被判定为不兼容并禁用，插件不会加载。

### 兼容性

- `engines.dsh` 改为 `^0.3.0-rc.1`，这是本次唯一的加载阻塞点。
- 按 `docs/upgrade-guide`（v0.2.3-alpha.2 起）逐项核对本插件用到的接口：
  Host 面的 `webServer.register`、`tools.register`、`agentDefaultModel.currentSelection`、
  `llm.stream` / `listProviders` / `listModels`、`directoryPicker.capability`、`web.fetch`
  均未变更；Client 面的 `slots.register` / `inject`、`theme.getTheme` /
  `theme/change`、`locale.getSnapshot` / `locale/change` 亦未变更，无需迁移。
- `directory-picker-composition`、`tool-registry-roots`、`session-*`、`exec-host-rename`
  等指南涉及的是各包与组合层接口，本插件未使用，跳过。
- React 仍为 18：SPA 在 iframe 内自带 React，不经过 DSH 的浏览器模块表，
  不受 `react-19-client-runtime` 影响。

### 说明

- 语义化版本下，`0.6.0` 表示支持范围收窄（不再支持 0.2.x），功能不变。

## [0.5.9] - 2026-12-12

首个开源版本。

### 功能

- **概况**：作品总数、连载/完结分布、今日与本周字数、连续打卡、年度热力图、最近编辑。
- **我的作品**：新建 / 重命名 / 删除作品集合，3:4 竖版封面（内置 6 套配色与默认封面），
  按最近编辑排序，支持按状态筛选。
- **工作流**：章节清单（章号自动、可重排）、每章章纲、正文编辑与实时字数；
  右侧资料栏管理角色、设定与伏笔，支持分组、折叠与拖动排序。
- **正文编辑**：角色/设定/伏笔在正文中高亮；选中文字右键可新建资料；
  点击高亮在资料栏定位详情。
- **审核命令**：语气检查、章纲检查、角色一致性、去 AI 味、伏笔检查；
  结果在可拖动浮动窗中查看，点击问题条目会定位并选中正文原句。
- **润色**：一键润色整章（预览后替换），或只润色选中段落。
- **续写本章**：结合上一章结尾与章纲、本章章纲与已写内容续写，可约束目标字数。
- **语气档案**：新建 / 复制 / 删除，支持从粘贴文本、`.docx`、链接或已有章节提取写作风格。
- **自定义提示词与审核技能**：所有系统提示词可在设置中查看并覆盖；
  7 个技能的名称、说明、指令与模型均可自定义，可恢复默认。
- **正文保存自动删除空行**：一段一行，复制到发布后台不会多出空行。

### 数据与兼容

- 每个作品集合是一个文件夹，内含 `collection.json`、`outline.md`、`chapters/`、
  `canon/`、`stats.json`，可直接备份、同步或在其他编辑器中打开。
- 章节正文按「章号 + 标题」命名，改名或重排时文件名同步变化。
- 语气档案存放在写作库的 `_voices/`，可跨作品复用。
- 插件自身设置存于 `$DSH_HOME/plugin-data/writing-desk/settings.json`。

### 降级行为

- 模型不可用时：章纲检查退回本地规则，语气提取退回本地统计版，续写明确报错而不生成假文本。
- `mammoth` 为可选依赖，缺失时只影响 `.docx` 导入并给出提示，其余功能正常。

[0.6.0]: https://github.com/L-Y-Zhing-01/dsh-writing-desk/releases/tag/v0.6.0
[0.5.9]: https://github.com/L-Y-Zhing-01/dsh-writing-desk/releases/tag/v0.5.9
