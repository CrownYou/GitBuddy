#!/usr/bin/env node
// 重拍演示用截图（旧版界面 → 新版）
// 用法：node 重拍截图.mjs
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const DEV = process.cwd()  // 必须从「开发版」目录运行
const ELECTRON = path.join(DEV, 'node_modules', 'electron', 'dist', 'electron.exe')
const DOCS = path.join(DEV, 'docs')
const TMP = path.join(DEV, '.tmp')

function shot(name, { repo, env = {}, delay = 5000 } = {}) {
  const target = path.join(DOCS, name)
  if (fs.existsSync(target)) fs.rmSync(target, { force: true })
  const args = ['.', `--shot=${target}`, `--shot-delay=${delay}`]
  if (repo) args.push(`--repo=${repo}`)
  const childEnv = { ...process.env, ...env }
  delete childEnv.ELECTRON_RUN_AS_NODE
  console.log(`\n[拍] ${name}${env.GITBUDDY_SHOT_DIALOG ? `  对话框=${env.GITBUDDY_SHOT_DIALOG}` : ''}`)
  const result = spawnSync(ELECTRON, args, { cwd: DEV, env: childEnv, encoding: 'utf8' })
  if (result.error) console.log('  错误：', result.error.message)
  console.log(fs.existsSync(target) ? '  ✓ 已生成' : '  ✗ 没生成')
}

fs.mkdirSync(TMP, { recursive: true })

// 命令历史用的临时仓库（复制一份，避免改动 demo-repo）
const scratch = path.join(TMP, 'cmd-scratch')
fs.rmSync(scratch, { recursive: true, force: true })
fs.cpSync(path.join(TMP, 'demo-repo'), scratch, { recursive: true })

const demo = path.join(TMP, 'demo-repo')

shot('screenshot-commands.png', {
  repo: demo,
  env: { GITBUDDY_SHOT_CMDS: scratch },
  delay: 6000,
})

shot('screenshot-new-branch.png', {
  repo: demo,
  env: { GITBUDDY_SHOT_DIALOG: 'create' },
})

shot('screenshot-merge.png', {
  repo: demo,
  env: { GITBUDDY_SHOT_DIALOG: 'merge:feature/api' },
  delay: 6000,
})

shot('screenshot-practice-list.png', {
  repo: demo,
  env: { GITBUDDY_SHOT_DIALOG: 'practice' },
})

console.log('\n完成')
