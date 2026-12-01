/**
 * 撤销支撑自检：soft reset 撤销提交、hard reset 撤销合并、分支删除后可恢复。
 * 用法：node scripts/test-undo.mjs
 */
import { createRequire } from 'node:module'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { buildFixture } from './fixture.mjs'

const require = createRequire(import.meta.url)
const git = require('../electron/git.js')

const GIT = process.env.GITBUDDY_GIT || 'C:\\Program Files\\Git\\cmd\\git.exe'
process.env.GITBUDDY_GIT = GIT

const dst = path.resolve('.tmp/test-undo')
const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

const head = () => spawnSync(GIT, ['rev-parse', 'HEAD'], { cwd: dst, encoding: 'utf8' }).stdout.trim()

buildFixture(dst, { pending: false })
await git.openRepo(dst)

/* 1. 撤销提交：soft reset 把改动退回暂存区 */
const beforeCommits = (await git.openRepo(dst)).log.length
fs.writeFileSync(path.join(dst, 'src/undo-me.txt'), 'undo me\n', 'utf8')
await git.stage(dst, ['src/undo-me.txt'])
await git.commit(dst, '待撤销的提交', '')
check('提交成功', (await git.openRepo(dst)).log.length === beforeCommits + 1, '')

await git.resetTo(dst, 'HEAD~1', 'soft')
const afterUndo = await git.openRepo(dst)
check('撤销后提交数回到原样', afterUndo.log.length === beforeCommits, `${afterUndo.log.length}`)
check(
  '撤销后改动还在暂存区',
  afterUndo.status.files.some((f) => f.path === 'src/undo-me.txt' && f.x !== ' ' && f.x !== '?'),
  JSON.stringify(afterUndo.status.files),
)
check('撤销没有丢文件内容', fs.existsSync(path.join(dst, 'src/undo-me.txt')), '')

// 收拾干净，继续下一项
await git.unstage(dst, ['src/undo-me.txt'])
fs.rmSync(path.join(dst, 'src/undo-me.txt'), { force: true })

/* 2. 撤销合并：hard reset 回到合并前 */
const beforeMerge = head()
await git.createBranch(dst, 'undo/branch', { switch: true })
fs.writeFileSync(path.join(dst, 'src/undo-branch.txt'), 'branch work\n', 'utf8')
await git.stage(dst, ['src/undo-branch.txt'])
await git.commit(dst, '分支上的工作', '')
await git.switchTo(dst, 'main')

const merged = await git.mergeBranch(dst, 'undo/branch', { noFf: true })
check('合并成功', merged.merged === true, '')
check('合并后 HEAD 变了', head() !== beforeMerge, '')

const origHead = await git.revParse(dst, 'ORIG_HEAD')
check('ORIG_HEAD 指向合并前的提交', origHead === beforeMerge, `${origHead.slice(0, 7)} vs ${beforeMerge.slice(0, 7)}`)

await git.resetTo(dst, origHead, 'hard')
check('撤销合并后 HEAD 回到合并前', head() === beforeMerge, '')
check('撤销合并后没有合并提交', (await git.openRepo(dst)).log[0].parents.length === 1, '')

/* 3. 删除分支后能恢复 */
await git.createBranch(dst, 'restore/me', { switch: false })
const created = (await git.branches(dst)).find((b) => b.name === 'restore/me')
await git.deleteBranch(dst, 'restore/me', true)
check('分支已删除', !(await git.branches(dst)).some((b) => b.name === 'restore/me'), '')

await git.createBranch(dst, 'restore/me', { from: created.hash, switch: false })
const restored = (await git.branches(dst)).find((b) => b.name === 'restore/me')
check('分支已恢复', Boolean(restored), '')
check('恢复到原来的提交', restored?.hash === created.hash, `${restored?.hash?.slice(0, 7)}`)

/* 4. 没有可回退目标时给出明确错误 */
let noTarget = ''
try {
  await git.resetTo(dst, '', 'soft')
} catch (error) {
  noTarget = error.message
}
check('空目标被拒绝', noTarget.includes('没有可以回退'), noTarget)

/* 5. 目标提交不存在时（场景重建/换仓库）给出中文解释，而不是裸 fatal */
let missing = ''
try {
  await git.resetTo(dst, 'afc5b880d0ef9266fc8cb899a95342b55f77c733', 'hard')
} catch (error) {
  missing = error.message
}
check('提交不存在时给出中文提示', missing.includes('已经不在仓库里了'), missing.split('\n')[0])

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/undo-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
