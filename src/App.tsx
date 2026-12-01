import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, initialRepo } from './api'
import { layoutGraph } from './graph'
import { CommitGraph } from './components/CommitGraph'
import { DetailPanel } from './components/DetailPanel'
import { Sidebar } from './components/Sidebar'
import type { Commit, CommitDetail, RepoSnapshot } from './types'

const LAST_REPO_KEY = 'gitbuddy:lastRepo'

export default function App() {
  const [snapshot, setSnapshot] = useState<RepoSnapshot | null>(null)
  const [selected, setSelected] = useState<Commit | null>(null)
  const [detail, setDetail] = useState<CommitDetail | null>(null)
  const [activeFile, setActiveFile] = useState<string | null>(null)
  const [patch, setPatch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [gitVersion, setGitVersion] = useState('')

  const dir = snapshot?.repo.toplevel ?? null

  useEffect(() => {
    api
      .env()
      .then((env) => setGitVersion(env.gitVersion))
      .catch(() => setGitVersion(''))
  }, [])

  const openDir = useCallback(async (target: string) => {
    setBusy(true)
    setError(null)
    try {
      const snap = await api.openRepo(target)
      setSnapshot(snap)
      setSelected(snap.log[0] ?? null)
      setActiveFile(null)
      setPatch('')
      window.localStorage.setItem(LAST_REPO_KEY, snap.repo.toplevel)
    } catch (err) {
      setError(toMessage(err))
      setSnapshot(null)
    } finally {
      setBusy(false)
    }
  }, [])

  const pick = useCallback(async () => {
    try {
      const picked = await api.pickRepo()
      if (picked) await openDir(picked)
    } catch (err) {
      setError(toMessage(err))
    }
  }, [openDir])

  const refresh = useCallback(() => {
    if (dir) void openDir(dir)
  }, [dir, openDir])

  useEffect(() => {
    const start = initialRepo ?? window.localStorage.getItem(LAST_REPO_KEY)
    if (start) void openDir(start)
  }, [openDir])

  useEffect(() => {
    if (!dir || !selected) {
      setDetail(null)
      setPatch('')
      return
    }
    let alive = true
    setDetail(null)
    api
      .commitDetail(dir, selected.hash)
      .then((d) => {
        if (!alive) return
        setDetail(d)
        setActiveFile(d.files[0]?.path ?? null)
      })
      .catch((err) => {
        if (alive) setError(toMessage(err))
      })
    return () => {
      alive = false
    }
  }, [dir, selected])

  useEffect(() => {
    if (!dir || !selected || !activeFile) {
      setPatch('')
      return
    }
    let alive = true
    api
      .commitPatch(dir, selected.hash, activeFile)
      .then((text) => {
        if (alive) setPatch(text)
      })
      .catch((err) => {
        if (alive) setError(toMessage(err))
      })
    return () => {
      alive = false
    }
  }, [dir, selected, activeFile])

  const layout = useMemo(() => layoutGraph(snapshot?.log ?? []), [snapshot])
  const selectedHash = selected?.hash ?? null

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">🐟</span>
          <span className="brand-name">GitBuddy</span>
        </div>
        {dir && (
          <div className="repo-path" title={dir}>
            {dir}
          </div>
        )}
        <div className="header-actions">
          <button type="button" className="btn btn-ghost" onClick={refresh} disabled={!dir || busy}>
            刷新
          </button>
          <button type="button" className="btn btn-primary" onClick={pick} disabled={busy}>
            打开仓库
          </button>
        </div>
      </header>

      {error && (
        <button type="button" className="toast-error" onClick={() => setError(null)}>
          {error}
          <span className="toast-close">点击关闭</span>
        </button>
      )}

      {snapshot ? (
        <main className="app-body">
          <Sidebar
            repo={snapshot.repo}
            status={snapshot.status}
            branches={snapshot.branches}
            commitCount={snapshot.log.length}
          />
          <section className="center">
            <div className="center-head">
              <span className="center-title">提交图</span>
              <span className="center-hint">
                {snapshot.log.length} 个提交 · 点一个提交看它改了什么 · 圆点是提交，线是父子关系
              </span>
            </div>
            <CommitGraph layout={layout} selected={selectedHash} onSelect={setSelected} />
          </section>
          <DetailPanel
            detail={detail}
            activeFile={activeFile}
            patch={patch}
            onSelectFile={setActiveFile}
          />
        </main>
      ) : (
        <Welcome busy={busy} onPick={pick} />
      )}

      <footer className="status-bar">
        <span>{gitVersion ? `Git ${gitVersion}` : 'Git 版本未知'}</span>
        <span>{snapshot ? `${snapshot.log.length} 个提交` : '未打开仓库'}</span>
        <span className="status-tag">只读模式 · 阶段 1</span>
      </footer>
    </div>
  )
}

function Welcome({ busy, onPick }: { busy: boolean; onPick: () => void }) {
  return (
    <div className="welcome">
      <div className="welcome-card">
        <h1>GitBuddy</h1>
        <p className="welcome-lead">
          给大学生用的 Git 图形化学习工具。先把历史画出来，再一步步学会提交、分支、合并。
        </p>
        <button type="button" className="btn btn-primary btn-lg" onClick={onPick} disabled={busy}>
          打开一个 Git 仓库
        </button>
        <ol className="welcome-steps">
          <li>
            <strong>看图</strong> 圆点是一次提交，线是「谁是从谁改出来的」，弯进去的线就是合并。
          </li>
          <li>
            <strong>点一下</strong> 右边立刻显示这次提交改了哪些文件、具体改了哪几行。
          </li>
          <li>
            <strong>看左边</strong> 三个区（工作区 → 暂存区 → 本地仓库）告诉你东西现在停在哪一步。
          </li>
        </ol>
        <p className="welcome-tip">还没有仓库？随便选一个装了 Git 的文件夹就行。</p>
      </div>
    </div>
  )
}

function toMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}
