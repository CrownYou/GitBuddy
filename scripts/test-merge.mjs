/**
 * 合并逻辑自检：快进 / 强制合并提交 / 分叉干净合并 / 冲突预检 / 已是最新。
 * 用法：node scripts/test-merge.mjs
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

const dst = path.resolve('.tmp/test-merge')
const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

const raw = (args) => {
  const result = spawnSync(GIT, args, { cwd: dst, encoding: 'utf8' })
  return { code: result.status, out: (result.stdout || '').trim(), err: (result.stderr || '').trim() }
}

const write = (rel, text) => fs.writeFileSync(path.join(dst, rel), text, 'utf8')
const commitAll = (message) => {
  execFileSync(GIT, ['add', '-A'], { cwd: dst })
  execFileSync(GIT, ['commit', '-m', message, '--quiet'], { cwd: dst })
}

buildFixture(dst, { pending: false })
await git.openRepo(dst)

/* 1. 已经合并过的分支 → upToDate */
const uptodate = await git.mergeAnalysis(dst, 'feature/api')
check('已合并的分支识别为最新', uptodate.upToDate === true, JSON.stringify(uptodate))
const noop = await git.mergeBranch(dst, 'feature/api')
check('再次合并不动历史', noop.merged === false, noop.message || '')

/* 2. 快进合并 */
execFileSync(GIT, ['checkout', '-b', 'ff/ahead', '--quiet'], { cwd: dst })
write('src/ff.txt', 'ff content\n')
commitAll('快进分支上的提交')
const ffSha = raw(['rev-parse', 'HEAD']).out
execFileSync(GIT, ['checkout', 'main', '--quiet'], { cwd: dst })

const ffAnalysis = await git.mergeAnalysis(dst, 'ff/ahead')
check('识别为可快进', ffAnalysis.fastForward === true && ffAnalysis.conflicts.length === 0, JSON.stringify(ffAnalysis))
const ffResult = await git.mergeBranch(dst, 'ff/ahead')
check('快进合并成功', ffResult.merged === true && ffResult.fastForward === true, JSON.stringify({ merged: ffResult.merged, ff: ffResult.fastForward }))
check('快进后 HEAD 就是分支头', raw(['rev-parse', 'HEAD']).out === ffSha, raw(['rev-parse', '--short', 'HEAD']).out)

/* 3. --no-ff 强制产生合并提交（即使能快进） */
execFileSync(GIT, ['checkout', '-b', 'ff/again', '--quiet'], { cwd: dst })
write('src/again.txt', 'again\n')
commitAll('again 分支提交')
execFileSync(GIT, ['checkout', 'main', '--quiet'], { cwd: dst })
const forced = await git.mergeBranch(dst, 'ff/again', { noFf: true })
check('--no-ff 产生合并提交', forced.merged === true && forced.fastForward === false, JSON.stringify({ ff: forced.fastForward }))
check('HEAD 有两个父提交', raw(['rev-list', '--parents', '-n', '1', 'HEAD']).out.split(' ').length === 3, raw(['log', '-1', '--pretty=%s']).out)

/* 4. 分叉但互不冲突 → 正常三方合并 */
execFileSync(GIT, ['checkout', '-b', 'diverge/side', '--quiet'], { cwd: dst })
write('src/side.txt', 'side\n')
commitAll('side 分支改动')
execFileSync(GIT, ['checkout', 'main', '--quiet'], { cwd: dst })
write('src/main-side.txt', 'main side\n')
commitAll('主干另一处改动')

const divergeAnalysis = await git.mergeAnalysis(dst, 'diverge/side')
check('分叉但无冲突', divergeAnalysis.conflicts.length === 0 && divergeAnalysis.fastForward === false, JSON.stringify(divergeAnalysis.conflicts))
const diverge = await git.mergeBranch(dst, 'diverge/side')
check('三方合并成功', diverge.merged === true && diverge.fastForward === false, '')

/* 5. 真冲突 → 预检发现，且合并被拦下、仓库不留半合并状态 */
execFileSync(GIT, ['checkout', '-b', 'conflict/other', '--quiet'], { cwd: dst })
write('src/main.c', 'int main(void) {\n    print_menu();\n    return 1;\n}\n')
commitAll('冲突侧改动')
execFileSync(GIT, ['checkout', 'main', '--quiet'], { cwd: dst })
write('src/main.c', 'int main(void) {\n    init();\n    return 0;\n}\n')
commitAll('主干侧改动')

const headBefore = raw(['rev-parse', 'HEAD']).out
const conflictAnalysis = await git.mergeAnalysis(dst, 'conflict/other')
check(
  '预检发现冲突文件',
  conflictAnalysis.conflicts.includes('src/main.c'),
  JSON.stringify(conflictAnalysis.conflicts),
)

let conflictError = ''
try {
  await git.mergeBranch(dst, 'conflict/other')
} catch (error) {
  conflictError = error.code || ''
}
check('合并被拦下', conflictError === 'MERGE_CONFLICT', conflictError)

const statusAfter = await git.status(dst)
check('仓库没有残留半合并状态', statusAfter.files.length === 0, `files=${statusAfter.files.length}`)
check('没有产生 MERGE_HEAD', raw(['rev-parse', '--verify', 'MERGE_HEAD']).code !== 0, '')
check('HEAD 没有被动过', raw(['rev-parse', 'HEAD']).out === headBefore, '')

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/merge-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
