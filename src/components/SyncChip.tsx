interface Props {
  upstream: string | null
  ahead: number
  behind: number
  /** 有没有配置远程仓库（和"有没有上游分支"是两回事） */
  hasRemote?: boolean
  busy?: boolean
  onCheck?: () => void
}

type SyncState = 'no-remote' | 'no-upstream' | 'synced' | 'ahead' | 'behind' | 'diverged'

function resolve(
  upstream: string | null,
  ahead: number,
  behind: number,
  hasRemote: boolean,
): SyncState {
  if (!upstream) return hasRemote ? 'no-upstream' : 'no-remote'
  if (ahead > 0 && behind > 0) return 'diverged'
  if (ahead > 0) return 'ahead'
  if (behind > 0) return 'behind'
  return 'synced'
}

const HINT =
  '↑ 是本地有、远程没有的提交；↓ 是远程有、本地没有的提交。\n' +
  '这些数字基于"上次和远程同步时"记下的信息——队友刚推的提交，要等你点「拉取」或「刷新」之后才会出现。'

export function SyncChip({ upstream, ahead, behind, hasRemote = false, busy, onCheck }: Props) {
  const state = resolve(upstream, ahead, behind, hasRemote)

  if (state === 'no-remote') {
    return (
      <span className="sync-chip is-none" title="这个仓库还没有关联任何远程仓库，所以没有可比较的版本">
        没有远程仓库
      </span>
    )
  }

  if (state === 'no-upstream') {
    return (
      <span className="sync-group">
        <span
          className="sync-chip is-none"
          title="远程仓库已经连上了，但这个本地分支还没绑定上游分支。点一次「推送」会自动建立（git push -u）。"
        >
          远程已连，未设上游
        </span>
        {onCheck && (
          <button
            type="button"
            className="ref-btn sync-check"
            disabled={busy}
            title="执行 git fetch：只把远程的最新提交信息取回来，不改你的任何文件"
            onClick={onCheck}
          >
            检查远程
          </button>
        )}
      </span>
    )
  }

  const text =
    state === 'synced'
      ? `与 ${upstream} 同步`
      : state === 'ahead'
        ? `领先 ${upstream} ${ahead} 个提交`
        : state === 'behind'
          ? `落后 ${upstream} ${behind} 个提交`
          : `与 ${upstream} 分叉 ↑${ahead} ↓${behind}`

  return (
    <span className="sync-group">
      <span className={`sync-chip is-${state}`} title={HINT}>
        {text}
      </span>
      {onCheck && (
        <button
          type="button"
          className="ref-btn sync-check"
          disabled={busy}
          title="执行 git fetch：只把远程的最新提交信息取回来，不改你的任何文件"
          onClick={onCheck}
        >
          检查远程
        </button>
      )}
    </span>
  )
}
