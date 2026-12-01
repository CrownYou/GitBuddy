import type {
  BranchInfo,
  Commit,
  CommitDetail,
  EnvInfo,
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
}
