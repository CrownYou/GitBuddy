/**
 * 阶段 2 的自检脚本：在演示仓库的副本上跑一遍「暂存 → 取消暂存 → 提交」。
 * 用法：node scripts/test-stage2.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { buildFixture } from './fixture.mjs'

const require = createRequire(import.meta.url)
const git = require('../electron/git.js')

process.env.GITBUDDY_GIT = process.env.GITBUDDY_GIT || 'C:\\Program Files\\Git\\cmd\\git.exe'

const dst = path.resolve('.tmp/test-repo')
const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

// 自己造仓库，不依赖别人动过的演示仓库
buildFixture(dst, { pending: true })

const snapshot = await git.openRepo(dst)
check('打开仓库成功', Boolean(snapshot.repo.toplevel), snapshot.repo.toplevel)
check('读到身份信息', snapshot.identity.ready, `${snapshot.identity.name} <${snapshot.identity.email}>`)
check('读到未提交改动', snapshot.status.files.length === 2, `files=${snapshot.status.files.map((f) => `${f.x}${f.y} ${f.path}`).join(' | ')}`)

const worktreePatch = await git.worktreeDiff(dst, 'src/main.c', 'worktree')
check('工作区 diff 有内容', worktreePatch.includes('+    init();'), `${worktreePatch.split('\n').length} 行`)

const untrackedPatch = await git.worktreeDiff(dst, 'src/todo.md', 'untracked')
check('未跟踪文件能生成 patch', untrackedPatch.startsWith('new file mode'), untrackedPatch.split('\n')[0])

const stagedPatch = await git.worktreeDiff(dst, 'src/todo.md', 'staged')
check('已暂存文件 diff 有内容', stagedPatch.includes('加单元测试'), `${stagedPatch.split('\n').length} 行`)

await git.stage(dst, ['src/main.c'])
let status = await git.status(dst)
let mainC = status.files.find((f) => f.path === 'src/main.c')
check('暂存 src/main.c', mainC?.x === 'M', `x=${mainC?.x} y=${mainC?.y}`)

await git.unstage(dst, ['src/todo.md'])
status = await git.status(dst)
const todo = status.files.find((f) => f.path === 'src/todo.md')
check('取消暂存 src/todo.md', todo?.x === '?' && todo?.y === '?', `x=${todo?.x} y=${todo?.y}`)

const commitResult = await git.commit(dst, '测试：从脚本提交', '验证暂存与提交链路')
check('提交成功', /main/.test(commitResult.output), commitResult.output.split('\n')[0])

const after = await git.openRepo(dst)
check('提交出现在历史顶部', after.log[0]?.subject === '测试：从脚本提交', after.log[0]?.subject)
check('提交没有残留文件', after.status.files.length === 1, after.status.files.map((f) => f.path).join(' | '))

let emptyMessageError = ''
try {
  await git.commit(dst, '   ', '')
} catch (error) {
  emptyMessageError = error.code || ''
}
check('空提交信息被拦下', emptyMessageError === 'EMPTY_MESSAGE', emptyMessageError)

/* 命令历史：只记写操作，且要能读懂 */
const cmds = git.commands().map((entry) => entry.cmd)
check('命令历史记录了 add', cmds.some((cmd) => cmd.startsWith('git add')), cmds.slice(-2).join(' | '))
check('命令历史记录了 commit 且消息带引号', cmds.some((cmd) => /^git commit -m "/.test(cmd)), '')
check(
  '命令历史没有混入内部查询命令',
  !cmds.some((cmd) => /^git (rev-parse|status|log|diff --|for-each-ref)/.test(cmd)),
  '',
)
check('命令历史不包含临时文件路径', !cmds.some((cmd) => cmd.includes('gitbuddy-commit-')), '')

/* 每条命令都该有中文解释 */
const notes = git.commands()
check('每条命令都带解释', notes.every((entry) => Boolean(entry.note)), '')
check(
  'add 的解释提到了暂存区',
  notes.some((entry) => entry.cmd.startsWith('git add') && entry.note.includes('暂存区')),
  notes.find((entry) => entry.cmd.startsWith('git add'))?.note,
)
check(
  'commit 的解释带上了提交信息',
  notes.some((entry) => entry.cmd.startsWith('git commit') && entry.note.includes('测试：从脚本提交')),
  notes.find((entry) => entry.cmd.startsWith('git commit'))?.note,
)
check(
  'restore 的解释说清楚改动还在',
  notes.some((entry) => entry.cmd.startsWith('git restore') && entry.note.includes('还在工作区')),
  notes.find((entry) => entry.cmd.startsWith('git restore'))?.note,
)

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/stage2-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
