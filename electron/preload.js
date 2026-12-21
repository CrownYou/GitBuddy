'use strict'

const { contextBridge, ipcRenderer, webFrame } = require('electron')

const repoArg = process.argv.find((a) => a.startsWith('--gitbuddy-repo='))

const invoke = async (channel, ...args) => {
  const result = await ipcRenderer.invoke(channel, ...args)
  if (!result) throw new Error('主进程没有返回结果')
  if (!result.ok) {
    const error = new Error(result.error || '操作失败')
    error.code = result.code
    throw error
  }
  return result.data
}

contextBridge.exposeInMainWorld('gitbuddy', {
  initialRepo: repoArg ? repoArg.slice('--gitbuddy-repo='.length) : null,
  /** 截图用：GITBUDDY_SHOT_DIALOG=create / merge:feature/api / practice … */
  shotDialog: process.env.GITBUDDY_SHOT_DIALOG || '',
  /** 截图用：停在欢迎页，不自动打开示例仓库 */
  shotWelcome: process.env.GITBUDDY_SHOT_WELCOME === '1',
  /** 截图用：打开后自动做一件事，比如 pushfail（拍「推送被拒」的提示） */
  shotAction: process.env.GITBUDDY_SHOT_ACTION || '',
  setZoom: (factor) => webFrame.setZoomFactor(factor),
  env: () => invoke('env'),
  pickRepo: () => invoke('pickRepo'),
  openRepo: (dir) => invoke('openRepo', dir),
  createRepo: (parentDir, name, options) =>
    invoke('createRepo', parentDir, name, options),
  setRemote: (dir, url) => invoke('setRemote', dir, url),
  log: (dir, limit) => invoke('log', dir, limit),
  status: (dir) => invoke('status', dir),
  branches: (dir) => invoke('branches', dir),
  commitDetail: (dir, sha) => invoke('commitDetail', dir, sha),
  commitPatch: (dir, sha, file) => invoke('commitPatch', dir, sha, file),
  stage: (dir, files) => invoke('stage', dir, files),
  unstage: (dir, files) => invoke('unstage', dir, files),
  commit: (dir, summary, description) => invoke('commit', dir, summary, description),
  identity: (dir) => invoke('identity', dir),
  setIdentity: (dir, name, email) => invoke('setIdentity', dir, name, email),
  worktreeDiff: (dir, file, mode) => invoke('worktreeDiff', dir, file, mode),
  createBranch: (dir, name, options) => invoke('createBranch', dir, name, options),
  deleteBranch: (dir, name, force) => invoke('deleteBranch', dir, name, force),
  switchBranch: (dir, name) => invoke('switchBranch', dir, name),
  checkoutRemote: (dir, ref) => invoke('checkoutRemote', dir, ref),
  mergeAnalysis: (dir, branch) => invoke('mergeAnalysis', dir, branch),
  mergeBranch: (dir, branch, options) => invoke('mergeBranch', dir, branch, options),
  repoState: (dir) => invoke('repoState', dir),
  conflictStages: (dir, file) => invoke('conflictStages', dir, file),
  resolveConflict: (dir, file, strategy, force) => invoke('resolveConflict', dir, file, strategy, { force }),
  completeMerge: (dir, message) => invoke('completeMerge', dir, message),
  abortMerge: (dir) => invoke('abortMerge', dir),
  pickDirectory: () => invoke('pickDirectory'),
  pathExists: (target) => invoke('pathExists', target),
  remoteInfo: (dir) => invoke('remoteInfo', dir),
  cloneRepo: (url, target) => invoke('cloneRepo', url, target),
  fetchRemote: (dir) => invoke('fetchRemote', dir),
  pullRemote: (dir) => invoke('pullRemote', dir),
  pushRemote: (dir) => invoke('pushRemote', dir),
  remoteRelation: (dir) => invoke('remoteRelation', dir),
  forcePush: (dir) => invoke('forcePush', dir),
  mergeUnrelated: (dir) => invoke('mergeUnrelated', dir),
  credentialsList: () => invoke('credentialsList'),
  credentialsSave: (host, username, token) => invoke('credentialsSave', host, username, token),
  credentialsRemove: (host) => invoke('credentialsRemove', host),
  secretsAvailable: () => invoke('secretsAvailable'),
  openExternal: (url) => invoke('openExternal', url),
  practiceDir: () => invoke('practiceDir'),
  practiceScenarios: () => invoke('practiceScenarios'),
  ensureDemo: () => invoke('ensureDemo'),
  practiceBuild: (id) => invoke('practiceBuild', id),
  practiceCheck: (dir) => invoke('practiceCheck', dir),
  practiceMark: (dir, taskId, done) => invoke('practiceMark', dir, taskId, done),
  openDocsFolder: () => invoke('openDocsFolder'),
  appInfo: () => invoke('appInfo'),
  settingsGet: () => invoke('settingsGet'),
  settingsSet: (patch) => invoke('settingsSet', patch),
  sponsorImage: () => invoke('sponsorImage'),
  revealPath: (dir, rel) => invoke('revealPath', dir, rel),
  gitCommands: () => invoke('gitCommands'),
  gitCommandsClear: () => invoke('gitCommandsClear'),
  onGitCommand: (callback) => {
    const listener = (_event, entry) => callback(entry)
    ipcRenderer.on('git-command', listener)
    return () => ipcRenderer.removeListener('git-command', listener)
  },
  onGitProgress: (callback) => {
    const listener = (_event, line) => callback(line)
    ipcRenderer.on('git-progress', listener)
    return () => ipcRenderer.removeListener('git-progress', listener)
  },
  resetTo: (dir, target, mode) => invoke('resetTo', dir, target, mode),
  revertCommit: (dir, sha) => invoke('revertCommit', dir, sha),
  revParse: (dir, ref) => invoke('revParse', dir, ref),
})
