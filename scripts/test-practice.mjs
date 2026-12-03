/**
 * 练习模式自检：6 个分章场景，逐个生成并"真的做一遍"，验证关卡判定。
 * 用法：node scripts/test-practice.mjs
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const git = require('../electron/git.js')
const practice = require('../electron/practice.js')

process.env.GITBUDDY_GIT = process.env.GITBUDDY_GIT || 'C:\\Program Files\\Git\\cmd\\git.exe'

const dst = path.resolve('.tmp/test-practice')
const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

const write = (rel, text) => fs.writeFileSync(path.join(dst, rel), text, 'utf8')
const allDone = (state) => state.tasks.every((t) => t.done)
const doneIds = (state) => state.tasks.filter((t) => t.done).map((t) => t.id)

/* 0. 场景清单 */
const scenarios = practice.listScenarios()
check(
  '场景数量为 11',
  scenarios.length === 11,
  scenarios.map((s) => s.id).join(','),
)
check(
  '场景带章节号',
  scenarios.every((s) => /^第 \d 章( · 进阶)?$/.test(s.chapter)),
  scenarios[0]?.chapter,
)

/* 1. 四层模型 */
await practice.buildScenario(dst, 'four-zones')
let state = await practice.checkScenario(dst)
check('四层模型：初始只有一半未完成', state.tasks.filter((t) => t.done).length === 0, doneIds(state).join(','))

await git.stage(dst, ['src/main.c', 'src/menu.c'])
await git.commit(dst, '搬进暂存区并提交', '')
state = await practice.checkScenario(dst)
check('四层模型：三项全过', allDone(state), doneIds(state).join(','))

/* 2. 第一次提交 */
await practice.buildScenario(dst, 'first-commit')

state = await practice.checkScenario(dst)
const beforeEdit = state.tasks.find((t) => t.id === 'edit')
check('第一次提交：文件没动时第一关不过', beforeEdit.done === false, `done=${beforeEdit.done}`)
check(
  '第一次提交：没通过时给出"还差什么"',
  beforeEdit.stuck.includes('还没改动'),
  beforeEdit.stuck,
)

// 判定已放宽：只要文件内容变了就算完成（哪怕只在 TODO 后面加了字）
write('src/main.c', 'int main(void) {\n    // TODO: 补完这里的说明11\n    return 0;\n}\n')
state = await practice.checkScenario(dst)
const editedTask = state.tasks.find((t) => t.id === 'edit')
check('第一次提交：只要改了文件就算完成', editedTask.done === true, `done=${editedTask.done}`)

write('src/main.c', 'int main(void) {\n    /* 程序入口，先打印菜单 */\n    return 0;\n}\n')
await git.stage(dst, ['src/main.c'])
await git.commit(dst, '补完主函数注释', '')
state = await practice.checkScenario(dst)
check('第一次提交：还差 notes.txt', !allDone(state) && doneIds(state).includes('commit-main'), doneIds(state).join(','))

await git.stage(dst, ['notes.txt'])
await git.commit(dst, '记一笔笔记', '')
state = await practice.checkScenario(dst)
check('第一次提交：三项全过', allDone(state), doneIds(state).join(','))

/* 3. 读懂历史 */
await practice.buildScenario(dst, 'read-history')
const before = (await git.openRepo(dst)).log.length
write('src/calc.c', 'int add(int a, int b) {\n    return a + b;\n}\n\nint sub(int a, int b) {\n    return a - b;\n}\n')
state = await practice.checkScenario(dst)
check('读懂历史：改对后「修复」立即通过', doneIds(state).includes('fixed'), doneIds(state).join(','))

await git.stage(dst, ['src/calc.c'])
await git.commit(dst, '修正加法实现', '')
state = await practice.checkScenario(dst)
check('读懂历史：三项全过', allDone(state), `${before} 次提交起`)
check('读懂历史：确实多了一次提交', (await git.openRepo(dst)).log.length === before + 1, '')

/* 4. 分支初体验 */
await practice.buildScenario(dst, 'branch-basic')
await git.createBranch(dst, 'feature/login', { switch: true })
write('src/login.c', 'int login(void) { return 0; }\n')
await git.stage(dst, ['src/login.c'])
await git.commit(dst, '实现登录', '')
state = await practice.checkScenario(dst)
check('分支：前两项已过，后两项未做', doneIds(state).join(',') === 'branch,commit-on-branch', doneIds(state).join(','))

