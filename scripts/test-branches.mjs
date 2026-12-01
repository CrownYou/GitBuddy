/**
 * 分支操作自检：新建 / 切换 / 删除 / 拒删未合并分支。
 * 用法：node scripts/test-branches.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'
import { buildFixture } from './fixture.mjs'

const require = createRequire(import.meta.url)
const git = require('../electron/git.js')

process.env.GITBUDDY_GIT = process.env.GITBUDDY_GIT || 'C:\\Program Files\\Git\\cmd\\git.exe'

const dst = path.resolve('.tmp/test-branches')
const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

// 分支测试需要干净的工作区，所以不带未提交改动
buildFixture(dst, { pending: false })

await git.openRepo(dst)

// 1. 新建并切换
await git.createBranch(dst, 'feature/test', { switch: true })
let status = await git.status(dst)
check('新建并切换分支', status.branch === 'feature/test', `branch=${status.branch}`)

// 2. 在分支上提交
fs.writeFileSync(path.join(dst, 'src/branch-only.txt'), 'only on branch\n', 'utf8')
await git.stage(dst, ['src/branch-only.txt'])
await git.commit(dst, '分支上的提交', '')
const branchLog = await git.log(dst)
check('分支上提交成功', branchLog[0]?.subject === '分支上的提交', branchLog[0]?.subject)

// 3. 切回 main
await git.switchTo(dst, 'main')
status = await git.status(dst)
check('切回 main', status.branch === 'main', `branch=${status.branch}`)
check('切回后工作区干净', status.files.length === 0, `files=${status.files.length}`)

// 4. 删除未合并分支应被拒绝
let refused = ''
try {
  await git.deleteBranch(dst, 'feature/test', false)
} catch (error) {
  refused = error.message
}
check('拒删未合并分支', refused.length > 0, refused.split('\n')[0])

// 5. 强制删除
await git.deleteBranch(dst, 'feature/test', true)
const branches = await git.branches(dst)
check(
  '强制删除成功',
  !branches.some((b) => b.name === 'feature/test'),
  branches.filter((b) => b.kind === 'local').map((b) => b.name).join(' | '),
)

// 6. 只建不切
const before = (await git.status(dst)).branch
await git.createBranch(dst, 'keep/me', { switch: false })
const after = (await git.status(dst)).branch
check('只建不切时当前分支不变', before === after, `${before} -> ${after}`)

// 7. 非法分支名
let badName = ''
try {
  await git.createBranch(dst, 'bad name', { switch: false })
} catch (error) {
  badName = error.message
}
check('拒绝带空格的分支名', badName.includes('空格'), badName)

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/branch-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
