import type {
  BranchInfo,
  CommandEntry,
  RemoteRelation,
  Commit,
  CommitDetail,
  ConflictStages,
  ConflictStrategy,
  CredentialEntry,
  DiffMode,
  EnvInfo,
  Identity,
  MergeAnalysis,
  PracticeScenario,
  PracticeState,
  RemoteInfo,
  RepoSnapshot,
  RepoState,
  RepoStatus,
} from './types'

interface GitBuddyBridge {
  initialRepo: string | null
  /** 截图用：打开时直接弹出的对话框 */
  shotDialog: string
  /** 截图用：停在欢迎页 */
  shotWelcome: boolean
  /** 截图用：打开后自动做的动作 */
  shotAction: string
  setZoom(factor: number): void
  env(): Promise<EnvInfo>
  pickRepo(): Promise<string | null>
  openRepo(dir: string): Promise<RepoSnapshot>
  createRepo(
    parentDir: string,
    name: string,
    options: { readme?: boolean },
  ): Promise<{ dir: string; committed: boolean; needIdentity?: boolean; snapshot: RepoSnapshot }>
  setRemote(
    dir: string,
    url: string,
  ): Promise<{ info: RemoteInfo; snapshot: RepoSnapshot }>
  log(dir: string, limit?: number): Promise<Commit[]>
  status(dir: string): Promise<RepoStatus>
  branches(dir: string): Promise<BranchInfo[]>
  commitDetail(dir: string, sha: string): Promise<CommitDetail>
  commitPatch(dir: string, sha: string, file?: string | null): Promise<string>
  stage(dir: string, files: string[]): Promise<{ staged: number }>
  unstage(dir: string, files: string[]): Promise<{ unstaged: number }>
  commit(dir: string, summary: string, description: string): Promise<{ output: string }>
  identity(dir: string): Promise<Identity>
  setIdentity(dir: string, name: string, email: string): Promise<Identity>
  worktreeDiff(dir: string, file: string, mode: DiffMode): Promise<string>
  createBranch(
    dir: string,
    name: string,
    options?: { from?: string; switch?: boolean },
  ): Promise<{ name: string; switched: boolean }>
  deleteBranch(dir: string, name: string, force: boolean): Promise<{ name: string; forced: boolean }>
  switchBranch(dir: string, name: string): Promise<{ name: string }>
  checkoutRemote(dir: string, ref: string): Promise<{ name: string; created: boolean }>
  mergeAnalysis(dir: string, branch: string): Promise<MergeAnalysis>
  mergeBranch(
    dir: string,
    branch: string,
    options?: { noFf?: boolean; allowConflicts?: boolean },
  ): Promise<MergeAnalysis>
  repoState(dir: string): Promise<RepoState>
  conflictStages(dir: string, file: string): Promise<ConflictStages>
  resolveConflict(
    dir: string,
    file: string,
    strategy: ConflictStrategy,
    force?: boolean,
  ): Promise<{ file: string; strategy: string; removed?: boolean; blocked?: string; message?: string }>
  completeMerge(dir: string, message: string): Promise<{ output: string }>
  abortMerge(dir: string): Promise<{ aborted: boolean }>
  pickDirectory(): Promise<string | null>
  pathExists(target: string): Promise<boolean>
  remoteInfo(dir: string): Promise<RemoteInfo>
  cloneRepo(url: string, target: string): Promise<RepoSnapshot>
  fetchRemote(dir: string): Promise<RemoteInfo>
  pullRemote(dir: string): Promise<RemoteInfo>
  pushRemote(dir: string): Promise<RemoteInfo>
  remoteRelation(dir: string): Promise<RemoteRelation>
  forcePush(dir: string): Promise<RemoteInfo>
  mergeUnrelated(dir: string): Promise<RemoteInfo & { conflicted: boolean }>
  credentialsList(): Promise<CredentialEntry[]>
  credentialsSave(host: string, username: string, token: string): Promise<{ host: string }>
  credentialsRemove(host: string): Promise<{ host: string }>
  secretsAvailable(): Promise<boolean>
  openExternal(url: string): Promise<boolean>
  practiceDir(): Promise<{ dir: string; label: string }>
  practiceScenarios(): Promise<PracticeScenario[]>
  /** 首次启动时生成示例仓库，返回路径 */
  ensureDemo(): Promise<string>
  practiceBuild(id: string): Promise<{
    dir: string
    label: string
    scenarioId: string
    snapshot: RepoSnapshot
  }>
  practiceCheck(dir: string): Promise<PracticeState>
  practiceMark(
    dir: string,
    taskId: string,
    done: boolean,
  ): Promise<Record<string, boolean>>
  /** 在资源管理器里打开 docs 文件夹（课程大纲、使用说明都在里面） */
  openDocsFolder(): Promise<string>
  appInfo(): Promise<{
    version: string
    electron: string
    chrome: string
    node: string
    repo: string
    documents: string
  }>
  /** 赞助二维码（解密后的 data URL；数据被改动过会返回 null） */
  sponsorImage(): Promise<string | null>
  revealPath(
    dir: string,
    rel?: string | null,
  ): Promise<{ found: boolean; kind?: 'file' | 'dir'; rel?: string }>
  gitCommands(): Promise<CommandEntry[]>
  gitCommandsClear(): Promise<boolean>
  onGitCommand(callback: (entry: CommandEntry) => void): () => void
  /** 推送/拉取/克隆时 git 的进度行 */
  onGitProgress(callback: (line: string) => void): () => void
  resetTo(dir: string, target: string, mode: 'soft' | 'hard'): Promise<{ target: string; mode: string }>
  revertCommit(dir: string, sha: string): Promise<{ conflicted: boolean; output: string }>
  revParse(dir: string, ref: string): Promise<string>
  settingsGet(): Promise<Record<string, unknown>>
  settingsSet(patch: Record<string, unknown>): Promise<Record<string, unknown>>
}

