/**
 * 冲突解决自检：进入冲突、取三方内容、按策略解决、完成合并、中止合并。
 * 用法：node scripts/test-conflict.mjs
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

const dst = path.resolve('.tmp/test-conflict')
const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

const run = (args) => spawnSync(GIT, args, { cwd: dst, encoding: 'utf8' })
const write = (rel, text) => fs.writeFileSync(path.join(dst, rel), text, 'utf8')
const commitAll = (message) => {
  execFileSync(GIT, ['add', '-A'], { cwd: dst })
  execFileSync(GIT, ['commit', '-m', message, '--quiet'], { cwd: dst })
}
const head = () => run(['rev-parse', 'HEAD']).stdout.trim()

/** 造一个必然冲突的局面：两边改同一行 */
function makeConflict() {
  buildFixture(dst, { pending: false })
  execFileSync(GIT, ['checkout', '-b', 'conflict/ui', '--quiet'], { cwd: dst })
  write('src/main.c', 'int main(void) {\n    print_menu();\n    return 1;\n}\n')
  commitAll('冲突分支：返回值改 1')
  execFileSync(GIT, ['checkout', 'main', '--quiet'], { cwd: dst })
  write('src/main.c', 'int main(void) {\n    init();\n    return 0;\n}\n')
  commitAll('主干：加 init 调用')
}

/* ---------------- 场景 A：用我的版本解决并完成合并 ---------------- */
makeConflict()
await git.openRepo(dst)

const headBeforeMerge = head()
const merged = await git.mergeBranch(dst, 'conflict/ui', { allowConflicts: true })
check('带上冲突启动合并', merged.conflicted === true, JSON.stringify({ conflicted: merged.conflicted, files: merged.conflicts }))

let state = await git.repoState(dst)
check('仓库进入合并中状态', state.merging === true, `MERGE_HEAD=${state.mergeHead?.slice(0, 7)}`)
check('冲突文件被列出', state.conflicted.includes('src/main.c'), JSON.stringify(state.conflicted))
check('带了默认合并说明', state.defaultMessage.includes('conflict/ui'), state.defaultMessage)

const stages = await git.conflictStages(dst, 'src/main.c')
check('能取到我的版本', Boolean(stages.ours && stages.ours.includes('init();')), JSON.stringify(stages.ours))
check('能取到他的版本', Boolean(stages.theirs && stages.theirs.includes('return 1;')), JSON.stringify(stages.theirs))
check('能取到共同祖先', Boolean(stages.base && stages.base.includes('print_menu();')), '')
check('工作区里带着冲突标记', stages.working.includes('<<<<<<<') && stages.working.includes('>>>>>>>'), '')

await git.resolveConflict(dst, 'src/main.c', 'ours')
state = await git.repoState(dst)
check('解决后冲突列表清空', state.conflicted.length === 0, JSON.stringify(state.conflicted))
check('文件内容就是我的版本', fs.readFileSync(path.join(dst, 'src/main.c'), 'utf8') === stages.ours, '')

await git.completeMerge(dst, '解决冲突：两边都要 init')
state = await git.repoState(dst)
check('合并状态结束', state.merging === false, '')
check('产生了合并提交', run(['rev-list', '--parents', '-n', '1', 'HEAD']).stdout.trim().split(' ').length === 3, '')
check('合并提交说明生效', run(['log', '-1', '--pretty=%s']).stdout.trim() === '解决冲突：两边都要 init', run(['log', '-1', '--pretty=%s']).stdout.trim())
check('HEAD 已经不是合并前那个', head() !== headBeforeMerge, '')

/* ---------------- 场景 B：用他的版本解决后中止 ---------------- */
makeConflict()
await git.openRepo(dst)
const headBeforeAbort = head()
await git.mergeBranch(dst, 'conflict/ui', { allowConflicts: true })

const stagesB = await git.conflictStages(dst, 'src/main.c')
await git.resolveConflict(dst, 'src/main.c', 'theirs')
const afterTheirs = fs.readFileSync(path.join(dst, 'src/main.c'), 'utf8')
check('用他的：内容变成他的版本', afterTheirs === stagesB.theirs, JSON.stringify(afterTheirs))

await git.abortMerge(dst)
state = await git.repoState(dst)
check('中止后退出合并状态', state.merging === false, '')
check('中止后 HEAD 没变', head() === headBeforeAbort, '')
check('中止后文件恢复原状', fs.readFileSync(path.join(dst, 'src/main.c'), 'utf8').includes('init();'), '')

/* ---------------- 场景 C：两个都要 ---------------- */
makeConflict()
await git.openRepo(dst)
await git.mergeBranch(dst, 'conflict/ui', { allowConflicts: true })
await git.resolveConflict(dst, 'src/main.c', 'both')
const bothContent = fs.readFileSync(path.join(dst, 'src/main.c'), 'utf8')
check('两个都要：两边内容都在', bothContent.includes('init();') && bothContent.includes('return 1;'), '')
check('两个都要：没有残留冲突标记', !bothContent.includes('<<<<<<<'), '')

/* ---------------- 场景 D：带冲突标记时不许直接「标记已解决」 ---------------- */
makeConflict()
await git.openRepo(dst)
await git.mergeBranch(dst, 'conflict/ui', { allowConflicts: true })

let markerError = ''
try {
  await git.resolveConflict(dst, 'src/main.c', 'working')
} catch (error) {
  markerError = error.code || ''
}
check('带冲突标记时被拦下', markerError === 'CONFLICT_MARKERS', markerError)

await git.resolveConflict(dst, 'src/main.c', 'working', { force: true })
state = await git.repoState(dst)
check('强制标记后冲突消失', state.conflicted.length === 0, JSON.stringify(state.conflicted))

/* 自己改干净了再标记，应该直接通过 */
makeConflict()
await git.openRepo(dst)
await git.mergeBranch(dst, 'conflict/ui', { allowConflicts: true })
fs.writeFileSync(
  path.join(dst, 'src/main.c'),
  'int main(void) {\n    init();\n    return 1;\n}\n',
  'utf8',
)
let cleanError = ''
try {
  await git.resolveConflict(dst, 'src/main.c', 'working')
} catch (error) {
  cleanError = error.code || error.message
}
check('手动改干净后可以直接标记', cleanError === '', cleanError)
state = await git.repoState(dst)
check('干净标记后冲突消失', state.conflicted.length === 0, '')

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/conflict-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
