'use strict'

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const git = require('./git')
const secrets = require('./secrets')
const practice = require('./practice')
const sponsor = require('./sponsor')
const demo = require('./demo')

const argv = process.argv.slice(1)
const argValue = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : null
}

const shotPath = argValue('shot')
const initialRepo = argValue('repo')

let mainWindow = null

/** 窗口与任务栏图标：打包后在 resources 里，开发时在项目根目录 */
function appIconPath() {
  const candidates = [
    path.join(app.getAppPath(), 'assets', 'icon.png'),
    path.join(process.resourcesPath || '', 'assets', 'icon.png'),
  ]
  return candidates.find((file) => fs.existsSync(file)) || undefined
}

function createWindow() {
  const additionalArguments = []
  if (initialRepo) additionalArguments.push(`--gitbuddy-repo=${initialRepo}`)

  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1080,
    minHeight: 640,
    backgroundColor: '#0e1116',
    title: 'GitBuddy',
    icon: appIconPath(),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  if (shotPath) {
    // --shot-delay=毫秒：截图前等多久（首次启动要建示例仓库，默认 4 秒不够）
    const delay = Number(argValue('shot-delay')) || 4000
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const image = await mainWindow.webContents.capturePage()
          fs.writeFileSync(shotPath, image.toPNG())
        } catch (error) {
          console.error('screenshot failed', error)
        } finally {
          app.quit()
        }
      }, delay)
    })
  }
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return { ok: true, data: await fn(...args) }
    } catch (error) {
      return { ok: false, error: error?.message || String(error), code: error?.code }
    }
  })
}

handle('env', async () => {
  const resolved = await git.resolveGit()
  return { gitCommand: resolved.command, gitVersion: resolved.version, platform: process.platform }
})

handle('pickRepo', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择一个 Git 仓库文件夹',
    properties: ['openDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
})

handle('openRepo', (dir) => git.openRepo(dir))
handle('log', (dir, limit) => git.log(dir, limit))
handle('status', (dir) => git.status(dir))
handle('branches', (dir) => git.branches(dir))
handle('commitDetail', (dir, sha) => git.commitDetail(dir, sha))
handle('commitPatch', (dir, sha, file) => git.commitPatch(dir, sha, file))

handle('stage', (dir, files) => git.stage(dir, files))
handle('unstage', (dir, files) => git.unstage(dir, files))
handle('commit', (dir, summary, description) => git.commit(dir, summary, description))
handle('identity', (dir) => git.identity(dir))
handle('setIdentity', (dir, name, email) => git.setIdentity(dir, name, email))
handle('worktreeDiff', (dir, file, mode) => git.worktreeDiff(dir, file, mode))

handle('createBranch', (dir, name, options) => git.createBranch(dir, name, options))
handle('deleteBranch', (dir, name, force) => git.deleteBranch(dir, name, force))
handle('switchBranch', (dir, name) => git.switchTo(dir, name))
handle('checkoutRemote', (dir, ref) => git.checkoutRemote(dir, ref))
handle('mergeAnalysis', (dir, branch) => git.mergeAnalysis(dir, branch))
handle('mergeBranch', (dir, branch, options) => git.mergeBranch(dir, branch, options))
handle('repoState', (dir) => git.repoState(dir))
handle('conflictStages', (dir, file) => git.conflictStages(dir, file))
handle('resolveConflict', async (dir, file, strategy, options) => {
  try {
    return await git.resolveConflict(dir, file, strategy, options)
  } catch (error) {
    // 「带冲突标记」不是异常，是需要界面提示的正常分支。
    // 而且错误码跨 IPC 传递会丢，所以这里转成返回值。
    if (error.code === 'CONFLICT_MARKERS') {
      return { blocked: 'CONFLICT_MARKERS', file, strategy, message: error.message }
    }
    throw error
  }
})
handle('completeMerge', (dir, message) => git.completeMerge(dir, message))
handle('abortMerge', (dir) => git.abortMerge(dir))

/* ---------------------------------------------------------------- 远程 */

