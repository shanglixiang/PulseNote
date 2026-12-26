# 轻笺 · PulseNote

一款跨平台（**Windows** & **macOS**）的个人日周工作待办、周总结、日历回顾、标签便签与智能强提醒桌面软件，专为从 Typora 零痛点迁移而设计。

## 核心特性

- **首页工作台**：同屏分栏展示「今日未完成（含昨日遗留一键顺延）」与「本周大方向未完成」，支持 5 级截止时间紧迫度色标（已逾期 / 即将到期 ≤2h / 今日截止 / 近期 ≤48h / 计划截止）与 1 键勾选完成。
- **日历全景回顾（月 / 周 / 日）**：按月、按周、按日直观回顾哪天完成了什么事项、还有哪些待办与每日工作日志。
- **本周看板与智能周总结**：默认优先展示「周待办」，支持按周五日期归档（如 `20261225周待办.md` / `20261225周总结.md`），一键聚合并生成本周 Markdown 总结，支持未完成顺延至下周。
- **分层待办体系**：日待办默认独立，也可以可选关联到某条本周大方向任务，自动统计拆解进度。
- **桌面强提醒与早间简报**：
  - 每天早上定时（默认 `09:00`）汇总「昨日未完成 + 今日待办」弹出置顶简报浮窗 + 系统通知；
  - 重要/紧急待办支持自定义时间、重复规则（每小时 / 每 2 小时 / 每天 / 工作日 / 每周）与截止前 30 分钟/1 小时强提醒；
  - 支持系统托盘 / 菜单栏速记弹窗与实时角标计数。
- **Typora 无缝迁移**：一键导入整个历史 Typora 目录（兼容 `YYYYMMDD周待办.md` 与 `YYYYMMDD周代办.md` 写法），支持全量导出及自动 Markdown 镜像。
- **坚果云 / WebDAV 多端同步**：内置双向合并同步引擎，Windows 与 macOS 数据互通。

## 开发与本地构建

基于 **Tauri v2（Rust + 系统原生 WebView）** + **React + Vite** 构建，免内置 Chromium，双端安装包仅约 **5–10 MB**、内存占用极低，同时 100% 兼容原有数据目录。

前置要求：Node.js 20+、Rust 工具链（macOS 可直接 `brew install rust`）

```bash
# 安装前端依赖
npm install

# 本地热更新开发
npm run dev

# 运行单元测试
npm test

# 构建前端静态资源
npm run build

# 打包当前平台安装包（自动输出到 dist/）
npm run dist

# 打包 macOS 安装镜像 (.dmg)
npm run dist:mac

# 打包 Windows 安装程序 (.exe)
npm run dist:win
```

打包完成后，安装包会自动归集到项目根目录的 `dist/` 下（同时保留 Tauri 原始构建目录 `src-tauri/target/release/bundle/`）：
- macOS：`dist/PulseNote_<version>_aarch64.dmg`
- Windows：`dist/PulseNote_<version>_x64-setup.exe`

## 数据存储与兼容性

- **macOS**：`~/Library/Application Support/PulseNote/workspace.json`（与早期版本 100% 兼容）
- **Windows**：`%APPDATA%\PulseNote\workspace.json`
- 设置文件 `settings.json` 独立保存于本地配置目录，避免 WebDAV 凭据误同步；自动保留最近 12 份滚动备份于 `backups/`。

## 坚果云 WebDAV 同步配置

1. 登录 [坚果云网页版](https://www.jianguoyun.com/) → 点击右上角账号 → **账户信息** → **安全选项** → **第三方应用管理** → 添加应用并生成**应用密码**。
2. 在轻笺「设置 → 存储与坚果云同步」中开启同步：
   - 服务器地址：`https://dav.jianguoyun.com/dav/`
   - 账号：坚果云登录邮箱
   - 密码：刚才生成的第三方应用密码（非登录密码）
3. 点击「测试连接」后即可启用定时自动双向同步。

## GitHub Actions 自动发版与客户端远程更新

项目内置 [.github/workflows/release.yml](.github/workflows/release.yml) 以及客户端远程检查更新能力：

1. **作者发布新版本（仅需 1 条命令）**：
   ```bash
   # 自动递增补丁版本号（如 1.0.0 -> 1.0.1）、提交并打上 v1.0.1 标签
   npm version patch && git push origin main --tags
   ```
   （小版本升级可用 `npm version minor`，大版本升级可用 `npm version major`。）
2. **云端分平台即时打包发布**：推送 `v*` 标签后，GitHub Actions 会在 Windows 与 macOS Runner 上并行测试打包；**任意平台编译完成后即刻上传到同一个 [GitHub Releases](https://github.com/shanglixiang/PulseNote/releases)**，互不阻塞（Windows 通常约 1 分钟先上线，macOS 编译完成后自动补传 `.dmg`）。
3. **客户端自动检测与更新**：
   - 客户端启动时默认静默检查最新 Release（可在「设置 → 关于与更新」中开关或手动点击「检查更新」，支持配置国内下载镜像前缀）；
   - 发现新版本后支持应用内实时进度条下载：Windows 端下载完成后一键拉起安装并退出旧版自动覆盖升级；macOS 端下载完成后自动打开 `.dmg` 镜像拖入覆盖，用户数据完整保留。
