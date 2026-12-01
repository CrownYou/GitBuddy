'use strict'

/**
 * GitBuddy 的 Git 数据层。
 *
 * 设计原则（见 README）：
 *  - 只调用真实的 git 程序，不自己实现 Git 语义，保证行为和命令行完全一致；
 *  - 只解析「给程序看的」稳定输出（--porcelain / 自定义 --pretty 格式），不解析人类可读文本；
 *  - 不做写操作，第一版是只读的（阶段 1）。
 */

const { execFile } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const SEP = '\x1f'
const EOL = '\x1e'

const FALLBACK_PATHS = [
  'C:\\Program Files\\Git\\cmd\\git.exe',
  'C:\\Program Files (x86)\\Git\\cmd\\git.exe',
  process.env.LOCALAPPDATA
    ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'cmd', 'git.exe')
    : null,
].filter(Boolean)

let cachedGit = null

const strictUtf8 = new TextDecoder('utf-8', { fatal: true })
let gbDecoder = null

/**
 * Git 对象里的提交信息按字节存。绝大多数仓库是 UTF-8，但中文 Windows 上
 * 有些老工具会把 GBK 字节直接写进去。先按 UTF-8 严格解码，失败再按 GB18030
 * 兜底，避免整段中文变成「�」。
 */
function decode(buffer) {
  try {
    return strictUtf8.decode(buffer)
  } catch {
    try {
      if (!gbDecoder) gbDecoder = new TextDecoder('gb18030')
      return gbDecoder.decode(buffer)
    } catch {
      return buffer.toString('latin1')
    }
  }
}

function probe(candidate) {
  return new Promise((resolve) => {
    try {
      execFile(candidate, ['--version'], { windowsHide: true, timeout: 8000 }, (err, stdout) => {
        resolve(!err && /git version/i.test(String(stdout)) ? String(stdout).trim() : null)
      })
    } catch {
      resolve(null)
    }
  })
}

async function resolveGit() {
  if (cachedGit) return cachedGit
  const candidates = [process.env.GITBUDDY_GIT, 'git', ...FALLBACK_PATHS].filter(Boolean)
  for (const candidate of candidates) {
    const version = await probe(candidate)
    if (version) {
      cachedGit = { command: candidate, version }
      return cachedGit
    }
  }
  const error = new Error('这台电脑上没找到 Git。请先安装 Git for Windows（git-scm.com），装完重启 GitBuddy。')
  error.code = 'NO_GIT'
  throw error
}

/** 把 git 的英文报错补一句中文解释——学生看不懂 "not fully merged" 这类措辞。 */
const ERROR_HINTS = [
  {
    test: /is not fully merged/i,
    hint: '这个分支上还有没合并进其它分支的提交。要么先合并，要么勾选「强制删除」。',
  },
  {
    test: /Your local changes to the following files would be overwritten/i,
    hint: '你有没提交的改动，会和要切换的分支冲突。先提交或撤销这些改动，再切换。',
  },
  {
    test: /already exists/i,
    hint: '这个名字已经被占用了，换一个分支名。',
  },
  {
    test: /is not a valid branch name|is not a valid object name/i,
    hint: '分支名不合法：不能有空格、不能以 - 开头、不能出现 ..',
  },
  {
    test: /did not match any file\(s\) known to git/i,
    hint: 'Git 里没有这个路径或引用。',
  },
  {
    test: /MERGE_HEAD exists|You have not concluded your merge/i,
    hint: '还有没结束的合并，先把合并做完或中止。',
  },
  {
    test: /Please tell me who you are|unable to auto-detect email address/i,
    hint: '还没有配置提交身份。在右侧「改动」面板里填上名字和邮箱。',
  },
]

function withHint(message) {
  const text = (message || '').trim()
  const hit = ERROR_HINTS.find((entry) => entry.test.test(text))
  return hit ? `${text}\n\n💡 ${hit.hint}` : text
}

/**
 * 跑一条 git 命令，不管成功失败都把结果返回（需要读 stdout 里的失败信息时用）。
 */