await git.switchTo(dst, 'main')
state = await practice.checkScenario(dst)
check('分支：切回 main 后仍是三项（分叉未出现）', doneIds(state).length === 3 && !doneIds(state).includes('diverge'), doneIds(state).join(','))

write('README.md', '# 练习：分支\n\n主干上又加了一行。\n')
await git.stage(dst, ['README.md'])
await git.commit(dst, '主干上再提交一次', '')
state = await practice.checkScenario(dst)
check('分支：main 有新提交后出现分叉，四项全过', allDone(state), doneIds(state).join(','))

/* 5. 两种合并 */
await practice.buildScenario(dst, 'merge-basic')
const ff = await git.mergeBranch(dst, 'feature/ff')
check('合并：快进没有合并提交', ff.merged === true, JSON.stringify({ ff: ff.fastForward }))
state = await practice.checkScenario(dst)
const afterFf = doneIds(state)
check(
  '合并：快进任务已过，三方未做',
  afterFf.includes('merge-ff') && !afterFf.includes('merge-three'),
  afterFf.join(','),
)

const three = await git.mergeBranch(dst, 'feature/three-way')
state = await practice.checkScenario(dst)
check('合并：三项全过', allDone(state), doneIds(state).join(','))
check('合并：三方合并产生了合并提交', three.fastForward === false, '')

/* 6. 解决冲突 */
await practice.buildScenario(dst, 'conflict-basic')
const conflicted = await git.mergeBranch(dst, 'conflict/demo', { allowConflicts: true })
check('冲突：确实撞上了', conflicted.conflicted === true, JSON.stringify(conflicted.conflicts))
state = await practice.checkScenario(dst)
check('冲突：合并任务已过，未完成合并', doneIds(state).join(',') === 'merged', doneIds(state).join(','))

await git.resolveConflict(dst, 'src/main.c', 'ours')
await git.completeMerge(dst, '解决冲突')
state = await practice.checkScenario(dst)
check('冲突：三项全过', allDone(state), doneIds(state).join(','))

/* 7. 撤销：提交 → 撤销 → 重新提交 */
await practice.buildScenario(dst, 'undo-basic')
state = await practice.checkScenario(dst)
check('撤销：初始三项都未完成', doneIds(state).length === 0, doneIds(state).join(','))

write('src/main.c', 'int main(void) {\n    printf("DEBUG: 调试输出\\n");\n    return 0;\n}\n')
await git.stage(dst, ['src/main.c'])
state = await practice.checkScenario(dst)
check(
  '撤销：只暂存不撤销时第二项不通过（回归）',
  !doneIds(state).includes('undo'),
  doneIds(state).join(','),
)

await git.commit(dst, '临时加调试', '')
state = await practice.checkScenario(dst)
check('撤销：提交后第一项通过', doneIds(state).join(',') === 'commit', doneIds(state).join(','))

await git.resetTo(dst, 'HEAD~1', 'soft')
state = await practice.checkScenario(dst)
const latched = doneIds(state)
check(
  '撤销：第二项通过且第一项仍保持（不回落）',
  latched.includes('commit') && latched.includes('undo'),
  latched.join(','),
)
check('撤销：改动退回暂存区', latched.includes('undo'), '')

// 取消暂存 + 删掉调试行 + 交一个正经改动
await git.unstage(dst, ['src/main.c'])
write('src/main.c', 'int main(void) {\n    return 0;\n}\n')
state = await practice.checkScenario(dst)
check('撤销：清理后还没交正经改动，第三项仍未过', !doneIds(state).includes('redo'), doneIds(state).join(','))

write('README.md', '# 练习：撤销\n\n已经清理干净，继续干活。\n')
await git.stage(dst, ['README.md'])
await git.commit(dst, '继续推进项目', '')
state = await practice.checkScenario(dst)
check('撤销：三项全过', allDone(state), doneIds(state).join(','))

/* 8. 推送与拉取 */
await practice.buildScenario(dst, 'remote-basic')
let remote = await git.remoteInfo(dst)
check('远程指向本地假服务器', remote.url.endsWith('GitBuddy远端.git'), remote.url)

