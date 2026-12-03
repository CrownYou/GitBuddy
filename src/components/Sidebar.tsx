import type { BranchInfo, RepoInfo, RepoStatus } from '../types'
import { RefMark } from './RefMark'

interface Props {
  repo: RepoInfo
  status: RepoStatus
  branches: BranchInfo[]
  commitCount: number
  onCreateBranch: () => void
  onSwitchBranch: (name: string) => void
  onDeleteBranch: (name: string) => void
  onCheckoutRemote: (ref: string) => void
  onMergeBranch: (name: string) => void
  onPull: () => void
  onPush: () => void
  onSetRemote: () => void
  busy: boolean
}

export function Sidebar({
  repo,
  status,
  branches,
  commitCount,
  onCreateBranch,
  onSwitchBranch,
  onDeleteBranch,
  onCheckoutRemote,
  onMergeBranch,
  onPull,
  onPush,
  onSetRemote,
  busy,
}: Props) {
  // 什么时候值得高亮：推送是"有本地提交没推上去"，拉取是"远程有提交没拉下来"
  const hasRemote = Boolean(repo.remoteUrl)
  const canPush = hasRemote && (status.ahead > 0 || !status.upstream)
  const canPull = hasRemote && status.behind > 0

  const untracked = status.files.filter((f) => f.x === '?' || f.y === '?').length
  const staged = status.files.filter((f) => f.x !== ' ' && f.x !== '?').length
  const worktree = status.files.filter((f) => f.y !== ' ' && f.y !== '?').length

  const locals = branches.filter((b) => b.kind === 'local')
  const remotes = branches.filter((b) => b.kind === 'remote')
  const tags = branches.filter((b) => b.kind === 'tag')

  return (
    <aside className="sidebar">
      <section className="side-block">
        <h2>仓库</h2>
        <div className="kv">
          <span>当前分支</span>
          <strong>{status.detached ? '游离 HEAD' : status.branch || repo.branch || '—'}</strong>
        </div>
        <div className="kv">
          <span>远程</span>
          <strong title={repo.remoteUrl}>{shortRemote(repo.remoteUrl)}</strong>
        </div>
        <div className="kv">
          <span>提交总数（已载入）</span>
          <strong>{commitCount}</strong>
        </div>
      </section>

      <section className="side-block zones">
        <h2>三个区</h2>
        <div className="zone zone-worktree">
          <div className="zone-title">工作区</div>
          <div className="zone-count">{worktree + untracked}</div>
          <div className="zone-sub">
            {worktree} 个已修改{untracked > 0 ? ` · ${untracked} 个未跟踪` : ''}
          </div>
        </div>
        <div className="zone-arrow">↓ git add</div>
        <div className="zone zone-stage">
          <div className="zone-title">暂存区</div>
          <div className="zone-count">{staged}</div>
          <div className="zone-sub">准备进入下一次提交</div>
        </div>
        <div className="zone-arrow">↓ git commit</div>
        <div className="zone zone-local">
          <div className="zone-title">本地仓库</div>
          <div className="zone-count">{status.ahead > 0 ? `↑${status.ahead}` : '✓'}</div>
          <div className="zone-sub">
            {status.upstream ? `相对 ${status.upstream}` : '还没有设置上游分支'}
          </div>
        </div>
        <div className="zone-arrow">↓ git push</div>
        <div className="zone zone-remote">
          <div className="zone-title">远程仓库</div>
          <div className="zone-count">{status.behind > 0 ? `↓${status.behind}` : '—'}</div>
          <div className="zone-sub">
            {!status.upstream
              ? '还没有设置上游分支'
              : status.behind > 0
                ? `还有 ${status.behind} 个提交没拉下来`
                : 'GitHub / Gitee 上的那份'}
          </div>
          <div className="zone-actions">
            <button
              type="button"
              className={`zone-btn${canPull ? ' is-suggested is-pull' : ''}`}
              disabled={busy || !repo.remoteUrl}
              title={
                !repo.remoteUrl
                  ? '先关联远程仓库'
                  : canPull
                    ? `远程有 ${status.behind} 个提交可以拉下来`
                    : '远程没有新提交，拉取也不会改变什么'
              }
              onClick={onPull}
            >
              拉取
              {canPull && <span className="zone-badge">{status.behind}</span>}
            </button>
            <button
              type="button"
              className={`zone-btn${canPush ? ' is-suggested' : ''}`}
              disabled={busy || !repo.remoteUrl}
              title={
                !repo.remoteUrl
                  ? '先关联远程仓库'
                  : !status.upstream
                    ? '第一次推送，会顺带建立上游分支'
                    : canPush
                      ? `有 ${status.ahead} 个提交还没推上去`
                      : '本地没有新提交可推送'
              }
              onClick={onPush}
            >
              推送
              {canPush && status.upstream && <span className="zone-badge">{status.ahead}</span>}
            </button>
          </div>
          {!repo.remoteUrl && (
            <div className="zone-note zone-note-action">
              <span>这个仓库还没有远程地址</span>
              <button type="button" className="ref-btn" disabled={busy} onClick={onSetRemote}>
                关联远程
              </button>
            </div>
          )}
          {repo.remoteUrl && (
            <button
              type="button"
              className="ref-btn zone-edit-remote"
              disabled={busy}
              title={repo.remoteUrl}
              onClick={onSetRemote}
            >
              改远程地址
            </button>
          )}
        </div>
      </section>

      <section className="side-block">
        <h2>
          本地分支 <em>{locals.length}</em>
          <button type="button" className="head-action" onClick={onCreateBranch} title="新建分支">
            ＋
          </button>
        </h2>
        <ul className="ref-list">
          {locals.length === 0 && <li className="empty">还没有分支</li>}
          {locals.map((b) => (
            <li
              key={b.full}
              className={b.isHead ? 'is-current' : ''}
              onDoubleClick={() => {
                if (!b.isHead) onSwitchBranch(b.name)
              }}
            >
              <RefMark kind={b.isHead ? 'head' : 'local'} />
              <span className="ref-name" title={b.name}>
                {b.name}
              </span>
              {b.isHead && <span className="current-tag">当前</span>}
              {b.upstream && <span className="ref-upstream">{b.upstream}</span>}
              {!b.isHead && (
                <span className="ref-actions">
                  <button type="button" className="ref-btn" onClick={() => onSwitchBranch(b.name)}>
                    切换
                  </button>
                  <button type="button" className="ref-btn" onClick={() => onMergeBranch(b.name)}>
                    合并
                  </button>
                  <button
                    type="button"
                    className="ref-btn danger"
                    onClick={() => onDeleteBranch(b.name)}
                  >
                    删
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
        {locals.length > 0 && <div className="ref-hint">双击分支可以直接切换</div>}
      </section>

      {remotes.length > 0 && (
        <section className="side-block">
          <h2>
            远程分支 <em>{remotes.length}</em>
          </h2>
          <ul className="ref-list">
            {remotes.map((b) => (
              <li key={b.full} onDoubleClick={() => onCheckoutRemote(b.name)}>
                <RefMark kind="remote" />
                <span className="ref-name" title={b.name}>
                  {b.name}
                </span>
                <span className="ref-actions">
                  <button type="button" className="ref-btn" onClick={() => onCheckoutRemote(b.name)}>
                    检出
                  </button>
                  <button
                    type="button"
                    className="ref-btn"
                    title="把远程分支合并进当前分支（等价于 git merge origin/xxx）"
                    onClick={() => onMergeBranch(b.name)}
                  >
                    合并
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tags.length > 0 && (
        <section className="side-block">
          <h2>
            标签 <em>{tags.length}</em>
          </h2>
          <ul className="ref-list">
            {tags.map((b) => (
              <li key={b.full}>
                <RefMark kind="tag" />
                <span className="ref-name" title={b.name}>
                  {b.name}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}

function shortRemote(url: string): string {
  if (!url) return '没有配置 origin'
  const match = /github\.com[:/](.+?)(?:\.git)?$/.exec(url) || /gitee\.com[:/](.+?)(?:\.git)?$/.exec(url)
  if (match) {
    const host = url.includes('gitee.com') ? 'gitee' : 'github'
    return `${host}:${match[1]}`
  }
  return url
}