declare global {
  interface Window {
    gitbuddy?: GitBuddyBridge
  }
}

const bridge = window.gitbuddy

/** 在普通浏览器里打开（没有 Electron 桥）时给出可读的提示，而不是白屏。 */
function needBridge(): GitBuddyBridge {
  if (!bridge) {
    throw new Error('没有检测到桌面端环境。请用 `pnpm dev` 启动 GitBuddy，而不是直接在浏览器里打开页面。')
  }
  return bridge
}

export const hasBridge = Boolean(bridge)
export const initialRepo = bridge?.initialRepo ?? null
export const shotDialog = bridge?.shotDialog ?? ''
export const shotWelcome = bridge?.shotWelcome ?? false
export const shotAction = bridge?.shotAction ?? ''

export const api = {
  setZoom: (factor: number) => {
    bridge?.setZoom(factor)
  },
  env: () => needBridge().env(),
  pickRepo: () => needBridge().pickRepo(),
  openRepo: (dir: string) => needBridge().openRepo(dir),
  createRepo: (parentDir: string, name: string, options: { readme?: boolean }) =>
    needBridge().createRepo(parentDir, name, options),
  setRemote: (dir: string, url: string) => needBridge().setRemote(dir, url),
  log: (dir: string, limit?: number) => needBridge().log(dir, limit),
  status: (dir: string) => needBridge().status(dir),
  branches: (dir: string) => needBridge().branches(dir),
  commitDetail: (dir: string, sha: string) => needBridge().commitDetail(dir, sha),
  commitPatch: (dir: string, sha: string, file?: string | null) =>
    needBridge().commitPatch(dir, sha, file ?? null),
  stage: (dir: string, files: string[]) => needBridge().stage(dir, files),
  unstage: (dir: string, files: string[]) => needBridge().unstage(dir, files),
  commit: (dir: string, summary: string, description: string) =>
    needBridge().commit(dir, summary, description),
  identity: (dir: string) => needBridge().identity(dir),
  setIdentity: (dir: string, name: string, email: string) =>
    needBridge().setIdentity(dir, name, email),
  worktreeDiff: (dir: string, file: string, mode: DiffMode) =>
    needBridge().worktreeDiff(dir, file, mode),
  createBranch: (dir: string, name: string, options?: { from?: string; switch?: boolean }) =>
    needBridge().createBranch(dir, name, options),
  deleteBranch: (dir: string, name: string, force: boolean) =>
    needBridge().deleteBranch(dir, name, force),
  switchBranch: (dir: string, name: string) => needBridge().switchBranch(dir, name),
  checkoutRemote: (dir: string, ref: string) => needBridge().checkoutRemote(dir, ref),
  mergeAnalysis: (dir: string, branch: string) => needBridge().mergeAnalysis(dir, branch),
  mergeBranch: (dir: string, branch: string, options?: { noFf?: boolean; allowConflicts?: boolean }) =>
    needBridge().mergeBranch(dir, branch, options),
  repoState: (dir: string) => needBridge().repoState(dir),
  conflictStages: (dir: string, file: string) => needBridge().conflictStages(dir, file),
  resolveConflict: (dir: string, file: string, strategy: ConflictStrategy, force?: boolean) =>
    needBridge().resolveConflict(dir, file, strategy, force),
  completeMerge: (dir: string, message: string) => needBridge().completeMerge(dir, message),
  abortMerge: (dir: string) => needBridge().abortMerge(dir),
  pickDirectory: () => needBridge().pickDirectory(),
  pathExists: (target: string) => needBridge().pathExists(target),
  remoteInfo: (dir: string) => needBridge().remoteInfo(dir),
  cloneRepo: (url: string, target: string) => needBridge().cloneRepo(url, target),
  fetchRemote: (dir: string) => needBridge().fetchRemote(dir),
  pullRemote: (dir: string) => needBridge().pullRemote(dir),
  pushRemote: (dir: string) => needBridge().pushRemote(dir),
  remoteRelation: (dir: string) => needBridge().remoteRelation(dir),
  forcePush: (dir: string) => needBridge().forcePush(dir),
  mergeUnrelated: (dir: string) => needBridge().mergeUnrelated(dir),
  credentialsList: () => needBridge().credentialsList(),
  credentialsSave: (host: string, username: string, token: string) =>
    needBridge().credentialsSave(host, username, token),
  credentialsRemove: (host: string) => needBridge().credentialsRemove(host),
  secretsAvailable: () => needBridge().secretsAvailable(),
  openExternal: (url: string) => needBridge().openExternal(url),
  practiceDir: () => needBridge().practiceDir(),
  practiceScenarios: () => needBridge().practiceScenarios(),
  ensureDemo: () => needBridge().ensureDemo(),
  practiceBuild: (id: string) => needBridge().practiceBuild(id),
  practiceCheck: (dir: string) => needBridge().practiceCheck(dir),
  practiceMark: (dir: string, taskId: string, done: boolean) =>
    needBridge().practiceMark(dir, taskId, done),
  openDocsFolder: () => needBridge().openDocsFolder(),
  appInfo: () => needBridge().appInfo(),
  sponsorImage: () => needBridge().sponsorImage(),
  revealPath: (dir: string, rel?: string | null) => needBridge().revealPath(dir, rel ?? null),
  gitCommands: () => needBridge().gitCommands(),
  gitCommandsClear: () => needBridge().gitCommandsClear(),
  onGitCommand: (callback: (entry: CommandEntry) => void) => needBridge().onGitCommand(callback),
  onGitProgress: (callback: (line: string) => void) => needBridge().onGitProgress(callback),
  resetTo: (dir: string, target: string, mode: 'soft' | 'hard') =>
    needBridge().resetTo(dir, target, mode),
  revertCommit: (dir: string, sha: string) => needBridge().revertCommit(dir, sha),
  revParse: (dir: string, ref: string) => needBridge().revParse(dir, ref),
  settingsGet: () => needBridge().settingsGet(),
  settingsSet: (patch: Record<string, unknown>) => needBridge().settingsSet(patch),
}
