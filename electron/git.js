'use strict'

/**
 * GitBuddy 的 Git 数据层。
 *
 * 设计原则（见 README）：
 *  - 只调用真实的 git 程序，不自己实现 Git 语义，保证行为和命令行完全一致；
 *  - 只解析「给程序看的」稳定输出（--porcelain / 自定义 --pretty 格式），不解析人类可读文本；
 *  - 不做写操作，第一版是只读的（阶段 1）。
 */

const { execFile, spawn } = require('node:child_process')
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
    test: /Could not resolve host|getaddrinfo|Temporary failure in name resolution/i,
    hint: '域名解析失败：这台电脑找不到 github.com / gitee.com。\n先确认能上网；如果开了代理或 VPN，检查它的状态和端口设置。',
  },
  {
    test: /RPC failed|Connection was reset|remote end hung up|unexpected disconnect|Recv failure|Failed to connect|Operation timed out/i,
    hint: '和远程的连接中途断了——不是你的代码有问题。\n常见原因：VPN / 代理不稳、校园网或公司防火墙拦截、仓库太大一次传不完、GitHub 临时抽风。\n可以试试：① 关掉或换一个代理再推；② 等一会儿再点一次「推送」；③ 在命令行执行 git config --global http.postBuffer 524288000 把上传缓冲调大。',
  },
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
  {
    test: /Authentication failed|could not read Username|could not read Password|terminal prompts disabled/i,
    hint: '需要登录：点右上角「账号」，填一次该网站的 Token（不是登录密码）。',
  },
  {
    test: /returned error: 403|403 Forbidden/i,
    hint: '这个账号没有权限推送到该仓库，或者 Token 没有勾选 repo 权限。',
  },
  {
    test: /Could not resolve host|Connection timed out|Failed to connect|Connection refused|Network is unreachable/i,
    hint: '连不上服务器。检查网络；校园网访问 GitHub 经常超时，可以换 Gitee 或者稍后再试。',
  },
  {
    test: /SSL certificate problem|certificate verify failed/i,
    hint: 'HTTPS 证书校验失败。学校/公司的网络可能有中间人代理，这类环境需要单独配置证书。',
  },
  {
    test: /no upstream branch/i,
    hint: '当前分支还没有上游分支。先推送一次（-u origin 分支名），之后再拉取。',
  },
  {
    test: /\[rejected\]|failed to push some refs/i,
    hint: '推送被拒绝了：远程仓库里有你本地还没有的提交（多半是队友先推了）。先点「拉取」把它们取下来，再推送。',
  },
  {
    test: /Not possible to fast-forward|diverged/i,
    hint: '本地和远程都往前走了，不能快进合并。需要先合并或变基，GitBuddy 暂时只做快进拉取。',
  },
  {
    test: /Could not parse object|could not parse object|unknown revision or path/i,
    hint: '这条记录指向的提交已经不在仓库里了（可能换过仓库，或者重置过练习场景）。这条撤销已作废。',
  },
]

/**
 * 给报错补一句中文，并且**把中文放在最前面**——学生看到一屏英文就放弃读了。
 * 原始输出保留在后面，方便进阶排查。
 */
function withHint(message) {
  const text = (message || '').trim()
  const hit = ERROR_HINTS.find((entry) => entry.test.test(text))
  if (!hit) return text

  const raw = text.split('\n').slice(0, 6).join('\n')
  const clipped = text.split('\n').length > 6 ? `${raw}\n……` : raw
  return `${hit.hint}\n\n—— 原始输出 ——\n${clipped}`
}

let commandHistory = []
let commandListener = null

/** 这些是内部用来读数据的命令，不该出现在「命令历史」里 */
const READ_ONLY_COMMANDS = new Set([
  'rev-parse',
  'status',
  'log',
  'diff',
  'show',
  'for-each-ref',
  'merge-base',
  'merge-tree',
  'rev-list',
  'cat-file',
  'config',
  'ls-files',
  'symbolic-ref',
  'diff-tree',
  'describe',
  'var',
  'check-ignore',
])

