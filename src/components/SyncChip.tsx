interface Props {
  upstream: string | null
  ahead: number
  behind: number
  busy?: boolean
  onCheck?: () => void
}

type SyncState = 'none' | 'synced' | 'ahead' | 'behind' | 'diverged'

function resolve(upstream: string | null, ahead: number, behind: number): SyncState {
  if (!upstream) return 'none'
  if (ahead > 0 && behind > 0) return 'diverged'
  if (ahead > 0) return 'ahead'
  if (behind > 0) return 'behind'
  return 'synced'
}

const HINT =
  '↑ 是本地有、远程没有的提交；↓ 是远程有、本地没有的提交。\n' +
  '这些数字基于"上次和远程同步时"记下的信息——队友刚推的提交，要等你点「拉取」或「刷新」之后才会出现。'

export function SyncChip({ upstream, ahead, behind, busy, onCheck }: Props) {
  const state = resolve(upstream, ahead, behind)

  if (state === 'none') {
    return (
      <span className="sync-chip is-none" title="这个仓库还没有关联远程分支，所以没有可比较的版本">
        未关联远程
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
