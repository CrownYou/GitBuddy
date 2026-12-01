import type {
  BranchInfo,
  Commit,
  CommitDetail,
  DiffMode,
  EnvInfo,
  Identity,
  MergeAnalysis,
  RepoSnapshot,
  RepoStatus,
} from './types'

interface GitBuddyBridge {
  initialRepo: string | null
  env(): Promise<EnvInfo>
  pickRepo(): Promise<string | null>
  openRepo(dir: string): Promise<RepoSnapshot>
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
    options?: { noFf?: boolean },
  ): Promise<MergeAnalysis>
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

export const api = {
  env: () => needBridge().env(),
  pickRepo: () => needBridge().pickRepo(),
  openRepo: (dir: string) => needBridge().openRepo(dir),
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
  mergeBranch: (dir: string, branch: string, options?: { noFf?: boolean }) =>
    needBridge().mergeBranch(dir, branch, options),
}
