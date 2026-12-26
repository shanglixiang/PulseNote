# PulseNote 项目协作与发布规范

本文件定义了在 `PulseNote` 仓库中进行开发、构建与发布的默认规则，每次会话自动生效。

## 1. 变动后自动发版与构建规范（默认执行，无需用户重复提醒）

只要本次会话对项目应用代码（`src/`、`src-tauri/`、`scripts/`、`package.json` 等）做了实质性修改（新增功能、修复缺陷、优化交互或构建脚本），在完成验证后**必须自动完成以下全流程**，无需等待用户再次要求：

1. **本地验证**
   - 运行 `npm test`、`npx tsc --noEmit`、`npm run build` 以及 `(cd src-tauri && cargo check)`，确保全部通过且无错误。
2. **同步升级版本号（SemVer）**
   - 缺陷修复或小优化递增 `patch`（如 `1.2.0` → `1.2.1`），新功能递增 `minor`（如 `1.2.0` → `1.3.0`）。
   - 同步更新以下文件（`src-tauri/tauri.conf.json` 已通过 `"version": "../package.json"` 自动读取）：
     - `package.json` 与 `package-lock.json`：执行 `npm version <new-version> --no-git-tag-version`
     - `src-tauri/Cargo.toml`：更新 `[package].version`
     - `src-tauri/Cargo.lock`：执行 `cd src-tauri && cargo check` 刷新锁文件版本
3. **提交、打标签并推送到 GitHub（自动触发 Windows `.exe` 与 macOS `.dmg` 云端打包）**
   - 提交全部改动：`git add -A && git commit -m "<type>: <summary> (v<new-version>)"`
   - 创建并推送版本标签：
     ```bash
     git tag -a v<new-version> -m "Release v<new-version>"
     git push origin main v<new-version>
     ```
   - 推送 `v*` 标签会自动触发 `.github/workflows/release.yml`，并行构建 Windows `PulseNote_<version>_x64-setup.exe` 与 macOS `PulseNote_<version>_aarch64.dmg` 并发布到 GitHub Releases。
4. **本地构建 macOS 安装包并放到 `dist/` 目录**
   - 运行 `npm run dist`（调用 `scripts/build-dist.mjs`）。
   - 确保最新构建的 macOS 安装包位于：
     `/Users/ideal/github/PulseNote/dist`（例如 `dist/PulseNote_<version>_aarch64.dmg`）。
5. **汇报交付物**
   - 在回复中清晰给出：新版本号、本地 `dist/` 下的 `.dmg` 路径、GitHub Actions 构建链接与 Release 下载链接（包含 Windows `.exe` 与 macOS `.dmg`）。

### 例外情况
- 仅纯问答、代码阅读，或仅修改项目规则/纯文档而未改动应用代码时，不强制触发新版本发版。
- 若用户在当次请求中明确说明「先不提交 / 先不推送 / 先不打包」，则遵循用户当次指令。

## 2. 数据与兼容性红线
- 保持本地 `workspace.json` 与 `settings.json` 对历史版本（含旧版 Swift/Electron 数据结构）的向后兼容，不得破坏既有用户数据路径与字段读取。
- 避免将临时产物、构建缓存或密钥文件提交进 Git（`dist/` 已在 `.gitignore` 中忽略）。
