import { useEffect, useState } from 'react'
import { api } from '../api'
import type { DiffMode, Identity, RepoStatus, StatusFile } from '../types'
import { DiffView, STATUS_LABEL } from './DiffView'

interface Props {
  dir: string
  status: RepoStatus
  identity: Identity
  onRefresh: () => Promise<void>
  onCommitted: () => Promise<void>
  onError: (message: string) => void
  onUndo: (entry: { label: string; run: () => Promise<void> }) => void
}

interface ActiveFile {
  path: string
  mode: DiffMode
  label: string
}

export function WorkingPanel({ dir, status, identity, onRefresh, onCommitted, onError, onUndo }: Props) {
  const [summary, setSummary] = useState('')
  const [description, setDescription] = useState('')
  const [active, setActive] = useState<ActiveFile | null>(null)
  const [patch, setPatch] = useState('')
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(identity.name)
  const [email, setEmail] = useState(identity.email)

  const stagedFiles = status.files.filter((f) => f.x !== ' ' && f.x !== '?')
  const workingFiles = status.files.filter((f) => f.y !== ' ' && f.y !== '?')
  const untrackedFiles = status.files.filter((f) => f.x === '?' && f.y === '?')
  const pendingFiles = [...workingFiles, ...untrackedFiles]

  useEffect(() => {
    if (!active) {
      setPatch('')
      return
    }
    let alive = true
    api
      .worktreeDiff(dir, active.path, active.mode)
      .then((text) => {
        if (alive) setPatch(text)
      })
      .catch((error) => {
        if (alive) onError(toMessage(error))
      })
    return () => {
      alive = false
    }
  }, [dir, active, onError])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (error) {
      onError(toMessage(error))
    } finally {
      setBusy(false)
    }
  }

  const stageFiles = (paths: string[]) =>
    run(async () => {
      await api.stage(dir, paths)
      setActive(null)
      await onRefresh()
      onUndo({
        label: paths.length > 1 ? `暂存 ${paths.length} 个文件` : `暂存 ${paths[0]}`,
        run: async () => {
          await api.unstage(dir, paths)
          await onRefresh()
        },
      })
    })

  const unstageFiles = (paths: string[]) =>
    run(async () => {
      await api.unstage(dir, paths)
      setActive(null)
      await onRefresh()
      onUndo({
        label: paths.length > 1 ? `取消暂存 ${paths.length} 个文件` : `取消暂存 ${paths[0]}`,
        run: async () => {
          await api.stage(dir, paths)
          await onRefresh()
        },
      })
    })

  const doCommit = () =>
    run(async () => {
      const title = summary.trim()
      await api.commit(dir, summary, description)
      setSummary('')
      setDescription('')
      setActive(null)
      await onCommitted()
      onUndo({
        label: `提交「${title}」`,
        run: async () => {
          await api.resetTo(dir, 'HEAD~1', 'soft')
          await onRefresh()
        },
      })
    })

  const saveIdentity = () =>
    run(async () => {
      await api.setIdentity(dir, name, email)
      await onRefresh()
    })

  const canCommit = stagedFiles.length > 0 && summary.trim().length > 0 && !busy

  return (
    <>
      <div className="detail-head">
        <div className="detail-subject">未提交的改动</div>
        <div className="detail-meta">
          <span>工作区 {pendingFiles.length} 个</span>
          <span>暂存区 {stagedFiles.length} 个</span>
        </div>
      </div>

      <div className="change-scroll">
        <section className="change-group">
          <header className="change-head">
            <span>
              工作区 <em>{pendingFiles.length}</em>
            </span>
            {pendingFiles.length > 0 && (
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => stageFiles(pendingFiles.map((f) => f.path))}
              >
                全部暂存
              </button>
            )}
          </header>
          {pendingFiles.length === 0 && <div className="empty">工作区是干净的</div>}
          {pendingFiles.map((file) => (
            <ChangeRow
              key={`pending-${file.path}`}
              file={file}
              letter={file.x === '?' ? '?' : file.y}
              active={active?.path === file.path && active.mode !== 'staged'}
              actionLabel="暂存"
              disabled={busy}
              onSelect={() =>
                setActive({
                  path: file.path,
                  mode: file.x === '?' ? 'untracked' : 'worktree',
                  label: file.path,
                })
              }
              onAction={() => stageFiles([file.path])}
            />
          ))}
        </section>

        <section className="change-group">
          <header className="change-head">
            <span>
              暂存区 <em>{stagedFiles.length}</em>
            </span>
            {stagedFiles.length > 0 && (
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() => unstageFiles(stagedFiles.map((f) => f.path))}
              >
                全部取消
              </button>
            )}
          </header>
          {stagedFiles.length === 0 && <div className="empty">还没有文件进入暂存区</div>}
          {stagedFiles.map((file) => (
            <ChangeRow
              key={`staged-${file.path}`}
              file={file}
              letter={file.x}
              active={active?.path === file.path && active.mode === 'staged'}
              actionLabel="取消"
              disabled={busy}
              onSelect={() => setActive({ path: file.path, mode: 'staged', label: file.path })}
              onAction={() => unstageFiles([file.path])}
            />
          ))}
        </section>
      </div>

      {!identity.ready ? (
        <div className="identity-box">
          <div className="identity-title">先告诉 Git 你是谁</div>
          <p className="identity-desc">每次提交都会记下作者。填一次，以后所有仓库都会用它。</p>
          <input
            className="commit-input"
            value={name}
            placeholder="你的名字，例如 张三"
            onChange={(event) => setName(event.target.value)}
          />
          <input
            className="commit-input"
            value={email}
            placeholder="你的邮箱，建议用 GitHub 注册邮箱"
            onChange={(event) => setEmail(event.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary commit-btn"
            disabled={busy || !name.trim() || !email.trim()}
            onClick={saveIdentity}
          >
            保存
          </button>
        </div>
      ) : (
        <div className="commit-box">
          <input
            className="commit-input"
            value={summary}
            placeholder="提交信息：这次改了什么？（必填）"
            onChange={(event) => setSummary(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && canCommit) doCommit()
            }}
          />
          <textarea
            className="commit-textarea"
            value={description}
            rows={2}
            placeholder="详细说明（可选）"
            onChange={(event) => setDescription(event.target.value)}
          />
          <div className="commit-actions">
            <span className="commit-hint">
              {stagedFiles.length === 0
                ? '先把文件放进暂存区，才能提交'
                : `${stagedFiles.length} 个文件将被提交 · Ctrl+Enter 提交`}
            </span>
            <button type="button" className="btn btn-primary commit-btn" disabled={!canCommit} onClick={doCommit}>
              提交
            </button>
          </div>
        </div>
      )}

      <div className="patch-box">
        {active ? (
          <DiffView patch={patch} />
        ) : (
          <div className="diff-empty">点上面任意一个文件，可以看到它具体改了哪几行。</div>
        )}
      </div>
    </>
  )
}

interface RowProps {
  file: StatusFile
  letter: string
  active: boolean
  actionLabel: string
  disabled: boolean
  onSelect: () => void
  onAction: () => void
}

function ChangeRow({ file, letter, active, actionLabel, disabled, onSelect, onAction }: RowProps) {
  const label = STATUS_LABEL[letter] ?? letter
  return (
    <div className={`change-item${active ? ' is-active' : ''}`}>
      <button type="button" className="change-main" onClick={onSelect} title={file.path}>
        <span className={`file-status status-${letter}`}>{label}</span>
        <span className="change-path">{file.path}</span>
        {file.origPath && <span className="change-origin">{file.origPath}</span>}
      </button>
      <button type="button" className="change-action" disabled={disabled} onClick={onAction}>
        {actionLabel}
      </button>
    </div>
  )
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
