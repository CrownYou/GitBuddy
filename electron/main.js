'use strict'

const { app, BrowserWindow, ipcMain, dialog } = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const git = require('./git')

const argv = process.argv.slice(1)
const argValue = (name) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : null
}

const shotPath = argValue('shot')
const initialRepo = argValue('repo')

let mainWindow = null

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
      }, 1800)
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
handle('resolveConflict', (dir, file, strategy) => git.resolveConflict(dir, file, strategy))
handle('completeMerge', (dir, message) => git.completeMerge(dir, message))
handle('abortMerge', (dir) => git.abortMerge(dir))

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
