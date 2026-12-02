/**
 * 远程操作自检：用本地裸仓库模拟 GitHub/Gitee，不需要网络。
 * 覆盖：推送、设置上游、克隆、拉取、获取、地址解析。
 * 用法：node scripts/test-remote.mjs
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

const lines = []
let failures = 0

function check(name, ok, detail = '') {
  lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  -> ${detail}` : ''}`)
  if (!ok) failures += 1
}

const bare = path.resolve('.tmp/remote.git')
const source = path.resolve('.tmp/test-remote-src')
const cloneDir = path.resolve('.tmp/test-remote-clone')

fs.rmSync(bare, { recursive: true, force: true })
fs.rmSync(cloneDir, { recursive: true, force: true })
fs.mkdirSync(bare, { recursive: true })

const gitAt = (cwd, args) => spawnSync(GIT, args, { cwd, encoding: 'utf8' })

/* 1. 地址解析 */
check('解析 https 地址', git.hostFromUrl('https://github.com/a/b.git') === 'github.com')
check('解析 ssh 地址', git.hostFromUrl('git@github.com:a/b.git') === 'github.com')
check('解析 Gitee 地址', git.hostFromUrl('https://gitee.com/a/b.git') === 'gitee.com')
check('空地址返回空', git.hostFromUrl('') === '')

/* 2. 准备一个裸仓库当远程，并推送 */
buildFixture(source, { pending: false })
gitAt(bare, ['init', '--bare', '-b', 'main', '--quiet'])
gitAt(source, ['remote', 'add', 'origin', bare])

const infoBefore = await git.remoteInfo(source)
check('推送前没有上游分支', infoBefore.hasUpstream === false, JSON.stringify(infoBefore.upstream))

const pushed = await git.pushBranch(source)
check('推送成功', Boolean(pushed.output), pushed.output.split('\n')[0])
check('推送时自动建立了上游', pushed.setUpstream === true, '')

const infoAfter = await git.remoteInfo(source)
check('上游指向 origin/main', infoAfter.upstream === 'origin/main', infoAfter.upstream)
check('裸仓库里出现了 main', gitAt(bare, ['rev-parse', '--verify', 'refs/heads/main']).status === 0, '')

/* 3. 克隆 */
const cloned = await git.cloneRepo(bare, cloneDir)
check('克隆成功', Boolean(cloned.repo.toplevel), cloned.repo.toplevel)
check('克隆到的提交数一致', cloned.log.length === (await git.openRepo(source)).log.length, `${cloned.log.length} 个提交`)

/* 4. 源仓库继续提交并推送，克隆处拉取 */
fs.writeFileSync(path.join(source, 'src/remote-new.txt'), 'from source\n', 'utf8')
gitAt(source, ['add', '-A'])
gitAt(source, ['commit', '-m', '远程新增的提交', '--quiet'])
await git.pushBranch(source)

const cloneBefore = (await git.openRepo(cloneDir)).log.length
const headBefore = await git.revParse(cloneDir, 'HEAD')

/* 4.1 只 fetch 不合并：这正是「检查远程」按钮做的事 */
await git.fetchRemote(cloneDir)
const afterFetch = await git.openRepo(cloneDir)
const headAfter = await git.revParse(cloneDir, 'HEAD')
check(
  'fetch 后状态显示落后 1 个提交',
  afterFetch.status.behind === 1 && afterFetch.status.ahead === 0,
  `ahead=${afterFetch.status.ahead} behind=${afterFetch.status.behind}`,
)
check('fetch 不改动本地 HEAD', headBefore === headAfter, `${headBefore?.slice(0, 7)} -> ${headAfter?.slice(0, 7)}`)
check(
  'fetch 后图上能看到远程的提交（--all 会带上 origin/main）',
  afterFetch.log.length === cloneBefore + 1,
  `${cloneBefore} -> ${afterFetch.log.length}`,
)
check(
  'fetch 不会把新文件写进工作区',
  !fs.existsSync(path.join(cloneDir, 'src/remote-new.txt')),
  '',
)

