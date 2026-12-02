# GitBuddy

给大学生用的 Git 图形化学习工具。目标不是「比命令行更快」，而是**让学生看懂 Git 到底发生了什么**。

技术路线：Electron + 直接调用系统已安装的 Git。界面上的每一步都对应一条真实的 `git` 命令，行为和命令行完全一致。

## 仓库结构

```
D:\MyProjects\GitLarken\
    开发版\       ← 本目录：源码、脚本、文档（含 .git）
    学生版\       ← 免安装绿色版：双击 GitBuddy.exe 直接运行，283 MB
    工具\         ← 作者自用脚本（换二维码、换图标），见 工具\README.md
```

> 二维码和图标是加密/程序生成的，换它们要用 `工具\` 里的脚本，改完重新打包学生版。

学生版是把「开发版」构建后的产物（`dist/` + `electron/` + `assets/` + `docs/`）放进 Electron 运行时里。
改了代码之后重新生成学生版：

```bash
pnpm build                                   # 生成 dist/
robocopy ..\学生版\resources\app\dist .\dist # 或者按 README 末尾的打包步骤重来
```

## 教学材料

| 文档 | 内容 |
|---|---|
| [课程大纲](docs/课程大纲.md) | 16 学时 / 8 章的完整课程设计：目标、案例、实操、验收、考核；附录 A–E 含命令对照、术语表、常见错误、**分支专题**、**reset/revert 专题** |
| [使用说明](docs/使用说明.md) | 按章对应的操作手册：点哪里、背后是什么命令、常见错误 |

软件里内置了 9 个分章沙盒（点顶部「练习」），每章都能直接上手练，包括用本机"假服务器"练推送和拉取。

## 现在能做什么（阶段 2 进行中：本地写操作）

- 打开任意本地 Git 仓库
- 把提交历史画成**有分叉、有合并**的图（车道自动分配、颜色区分、分支/远程/标签徽标）
- 点任意提交，看它改了哪些文件、逐行差异
- 左栏「三个区」面板：工作区 → 暂存区 → 本地仓库 → 远程仓库，显示每个区的当前数量
- **改动面板**：列出工作区/暂存区文件，逐文件「暂存」「取消」，也支持全部暂存/全部取消
- **提交**：填提交信息 → 提交 → 图自动刷新并跳到新提交；空提交信息会被拦下
- **身份引导**：仓库没配 `user.name` / `user.email` 时，面板里直接填，写完 `--global`
- **分支**：新建（可勾选立即切换）、双击切换、删除（未合并时 Git 会拒绝，需显式勾选强制）、检出远程分支并自动建立跟踪
- **合并**：把任意本地分支合进当前分支；合并前用 `git merge-tree` 预检——能快进、会生成合并提交、还是会冲突，都提前告诉你
- **冲突解决**：合并遇到冲突时进入冲突面板，逐文件选「用我的 / 用他的 / 两个都要 / 标记已解决」，还能对着「冲突标记 / 我的 / 他的 / 共同祖先」四个视图核对；全部解决后写说明完成合并，也可以一键中止
- **远程**：克隆、拉取（只做快进）、推送（首次自动 `-u` 建立上游）；GitHub / Gitee 的 Token 用系统加密存储
- **撤销**：所有本地写操作都记进撤销栈（暂存/取消暂存、提交、新建/切换/删除分支、合并），顶部「撤销」显示还剩几步；销毁性操作会二次确认
- **练习模式**：一键生成沙盒仓库，5 个关卡全部按真实仓库状态判定；可以一键重置，也可以一键「准备冲突场景」

还不能做：变基、暂存单个改动块（hunk）。

### 远程仓库与令牌

GitHub 从 2021 年起不再接受账号密码推送，Gitee 也一样，必须用 **Token（访问令牌）**：

- GitHub：Settings → Developer settings → Personal access tokens → 勾选 `repo` 权限
- Gitee：设置 → 私人令牌 → 勾选 `projects`

拿到后点右上角「账号」，填域名、用户名（GitHub 可留空）、Token，保存。

令牌存在 `%APPDATA%\gitbuddy\credentials.json`，值由 Electron 的 `safeStorage` 加密（Windows 上是 DPAPI，只有当前登录用户能解开）。**不会写进 `.git/config`**，所以不会被误推到仓库里。推送时通过 `-c http.<host>.extraheader` 临时传给 git，不留在任何配置文件里。

## 跑起来

环境要求（只需开发者安装，学生拿到打包好的 exe 后什么都不用装）：

| 需要 | 说明 |
|---|---|
| Node.js 20+ | 跑工具链用；本机已装 v24.23.0 到 `D:\DevTools\nodejs` |
| pnpm | 包管理器；本机已装 12.25.1，包缓存指向 `D:\DevTools\pnpm-store` |
| Git for Windows | 程序运行时要调用它；本机在 `C:\Program Files\Git` |

```bash
pnpm install     # 首次
pnpm dev         # 开发模式（Vite + Electron 热更新）
```

生产模式：

```bash
pnpm build
pnpm start
```

程序会自动在 PATH、`C:\Program Files\Git\cmd\git.exe` 等位置找 Git；找不到会在界面上提示。

> `pnpm-workspace.yaml` 里的 `allowBuilds` 是 pnpm 10+ 的「允许哪些依赖运行安装脚本」白名单。
> 没有它，Electron 的二进制文件不会被下载，程序启动会报错。
>
> pnpm 的全局配置在 `%LOCALAPPDATA%\pnpm\config\config.yaml`（内容是 `storeDir: D:\DevTools\pnpm-store`）。
> **不要删这个目录**——删了缓存指向会丢失，pnpm 会回落到 `D:\.pnpm-store`，看起来像「缓存搬家失败」。

## 生成一个练习仓库

```bash
node scripts/make-demo.mjs
```

会在 `.tmp/demo-repo` 建一个带两条功能分支、两次合并、一个标签，以及若干未提交改动的小仓库，适合用来试界面。

## 目录结构

```
electron/
  main.js       主进程：窗口、菜单、IPC 转发
  preload.js    contextBridge，只暴露白名单 API
  git.js        Git 数据层：只调真 git，只解析稳定格式输出