/** 把主机名换成 git 能用的 extraheader；没存过凭据就返回 null。 */
function buildAuth(host) {
  if (!host) return null
  const credential = secrets.load(host)
  if (!credential) return null
  // GitHub 的 HTTPS 用户名固定写成 x-access-token；其它平台用真实用户名
  const username = host.includes('github.com') ? 'x-access-token' : credential.username || 'git'
  const basic = Buffer.from(`${username}:${credential.token}`, 'utf8').toString('base64')
  return { url: `https://${host}/`, header: `AUTHORIZATION: basic ${basic}` }
}

handle('pickDirectory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: '选择文件夹',
    properties: ['openDirectory', 'createDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
})

/** 最近打开列表里要判断"这个文件夹还在不在" */
handle('pathExists', (target) => Boolean(target) && fs.existsSync(target))

handle('remoteInfo', (dir) => git.remoteInfo(dir))

/** git 的进度行实时转给界面（推送/拉取/克隆/检查远程时显示） */
function progressSink() {
  return (line) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('git-progress', line)
    }
  }
}

handle('cloneRepo', (url, target) =>
  git.cloneRepo(url, target, {
    auth: buildAuth(git.hostFromUrl(url)),
    onLine: progressSink(),
  }),
)

handle('fetchRemote', async (dir) => {
  const info = await git.remoteInfo(dir)
  return git.fetchRemote(dir, { auth: buildAuth(info.host), onLine: progressSink() })
})

handle('pullRemote', async (dir) => {
  const info = await git.remoteInfo(dir)
  return git.pullRemote(dir, { auth: buildAuth(info.host), onLine: progressSink() })
})

handle('pushRemote', async (dir) => {
  const info = await git.remoteInfo(dir)
  return git.pushBranch(dir, { auth: buildAuth(info.host), onLine: progressSink() })
})

/** 本地和远程是不是两条互不相干的历史 */
handle('remoteRelation', (dir) => git.remoteRelation(dir))

/** 用本地历史覆盖远程（--force-with-lease） */
handle('forcePush', async (dir) => {
  const info = await git.remoteInfo(dir)
  return git.forcePushBranch(dir, { auth: buildAuth(info.host), onLine: progressSink() })
})

/** 合并两条不相干的历史 */
handle('mergeUnrelated', async (dir) => {
  const info = await git.remoteInfo(dir)
  return git.mergeUnrelated(dir, { auth: buildAuth(info.host), onLine: progressSink() })
})

handle('credentialsList', () => secrets.list())
handle('credentialsSave', (host, username, token) => secrets.save(host, username, token))
handle('credentialsRemove', (host) => secrets.remove(host))
handle('secretsAvailable', () => secrets.encryptionAvailable())

/** 只允许打开这几个域名的页面，避免被当成任意链接跳板 */
const TRUSTED_HOSTS = new Set(['github.com', 'gitee.com', 'docs.github.com', 'help.gitee.com'])

handle('openExternal', async (url) => {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('链接格式不对')
  }
  if (parsed.protocol !== 'https:' || !TRUSTED_HOSTS.has(parsed.hostname)) {
    throw new Error('这个地址不在允许打开的范围内')
  }
  await shell.openExternal(url)
  return true
})

/* ---------------------------------------------------------------- 练习 */

/**
 * 练习仓库跟软件走同一个磁盘：开发时放在项目目录下，别占 C 盘。
 * 打包后如果安装目录不可写，practice.js 会自动退回「文档」。
 */
function practiceBase() {
  // 打包后 appPath = <安装目录>\resources\app，练习仓库放在安装目录下
  return app.isPackaged
    ? path.dirname(path.dirname(app.getAppPath()))
    : app.getAppPath()
}

handle('practiceDir', () => {
  const documents = app.getPath('documents')
  const base = practiceBase()
  return {
    dir: practice.defaultDir(documents, base),
    label: practice.dirLabel(documents, base),
  }
})

handle('createRepo', async (parentDir, name, options) => {
  const result = await git.initRepo(parentDir, name, options || {})
  git.clearCommands()
  return { ...result, snapshot: await git.openRepo(result.dir) }
})

handle('setRemote', async (dir, url) => {
  const info = await git.setRemote(dir, url)
  return { info, snapshot: await git.openRepo(dir) }
})

handle('practiceScenarios', () => practice.listScenarios())