function recordCommand(args) {
  const first = String(args[0] || '').toLowerCase()
  // --git-dir 这类内部指向查询不算写操作
  if (first.startsWith('-')) return null
  if (READ_ONLY_COMMANDS.has(first)) return null

  const rendered = args
    .map((arg) => {
      const text = String(arg)
      if (text.startsWith('"') && text.endsWith('"')) return text
      return text.includes(' ') ? `"${text}"` : text
    })
    .join(' ')

  const entry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    time: Date.now(),
    cmd: `git ${rendered}`,
    note: explainCommand(args),
  }
  commandHistory.push(entry)
  if (commandHistory.length > 120) commandHistory.shift()
  if (commandListener) {
    try {
      commandListener(entry)
    } catch {
      // 渲染进程没了也不影响 git 操作
    }
  }
  return entry
}

/** 把参数里的文件名拼成人话 */
function describeFiles(args) {
  const files = args.filter((arg) => !String(arg).startsWith('-'))
  if (files.length === 0) return '所有改动'
  if (files.length === 1) return files[0]
  return `${files[0]} 等 ${files.length} 个文件`
}

/** 取最后一个不是选项的参数，通常是分支名/提交号 */
function lastOperand(args) {
  for (let i = args.length - 1; i >= 0; i--) {
    if (!String(args[i]).startsWith('-')) return String(args[i])
  }
  return ''
}

/**
 * 给一条命令配一句中文解释——学生不用再去查 `-u`、`--soft` 是什么意思。
 * 参数格式由我们自己的调用点决定，所以这里可以写得比较确定。
 */
function explainCommand(args) {
  const sub = String(args[0] || '')
  const rest = args.slice(1)

  switch (sub) {
    case 'add':
      return `把 ${describeFiles(rest)} 放进暂存区，下一次提交会包含它`

    case 'commit': {
      if (rest.includes('--no-edit')) return '完成这次合并提交，提交说明用 Git 默认生成的'
      const index = rest.indexOf('-m')
      const message = index >= 0 ? String(rest[index + 1] || '').replace(/^"|"$/g, '') : ''
      return message
        ? `把暂存区里的内容存档，说明是「${message}」`
        : '把暂存区里的内容存档'
    }

    case 'checkout': {
      if (rest[0] === '-b') return `新建分支 ${rest[1]} 并切换过去（-b = 建完立刻切）`
      if (rest[0] === '--ours') return `冲突时，整个文件采用「我的」版本（--ours）`
      if (rest[0] === '--theirs') return `冲突时，整个文件采用「他的」版本（--theirs）`
      const target = rest.find((arg) => !String(arg).startsWith('-'))
      return `切换到 ${target || '目标分支'}，工作区的文件会变成那个分支的样子`
    }

    case 'switch': {
      const target = rest.find((arg) => !String(arg).startsWith('-'))
      return `切换到分支 ${target || ''}`
    }

    case 'branch': {
      if (rest.includes('-d') || rest.includes('-D')) {
        const force = rest.includes('-D')
        return `删除本地分支 ${lastOperand(rest)}${force ? '（-D：即使有没合并的提交也强删）' : '（有没合并的提交时 Git 会拒绝）'}`
      }
      return `新建分支 ${lastOperand(rest)}（只是加一个指针，不复制任何文件）`
    }

    case 'merge': {
      const target = lastOperand(rest)
      const noFf = rest.includes('--no-ff')
      return `把 ${target} 合并进当前分支${noFf ? '（--no-ff：即使能快进也造一个合并提交）' : ''}`
    }

    case 'reset': {
      const mode = rest.find((arg) => arg.startsWith('--')) || '--mixed'
      const target = lastOperand(rest)
      if (mode === '--soft') return `把 HEAD 往回挪到 ${target}，提交消失了但改动退回暂存区（内容不丢）`
      if (mode === '--hard') return `把历史和工作区一起退回到 ${target}，没提交的改动会丢失（--hard）`
      return `把 HEAD 挪到 ${target}，改动留在工作区`
    }

    case 'restore':
      return `把 ${describeFiles(rest)} 从暂存区撤出来（--staged 只动暂存区，改动还在工作区）`

    case 'rm':
      return `把 ${describeFiles(rest)} 从 Git 的记录里移除（--cached 表示磁盘上的文件还在）`

    case 'push': {
      if (rest.includes('-u')) {
        const branch = lastOperand(rest)
        return `推送当前分支到远程，并把本地 ${branch} 的上游设成 origin/${branch}（-u 只需第一次用）`
      }
      return '把本地的新提交推送到远程仓库'
    }

    case 'pull':
      return rest.includes('--ff-only')
        ? '从远程拉取更新，只允许快进（--ff-only：两边都改过就拒绝，不自动造合并提交）'
        : '从远程拉取并合并更新'

    case 'fetch':
      return `把远程的最新情况取下来，但不动你的工作区${rest.includes('--prune') ? '；--prune 顺便清掉远程已删除的分支' : ''}`

    case 'clone':
      return '把远程仓库整个下载到本地，并自动配好 origin'

    case 'init':
      return '初始化一个新的 Git 仓库'

    default:
      return ''
  }
}

