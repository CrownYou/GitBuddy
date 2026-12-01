import { useEffect, useState } from 'react'
import { api } from '../api'
import type { ConflictStages, ConflictStrategy, RepoState } from '../types'

interface Props {
  dir: string
  state: RepoState
  onRefresh: () => Promise<void>
  onCompleted: () => Promise<void>
  onAbort: () => void
  onError: (message: string) => void
}

type View = 'working' | 'ours' | 'theirs' | 'base'

const VIEW_LABEL: Record<View, string> = {
  working: '冲突标记',
  ours: '我的（当前分支）',
  theirs: '他的（被合并的分支）',
  base: '共同祖先',
}

export function ConflictPanel({ dir, state, onRefresh, onCompleted, onAbort, onError }: Props) {
  const [active, setActive] = useState<string | null>(state.conflicted[0] ?? null)
  const [view, setView] = useState<View>('working')
  const [stages, setStages] = useState<ConflictStages | null>(null)
  const [message, setMessage] = useState(state.defaultMessage || '完成合并')
  const [busy, setBusy] = useState(false)
  /** 文件里还留着冲突标记时，先问一句 */
  const [forceFile, setForceFile] = useState<string | null>(null)

  useEffect(() => {
    if (state.conflicted.length === 0) {
      setActive(null)
      return
    }
    if (!active || !state.conflicted.includes(active)) setActive(state.conflicted[0])
  }, [state.conflicted, active])

  useEffect(() => {
    if (!active) {
      setStages(null)
      return
    }
    let alive = true
    api
      .conflictStages(dir, active)
      .then((result) => {
        if (alive) setStages(result)
      })
      .catch((error) => {
        if (alive) onError(toMessage(error))
      })
    return () => {
      alive = false
    }
  }, [dir, active, onError])

  const run = (action: () => Promise<void>) => {
    setBusy(true)
    action()
      .catch((error) => onError(toMessage(error)))
      .finally(() => setBusy(false))
  }

  const resolve = (strategy: ConflictStrategy, force = false) => {
    if (!active) return
    setBusy(true)
    api
      .resolveConflict(dir, active, strategy, force)
      .then(async (result) => {
        if (result && result.blocked === 'CONFLICT_MARKERS') {
          setForceFile(result.file || active)
          return
        }
        setForceFile(null)
        await onRefresh()
      })
      .catch((error) => onError(toMessage(error)))
      .finally(() => setBusy(false))
  }

  const commitMerge = () => {
    run(async () => {
      await api.completeMerge(dir, message)
      await onCompleted()
    })
  }

  const preview = stages
    ? view === 'working'
      ? stages.working
      : (stages[view] ?? '（这一侧没有内容，可能是文件被删除了）')
    : ''

  return (
    <>
      <div className="conflict-banner">
        <div>
          <strong>合并还没完成</strong>
          <span className="conflict-sub">
            {state.conflicted.length > 0
              ? `还有 ${state.conflicted.length} 个文件有冲突，逐个选一个版本。`
              : '冲突都处理完了，写条说明就能完成合并。'}
          </span>
        </div>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={onAbort}>
          中止合并
        </button>
      </div>

      {state.conflicted.length > 0 ? (
        <>
          <div className="conflict-files">
            {state.conflicted.map((file) => (
              <button
                key={file}
                type="button"
                className={`conflict-file${active === file ? ' is-active' : ''}`}
                onClick={() => setActive(file)}
              >
                <span className="file-status status-U">U</span>
                <span className="conflict-path" title={file}>
                  {file}
                </span>
              </button>
            ))}
          </div>

          <div className="conflict-toolbar">
            <button type="button" className="btn btn-small" disabled={busy || !active} onClick={() => resolve('ours')}>
              用我的
            </button>
            <button type="button" className="btn btn-small" disabled={busy || !active} onClick={() => resolve('theirs')}>
              用他的
            </button>
            <button type="button" className="btn btn-small" disabled={busy || !active} onClick={() => resolve('both')}>
              两个都要
            </button>
            <button
              type="button"
              className="btn btn-small"
              disabled={busy || !active}
              onClick={() => resolve('working')}
              title="你已经在外面改好了这个文件，直接把当前内容标记为已解决"
            >
              标记已解决
            </button>
          </div>

          <p className="conflict-hint">
            <strong>用我的</strong>= 整个文件采用当前分支的版本；<strong>用他的</strong>= 整个文件采用被合并分支的版本；
            <strong>两个都要</strong>= 两份内容原样拼在一起（只有"两边各加了一段互不相干的东西"时才合适，同一个函数拼两次会坏）。
            <br />
            <strong>标记已解决</strong>= <code>git add</code>：不改内容，只告诉 Git"这个文件我处理好了"。你在编辑器里改完再用它；
            全部文件标完后，还要点下面的<strong>完成合并</strong>才会真正产生合并提交。
          </p>

          {forceFile && (
            <div className="conflict-warn">
              <span>
                <strong>{forceFile}</strong> 里还留着 <code>&lt;&lt;&lt;&lt;&lt;&lt;&lt;</code> 冲突标记。
                直接标记会把这些标记一起提交上去，代码根本跑不了。建议先删掉它们，或者改用「用我的 / 用他的 / 两个都要」。
              </span>
              <div className="conflict-warn-actions">
                <button
                  type="button"
                  className="ref-btn"
                  onClick={() => {
                    void api.revealPath(dir, forceFile)
                  }}
                >
                  打开 {forceFile} 所在位置
                </button>
                <button type="button" className="ref-btn" onClick={() => setForceFile(null)}>
                  我去改
                </button>
                <button type="button" className="ref-btn danger" onClick={() => resolve('working', true)}>
                  仍然标记
                </button>
              </div>
            </div>
          )}

          <div className="conflict-views">
            {(Object.keys(VIEW_LABEL) as View[]).map((key) => (
              <button
                key={key}
                type="button"
                className={`conflict-view${view === key ? ' is-active' : ''}`}
                onClick={() => setView(key)}
              >
                {VIEW_LABEL[key]}
              </button>
            ))}
          </div>

          <div className="conflict-preview">
            <pre>{preview || '（空文件）'}</pre>
          </div>
        </>
      ) : (
        <div className="conflict-finish">
          <p className="modal-tip">
            所有冲突都解决了。下面这条说明会成为这次合并提交的标题，确认后合并就完成了。
          </p>
          <input
            className="commit-input"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="合并提交说明"
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !message.trim()}
            onClick={commitMerge}
          >
            完成合并
          </button>
        </div>
      )}
    </>
  )
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