async function runResult(args, cwd) {
  const git = await resolveGit()
  const prefixed = ['-c', 'core.quotepath=false', '-c', 'log.showSignature=false', ...args]
  return new Promise((resolve, reject) => {
    execFile(
      git.command,
      prefixed,
      { cwd, windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' },
      (error, stdout, stderr) => {
        if (error && typeof error.code === 'string') {
          // spawn 层面就失败了（比如 git 不存在）
          reject(error)
          return
        }
        resolve({
          code: error ? Number(error.code) : 0,
          stdout: stdout ? decode(stdout) : '',
          stderr: stderr ? decode(stderr) : '',
        })
      },
    )
  })
}

async function run(args, cwd) {
  const result = await runResult(args, cwd)
  if (result.code !== 0) {
    const e = new Error(withHint(result.stderr || result.stdout || 'git 执行失败'))
    e.stderr = result.stderr
    e.exitCode = result.code
    throw e
  }
  return { stdout: result.stdout, stderr: result.stderr }
}

async function tryRun(args, cwd, fallback) {
  try {
    return (await run(args, cwd)).stdout
  } catch {
    return fallback
  }
}

/* ------------------------------------------------------------------ 仓库 */

async function isRepo(dir) {
  try {
    const { stdout } = await run(['rev-parse', '--is-inside-work-tree'], dir)
    return stdout.trim() === 'true'
  } catch {
    return false
  }
}

async function repoInfo(dir) {
  const toplevel = (await run(['rev-parse', '--show-toplevel'], dir)).stdout.trim()
  const branch = (await tryRun(['rev-parse', '--abbrev-ref', 'HEAD'], dir, '')).trim()
  const head = (await tryRun(['rev-parse', '--verify', 'HEAD'], dir, '')).trim()
  const remoteUrl = (await tryRun(['config', '--get', 'remote.origin.url'], dir, '')).trim()
  return {
    toplevel,
    branch: branch === 'HEAD' ? '' : branch,
    head,
    remoteUrl,
    detached: branch === 'HEAD',
  }
}

/* -------------------------------------------------------------------- 历史 */

const LOG_FORMAT = ['%H', '%h', '%P', '%an', '%ae', '%at', '%s', '%D'].join(SEP) + EOL

async function log(dir, limit = 800) {
  if (limit) {
    // 调用方按需限制，第一版一次读全（教学仓库都很小）
  }
  const stdout = await tryRun(
    ['log', '--all', '--date-order', '--no-color', `--max-count=${limit}`, `--pretty=format:${LOG_FORMAT}`],
    dir,
    '',
  )
  const commits = []
  for (const chunk of stdout.split(EOL)) {
    const line = chunk.replace(/^\n+/, '')
    if (!line.trim()) continue
    const [hash, short, parents, author, email, at, subject, decoration] = line.split(SEP)
    if (!hash) continue
    commits.push({
      hash,
      short,
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      author: author || '',
      email: email || '',
      time: Number(at) || 0,
      subject: subject || '',
      refs: parseDecoration(decoration || ''),
    })
  }
  return commits
}

function parseDecoration(decoration) {
  if (!decoration) return []
  return decoration
    .split(', ')
    .map((ref) => ref.trim())
    .filter(Boolean)
    .map((ref) => {
      if (ref.startsWith('HEAD -> ')) return { name: ref.slice(8), kind: 'head' }
      if (ref.startsWith('tag: ')) return { name: ref.slice(5), kind: 'tag' }
      if (ref.startsWith('origin/') || ref.includes('/')) return { name: ref, kind: 'remote' }
      return { name: ref, kind: 'local' }
    })
}

/* -------------------------------------------------------------------- 状态 */

async function status(dir) {
  const stdout = await tryRun(
    ['status', '--porcelain=v1', '-z', '--branch', '--untracked-files=all'],
    dir,
    '',
  )
  const result = {
    branch: '',
    upstream: null,
    ahead: 0,
    behind: 0,
    detached: false,
    unborn: false,
    files: [],
  }
  const parts = stdout.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (!part) continue
    if (part.startsWith('## ')) {
      const header = part.slice(3)
      result.unborn = header.startsWith('No commits yet')
      if (header.startsWith('HEAD (no branch)')) {
        result.detached = true
        continue
      }
      const [branchPart, rest] = header.split('...')
      result.branch = branchPart.replace(/^No commits yet on /, '').trim()
      if (rest) {
        result.upstream = rest.split(' [')[0].trim()
        const ahead = /ahead (\d+)/.exec(rest)
        const behind = /behind (\d+)/.exec(rest)
        result.ahead = ahead ? Number(ahead[1]) : 0
        result.behind = behind ? Number(behind[1]) : 0
      }
      continue
    }
    const x = part[0]
    const y = part[1]
    const filePath = part.slice(3)
    let origPath
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      origPath = parts[++i]
    }
    result.files.push({ x, y, path: filePath, origPath })
  }
  return result
}

