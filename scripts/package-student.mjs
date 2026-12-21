// 生成/更新「Release 版」绿色包：把构建产物塞进 Electron 运行时里。
// 用法：pnpm package:student
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const devRoot = path.resolve(here, '..')
const parent = path.dirname(devRoot)
// 默认放在仓库上一级；打包脚本会通过环境变量指定到项目根\GitBuddy
const outDir = process.env.GITBUDDY_RELEASE_DIR || path.join(parent, 'GitBuddy')
const runtimeSrc = path.join(devRoot, 'node_modules', 'electron', 'dist')

function copyDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true })
  fs.cpSync(from, to, { recursive: true })
}

function main() {
  if (!fs.existsSync(path.join(devRoot, 'dist', 'index.html'))) {
    console.log('先构建界面……')
    execFileSync(process.execPath, [path.join(devRoot, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
      cwd: devRoot,
      stdio: 'inherit',
    })
  }

  // 1. 运行时（第一次才复制，283MB 没必要每次都来）
  const exePath = path.join(outDir, 'GitBuddy.exe')
  if (!fs.existsSync(exePath)) {
    if (!fs.existsSync(runtimeSrc)) throw new Error('找不到 Electron 运行时，先 pnpm install')
    console.log('复制 Electron 运行时（约 270MB，只做一次）……')
    copyDir(runtimeSrc, outDir)
    fs.renameSync(path.join(outDir, 'electron.exe'), exePath)
    fs.rmSync(path.join(outDir, 'resources', 'default_app.asar'), { force: true })
  }

  // 2. 应用本体
  const appDir = path.join(outDir, 'resources', 'app')
  fs.mkdirSync(appDir, { recursive: true })
  for (const name of ['dist', 'electron', 'assets', 'docs']) {
    copyDir(path.join(devRoot, name), path.join(appDir, name))
  }

  const pkg = {
    name: 'gitbuddy',
    version: JSON.parse(fs.readFileSync(path.join(devRoot, 'package.json'), 'utf8')).version,
    description: 'GitBuddy - 面向大学生的 Git 图形化学习工具',
    main: 'electron/main.js',
  }
  fs.writeFileSync(path.join(appDir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')

  // 3. 给学生看的说明
  const note = `GitBuddy Release 版（免安装）

怎么用：
1. 双击本文件夹里的 GitBuddy.exe 就能启动，不需要安装。
2. 第一次打开会让你选一个 Git 仓库，或者点顶部「练习」从沙盒开始练。
3. 练习仓库会建在本文件夹下的 .practice 里，不会占用 C 盘。

需要什么：
- 电脑上要有 Git（Windows 版 git for windows）。没有的话去 https://git-scm.com/download/win 下载安装。
- 想连 GitHub / Gitee，点顶部「账号」，里面有令牌获取指引。

文档：
- docs 文件夹里有课程大纲和使用说明。
- 软件里点左上角 GitBuddy 标志，可以打开文档文件夹和看赞助信息。

更新：
- 关闭 GitBuddy，下载新的 GitBuddy.zip，解压后把里面的内容复制到本文件夹覆盖（提示冲突选「替换目标中的文件」）。
- 不要删掉旧的 GitBuddy 文件夹再解压新的：那样会把 .practice 里的练习进度一起删掉。
- 账号令牌、界面设置和最近仓库在 %APPDATA%\\gitbuddy，不在本文件夹里，覆盖更新不会动它们。

卸载：
- 删掉整个 GitBuddy 文件夹，不需要卸载程序，也不会残留注册表项。
- 还要删 %APPDATA%\\gitbuddy（账号令牌和设置在里面，删文件夹删不到它）。
- 详细步骤和备份方法见本文件夹里的「更新与卸载说明.md」。
`
  fs.writeFileSync(path.join(outDir, '使用说明.txt'), note, 'utf8')
  fs.copyFileSync(path.join(devRoot, '更新与卸载说明.md'), path.join(outDir, '更新与卸载说明.md'))

  const total = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .reduce((sum, entry) => {
        const full = path.join(dir, entry.name)
        return sum + (entry.isDirectory() ? total(full) : fs.statSync(full).size)
      }, 0)

  console.log(`免安装版已更新：${outDir}`)
  console.log(`大小约 ${Math.round(total(outDir) / 1024 / 1024)} MB`)
}

main()