let pushError = ''
try {
  await git.pushBranch(dst)
} catch (error) {
  pushError = error.message
}
check(
  '落后时推送被拒绝',
  /rejected|non-fast-forward|fetch first/i.test(pushError),
  pushError.split('\n')[0],
)

const beforePull = await practice.checkScenario(dst)
check('拉取前：四项都未完成', doneIds(beforePull).length === 0, doneIds(beforePull).join(','))

/* 只 fetch 不 pull —— 这正是用户踩到的坑，必须只过第一关 */
await git.fetchRemote(dst)
state = await practice.checkScenario(dst)
check(
  '只点「检查远程」时，只有第一关通过',
  doneIds(state).join(',') === 'check',
  doneIds(state).join(','),
)
check(
  '检查远程不会把队友的文件写进工作区',
  !fs.existsSync(path.join(dst, '队友的更新.md')),
  '',
)

await git.pullRemote(dst)
state = await practice.checkScenario(dst)
check(
  '拉取后：前两关通过',
  doneIds(state).join(',') === 'check,pull',
  doneIds(state).join(','),
)
check('拉取后能读到队友的文件', fs.existsSync(path.join(dst, '队友的更新.md')), '')

write('README.md', '# 练习：推送与拉取\n\n我在本地又加了一行。\n')
await git.stage(dst, ['README.md'])
await git.commit(dst, '本地补充一行说明', '')
await git.pushBranch(dst)
state = await practice.checkScenario(dst)
check('推送后：四项全过', allDone(state), doneIds(state).join(','))

/* 9. 拉取撞上冲突：分叉 → 合并远程分支 → 解决 → 推送 */
await practice.buildScenario(dst, 'remote-conflict')
state = await practice.checkScenario(dst)
check('冲突场景：初始四项都未完成', doneIds(state).length === 0, doneIds(state).join(','))

await git.fetchRemote(dst)
await git.remoteInfo(dst)
write('src/main.c', 'int main(void) {\n    return 1;\n}\n')
await git.stage(dst, ['src/main.c'])
await git.commit(dst, '本地：返回值改成 1', '')
state = await practice.checkScenario(dst)
check(
  '冲突场景：分叉后前两关通过',
  doneIds(state).join(',') === 'check,edit',
  doneIds(state).join(','),
)

let pullError = ''
try {
  await git.pullRemote(dst)
} catch (error) {
  pullError = error.message
}
check(
  '分叉时拉取被拒绝（不能快进）',
  /fast-forward|diverged|Not possible/i.test(pullError),
  pullError.split('\n')[0],
)

const analysis = await git.mergeAnalysis(dst, 'origin/main')
check('合并远程分支会撞冲突', analysis.conflicts.includes('src/main.c'), JSON.stringify(analysis.conflicts))

await git.mergeBranch(dst, 'origin/main', { allowConflicts: true })
state = await practice.checkScenario(dst)
check('冲突未解决时第三关不过', !doneIds(state).includes('merge'), doneIds(state).join(','))

await git.resolveConflict(dst, 'src/main.c', 'ours')
await git.completeMerge(dst, '合并队友的改动')
state = await practice.checkScenario(dst)
check(
  '解决冲突并完成合并后前三关通过',
  doneIds(state).join(',') === 'check,edit,merge',
  doneIds(state).join(','),
)

await git.pushBranch(dst)
state = await practice.checkScenario(dst)
check('冲突场景：推送后四项全过', allDone(state), doneIds(state).join(','))

/* 10. 手动标记能兜底，也能撤销 */
await practice.buildScenario(dst, 'first-commit')
state = await practice.checkScenario(dst)
const editTask = state.tasks.find((t) => t.id === 'edit')
check('手动标记前：未完成', editTask.done === false, `auto=${editTask.auto}`)

practice.markTask(dst, 'edit', true)
state = await practice.checkScenario(dst)
const marked = state.tasks.find((t) => t.id === 'edit')
check('手动标记后：通过且标记为手动', marked.done === true && marked.manual === true && marked.auto === false, '')

practice.markTask(dst, 'edit', false)
state = await practice.checkScenario(dst)
check('取消手动标记后恢复未完成', state.tasks.find((t) => t.id === 'edit').done === false, '')