const pulled = await git.pullRemote(cloneDir)
const cloneAfter = (await git.openRepo(cloneDir)).log.length
check('拉取成功', Boolean(pulled.output), pulled.output.split('\n')[0])
check('拉取后多了一个提交', cloneAfter === cloneBefore + 1, `${cloneBefore} -> ${cloneAfter}`)
check('拉到的文件真的存在', fs.existsSync(path.join(cloneDir, 'src/remote-new.txt')), '')

/* 5. 获取（fetch） */
const fetched = await git.fetchRemote(cloneDir)
check('fetch 不报错', Boolean(fetched.url), fetched.url)

/* 6. 没有远程时给出可读错误 */
const lonely = path.resolve('.tmp/test-remote-lonely')
buildFixture(lonely, { pending: false })
let noRemote = ''
try {
  await git.pushBranch(lonely)
} catch (error) {
  noRemote = error.code || ''
}
check('没有远程时提示明确', noRemote === 'NO_REMOTE', noRemote)

/* 7. 没有上游时拉取给出可读错误 */
fs.rmSync(path.join(lonely, '.git', 'config'), { force: true })
gitAt(lonely, ['remote', 'add', 'origin', bare])
let noUpstream = ''
try {
  await git.pullRemote(lonely)
} catch (error) {
  noUpstream = error.code || ''
}
check('没有上游时提示明确', noUpstream === 'NO_UPSTREAM', noUpstream)

/* 8. 克隆到非空目录要被拦下 */
let notEmpty = ''
try {
  await git.cloneRepo(bare, cloneDir)
} catch (error) {
  notEmpty = error.message
}
check('拒绝克隆到非空目录', notEmpty.includes('不是空的'), notEmpty)

/* 9. 事后再关联远程（新建仓库时忘了配 origin 的补救） */
const late = path.resolve('.tmp/test-remote-late')
buildFixture(late, { pending: false })
const lateBare = path.resolve('.tmp/test-remote-late.git')
fs.rmSync(lateBare, { recursive: true, force: true })
fs.mkdirSync(lateBare, { recursive: true })
gitAt(lateBare, ['init', '--bare', '-b', 'main', '--quiet'])

const beforeAttach = await git.remoteInfo(late)
check('新仓库一开始没有远程', !beforeAttach.url, beforeAttach.url)

const attached = await git.setRemote(late, lateBare)
check('关联后 remote.origin.url 生效', attached.url === lateBare, attached.url)

await git.pushBranch(late)
const afterPush = await git.openRepo(late)
check('关联后可以直接推送并建立上游', afterPush.status.upstream === 'origin/main', afterPush.status.upstream)

const moved = await git.setRemote(late, 'https://gitee.com/someone/other.git')
check('再次设置是改地址而不是报错', moved.url.includes('gitee.com'), moved.url)

let badUrl = ''
try {
  await git.setRemote(late, '这不是地址')
} catch (error) {
  badUrl = error.message
}
check('非法地址被拦下', badUrl.includes('不像一个 Git 仓库地址'), badUrl.split('\n')[0])

/* 10. 推送时会回调进度行（界面的进度条靠它） */
const progressLines = []
fs.writeFileSync(path.join(source, 'src/progress-probe.txt'), 'probe\n', 'utf8')
gitAt(source, ['add', '-A'])
gitAt(source, ['commit', '-m', '进度测试提交', '--quiet'])
await git.pushBranch(source, { onLine: (line) => progressLines.push(line) })
check('推送会回调进度行', progressLines.length > 0, `${progressLines.length} 行`)
check(
  '进度行里带百分比',
  progressLines.some((line) => /\d+%/.test(line)),
  progressLines.find((line) => /\d+%/.test(line)) || '',
)
check(
  '进度行里带速度',
  progressLines.some((line) => /\/s/.test(line)),
  progressLines.find((line) => /\/s/.test(line)) || '',
)

lines.push('')
lines.push(failures === 0 ? 'ALL PASSED' : `${failures} FAILED`)
fs.writeFileSync('.tmp/remote-report.txt', lines.join('\n'), 'utf8')
process.exit(failures === 0 ? 0 : 1)