/* ------------------------------------------------------------------ 引用 */

async function branches(dir) {
  const format = [
    '%(refname)',
    '%(refname:short)',
    '%(objectname)',
    '%(HEAD)',
    '%(upstream:short)',
    '%(contents:subject)',
  ].join(SEP)
  const stdout = await tryRun(
    ['for-each-ref', `--format=${format}`, 'refs/heads', 'refs/remotes', 'refs/tags'],
    dir,
    '',
  )
  const out = []
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    const parts = line.split(SEP)
    const [full, name, hash, head, upstream] = parts
    if (!full) continue
    let kind = 'local'
    if (full.startsWith('refs/remotes/')) kind = 'remote'
    else if (full.startsWith('refs/tags/')) kind = 'tag'
    out.push({
      name: name || full,
      full,
      hash: hash || '',
      isHead: head === '*',
      upstream: upstream || '',
      subject: parts.slice(5).join(SEP).trim(),
      kind,
    })
  }
  return out
}

/* ------------------------------------------------------------------ 提交 */

async function commitDetail(dir, sha) {
  const meta = await run(
    ['show', '-s', '--no-color', `--format=format:%H${SEP}%h${SEP}%an${SEP}%ae${SEP}%at${SEP}%P${SEP}%B`, sha],
    dir,
  )
  const raw = meta.stdout
  const parts = raw.split(SEP)
  const hash = parts[0] || sha
  const short = parts[1] || sha.slice(0, 7)
  const author = parts[2] || ''
  const email = parts[3] || ''
  const time = Number(parts[4]) || 0
  const parents = (parts[5] || '').split(' ').filter(Boolean)
  const body = parts.slice(6).join(SEP).trim()

  const base = parents[0] || EMPTY_TREE
  const diff = await tryRun(
    ['diff', '--no-color', '--find-renames', '--name-status', '-z', base, hash],
    dir,
    '',
  )

  return { hash, short, author, email, time, parents, body, files: parseNameStatus(diff) }
}

function parseNameStatus(raw) {
  const tokens = raw.split('\0')
  const files = []
  for (let i = 0; i < tokens.length; i++) {
    const status = (tokens[i] || '').trim()
    if (!status) continue
    if (status[0] === 'R' || status[0] === 'C') {
      const origPath = tokens[++i]
      const filePath = tokens[++i]
      files.push({ status: status[0], path: filePath, origPath })
    } else {
      const filePath = tokens[++i]
      files.push({ status: status[0], path: filePath })
    }
  }
  return files
}

async function commitPatch(dir, sha, file) {
  const parentsOut = await tryRun(['rev-list', '--parents', '-n', '1', sha], dir, '')
  const parents = parentsOut.trim().split(' ').slice(1).filter(Boolean)
  const base = parents[0] || EMPTY_TREE
  const args = ['diff', '--no-color', '--find-renames', '--unified=3', base, sha]
  if (file) args.push('--', file)
  const { stdout } = await run(args, dir)
  return stdout
}

/* ------------------------------------------------------------ 冲突解决 */

/** 正在合并时返回 MERGE_HEAD 的提交号，否则 null */
async function mergeHead(dir) {
  const result = await runResult(['rev-parse', '--verify', '--quiet', 'MERGE_HEAD'], dir)
  return result.code === 0 ? result.stdout.trim() : null
}

async function conflictedFiles(dir) {
  const result = await runResult(['diff', '--name-only', '--diff-filter=U', '-z'], dir)
  return result.stdout.split('\0').filter(Boolean)
}