check(
  '任务带上了要改的文件路径',
  state.tasks.find((t) => t.id === 'edit').file === 'src/main.c',
  state.tasks.find((t) => t.id === 'edit').file,
)

/* 9. 已经推上去的怎么撤（revert） */
await practice.buildScenario(dst, 'revert-basic')
state = await practice.checkScenario(dst)
check('revert 场景：初始三关都未完成', doneIds(state).length === 0, doneIds(state).join(','))

const badHead = (await git.openRepo(dst)).log[0]
check('坏提交（写错的乘法）已经在远程也能撤', /乘法/.test(badHead.subject), badHead.subject)

const reverted = await git.revertCommit(dst, badHead.hash)
check('revert 不产生冲突', reverted.conflicted === false, '')
state = await practice.checkScenario(dst)
check('revert 场景：第一关通过', doneIds(state).includes('revert'), doneIds(state).join(','))
check('revert 后 calc.c 里的 printf 也没了', !fs.readFileSync(path.join(dst, 'src/calc.c'), 'utf8').includes('printf'), '')

const afterLog = (await git.openRepo(dst)).log
check(
  'revert 后历史里两条都在（不是删除）',
  afterLog.length >= 3 && afterLog[0].subject.startsWith('Revert'),
  afterLog[0].subject,
)

// 正确地重做一遍（纯改代码）
const calc = fs.readFileSync(path.join(dst, 'src/calc.c'), 'utf8')
write('src/calc.c', `${calc.trimEnd()}\n\nint mul(int a, int b) {\n    return a * b;\n}\n`)
await git.stage(dst, ['src/calc.c'])
await git.commit(dst, '正确实现乘法', '')
state = await practice.checkScenario(dst)
check('revert 场景：重写功能后两关通过', doneIds(state).join(',') === 'revert,redo', doneIds(state).join(','))

await git.pushBranch(dst)
state = await practice.checkScenario(dst)
check('revert 场景：推送后三关全过', allDone(state), doneIds(state).join(','))

/* 10. 两条不相干的历史 */
await practice.buildScenario(dst, 'unrelated-basic')
state = await practice.checkScenario(dst)
check('无关历史场景：初始三关都未完成', doneIds(state).length === 0, doneIds(state).join(','))

const relation = await git.remoteRelation(dst)
check(
  '能识别出「没有共同祖先」',
  relation.unrelated === true && relation.reason === 'unrelated',
  `${relation.reason} ahead=${relation.ahead} behind=${relation.behind}`,
)

// 直接推送会被拒绝
let rejectError = ''
try {
  await git.pushBranch(dst)
} catch (error) {
  rejectError = error.message
}
check('无关历史时推送被拒绝', /non-fast-forward|\[rejected\]/i.test(rejectError), rejectError.split('\n')[0])

// 选「合并两条历史」
const joined = await git.mergeUnrelated(dst)
check('合并无关历史会产生冲突', joined.conflicted === true, '')
state = await practice.checkScenario(dst)
check('第一关（接上历史）通过', doneIds(state).includes('join'), doneIds(state).join(','))

// 解冲突并完成合并
const stages = await git.conflictStages(dst, 'README.md')
await git.resolveConflict(dst, 'README.md', 'ours')
await git.completeMerge(dst, '合并团队仓库')
state = await practice.checkScenario(dst)
check('第二关（解冲突）通过', doneIds(state).includes('resolve'), doneIds(state).join(','))
check('两边文件都进来了', Boolean(stages.base !== null || stages.ours !== null), '')

// 再推一次应该成功
await git.pushBranch(dst)
state = await practice.checkScenario(dst)
check('三关全过', allDone(state), doneIds(state).join(','))

/* 11. 不是练习仓库要报错 */
const lonely = path.resolve('.tmp/test-practice-lonely')
fs.rmSync(lonely, { recursive: true, force: true })
fs.mkdirSync(lonely, { recursive: true })
let error = ''
try {
  await practice.checkScenario(lonely)
} catch (e) {
  error = e.message
}
check('非练习目录给出明确提示', error.includes('不是练习仓库'), error.split('\n')[0])

/* 12. 重建会清空进度 */
await practice.buildScenario(dst, 'four-zones')
state = await practice.checkScenario(dst)
check('重建后进度归零', state.tasks.every((t) => !t.done), '')

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/practice-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
