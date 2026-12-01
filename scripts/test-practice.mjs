/**
 * 练习模式自检：沙盒仓库生成、关卡判定、冲突场景准备。
 * 用法：node scripts/test-practice.mjs
 */
import { createRequire } from 'node:module'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const git = require('../electron/git.js')
const practice = require('../electron/practice.js')

const GIT = process.env.GITBUDDY_GIT || 'C:\\Program Files\\Git\\cmd\\git.exe'
process.env.GITBUDDY_GIT = GIT

const dst = path.resolve('.tmp/test-practice')
const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

const raw = (args) => spawnSync(GIT, args, { cwd: dst, encoding: 'utf8' })

/* 1. 初始状态 */
await practice.buildPracticeRepo(dst)
const initial = await git.openRepo(dst)
check('练习仓库已生成', Boolean(initial.repo.toplevel), initial.repo.toplevel)
check('初始 2 次提交', initial.log.length === 2, `${initial.log.length}`)
check('初始工作区干净', initial.status.files.length === 0, '')
check('初始只有 main', initial.branches.filter((b) => b.kind === 'local').length === 1, '')

let levels = await practice.checkLevels(dst)
const byId = (list, id) => list.find((l) => l.id === id)
check('关卡共 5 个', levels.length === 5, levels.map((l) => l.id).join(','))
check('初始「提交」未完成', byId(levels, 'commit').done === false, '')
check('初始「工作区干净」已完成', byId(levels, 'clean').done === true, '')
check('初始「冲突」未完成', byId(levels, 'conflict').done === false, '')

/* 2. 完成一次提交 */
fs.writeFileSync(path.join(dst, 'src/level1.txt'), 'level 1\n', 'utf8')
execFileSync(GIT, ['add', '-A'], { cwd: dst })
execFileSync(GIT, ['commit', '-m', '第三次提交', '--quiet'], { cwd: dst })
levels = await practice.checkLevels(dst)
check('提交关卡通过', byId(levels, 'commit').done === true, '')

/* 3. 建分支 + 合并（--no-ff 才有合并提交） */
execFileSync(GIT, ['checkout', '-b', 'feature/practice', '--quiet'], { cwd: dst })
fs.writeFileSync(path.join(dst, 'src/level2.txt'), 'branch work\n', 'utf8')
execFileSync(GIT, ['add', '-A'], { cwd: dst })
execFileSync(GIT, ['commit', '-m', '分支上的提交', '--quiet'], { cwd: dst })
execFileSync(GIT, ['checkout', 'main', '--quiet'], { cwd: dst })

levels = await practice.checkLevels(dst)
check('分支关卡通过', byId(levels, 'branch').done === true, '')

await git.mergeBranch(dst, 'feature/practice', { noFf: true })
levels = await practice.checkLevels(dst)
check('合并关卡通过', byId(levels, 'merge').done === true, '')

/* 4. 准备冲突场景并真打一次冲突 */
const prepared = await practice.prepareConflict(dst)
check('冲突场景已准备', prepared.created === true, JSON.stringify(prepared))
const twice = await practice.prepareConflict(dst)
check('重复准备不会重复造', twice.created === false, JSON.stringify(twice))

levels = await practice.checkLevels(dst)
const beforeConflict = byId(levels, 'conflict').done
check('冲突关卡此时仍未通过', beforeConflict === false, '准备场景本身不算过关')

const conflicting = await git.mergeBranch(dst, 'conflict/demo', { allowConflicts: true })
check('合并真的撞上冲突', conflicting.conflicted === true, JSON.stringify(conflicting.conflicts))

await git.resolveConflict(dst, 'src/main.c', 'ours')
await git.completeMerge(dst, '解决练习冲突')

levels = await practice.checkLevels(dst)
check('冲突关卡通过', byId(levels, 'conflict').done === true, '')
check('工作区仍然干净', byId(levels, 'clean').done === true, '')

/* 5. 重置后回到初始 */
await practice.buildPracticeRepo(dst)
const reset = await git.openRepo(dst)
check('重置后提交数回到 2', reset.log.length === 2, `${reset.log.length}`)
check('重置后没有残留分支', reset.branches.filter((b) => b.kind === 'local').length === 1, '')

/* 6. 非法目录（放到仓库外面，避免 git 向上找到父仓库） */
const notRepo = path.join(os.tmpdir(), 'gitbuddy-practice-broken')
fs.rmSync(notRepo, { recursive: true, force: true })
fs.mkdirSync(notRepo, { recursive: true })
let broken = ''
try {
  await practice.checkLevels(notRepo)
} catch (error) {
  broken = error.message
}
check('非仓库目录给出错误', broken.includes('还不是 Git 仓库'), broken.split('\n')[0])

/* 7. 在别人的仓库里建的空目录，不能被当成练习仓库 */
const insideRepo = path.join(dst, 'nested-empty')
fs.mkdirSync(insideRepo, { recursive: true })
let nested = ''
try {
  await practice.checkLevels(insideRepo)
} catch (error) {
  nested = error.message
}
check('仓库内的子目录被识别出来', nested.includes('还不是 Git 仓库'), nested.split('\n')[0])

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/practice-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