async function repoState(dir) {
  const head = await mergeHead(dir)
  const conflicted = head ? await conflictedFiles(dir) : []
  let defaultMessage = ''
  if (head) {
    const mergeMsgPath = (await tryRun(['rev-parse', '--git-path', 'MERGE_MSG'], dir, '')).trim()
    if (mergeMsgPath) {
      try {
        defaultMessage = fs.readFileSync(path.resolve(dir, mergeMsgPath), 'utf8').split('\n')[0].trim()
      } catch {
        defaultMessage = ''
      }
    }
  }
  return { merging: Boolean(head), mergeHead: head, conflicted, defaultMessage }
}

/**
 * 取冲突文件的三份内容：共同祖先(:1)、我的(:2)、他的(:3)。
 * 工作区里的文件此时带着 <<<<<<< 标记，也一起返回。
 */
async function conflictStages(dir, file) {
  const read = async (stage) => {
    const result = await runResult(['show', `:${stage}:${file}`], dir)
    return result.code === 0 ? result.stdout : null
  }
  const [base, ours, theirs] = await Promise.all([read(1), read(2), read(3)])
  let working = ''
  try {
    working = fs.readFileSync(path.join(dir, file), 'utf8')
  } catch {
    working = ''
  }
  return { file, base, ours, theirs, working }
}

/**
 * 解决一个冲突文件。
 *  - ours   : 这个文件完全用我这边的版本
 *  - theirs : 完全用他那边的版本
 *  - both   : 两个版本都保留（先我的，后他的）
 *  - working: 用户自己在外部编辑过了，直接把当前工作区内容标记为已解决
 */
async function resolveConflict(dir, file, strategy) {
  if (strategy === 'working') {
    await run(['add', '--', file], dir)
    return { file, strategy }
  }

  if (strategy === 'ours' || strategy === 'theirs') {
    const result = await runResult(['checkout', `--${strategy}`, '--', file], dir)
    if (result.code !== 0) {
      // 一边删了文件时 checkout --ours/--theirs 会失败，退回 rm
      await run(['rm', '--', file], dir)
      return { file, strategy, removed: true }
    }
    await run(['add', '--', file], dir)
    return { file, strategy }
  }

  if (strategy === 'both') {
    const stages = await conflictStages(dir, file)
    const parts = [stages.ours, stages.theirs].filter((value) => value !== null)
    if (parts.length === 0) throw new Error('这个文件两边都已经删除了，没有内容可以保留。')
    const content = parts.map((text) => text.replace(/\n*$/, '\n')).join('')
    fs.writeFileSync(path.join(dir, file), content, 'utf8')
    await run(['add', '--', file], dir)
    return { file, strategy }
  }

  throw new Error(`不认识的解决方式：${strategy}`)
}

async function completeMerge(dir, message) {
  const title = (message || '').trim()
  if (title) {
    const file = path.join(os.tmpdir(), `gitbuddy-merge-${process.pid}-${Date.now()}.txt`)
    fs.writeFileSync(file, `${title}\n`, 'utf8')
    try {
      const { stdout } = await run(['commit', '-F', file], dir)
      return { output: stdout.trim() }
    } finally {
      fs.rmSync(file, { force: true })
    }
  }
  const { stdout } = await run(['commit', '--no-edit'], dir)
  return { output: stdout.trim() }
}

async function abortMerge(dir) {
  await run(['merge', '--abort'], dir)
  return { aborted: true }
}

/* ---------------------------------------------------------------- 合并 */

/**
 * 合并前预检：不碰工作区，只算一算会发生什么。
 *
 * 用 `git merge-tree --write-tree`（git 2.38+）在对象库里做一次「假合并」，
 * 冲突文件会列在输出里。这样就不会出现「合并到一半卡在冲突状态」的烂摊子。
 */
