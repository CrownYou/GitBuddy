export interface RefBadge {
  name: string
  kind: 'head' | 'local' | 'remote' | 'tag'
}

export interface Commit {
  hash: string
  short: string
  parents: string[]
  author: string
  email: string
  /** Unix 时间戳（秒） */
  time: number
  subject: string
  refs: RefBadge[]
}

export interface RepoInfo {
  toplevel: string
  branch: string
  head: string
  remoteUrl: string
  detached: boolean
}

export interface StatusFile {
  /** 暂存区状态：' ' 表示没有暂存改动，'M' 修改，'A' 新增，'?' 未跟踪 … */
  x: string
  /** 工作区状态 */
  y: string
  path: string
  origPath?: string
}

export interface RepoStatus {
  branch: string
  upstream: string | null
  ahead: number
  behind: number
  detached: boolean
  unborn: boolean
  files: StatusFile[]
}

export interface BranchInfo {
  name: string
  full: string
  hash: string
  isHead: boolean
  upstream: string
  subject: string
  kind: 'local' | 'remote' | 'tag'
}

export interface CommitFile {
  status: string
  path: string
  origPath?: string
}

export interface CommitDetail {
  hash: string
  short: string
  author: string
  email: string
  time: number
  parents: string[]
  body: string
  files: CommitFile[]
}

export interface Identity {
  name: string
  email: string
  ready: boolean
}

/** 仓库当前是否卡在合并冲突里 */
export interface RepoState {
  merging: boolean
  mergeHead: string | null
  conflicted: string[]
  /** 合并提交的默认说明，例如 "Merge branch 'feature/report'" */
  defaultMessage: string
}

/** 冲突文件的三份内容 */
export interface ConflictStages {
  file: string
  base: string | null
  ours: string | null
  theirs: string | null
  working: string
}

export type ConflictStrategy = 'ours' | 'theirs' | 'both' | 'working'

export interface RemoteInfo {
  url: string
  host: string
  branch: string
  upstream: string
  hasUpstream: boolean
  output?: string
  setUpstream?: boolean
}

export interface CredentialEntry {
  host: string
  username: string
  encrypted: boolean
  /** 保存时间（毫秒时间戳），老数据可能是 0 */
  savedAt: number
}

/** 练习模式的一个场景 */
export interface PracticeScenario {
  id: string
  chapter: string
  title: string
  summary: string
}

/** 场景里的一个任务 */
export interface PracticeTask {
  id: string
  title: string
  /** 为什么这么做（原理） */
  why: string
  /** 具体怎么做（操作步骤） */
  how: string
  /** 这个任务需要改的文件（空表示不涉及改文件） */
  file: string
  /** 一个任务可能要改多个文件，界面会给每个文件一个「打开所在位置」 */
  files: string[]
  /** 还没通过时，告诉学生"还差什么" */
  stuck: string
  /** 自动判定是否通过 */
  auto: boolean
  /** 学生自己点了「我已完成」 */
  manual: boolean
  done: boolean
}

export interface PracticeState {
  scenarioId: string
  chapter: string
  title: string
  background: string
  goal: string
  tasks: PracticeTask[]
}

/** 一条实际执行过的 git 命令 */
/** 本地分支和远程分支的关系（用来识别"两条不相干的历史"） */
export interface RemoteRelation {
  url: string
  host: string
  branch: string
  upstream: string
  hasUpstream: boolean
  /** 没有共同祖先 → 两个仓库各自从零开始 */
  unrelated: boolean
  reason: 'related' | 'unrelated' | 'no-remote' | 'not-fetched' | 'detached'
  ahead: number
  behind: number
}

export interface CommandEntry {
  id: string
  time: number
  cmd: string
  /** 中文解释：这条命令和它的参数分别是什么意思 */
  note: string
}

export interface RepoSnapshot {
  repo: RepoInfo
  log: Commit[]
  status: RepoStatus
  branches: BranchInfo[]
  identity: Identity
  state: RepoState
}

/** 查看工作区差异时的三种来源 */
export type DiffMode = 'worktree' | 'staged' | 'untracked'

/** 合并前预检的结果 */
export interface MergeAnalysis {
  branch: string
  upToDate: boolean
  fastForward: boolean
  conflicts: string[]
  /** false 表示这个 Git 版本太老，不支持 merge-tree 预检 */
  supported: boolean
  /** mergeBranch 之后才有 */
  merged?: boolean
  /** 合并停在了冲突状态 */
  conflicted?: boolean
  message?: string
  output?: string
}

export interface EnvInfo {
  gitCommand: string
  gitVersion: string
  platform: string
}
