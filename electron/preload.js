'use strict'

const { contextBridge, ipcRenderer } = require('electron')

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
  env: () => invoke('env'),
  pickRepo: () => invoke('pickRepo'),
  openRepo: (dir) => invoke('openRepo', dir),
  log: (dir, limit) => invoke('log', dir, limit),
  status: (dir) => invoke('status', dir),
  branches: (dir) => invoke('branches', dir),
  commitDetail: (dir, sha) => invoke('commitDetail', dir, sha),
  commitPatch: (dir, sha, file) => invoke('commitPatch', dir, sha, file),
})