async function mergeAnalysis(dir, branch) {
  const head = (await run(['rev-parse', 'HEAD'], dir)).stdout.trim()
  const target = (await run(['rev-parse', '--verify', `${branch}^{commit}`], dir)).stdout.trim()

  // 两种情况都算「已经是最新」：同一个提交，或者目标分支已经被合进 HEAD
  const contained = await runResult(['merge-base', '--is-ancestor', branch, 'HEAD'], dir)
  if (head === target || contained.code === 0) {
    return { branch, upToDate: true, fastForward: false, conflicts: [], supported: true }
  }

  const ancestor = await runResult(['merge-base', '--is-ancestor', 'HEAD', branch], dir)
  const fastForward = ancestor.code === 0

  const probe = await runResult(['merge-tree', '--write-tree', '--name-only', 'HEAD', branch], dir)
  if (probe.code !== 0 && /unknown option|usage:/i.test(probe.stderr)) {
    return { branch, upToDate: false, fastForward, conflicts: [], supported: false }
  }

  const conflicts = probe.code === 0 ? [] : parseMergeTreeConflicts(probe.stdout)
  return { branch, upToDate: false, fastForward, conflicts, supported: true }
}

/** merge-tree --name-only 的输出：第一行是树对象，空行之前每行一个冲突文件 */
function parseMergeTreeConflicts(stdout) {
  const lines = stdout.split('\n')
  const files = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) break
    files.push(line)
  }
  return [...new Set(files)]
}

async function mergeBranch(dir, branch, options = {}) {
  const analysis = await mergeAnalysis(dir, branch)

  if (analysis.upToDate) {
    return { ...analysis, merged: false, message: '当前分支已经包含了这个分支的全部提交，不需要合并。' }
  }

  if (analysis.conflicts.length > 0 && !options.allowConflicts) {
    const error = new Error(
      `合并会在这 ${analysis.conflicts.length} 个文件里冲突：\n${analysis.conflicts.join('\n')}`,
    )
    error.code = 'MERGE_CONFLICT'
    error.conflicts = analysis.conflicts
    throw error
  }

  const args = ['merge', '--no-edit']
  if (options.noFf) args.push('--no-ff')
  args.push(branch)

  const result = await runResult(args, dir)
  if (result.code !== 0) {
    // 带着冲突进入合并状态：不是失败，是「需要人来裁决」
    const state = await repoState(dir)
    if (state.merging) {
      return { ...analysis, merged: false, conflicted: true, conflicts: state.conflicted }
    }
    const error = new Error(withHint(result.stderr || result.stdout || 'git merge 失败'))
    error.exitCode = result.code
    throw error
  }

  return {
    ...analysis,
    merged: true,
    conflicted: false,
    fastForward: analysis.fastForward && !options.noFf,
    output: result.stdout.trim(),
  }
}

/* -------------------------------------------------------------- 分支操作 */

function cleanBranchName(name) {
  const clean = (name || '').trim()
  if (!clean) throw new Error('分支名不能为空。')
  if (/\s/.test(clean)) throw new Error('分支名里不能有空格。试试 user/login 或者 fix-login。')
  return clean
}

async function switchTo(dir, name) {
  await run(['checkout', name], dir)
  return { name }
}

async function createBranch(dir, name, options = {}) {
  const clean = cleanBranchName(name)
  const args = ['branch', clean]
  if (options.from) args.push(options.from)
  await run(args, dir)
  if (options.switch !== false) await switchTo(dir, clean)
  return { name: clean, switched: options.switch !== false }
}

async function deleteBranch(dir, name, force = false) {
  const clean = cleanBranchName(name)
  await run(['branch', force ? '-D' : '-d', clean], dir)
  return { name: clean, forced: Boolean(force) }
}

/**
 * 检出远程分支：本地没有同名分支就按远程建一个并建立跟踪，
 * 已经存在就直接切过去（避免重复建分支报错）。
 */
