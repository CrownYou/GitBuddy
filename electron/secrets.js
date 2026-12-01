'use strict'

/**
 * 令牌存储。
 *
 * 走 Electron 的 safeStorage：Windows 上底层是 DPAPI，加密结果只能被当前
 * 登录用户解开。绝不明文写进 .git/config —— 那是会被推到仓库里的地方。
 */

const { safeStorage, app } = require('electron')
const path = require('node:path')
const fs = require('node:fs')

function filePath() {
  return path.join(app.getPath('userData'), 'credentials.json')
}

function readAll() {
  try {
    const raw = fs.readFileSync(filePath(), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writeAll(data) {
  const file = filePath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8')
}

function encryptionAvailable() {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function save(host, username, token) {
  const cleanHost = (host || '').trim().toLowerCase()
  const cleanToken = (token || '').trim()
  if (!cleanHost) throw new Error('主机名不能为空')
  if (!cleanToken) throw new Error('令牌不能为空')

  const all = readAll()
  const useEncryption = encryptionAvailable()
  const stored = useEncryption
    ? safeStorage.encryptString(cleanToken).toString('base64')
    : Buffer.from(cleanToken, 'utf8').toString('base64')

  all[cleanHost] = {
    username: (username || '').trim(),
    secret: stored,
    encrypted: useEncryption,
    savedAt: Date.now(),
  }
  writeAll(all)
  return { host: cleanHost, username: all[cleanHost].username, encrypted: useEncryption }
}

function load(host) {
  const cleanHost = (host || '').trim().toLowerCase()
  const entry = readAll()[cleanHost]
  if (!entry) return null
  try {
    const buffer = Buffer.from(entry.secret, 'base64')
    const token = entry.encrypted ? safeStorage.decryptString(buffer) : buffer.toString('utf8')
    return { host: cleanHost, username: entry.username || '', token }
  } catch {
    return null
  }
}

function list() {
  const all = readAll()
  return Object.entries(all).map(([host, entry]) => ({
    host,
    username: entry.username || '',
    encrypted: Boolean(entry.encrypted),
    savedAt: Number(entry.savedAt) || 0,
  }))
}

function remove(host) {
  const cleanHost = (host || '').trim().toLowerCase()
  const all = readAll()
  delete all[cleanHost]
  writeAll(all)
  return { host: cleanHost }
}

module.exports = { save, load, list, remove, encryptionAvailable }
