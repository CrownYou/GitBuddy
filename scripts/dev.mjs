import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)

function resolveViteBin() {
  const candidates = []
  try {
    candidates.push(path.join(path.dirname(require.resolve('vite/package.json')), 'bin', 'vite.js'))
  } catch {
    // vite 的 exports 里可能不暴露 package.json，走下面的兜底
  }
  candidates.push(path.join(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js'))
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate
  }
  throw new Error('找不到 vite，请先运行 pnpm install')
}

const viteBin = resolveViteBin()
const electronBin = require('electron')
const DEV_URL = 'http://localhost:5173'

const vite = spawn(process.execPath, [viteBin, '--port', '5173', '--strictPort'], {
  stdio: 'inherit',
})

async function waitForServer(url, timeoutMs = 40000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url)
      if (response.ok) return true
    } catch {
      // 还没起来，继续等
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return false
}

const ready = await waitForServer(DEV_URL)
if (!ready) {
  console.error('[gitbuddy] Vite 开发服务器没有在 40 秒内启动')
  vite.kill()
  process.exit(1)
}

// 有些工具链会把 ELECTRON_RUN_AS_NODE 设为 1，那样 Electron 会退化成纯 Node 进程，
// ipcMain 直接是 undefined。必须删掉这个变量，而不是置空。
const childEnv = { ...process.env, VITE_DEV_SERVER_URL: DEV_URL }
delete childEnv.ELECTRON_RUN_AS_NODE

const electron = spawn(electronBin, ['.'], {
  stdio: 'inherit',
  env: childEnv,
})

let closing = false
const shutdown = () => {
  if (closing) return
  closing = true
  try {
    electron.kill()
  } catch {
    /* 已经退出了 */
  }
  try {
    vite.kill()
  } catch {
    /* 已经退出了 */
  }
}

electron.on('exit', (code) => {
  shutdown()
  process.exit(code ?? 0)
})
vite.on('exit', (code) => {
  if (!closing) {
    console.error(`[gitbuddy] Vite 退出了（${code}）`)
    shutdown()
    process.exit(code ?? 0)
  }
})
process.on('SIGINT', () => {
  shutdown()
  process.exit(0)
})