async function checkoutRemote(dir, remoteRef) {
  const ref = (remoteRef || '').trim()
  if (!ref) throw new Error('远程分支名为空。')
  const local = ref.replace(/^[^/]+\//, '')
  if (!local || local === ref) throw new Error('这看起来不是远程分支名。')

  const existing = (await tryRun(['rev-parse', '--verify', '--quiet', `refs/heads/${local}`], dir, '')).trim()
  if (existing) {
    await switchTo(dir, local)
    return { name: local, created: false }
  }
  await run(['checkout', '-b', local, '--track', ref], dir)
  return { name: local, created: true }
}

/* ---------------------------------------------------------------- 打开仓库 */

async function openRepo(dir) {
  if (!(await isRepo(dir))) {
    throw new Error('这个文件夹不是 Git 仓库（里面没有 .git 目录）。请选择仓库根目录，或者先用「新建练习仓库」创建一个。')
  }
  const [info, logEntries, statusInfo, refs, who, state] = await Promise.all([
    repoInfo(dir),
    log(dir),
    status(dir),
    branches(dir),
    identity(dir),
    repoState(dir),
  ])
  return { repo: info, log: logEntries, status: statusInfo, branches: refs, identity: who, state }
}

/* -------------------------------------------------------------- 写操作 */

async function stage(dir, files) {
  const list = (files || []).filter(Boolean)
  if (list.length === 0) return { staged: 0 }
  await run(['add', '--', ...list], dir)
  return { staged: list.length }
}

async function unstage(dir, files) {
  const list = (files || []).filter(Boolean)
  if (list.length === 0) return { unstaged: 0 }
  try {
    await run(['restore', '--staged', '--', ...list], dir)
  } catch {
    // 还没有任何提交（unborn 分支）时没有 HEAD 可以 restore，退回 rm --cached
    await run(['rm', '--cached', '-r', '--', ...list], dir)
  }
  return { unstaged: list.length }
}

async function commit(dir, summary, description) {
  const title = (summary || '').trim()
  if (!title) {
    const error = new Error('提交信息不能为空。写一句「这次改了什么」，将来回头看才知道。')
    error.code = 'EMPTY_MESSAGE'
    throw error
  }
  const body = (description || '').trim()
  const message = body ? `${title}\n\n${body}\n` : `${title}\n`

  const file = path.join(os.tmpdir(), `gitbuddy-commit-${process.pid}-${Date.now()}.txt`)
  fs.writeFileSync(file, message, 'utf8')
  try {
    const { stdout } = await run(['commit', '-F', file], dir)
    return { output: stdout.trim() }
  } finally {
    fs.rmSync(file, { force: true })
  }
}

async function identity(dir) {
  const name = (await tryRun(['config', 'user.name'], dir, '')).trim()
  const email = (await tryRun(['config', 'user.email'], dir, '')).trim()
  return { name, email, ready: Boolean(name && email) }
}

async function setIdentity(dir, name, email) {
  const cleanName = (name || '').trim()
  const cleanEmail = (email || '').trim()
  if (!cleanName || !cleanEmail) throw new Error('名字和邮箱都要填。')
  await run(['config', '--global', 'user.name', cleanName], dir)
  await run(['config', '--global', 'user.email', cleanEmail], dir)
  return identity(dir)
}

/**
 * 工作区里的差异。三种情况：
 *  - worktree：还没暂存的改动        git diff
 *  - staged：已经暂存的改动          git diff --cached
 *  - untracked：新文件（Git 不跟踪，没有 diff 可算，自己拼一个 patch）
 */
async function worktreeDiff(dir, file, mode) {
  if (mode === 'untracked') {
    const full = path.join(dir, file)
    let content
    try {
      content = fs.readFileSync(full, 'utf8')
    } catch {
      return '（读不了这个文件，可能是二进制文件或者权限问题）'
    }
    if (content.includes('\u0000')) return '（二进制文件，暂不支持预览）'
    const lines = content.split('\n')
    if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
    const body = lines.map((line) => `+${line}`).join('\n')
    return [
      `new file mode 100644`,
      `--- /dev/null`,
      `+++ b/${file}`,
      `@@ -0,0 +1,${lines.length} @@`,
      body,
      '',
    ].join('\n')
  }

  const args = ['diff', '--no-color', '--unified=3']
  if (mode === 'staged') args.push('--cached')
  args.push('--', file)
  const { stdout } = await run(args, dir)
  return stdout
}

module.exports = {
  resolveGit,
  isRepo,
  repoInfo,
  log,
  status,
  branches,
  commitDetail,
  commitPatch,
  openRepo,
  stage,
  unstage,
  commit,
  identity,
  setIdentity,
  worktreeDiff,
  createBranch,
  deleteBranch,
  switchTo,
  checkoutRemote,
  mergeAnalysis,
  mergeBranch,
  repoState,
  conflictStages,
  resolveConflict,
  completeMerge,
  abortMerge,
}