/** 首次启动时准备一个示例仓库并返回路径 */
handle('ensureDemo', async () => {
  const documents = app.getPath('documents')
  const base = practiceBase()
  const dir = practice.demoDir(documents, base)
  await demo.ensureDemo(dir)
  // 造仓库的 git 命令不该出现在命令历史里
  git.clearCommands()
  return dir
})

handle('practiceBuild', async (id) => {
  const documents = app.getPath('documents')
  const base = practiceBase()
  const dir = practice.defaultDir(documents, base)
  await practice.buildScenario(dir, id)
  // 场景是用 git 命令造出来的，别让它把命令历史刷满
  git.clearCommands()
  return {
    dir,
    label: practice.dirLabel(documents, base),
    scenarioId: id,
    snapshot: await git.openRepo(dir),
  }
})

handle('practiceCheck', (dir) => practice.checkScenario(dir))
handle('practiceMark', (dir, taskId, done) => practice.markTask(dir, taskId, done))

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json')
function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}
  } catch {
    return {}
  }
}
function writeSettings(patch) {
  const next = { ...readSettings(), ...(patch || {}) }
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2), 'utf8')
  } catch {
    // 写不进去就算了，下次启动回到默认值
  }
  return next
}
handle('settingsGet', () => readSettings())
handle('settingsSet', (patch) => writeSettings(patch))

handle('appInfo', () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  repo: path.resolve(__dirname, '..'),
  documents: app.getPath('documents'),
}))

/** 赞助二维码：解密后以 data URL 交给界面，磁盘上只有密文 */
handle('sponsorImage', () => sponsor.dataUrl())

/** 打开 docs 文件夹，用系统里顺手的程序看课程大纲 */
handle('openDocsFolder', async () => {
  const candidates = [
    path.join(app.getAppPath(), 'docs'),
    path.join(process.resourcesPath || '', 'docs'),
  ]
  const target = candidates.find((dir) => fs.existsSync(dir))
  if (!target) throw new Error('找不到 docs 文件夹')
  const error = await shell.openPath(target)
  if (error) throw new Error(error)
  return target
})

/* ------------------------------------------------------------ 命令历史 */

handle('gitCommands', async () => {
  // 截图专用：先在一个临时仓库里跑几条真实写命令，让「命令历史」有内容。
  // 只在设置了 GITBUDDY_SHOT_CMDS 时触发。
  const seedDir = process.env.GITBUDDY_SHOT_CMDS
  if (seedDir && git.commands().length === 0 && fs.existsSync(seedDir)) {
    const steps = [
      ['add', '--', 'src/main.c'],
      ['commit', '-m', '加上 init 调用'],
      ['add', '--', 'src/todo.md'],
    ]
    for (const step of steps) {
      try {
        await git.run(step, seedDir)
      } catch {
        // 截图辅助而已，失败就跳过
      }
    }
  }
  return git.commands()
})
handle('gitCommandsClear', () => {
  git.clearCommands()
  return true
})

/** 在资源管理器里打开仓库目录；给了文件就定位到那个文件 */
handle('revealPath', async (dir, rel) => {
  const target = rel ? path.join(dir, rel) : dir
  if (!fs.existsSync(target)) {
    // 文件可能被删/改名/large 场景重建过：明确告诉界面"没找到"，而不是默默打开根目录
    const error = await shell.openPath(dir)
    if (error) throw new Error(error)
    return { found: false, rel, dir }
  }
  const stat = fs.statSync(target)
  if (stat.isDirectory()) {
    const error = await shell.openPath(target)
    if (error) throw new Error(error)
    return { found: true, kind: 'dir' }
  }
  shell.showItemInFolder(target)
  return { found: true, kind: 'file' }
})

/* ---------------------------------------------------------------- 撤销 */

handle('resetTo', (dir, target, mode) => git.resetTo(dir, target, mode))
handle('revertCommit', (dir, sha) => git.revertCommit(dir, sha))
handle('revParse', (dir, ref) => git.revParse(dir, ref))

app.whenReady().then(() => {
  // 每条写操作都推给界面，让学生实时看到对应的命令行
  git.onCommand((entry) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('git-command', entry)
    }
  })
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