src/
  App.tsx       页面骨架与状态
  graph.ts      提交图的车道分配算法（纯函数，无 React 依赖）
  components/   CommitGraph（SVG 画线）/ Sidebar（三个区）/ DetailPanel / DiffView
  api.ts        渲染进程对 window.gitbuddy 的类型化封装
scripts/
  dev.mjs       同时拉起 Vite 和 Electron
  make-demo.mjs 生成练习仓库
```

## 几个刻意的设计决定

1. **不自己实现 Git**。所有读操作调用真 `git`，只解析 `--porcelain` 这类「给程序看的」稳定输出，不解析人类可读文本，避免 Git 升级就崩。
2. **渲染进程不碰 Node**。`contextIsolation: true`、`nodeIntegration: false`，能力通过 preload 白名单暴露。
3. **车道算法是纯函数**。`layoutGraph()` 只吃提交数组、吐坐标，方便单测和后续给「教学动画」复用。
4. **中文优先**。提交信息、文件名按 UTF-8 读取，并对老仓库的 GBK 编码做兜底（`electron/git.js` 的 `decode`）。
5. **颜色不是唯一线索**。四类引用除了颜色，各自还有形状和边框差异：

   | 引用类型 | 形状 | 边框 |
   |---|---|---|
   | 当前分支 HEAD | 实心圆 + 胶囊底 | 实线 |
   | 本地分支 | 实心方块 | 实线 |
   | 远程分支 | 空心菱形 | 虚线 |
   | 标签 | 实心三角 | 实线 |

   提交图的调色板换成 Okabe-Ito（色盲友好），并按「明 → 暗 → 明 → 暗」排序，让相邻车道在灰度下也有明度差。`docs/sim-deuteranopia.png` 和 `docs/sim-gray.png` 是用同一张截图做的模拟验证，可以直接对比。

## 下一步

- 阶段 2：本地写操作（暂存、提交、分支、合并、冲突解决）+ 撤销
- 阶段 3：接入 GitHub / Gitee（克隆、拉取、推送、Token 引导）
- 阶段 4：教学层（命令对照、练习模式、任务关卡）