function onCommand(listener) {
  commandListener = listener
}

function commands() {
  return commandHistory.slice()
}

function clearCommands() {
  commandHistory = []
}

/**
 * 跑一条 git 命令，不管成功失败都把结果返回（需要读 stdout 里的失败信息时用）。
 */
async function runResult(args, cwd, options = {}) {
  const git = await resolveGit()
  if (!options.quiet) recordCommand(args)
  const configs = (options.configs || []).flatMap(([key, value]) => ['-c', `${key}=${value}`])
  const prefixed = ['-c', 'core.quotepath=false', '-c', 'log.showSignature=false', ...configs, ...args]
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

async function run(args, cwd, options = {}) {
  const result = await runResult(args, cwd, options)
  if (result.code !== 0) {
    const e = new Error(withHint(result.stderr || result.stdout || 'git 执行失败'))
    e.stderr = result.stderr
    e.exitCode = result.code
    throw e
  }
  return { stdout: result.stdout, stderr: result.stderr }
}

/**
 * 带进度的 git（push / pull / fetch / clone）。
 *
 * git 把进度写到 stderr，而且用 \r 原地刷新（"Writing objects: 45%..." 会反复覆盖同一行），
 * 所以既要按 \n 也要按 \r 切分，才能把每一次刷新都读出来。
 */
async function runWithProgress(args, cwd, options = {}) {
  const gitInfo = await resolveGit()
  if (!options.quiet) recordCommand(args)
  const configs = (options.configs || []).flatMap(([key, value]) => ['-c', `${key}=${value}`])
  const prefixed = ['-c', 'core.quotepath=false', '-c', 'log.showSignature=false', ...configs, ...args]
  const onLine = typeof options.onLine === 'function' ? options.onLine : null

  return new Promise((resolve, reject) => {
    const child = spawn(gitInfo.command, prefixed, { cwd, windowsHide: true })
    let stdout = ''
    let stderr = ''
    let tail = ''

    const push = (line) => {
      if (!onLine) return
      const clean = line.trim()
      if (!clean) return
      try {
        onLine(clean)
      } catch {
        // 进度回调出错不能影响 git 本身
      }
    }

    const feed = (chunk) => {
      const parts = (tail + chunk).split(/[\r\n]/)
      tail = parts.pop() || ''
      for (const line of parts) push(line)
    }

    child.stdout.on('data', (data) => {
      stdout += decode(data)
    })
    child.stderr.on('data', (data) => {
      const text = decode(data)
      stderr += text
      feed(text)
    })
    child.on('error', reject)
    child.on('close', (code) => {
      push(tail)
      resolve({ code: code === null ? 1 : code, stdout, stderr })
    })
  })
}

async function runProgress(args, cwd, options = {}) {
  const result = await runWithProgress(args, cwd, options)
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

/** 给已有仓库关联远程（没有 origin 就 add，有就改地址） */
async function setRemote(dir, url) {
  const clean = String(url || '').trim()
  if (!clean) throw new Error('远程地址不能为空。')
  if (!/^(https?:\/\/|git@|ssh:\/\/|file:\/\/)/i.test(clean) && !/^[A-Za-z]:[\\/]/.test(clean)) {
    throw new Error('这不像一个 Git 仓库地址。\n常见的写法：https://github.com/你/项目.git')
  }

  const current = (await tryRun(['config', '--get', 'remote.origin.url'], dir, '')).trim()
  if (current) {
    await run(['remote', 'set-url', 'origin', clean], dir)
  } else {
    await run(['remote', 'add', 'origin', clean], dir)
  }
  return remoteInfo(dir)
}

/** 新建仓库：git init + 可选 README 和首次提交 */
async function initRepo(parentDir, name, options = {}) {
  const clean = String(name || '').trim()
  if (!clean) throw new Error('仓库名不能为空。')
  if (/[\\/:*?"<>|]/.test(clean)) {
    throw new Error('仓库名里不能有 \\ / : * ? " < > | 这些字符。')
  }
  if (!parentDir || !fs.existsSync(parentDir)) {
    throw new Error('父文件夹不存在，先选一个位置。')
  }

  const target = path.join(parentDir, clean)
  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
    throw new Error(`文件夹不是空的：${target}\n换一个名字，或者先清空它。`)
  }
  fs.mkdirSync(target, { recursive: true })

  await run(['init', '-b', 'main', '--quiet'], target)

  if (!options.readme) return { dir: target, committed: false }

  const readme = path.join(target, 'README.md')
  fs.writeFileSync(readme, `# ${clean}\n\n用 GitBuddy 新建的仓库。\n`, 'utf8')
  await run(['add', 'README.md'], target)

  // 没配全局身份时先不提交：git commit 会直接报错，不如把控制权交回给学生
  const who = await identity(target)
  if (!who.ready) return { dir: target, committed: false, needIdentity: true }

  await run(['commit', '-m', '初始化仓库', '--quiet'], target)
  return { dir: target, committed: true }
}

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

/* ---------------------------------------------------------------- 撤销支撑 */

/** a 是不是 b 的祖先（用来判断"远程的提交我这边有没有"） */
async function isAncestor(dir, ancestor, descendant) {
  if (!ancestor || !descendant) return false
  try {
    await run(['merge-base', '--is-ancestor', ancestor, descendant], dir)
    return true
  } catch {
    return false
  }
}

async function revParse(dir, ref) {
  const result = await runResult(['rev-parse', '--verify', '--quiet', ref], dir)
  return result.code === 0 ? result.stdout.trim() : ''
}

/**
 * 把当前分支重置到某个提交。
 *  - soft : 只动 HEAD，改动留在工作区（撤销提交用的就是它，最安全）
 *  - hard : 连工作区一起丢（只用于撤销合并，必须二次确认）
 */
async function resetTo(dir, target, mode = 'soft') {
  if (!target) throw new Error('没有可以回退的目标提交。')
  await run(['reset', `--${mode}`, target], dir)
  return { target, mode }
}

/**
 * 一次合并提交里，两个父提交是否改到了同一批文件（说明很可能解决过冲突）。
 */
async function mergeEvidence(dir) {
  const result = await runResult(['log', '--merges', '--format=%H %P', '-n', '20'], dir)
  if (result.code !== 0) return false

  for (const line of result.stdout.split('\n')) {
    const parts = line.trim().split(' ').filter(Boolean)
    if (parts.length < 3) continue
    const [, first, second] = parts
    const base = (await tryRun(['merge-base', first, second], dir, '')).trim()
    if (!base) continue
    const changed = async (from, to) =>
      (await tryRun(['diff', '--name-only', from, to], dir, '')).split('\n').filter(Boolean)
    const left = new Set(await changed(base, first))
    const right = await changed(base, second)
    if (right.some((file) => left.has(file))) return true
  }
  return false
}

/* ---------------------------------------------------------------- 远程 */

/** 从远程地址里取主机名，兼容 https://host/a/b.git 和 git@host:a/b.git */
function hostFromUrl(url) {
  const text = (url || '').trim()
  if (!text) return ''
  const scp = /^[^@\s]+@([^:\s]+):/.exec(text)
  if (scp) return scp[1].toLowerCase()
  try {
    return new URL(text).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 把凭据变成 git 的 -c 参数；不打进 URL，也不落进 .git/config */
function authConfigs(auth) {
  if (!auth || !auth.url || !auth.header) return []
  return [[`http.${auth.url}.extraheader`, auth.header]]
}

async function remoteInfo(dir) {
  const url = (await tryRun(['config', '--get', 'remote.origin.url'], dir, '')).trim()
  const branch = (await tryRun(['rev-parse', '--abbrev-ref', 'HEAD'], dir, '')).trim()
  const upstream = (
    await tryRun(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}'], dir, '')
  ).trim()
  return {
    url,
    host: hostFromUrl(url),
    branch: branch === 'HEAD' ? '' : branch,
    upstream,
    hasUpstream: Boolean(upstream),
  }
}

async function cloneRepo(url, target, options = {}) {
  const cleanUrl = (url || '').trim()
  if (!cleanUrl) throw new Error('仓库地址不能为空。')
  if (!target) throw new Error('没有选择克隆到哪里。')

  if (fs.existsSync(target) && fs.readdirSync(target).length > 0) {
    throw new Error(`目标文件夹不是空的：${target}\n换一个位置，或者先清空它。`)
  }

  const parent = path.dirname(target)
  fs.mkdirSync(parent, { recursive: true })
  await runProgress(['clone', '--progress', cleanUrl, target], parent, {
    configs: authConfigs(options.auth),
    onLine: options.onLine,
  })
  return openRepo(target)
}

async function fetchRemote(dir, options = {}) {
  const info = await remoteInfo(dir)
  if (!info.url) {
    const error = new Error('这个仓库还没有配置远程仓库（origin），没法拉取。')
    error.code = 'NO_REMOTE'
    throw error
  }
  const result = await runProgress(['fetch', '--progress', '--prune', 'origin'], dir, {
    configs: authConfigs(options.auth),
    onLine: options.onLine,
  })
  return { ...info, output: `${result.stdout}${result.stderr}`.trim() }
}

async function pullRemote(dir, options = {}) {
  const info = await remoteInfo(dir)
  if (!info.url) {
    const error = new Error('这个仓库还没有配置远程仓库（origin），没法拉取。')
    error.code = 'NO_REMOTE'
    throw error
  }
  if (!info.hasUpstream) {
    const error = new Error(
      info.branch
        ? `当前分支 ${info.branch} 还没有上游分支。先「推送」一次把它建起来，再来拉取。`
        : '现在不在任何分支上（游离 HEAD），没法拉取。先切换到一个分支。',
    )
    error.code = 'NO_UPSTREAM'
    throw error
  }
  const result = await runProgress(['pull', '--progress', '--ff-only'], dir, {
    configs: authConfigs(options.auth),
    onLine: options.onLine,
  })
  return { ...info, output: `${result.stdout}${result.stderr}`.trim() }
}

async function pushBranch(dir, options = {}) {
  const info = await remoteInfo(dir)
  if (!info.url) {
    const error = new Error('这个仓库还没有配置远程仓库（origin）。先给它加一个远程地址再推送。')
    error.code = 'NO_REMOTE'
    throw error
  }
  const args = ['push', '--progress']
  if (!info.hasUpstream) args.push('-u', 'origin', info.branch)
  const result = await runProgress(args, dir, {
    configs: authConfigs(options.auth),
    onLine: options.onLine,
  })
  return {
    ...info,
    setUpstream: !info.hasUpstream,
    output: `${result.stdout}${result.stderr}`.trim(),
  }
}

/* ------------------------------------------------------------ 冲突解决 */

/** 正在合并时返回 MERGE_HEAD 的提交号，否则 null */
async function mergeHead(dir) {
  // 合并、revert、cherry-pick 三者冲突时都会留下一个"进行中"的标记，
  // 界面上的冲突面板对它们是一视同仁的。
  for (const ref of ['MERGE_HEAD', 'REVERT_HEAD', 'CHERRY_PICK_HEAD']) {
    const result = await runResult(['rev-parse', '--verify', '--quiet', ref], dir)
    if (result.code === 0) return result.stdout.trim()
  }
  return null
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
 *
 * 「标记已解决」= git add，它不改文件内容，只把文件从"冲突未解决"变成"已暂存"。
 * 所以要拦一下：如果文件里还留着 <<<<<<< 标记，add 进去就是把这个烂摊子提交上去了。
 */
async function resolveConflict(dir, file, strategy, options = {}) {
  if (strategy === 'working') {
    let content = ''
    try {
      content = fs.readFileSync(path.join(dir, file), 'utf8')
    } catch {
      content = ''
    }
    const hasMarkers = /^<{7}(\s|$)/m.test(content) && /^>{7}(\s|$)/m.test(content)
    if (hasMarkers && !options.force) {
      const error = new Error(
        `「${file}」里还留着冲突标记（<<<<<<< / >>>>>>>）。直接标记会把它们一起提交上去，代码根本跑不了。\n要么在编辑器里把这些标记删掉，要么点「用我的 / 用他的 / 两个都要」让程序生成干净内容。`,
      )
      error.code = 'CONFLICT_MARKERS'
      error.file = file
      throw error
    }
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
      const { stdout } = await run(['commit', '-F', file], dir, { quiet: true })
      recordCommand(['commit', '-m', `"${title}"`])
      return { output: stdout.trim() }
    } finally {
      fs.rmSync(file, { force: true })
    }
  }
  const { stdout } = await run(['commit', '--no-edit'], dir)
  return { output: stdout.trim() }
}

/**
 * 还原某个提交（git revert）：新增一条"反向提交"把它的改动抵消掉。
 * 和 reset 的区别：历史不会消失，已经推送过的提交也能安全撤销。
 * 合并提交需要 -m 参数，这里先挡掉，让用户去命令行明确指定。
 */
async function revertCommit(dir, sha) {
  if (!sha) throw new Error('没有指定要还原的提交。')
  const line = (await tryRun(['rev-list', '--parents', '-n', '1', sha], dir, '')).trim()
  const parts = line.split(/\s+/).filter(Boolean)
  if (parts.length > 2) {
    const error = new Error(
      `这是合并提交（有 ${parts.length - 1} 个父提交）。还原合并提交必须先告诉 Git「以哪一条线为主」，` +
        `GitBuddy 暂时不做这个决定。\n可以用命令行：git revert -m 1 ${sha.slice(0, 7)}`,
    )
    error.code = 'MERGE_COMMIT'
    throw error
  }
  try {
    const { stdout } = await run(['revert', '--no-edit', sha], dir)
    return { conflicted: false, output: stdout.trim() }
  } catch (error) {
    // 冲突不算失败：先把冲突文件交给界面，解完再完成这次 revert
    const pending = await mergeHead(dir)
    if (pending) return { conflicted: true, output: String(error.message || '') }
    throw error
  }
}

async function abortMerge(dir) {
  const reverting = await runResult(['rev-parse', '--verify', '--quiet', 'REVERT_HEAD'], dir)
  if (reverting.code === 0) {
    await run(['revert', '--abort'], dir)
    return { aborted: true }
  }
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
    throw new Error('这个文件夹不是 Git 仓库（里面没有 .git 目录）。请选择仓库根目录，或者先用「新建仓库」创建一个。')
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
    const { stdout } = await run(['commit', '-F', file], dir, { quiet: true })
    // 记录一条学生看得懂的命令，不显示临时文件路径
    recordCommand(['commit', '-m', `"${title}"`])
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

async function setIdentity(dir, name, email) {  const cleanName = (name || '').trim()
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

/** 本地分支和它的远程分支，是不是"两条互不相干的历史"（没有共同祖先） */
async function remoteRelation(dir) {
  const info = await remoteInfo(dir)
  if (!info.url) return { ...info, unrelated: false, reason: 'no-remote', ahead: 0, behind: 0 }
  const branch = info.branch
  if (!branch) return { ...info, unrelated: false, reason: 'detached', ahead: 0, behind: 0 }
  const ref = `refs/remotes/origin/${branch}`
  const exists = (await tryRun(['rev-parse', '--verify', '--quiet', ref], dir, '')).trim()
  if (!exists) return { ...info, unrelated: false, reason: 'not-fetched', ahead: 0, behind: 0 }

  // merge-base 为空 = 两边没有共同祖先，Git 认为它们是两个独立仓库
  const base = (await tryRun(['merge-base', 'HEAD', ref], dir, '')).trim()
  let ahead = 0
  let behind = 0
  const counts = (await tryRun(['rev-list', '--left-right', '--count', `HEAD...${ref}`], dir, '')).trim()
  if (counts) {
    const [left, right] = counts.split(/\s+/).map((value) => Number(value) || 0)
    ahead = left
    behind = right
  }
  return {
    ...info,
    unrelated: !base,
    reason: base ? 'related' : 'unrelated',
    ahead,
    behind,
  }
}

/** 用本地历史覆盖远程（会改写远程历史，只在确认没有协作者时用） */
async function forcePushBranch(dir, options = {}) {
  const info = await remoteInfo(dir)
  if (!info.url) {
    const error = new Error('这个仓库还没有配置远程仓库（origin）。')
    error.code = 'NO_REMOTE'
    throw error
  }
  if (!info.branch) {
    const error = new Error('现在不在任何分支上（游离 HEAD），没法推送。')
    error.code = 'DETACHED'
    throw error
  }
  // --force-with-lease：远程在这期间又变了就拒绝，而不是无脑覆盖
  const result = await runProgress(
    ['push', '--progress', '--force-with-lease', '-u', 'origin', info.branch],
    dir,
    { configs: authConfigs(options.auth), onLine: options.onLine },
  )
  return { ...info, output: `${result.stdout}${result.stderr}`.trim() }
}

/** 合并两条不相干的历史（允许无关历史，冲突的话留在合并状态等用户处理） */
async function mergeUnrelated(dir, options = {}) {
  const info = await remoteInfo(dir)
  if (!info.url) {
    const error = new Error('这个仓库还没有配置远程仓库（origin）。')
    error.code = 'NO_REMOTE'
    throw error
  }
  if (!info.branch) {
    const error = new Error('现在不在任何分支上（游离 HEAD），没法合并。')
    error.code = 'DETACHED'
    throw error
  }
  try {
    const result = await runProgress(
      ['pull', '--progress', '--allow-unrelated-histories', '--no-rebase', 'origin', info.branch],
      dir,
      { configs: authConfigs(options.auth), onLine: options.onLine },
    )
    return { ...info, conflicted: false, output: `${result.stdout}${result.stderr}`.trim() }
  } catch (error) {
    // 冲突不算失败：历史已经接上了，剩下的是解冲突
    const merged = (await tryRun(['rev-parse', '--verify', '--quiet', 'MERGE_HEAD'], dir, '')).trim()
    if (merged) {
      return { ...info, conflicted: true, output: String(error.message || '') }
    }
    throw error
  }
}

module.exports = {
  resolveGit,
  isRepo,
  initRepo,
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
  hostFromUrl,
  remoteInfo,
  setRemote,
  cloneRepo,
  fetchRemote,
  pullRemote,
  pushBranch,
  forcePushBranch,
  mergeUnrelated,
  remoteRelation,
  revParse,
  isAncestor,
  resetTo,
  revertCommit,
  mergeEvidence,
  run,
  onCommand,
  commands,
  clearCommands,
}
