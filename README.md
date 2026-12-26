<div align="center">

# 轻笺 · PulseNote

**本地优先、零订阅费的跨平台日周工作台：让日常速记、番茄专注与 Git 提交自动长成周报与年终述职**

[![Release](https://img.shields.io/github/v/release/shanglixiang/PulseNote?style=flat-square&color=4F6DF5)](https://github.com/shanglixiang/PulseNote/releases)
[![Platforms](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-10B981?style=flat-square)](https://github.com/shanglixiang/PulseNote/releases)
[![Tech](https://img.shields.io/badge/Tauri%20v2-Rust%20%2B%20React-F59E0B?style=flat-square)](https://tauri.app/)
[![License](https://img.shields.io/badge/license-MIT-64748B?style=flat-square)](LICENSE)

[立即下载安装包（macOS / Windows）](https://github.com/shanglixiang/PulseNote/releases/latest) · [更新日志](CHANGELOG.md) · [核心特性](#核心特性) · [与主流工具对比](#与主流效率工具定位对比) · [快速上手](#5-分钟快速上手) · [隐私与安全](#隐私与数据安全架构)

</div>

---

## 为什么做轻笺 PulseNote？

很多职场人和开发者都有同样的痛点：
- 待办在清单软件里记了一堆，到了周五写周报、年底写述职时，还是两眼一抹黑，满世界翻聊天记录和 Git 提交；
- 重型工具（Notion / Obsidian）需要反复折腾模板与插件，而传统待办（滴答清单 / Todoist）按月订阅，且周报/月报/年终总结全靠手写；
- 工作日志和敏感代码痕迹不希望强制托管在第三方商业云服务器上。

**轻笺 PulseNote** 用不到 **5 MB** 的原生桌面体积，把「**全局速记 → 日周拆解与专注执行 → Git 工作痕迹采集 → AI 润色多周期汇报**」串成一条零摩擦闭环，且 **100% 本地优先、开源免费、无账号绑定**。

---

## 核心特性

### 1. 全局快捷键悬浮速记 + 中文自然语言解析
- 在任意软件中按下全局快捷键（macOS 默认 `⌥ Space`，Windows 默认 `Ctrl+Alt+Space`，可自由录制）随时呼出居中速记条。
- 支持**中文自然语言时间与重复周期解析**：输入「`明天下午3点 跟进版本评审 #工作 !重要`」「`每周五 17:00 整理周报`」「`30分钟后 确认部署状态`」自动拆出标题、截止/提醒时间、循环规则、优先级与标签。
- 支持「日待办 / 周重点 / 追加今日工作日志」三种模式一键切换。

### 2. 日周双层工作台 · 子任务 · 循环任务 · 番茄专注
- **首页双栏驾驶舱**：同屏处理「今日待办（含昨日未完成一键顺延）」与「本周大方向重点」，内置 5 级截止时间紧迫度色标（已逾期 / ≤2h / 今日截止 / ≤48h / 计划截止）。
- **行内子任务清单（Checklist）**：复杂任务可逐级拆解子步骤，卡片直接显示完成进度条并可原地展开勾选。
- **循环重复任务**：支持每天 / 仅工作日 / 每周 / 每月（支持每 N 天/周/月与截止日期），勾选完成自动生成下一期并重置子任务。
- **番茄专注 & 正向计时器（Pomodoro / Stopwatch）**：支持与具体待办绑定，底部与顶部实时进度条 + 独立专注驾驶舱，累计专注时长自动写入工作日志与多周期报告。
- **置顶强提醒与早间简报**：每天定时推送「昨日遗留 + 今日待办」桌面浮窗，支持延迟提醒、系统通知与提示音。

### 3. 本地 Git 工作痕迹自动采集器（开发者杀手锏）
- **纯离线读取本地 `git log`**：无需 GitHub/GitLab Token，不上传任何源码。
- 支持一键扫描代码父目录（如 `~/github`、`D:\workspace`）自动发现多仓库，智能匹配各仓库的 `git config user.name / user.email`。
- 自动解析 Conventional Commits（`feat` / `fix` / `perf` / `refactor` / `docs` 等）及中文前缀，自动过滤 `WIP` / `Merge` / `bump version` 噪音，支持按 Commit Hash 去重导入为已完成待办，或一键追加到今日日志、本周总结与月/季/年终报告。

### 4. 多周期报告引擎 + BYOK / 本地离线 AI 润色
- **6 套专业汇报模板**：标准周报、极简要点、按项目/标签归类、STAR 述职复盘、年终/阶段盘点，以及支持占位符的**自定义 Markdown 模板**。
- **全周期自动量化聚合**：周总结、月度总结、季度述职、年终总结自动汇总完成量、达成率、标签投入占比、月度趋势柱状图与专注时长。
- **自带 Key（BYOK）与离线 AI 润色**：原生支持 **DeepSeek / 通义千问 / Kimi / 智谱 GLM / OpenAI / 自定义内网模型**，以及 **本地 Ollama（完全离线，数据零出本机）**；内置「专业润色 / 汇报老板 / STAR 述职 / OKR 对齐」4 种一键改写风格，支持一键撤回与**复制为飞书 / 钉钉 / 企微易读格式**。

### 5. 日历全景回顾 · 标签便签 · 成就成长系统
- **月 / 周 / 日三视图日历**：内置中国法定节假日、调休补班与个人请假/调休标记，任意日期回看当日完成项与日志。
- **标签分组 & 卡片底色高亮**：按标签颜色自动渲染整条任务底色，高优事项一眼锁定。
- **成就殿堂 & 12 周活跃热力图**：工作日连胜（自动跳过周末与法定节假日）、成长等级与可固定展示徽章，记录每一次坚持。

### 6. 坚果云 WebDAV 防冲突同步 & Typora 无缝迁移
- **乐观锁 ETag 双向同步**：支持坚果云、Nextcloud 及任意标准 WebDAV，写入前校验 ETag 防止多端静默覆盖，自动处理国内系统代理/直连回退。
- **Typora 零痛点迁移**：整目录导入历史 `YYYYMMDD周待办.md` / `YYYYMMDD周总结.md`，支持保存时自动镜像导出标准 Markdown。
- **一键完整 JSON 快照备份与恢复**：随时导出单个 `.json` 快照，支持无损「合并恢复」或「覆盖恢复」，本机同时自动在 `backups/` 滚动保留最近 12 份历史快照。

---

## 与主流效率工具定位对比

| 维度 | 轻笺 PulseNote | 滴答清单 TickTick | Notion | Obsidian |
| --- | --- | --- | --- | --- |
| **核心定位** | **日周工作闭环 + 自动周/月/年终汇报** | 通用待办 + 日历 | 团队知识库与数据库 | 双链个人知识图谱 |
| **安装包体积** | **~5 MB（Tauri v2 原生）** | ~120 MB+ | ~150 MB+ / 网页 | ~120 MB+ |
| **数据归属** | **100% 本地 JSON / MD + 自选 WebDAV** | 厂商商业云 | 厂商商业云 | 本地 Markdown |
| **本地 Git 痕迹采集** | **内置原生离线扫描** | 无 | 需第三方集成 | 需社区插件折腾 |
| **周报 / 月报 / 年终述职** | **开箱一键聚合 + 6 模板 + BYOK/Ollama AI** | 需手工整理 | 需搭库 + 付费 AI | 需 Dataview 脚本 |
| **费用模式** | **开源免费（MIT）** | 订阅制 | 订阅制 | 同步/发布付费 |

---

## 5 分钟快速上手

1. 前往 [GitHub Releases](https://github.com/shanglixiang/PulseNote/releases/latest) 下载对应平台安装包：
   - **macOS (Apple Silicon)**：`PulseNote_<version>_aarch64.dmg`
   - **Windows (x64)**：`PulseNote_<version>_x64-setup.exe`
2. 首次启动会自动弹出 **3 步新手引导向导**：
   - 试一句中文自然语言速记，体验全局快捷键悬浮速记条；
   - （可选）选择你的代码父目录自动关联本地 Git 仓库，或整目录导入历史 Typora 笔记；
   - （可选）在设置中配置 DeepSeek / 本地 Ollama（AI 润色）或坚果云 WebDAV（多端同步）。

> **提示（坚果云配置）**：请在 [坚果云网页版](https://www.jianguoyun.com/)「账户信息 → 安全选项 → 第三方应用管理」生成**应用专用密码**（切勿使用登录密码），服务器地址填 `https://dav.jianguoyun.com/dav/`。

---

## 隐私与数据安全架构

- **严格本地优先**：所有待办、工作日志、周总结与专注记录均存储在你本机目录：
  - macOS：`~/Library/Application Support/PulseNote/workspace.json`
  - Windows：`%APPDATA%\PulseNote\workspace.json`
- **系统钥匙串凭据托管**：WebDAV 密码与 AI API Key 优先加密存储于 **macOS Keychain / Windows 凭据管理器**，不以明文写入 `settings.json`。
- **严格 CSP 安全策略**：桌面 WebView 启用最小权限 Content Security Policy，禁止远程脚本执行；所有网络请求统一由 Rust 原生 TLS 代理完成。
- **多重防丢保护**：原子写入 + 损坏文件自动隔离 + 自动滚动保留 12 份 `backups/` 快照 + 一键 JSON 完整备份与无损合并恢复。

---

## 开发与本地构建

基于 **Tauri v2（Rust + 系统原生 WebView）** + **React 18 + TypeScript + Vite** 构建。

前置环境：Node.js 20+、Rust 工具链（macOS 可执行 `brew install rust`）

```bash
# 安装前端依赖
npm install

# 本地热更新开发
npm run dev

# 运行 TypeScript 单元测试与类型检查
npm test && npx tsc --noEmit

# 运行 Rust 后端单元测试
cd src-tauri && cargo test && cd ..

# 构建前端生产包
npm run build

# 打包当前平台安装包（自动归集到 dist/）
npm run dist
```

打包完成后安装包会自动归集至 `dist/` 目录：
- macOS：`dist/PulseNote_<version>_aarch64.dmg`
- Windows：`dist/PulseNote_<version>_x64-setup.exe`

---

## 开源协议

本项目基于 [MIT License](LICENSE) 开源，欢迎提交 Issue、Feature Request 或 Pull Request 共同打磨更好用的个人工作台。
