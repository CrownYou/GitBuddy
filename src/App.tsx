import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import brandIcon from '../assets/icon.svg'
import { api, initialRepo, shotAction, shotDialog, shotWelcome } from './api'
import { layoutGraph } from './graph'
import { CommitGraph } from './components/CommitGraph'
import { CommandLog } from './components/CommandLog'
import { ConflictPanel } from './components/ConflictPanel'
import { DetailPanel } from './components/DetailPanel'
import { Dialog } from './components/Dialog'
import { PracticeGuide } from './components/PracticeGuide'
import { PracticeTasks } from './components/PracticeTasks'
import { RemoteProgressBar, parseProgress, type RemoteProgress } from './components/RemoteProgress'
import { Sidebar } from './components/Sidebar'
import { SyncChip } from './components/SyncChip'
import { WorkingPanel } from './components/WorkingPanel'
import type {
  CommandEntry,
  Commit,
  CommitDetail,
  CredentialEntry,
  MergeAnalysis,
  PracticeScenario,
  PracticeState,
  RepoSnapshot,
} from './types'

const LAST_REPO_KEY = 'gitbuddy:lastRepo'
const GUIDE_HEIGHT_KEY = 'gitbuddy:guideHeight'
const ZOOM_KEY = 'gitbuddy:zoom'
const RECENT_KEY = 'gitbuddy:recent'
const CREATE_PARENT_KEY = 'gitbuddy:createParent'

/** 取出上一级目录（渲染进程没有 node 的 path，用字符串处理） */
function parentOf(target: string): string {
  const parts = target.split(/[\\/]/).filter(Boolean)
  parts.pop()
  if (parts.length === 0) return ''
  const joined = parts.join('\\')
  return /^[A-Za-z]:$/.test(joined) ? `${joined}\\` : joined
}

interface RecentRepo {
  path: string
  name: string
  openedAt: number
}

function readRecent(): RecentRepo[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter((item) => item && item.path) : []
  } catch {
    return []
  }
}

function baseName(target: string): string {
  const parts = target.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || target
}

function relativeTime(time: number): string {
  const diff = Date.now() - time
  const minute = 60 * 1000
  if (diff < minute) return '刚刚'
  if (diff < 60 * minute) return `${Math.floor(diff / minute)} 分钟前`
  if (diff < 24 * 60 * minute) return `${Math.floor(diff / (60 * minute))} 小时前`
  if (diff < 30 * 24 * 60 * minute) return `${Math.floor(diff / (24 * 60 * minute))} 天前`
  return new Date(time).toLocaleDateString('zh-CN')
}

type RightTab = 'changes' | 'commit'

/** 一次可撤销的操作 */
interface UndoEntry {
  id: string
  label: string
  destructive?: boolean
  run: () => Promise<void>
}

type BranchDialog =
  | { kind: 'create' }
  | { kind: 'delete'; name: string }
  | { kind: 'remote'; ref: string }
  | { kind: 'merge'; branch: string }
  | { kind: 'abort' }
  | { kind: 'clone' }
  | { kind: 'auth' }
  | { kind: 'practice' }
  | { kind: 'undo' }
  | { kind: 'undo-merge' }
  | { kind: 'open-repo' }
  | { kind: 'create-repo' }
  | { kind: 'set-remote' }
  | { kind: 'unrelated' }
  | { kind: 'revert'; sha: string; short: string; subject: string }
  | { kind: 'about' }
  | null

export default function App() {
  const [snapshot, setSnapshot] = useState<RepoSnapshot | null>(null)
  const [selected, setSelected] = useState<Commit | null>(null)
  const [detail, setDetail] = useState<CommitDetail | null>(null)
  const [activeFile, setActiveFile] = useState<string | null>(null)
  const [patch, setPatch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState<RightTab>('changes')
  const [gitVersion, setGitVersion] = useState('')

  const [dialog, setDialog] = useState<BranchDialog>(null)
  const [newBranch, setNewBranch] = useState('')
  const [switchAfterCreate, setSwitchAfterCreate] = useState(true)
  const [forceDelete, setForceDelete] = useState(false)
  const [noFf, setNoFf] = useState(false)
  const [mergeInfo, setMergeInfo] = useState<{
    loading: boolean
    analysis: MergeAnalysis | null
    error: string | null
  }>({ loading: false, analysis: null, error: null })

  const [cloneUrl, setCloneUrl] = useState('')
  const [cloneParent, setCloneParent] = useState('')
  const [cloneName, setCloneName] = useState('')
  const [authHost, setAuthHost] = useState('github.com')
  const [authUser, setAuthUser] = useState('')
  const [authToken, setAuthToken] = useState('')
  const [credentials, setCredentials] = useState<CredentialEntry[]>([])
  const [credHint, setCredHint] = useState<string | null>(null)
  const authTokenRef = useRef<HTMLInputElement | null>(null)
  const [recentRepos, setRecentRepos] = useState<RecentRepo[]>(() => readRecent())
  const [missingRepos, setMissingRepos] = useState<string[]>([])
  const [appInfo, setAppInfo] = useState<{
    version: string
    electron: string
    chrome: string
    documents: string
  } | null>(null)
  const [sponsorSrc, setSponsorSrc] = useState<string | null>(null)
  const [createParent, setCreateParent] = useState('')
  const [createName, setCreateName] = useState('')
  const [createReadme, setCreateReadme] = useState(true)
  const [createRemote, setCreateRemote] = useState('')
  const [remoteInput, setRemoteInput] = useState('')
  const [repoMenuOpen, setRepoMenuOpen] = useState(false)
  /** 正在做的远程操作（推送/拉取/克隆），有值就显示进度条 */
  const [remoteOp, setRemoteOp] = useState<string | null>(null)
  const [remoteProgress, setRemoteProgress] = useState<RemoteProgress | null>(null)

  const [undoStack, setUndoStack] = useState<UndoEntry[]>([])
  const [practiceScenarios, setPracticeScenarios] = useState<PracticeScenario[]>([])
  const [practiceState, setPracticeState] = useState<PracticeState | null>(null)
  /** 题目区的高度（拖动分隔条调整，null = 用默认上限） */
  const [guideHeight, setGuideHeight] = useState<number | null>(() => {
    const saved = Number(window.localStorage.getItem(GUIDE_HEIGHT_KEY))
    return Number.isFinite(saved) && saved > 0 ? saved : null
  })
  const dragRef = useRef<{ startY: number; startH: number } | null>(null)
  const [guideOpen, setGuideOpen] = useState(true)
  /** 拖动设定的上限；题目内容没这么高时，面板会自动缩到内容高度 */
  const guideMax = practiceState
    ? guideOpen
      ? (guideHeight ?? Math.round(window.innerHeight * 0.6))
      : 42
    : 0
  const dockRef = useRef<HTMLDivElement | null>(null)
  const [guideDock, setGuideDock] = useState(0)

  // 面板高度随内容走，量出实际高度给上面的提交图留位置
  useEffect(() => {
    const node = dockRef.current
    if (!node) {
      setGuideDock(0)
      return
    }
    const sync = () => setGuideDock(node.offsetHeight)
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(node)
    return () => observer.disconnect()
  }, [practiceState, guideOpen, guideMax])
  const [practicePath, setPracticePath] = useState('')
  const [practiceLabel, setPracticeLabel] = useState('')
  const [practiceLoading, setPracticeLoading] = useState(false)
  const [commands, setCommands] = useState<CommandEntry[]>([])
  const [zoom, setZoom] = useState(1)

  /** 当前打开的仓库路径，用来判断"换仓库了没有" */
  const currentDirRef = useRef<string | null>(null)

  // 截图专用：GITBUDDY_SHOT_DIALOG=create / merge:feature/api / practice …
  // 只在设置了环境变量时生效，正常使用不受影响
  useEffect(() => {
    if (!shotDialog) return
    const [kind, arg] = shotDialog.split(':')
    // 等仓库加载完再弹：否则弹窗会被"仓库已打开"的副作用关掉
    const timer = window.setTimeout(() => {
      if (kind === 'merge' && arg) {
        setNoFf(false)
        setDialog({ kind: 'merge', branch: arg })
        return
      }
      if (kind === 'repo-menu') {
        setRepoMenuOpen(true)
        return
      }
      if (kind === 'create-repo') {
        // 截图用：默认位置换成中性目录，避免出现 C:\Users\<用户名>
        setCreateParent(process.env.GITBUDDY_SHOT_CREATE_PARENT || 'C:\\GitBuddy截图')
        setDialog({ kind } as BranchDialog)
        return
      }
      const simple = ['create', 'practice', 'create-repo', 'clone', 'open-repo', 'about', 'set-remote']
      if (simple.includes(kind)) setDialog({ kind } as BranchDialog)
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [])


  // 推送 / 拉取 / 克隆的实时进度
  useEffect(() => {
    const off = api.onGitProgress((line) => {
      setRemoteProgress(parseProgress(line))
    })
    return off
  }, [])

  // 版本号只在「关于」里用，打开软件时取一次
  useEffect(() => {
    api
      .appInfo()
      .then((info) => setAppInfo(info))
      .catch(() => setAppInfo(null))
    api
      .sponsorImage()
      .then((src) => setSponsorSrc(src))
      .catch(() => setSponsorSrc(null))
  }, [])

  const dir = snapshot?.repo.toplevel ?? null
  const changedCount = snapshot ? snapshot.status.files.length : 0
  const currentBranch = snapshot?.status.branch || snapshot?.repo.branch || 'HEAD'

  useEffect(() => {
    api
      .env()
      .then((env) => setGitVersion(env.gitVersion))
      .catch(() => setGitVersion(''))
  }, [])

  // 命令历史：启动时拉一次，之后由主进程推送
  useEffect(() => {
    let alive = true
    api
      .gitCommands()
      .then((list) => {
        if (alive) setCommands(list)
      })
      .catch(() => setCommands([]))
    const off = api.onGitCommand((entry) => {
      setCommands((prev) => [...prev, entry].slice(-120))
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  /* -------------------------------------------------------------- 字号 */

  const changeZoom = useCallback(
    (delta: number) => {
      const next =
        delta === 0 ? 1 : Math.min(1.8, Math.max(0.7, Math.round((zoom + delta) * 100) / 100))
      setZoom(next)
      api.setZoom(next)
      window.localStorage.setItem(ZOOM_KEY, String(next))
    },
    [zoom],
  )

  useEffect(() => {
    const saved = Number(window.localStorage.getItem(ZOOM_KEY) || '1')
    const initial = Number.isFinite(saved) && saved >= 0.7 && saved <= 1.8 ? saved : 1
    setZoom(initial)
    api.setZoom(initial)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.key === '=' || event.key === '+') {
        event.preventDefault()
        changeZoom(0.1)
      } else if (event.key === '-') {
        event.preventDefault()
        changeZoom(-0.1)
      } else if (event.key === '0') {
        event.preventDefault()
        changeZoom(0)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [changeZoom])

  useEffect(() => {
    if (!flash) return
    const timer = window.setTimeout(() => setFlash(null), 3200)
    return () => window.clearTimeout(timer)
  }, [flash])

  const reload = useCallback(
    async (selectHead = false) => {
      if (!dir) return null
      const snap = await api.openRepo(dir)
      setSnapshot(snap)
      setSelected((prev) => {
        if (selectHead) return snap.log[0] ?? null
        return prev && snap.log.some((commit) => commit.hash === prev.hash)
          ? prev
          : (snap.log[0] ?? null)
      })
      return snap
    },
    [dir],
  )

  const refreshSnapshot = useCallback(async () => {
    await reload(false)
  }, [reload])

  /** 记一条可撤销的操作，最多留 20 条 */
  const pushUndo = useCallback((entry: Omit<UndoEntry, 'id'>) => {
    setUndoStack((prev) =>
      [
        { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
        ...prev,
      ].slice(0, 20),
    )
  }, [])

  const openDir = useCallback(async (target: string, options: { silent?: boolean } = {}) => {
    setBusy(true)
    setError(null)
    try {
      const snap = await api.openRepo(target)
      // 换了仓库，旧的撤销记录不能再用了（它们记的是另一个仓库的提交号）
      setUndoStack((prev) => (currentDirRef.current && currentDirRef.current !== snap.repo.toplevel ? [] : prev))
      currentDirRef.current = snap.repo.toplevel
      setSnapshot(snap)
      setSelected(snap.log[0] ?? null)
      setActiveFile(null)
      setPatch('')
      setTab(snap.status.files.length > 0 ? 'changes' : 'commit')
      window.localStorage.setItem(LAST_REPO_KEY, snap.repo.toplevel)
      // 记进"最近打开"：同一个路径只留一条，最新的排最前
      const entry: RecentRepo = {
        path: snap.repo.toplevel,
        name: baseName(snap.repo.toplevel),
        openedAt: Date.now(),
      }
      setRecentRepos((prev) => {
        const next = [entry, ...prev.filter((item) => item.path !== entry.path)].slice(0, 12)
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
        return next
      })
    } catch (err) {
      // 启动时自动恢复失败不该弹红框：那多半是上次的仓库被移动/删了
      if (!options.silent) setError(toMessage(err))
      setSnapshot(null)
      return false
    } finally {
      setBusy(false)
    }
    return true
  }, [])

  const pick = useCallback(async () => {
    try {
      const picked = await api.pickRepo()
      if (picked) await openDir(picked)
    } catch (err) {
      setError(toMessage(err))
    }
  }, [openDir])

  // 仓库菜单：Esc 关闭
  useEffect(() => {
    if (!repoMenuOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setRepoMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [repoMenuOpen])

  // 「新建仓库」打开时如果还没有位置，等 appInfo 回来补一个默认值（文档目录）
  useEffect(() => {
    if (dialog?.kind !== 'create-repo' || createParent || !appInfo?.documents) return
    setCreateParent(window.localStorage.getItem(CREATE_PARENT_KEY) || appInfo.documents)
  }, [dialog, createParent, appInfo])

  /** 打开「新建仓库」：位置默认取当前仓库的上一级，没有仓库就用「文档」 */
  const openCreateRepo = useCallback(() => {
    const fallback =
      window.localStorage.getItem(CREATE_PARENT_KEY) || appInfo?.documents || ''
    setCreateParent(dir ? parentOf(dir) : fallback)
    setCreateName('')
    setCreateReadme(true)
    setCreateRemote('')
    setDialog({ kind: 'create-repo' })
  }, [dir, appInfo])

  const openClone = useCallback(() => {
    setCloneUrl('')
    setCloneName('')
    setDialog({ kind: 'clone' })
  }, [])

  /** 事后再给仓库配远程（或改地址） */
  const saveRemote = useCallback(async () => {
    if (!dir || !remoteInput.trim()) return
    setBusy(true)
    setError(null)
    try {
      await api.setRemote(dir, remoteInput.trim())
      setDialog(null)
      await reload(true)
      setFlash(snapshot?.repo.remoteUrl ? '远程地址已更新' : '已关联远程仓库')
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [dir, remoteInput, reload, snapshot])

  const submitCreateRepo = useCallback(async () => {
    if (!createParent || !createName.trim()) return
    setBusy(true)
    setError(null)
    try {
      const result = await api.createRepo(createParent, createName.trim(), {
        readme: createReadme,
      })
      window.localStorage.setItem(CREATE_PARENT_KEY, createParent)
      setDialog(null)
      await openDir(result.dir)

      let remoteNote = ''
      if (createRemote.trim()) {
        try {
          await api.setRemote(result.dir, createRemote.trim())
          remoteNote = '，并已关联远程仓库'
          if (result.committed) {
            try {
              await api.pushRemote(result.dir)
              await openDir(result.dir)
              remoteNote = '，已关联远程并推送成功'
            } catch (pushError) {
              remoteNote = '，已关联远程（但推送失败：配好令牌后点「推送」再试）'
              console.warn('push after create failed', pushError)
            }
          }
        } catch (remoteError) {
          setError(`仓库已建好，但关联远程失败：${toMessage(remoteError)}`)
          return
        }
      }

      if (result.needIdentity) {
        setFlash(`仓库已建好${remoteNote}。因为还没设置名字和邮箱，第一次提交留给你自己完成。`)
      } else if (result.committed) {
        setFlash(`仓库已建好，并完成了第一次提交${remoteNote}`)
      } else {
        setFlash(`空仓库已建好${remoteNote}，可以开始放文件了`)
      }
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [createParent, createName, createReadme, createRemote, openDir])

  /** 点「打开仓库」：有历史就先列出来，没有才直接弹系统选择器 */
  const openRepo = useCallback(() => {
    if (recentRepos.length === 0) {
      void pick()
      return
    }
    setDialog({ kind: 'open-repo' })
  }, [recentRepos, pick])

  const forgetRecent = useCallback((target: string) => {
    setRecentRepos((prev) => {
      const next = prev.filter((item) => item.path !== target)
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next))
      return next
    })
  }, [])

  // 打开"最近仓库"弹窗时，先看看哪些文件夹已经不存在了
  useEffect(() => {
    if (dialog?.kind !== 'open-repo') return
    let alive = true
    Promise.all(recentRepos.map((item) => api.pathExists(item.path).catch(() => false)))
      .then((results) => {
        if (!alive) return
        setMissingRepos(recentRepos.filter((_, index) => !results[index]).map((item) => item.path))
      })
      .catch(() => {
        if (alive) setMissingRepos([])
      })
    return () => {
      alive = false
    }
  }, [dialog, recentRepos])

  const refresh = useCallback(() => {
    if (dir) void openDir(dir)
  }, [dir, openDir])

  const handleCommitted = useCallback(async () => {
    if (!dir) return
    try {
      const snap = await api.openRepo(dir)
      setSnapshot(snap)
      setSelected(snap.log[0] ?? null)
      setTab('commit')
      setFlash('提交成功，已经出现在上面的提交图里')
    } catch (err) {
      setError(toMessage(err))
    }
  }, [dir])

  // 启动：优先恢复上次的仓库；没有或打不开，就准备一个示例仓库
  useEffect(() => {
    let alive = true
    if (shotWelcome) return  // 截图用：停在欢迎页
    const start = initialRepo ?? window.localStorage.getItem(LAST_REPO_KEY)
    const boot = async () => {
      if (start && (await openDir(start, { silent: true }))) return
      if (!alive) return
      if (start) window.localStorage.removeItem(LAST_REPO_KEY)
      try {
        const demo = await api.ensureDemo()
        if (!alive) return
        await openDir(demo, { silent: true })
        // 造示例仓库的 git 命令不该出现在「命令历史」里
        if (alive) setCommands([])
      } catch {
        // 示例仓库也建不出来就停在欢迎页，用户可以自己选仓库
      }
    }
    void boot()
    return () => {
      alive = false
    }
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

  /* ------------------------------------------------------------ 分支操作 */

  const handleSwitchBranch = useCallback(
    async (name: string) => {
      if (!dir) return
      const previous = snapshot?.status.branch
      setBusy(true)
      try {
        await api.switchBranch(dir, name)
        await reload(true)
        if (previous) {
          pushUndo({
            label: `切换到 ${name}`,
            run: async () => {
              await api.switchBranch(dir, previous)
              await reload(true)
            },
          })
        }
        setFlash(`已切换到 ${name}`)
      } catch (err) {
        setError(toMessage(err))
      } finally {
        setBusy(false)
      }
    },
    [dir, reload, snapshot, pushUndo],
  )

  const handleCreateBranch = useCallback(async () => {
    if (!dir) return
    const name = newBranch.trim()
    if (!name) return
    setBusy(true)
    try {
      await api.createBranch(dir, name, { switch: switchAfterCreate })
      setDialog(null)
      setNewBranch('')
      await reload(true)
      pushUndo({
        label: `新建分支 ${name}`,
        run: async () => {
          await api.deleteBranch(dir, name, true)
          await reload(true)
        },
      })
      setFlash(switchAfterCreate ? `已创建并切换到 ${name}` : `已创建分支 ${name}`)
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [dir, newBranch, switchAfterCreate, reload, pushUndo])

  const handleDeleteBranch = useCallback(async () => {
    if (!dir || dialog?.kind !== 'delete') return
    const name = dialog.name
    const target = snapshot?.branches.find((branch) => branch.name === name)
    setBusy(true)
    try {
      await api.deleteBranch(dir, name, forceDelete)
      setDialog(null)
      setForceDelete(false)
      await reload(true)
      if (target?.hash) {
        pushUndo({
          label: `删除分支 ${name}`,
          run: async () => {
            await api.createBranch(dir, name, { from: target.hash, switch: false })
            await reload(true)
          },
        })
      }
      setFlash(`已删除分支 ${name}`)
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [dir, dialog, forceDelete, reload, snapshot, pushUndo])

  const handleCheckoutRemote = useCallback(async () => {
    if (!dir || dialog?.kind !== 'remote') return
    const ref = dialog.ref
    setBusy(true)
    try {
      const result = await api.checkoutRemote(dir, ref)
      setDialog(null)
      await reload(true)
      setFlash(
        result.created
          ? `已在本地创建 ${result.name}，并跟踪 ${ref}`
          : `本地已存在 ${result.name}，已切换过去`,
      )
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [dir, dialog, reload])

  // 打开合并对话框时先做一次预检，告诉用户会发生什么（以及有没有冲突）
  useEffect(() => {
    if (dialog?.kind !== 'merge' || !dir) return
    let alive = true
    setMergeInfo({ loading: true, analysis: null, error: null })
    api
      .mergeAnalysis(dir, dialog.branch)
      .then((analysis) => {
        if (alive) setMergeInfo({ loading: false, analysis, error: null })
      })
      .catch((err) => {
        if (alive) setMergeInfo({ loading: false, analysis: null, error: toMessage(err) })
      })
    return () => {
      alive = false
    }
  }, [dialog, dir])

  /** 还原一个提交：新增反向提交，历史不消失，推过的也能安全撤 */
  const doRevert = useCallback(async () => {
    if (!dir || dialog?.kind !== 'revert') return
    setBusy(true)
    setError(null)
    try {
      const result = await api.revertCommit(dir, dialog.sha)
      setDialog(null)
      await reload(true)
      setFlash(
        result.conflicted
          ? '改动有冲突：右侧冲突面板里选一个版本，再点「完成合并」'
          : '已生成一条反向提交，确认没问题就可以推送',
      )
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [dir, dialog, reload])

  /** 用本地历史覆盖远程（两条不相干的历史时的一种选择） */
  const overwriteRemote = useCallback(async () => {
    if (!dir) return
    setBusy(true)
    setError(null)
    setRemoteOp('推送')
    try {
      await api.forcePush(dir)
      setDialog(null)
      await reload(true)
      setFlash('已用本地历史覆盖远程')
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setRemoteOp(null)
      setBusy(false)
    }
  }, [dir, reload])

  /** 合并两条不相干的历史 */
  const joinHistories = useCallback(async () => {
    if (!dir) return
    setBusy(true)
    setError(null)
    setRemoteOp('合并')
    try {
      const result = await api.mergeUnrelated(dir)
      setDialog(null)
      await reload(true)
      setFlash(result.conflicted ? '两条历史已经接上，接下来解决冲突' : '两条历史已合并，可以再推送一次')
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setRemoteOp(null)
      setBusy(false)
    }
  }, [dir, reload])

  const handleMerge = useCallback(
    async (allowConflicts: boolean) => {
      if (!dir || dialog?.kind !== 'merge') return
      const branch = dialog.branch
      setBusy(true)
      try {
        const result = await api.mergeBranch(dir, branch, { noFf, allowConflicts })
        setDialog(null)
        await reload(true)
        if (result.conflicted) {
          setFlash('合并停在冲突状态，右边逐个选一下版本')
          return
        }
        if (!result.merged) {
          setFlash(result.message || '没有需要合并的内容')
        } else if (result.fastForward) {
          setFlash(`已快进合并 ${branch}，历史保持一条直线`)
        } else {
          setFlash(`已合并 ${branch}，图上多了一个合并提交`)
        }
        if (result.merged) {
          const before = await api.revParse(dir, 'ORIG_HEAD')
          if (before) {
            pushUndo({
              label: `合并 ${branch}`,
              destructive: true,
              run: async () => {
                await api.resetTo(dir, before, 'hard')
                await reload(true)
              },
            })
          }
        }
      } catch (err) {
        setError(toMessage(err))
      } finally {
        setBusy(false)
      }
    },
    [dir, dialog, noFf, reload, pushUndo],
  )

  const handleMergeCompleted = useCallback(async () => {
    if (!dir) return
    try {
      const snap = await api.openRepo(dir)
      setSnapshot(snap)
      setSelected(snap.log[0] ?? null)
      setTab('commit')
      const before = await api.revParse(dir, 'ORIG_HEAD')
      if (before) {
        pushUndo({
          label: '完成合并',
          destructive: true,
          run: async () => {
            await api.resetTo(dir, before, 'hard')
            await reload(true)
          },
        })
      }
      setFlash('合并完成，图上多了一个合并提交')
    } catch (err) {
      setError(toMessage(err))
    }
  }, [dir, pushUndo, reload])

  const handleAbortMerge = useCallback(async () => {    if (!dir) return
    setBusy(true)
    try {
      await api.abortMerge(dir)
      setDialog(null)
      await reload(true)
      setFlash('已中止合并，仓库回到合并前的样子')
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [dir, reload])

  /** 合并完才发现合错了：把 HEAD 退回到合并提交的第一个父提交 */
  const handleUndoMerge = useCallback(async () => {
    if (!dir || !detail) return
    setBusy(true)
    try {
      await api.resetTo(dir, `${detail.hash}^`, 'hard')
      setDialog(null)
      await reload(true)
      setFlash('已撤销这次合并，回到合并前的状态')
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [dir, detail, reload])

  /* -------------------------------------------------------------- 远程 */

  const openAuth = useCallback(async (host: string) => {
    setAuthHost(host || 'github.com')
    setAuthUser('')
    setAuthToken('')
    setDialog({ kind: 'auth' })
    try {
      setCredentials(await api.credentialsList())
    } catch {
      setCredentials([])
    }
  }, [])

  /** 只把远程的新提交信息取回来，不动本地任何东西（git fetch） */
  const checkRemote = useCallback(async () => {
    if (!dir) return
    setBusy(true)
    setError(null)
    setRemoteProgress(null)
    setRemoteOp('检查远程')
    try {
      await api.fetchRemote(dir)
      await reload(true)
      setFlash('已向远程确认最新状态（git fetch，没有改动你的工作区）')
    } catch (err) {
      const message = toMessage(err)
      setError(message)
      if (/Authentication failed|could not read Username|terminal prompts disabled|403/i.test(message)) {
        const host = snapshot?.repo.remoteUrl ? hostOfUrl(snapshot.repo.remoteUrl) : 'github.com'
        void openAuth(host || 'github.com')
      }
    } finally {
      setRemoteOp(null)
      setBusy(false)
    }
  }, [dir, reload, snapshot, openAuth])

  const runRemote = useCallback(
    async (action: 'pull' | 'push') => {
      if (!dir) return
      setBusy(true)
      setError(null)
      setRemoteProgress(null)
      setRemoteOp(action === 'pull' ? '拉取' : '推送')
      try {
        const result = action === 'pull' ? await api.pullRemote(dir) : await api.pushRemote(dir)
        await reload(true)
        setFlash(
          action === 'pull'
            ? '拉取完成'
            : result.setUpstream
              ? `已推送，并把 ${result.branch} 的上游设成 origin/${result.branch}`
              : '推送成功',
        )
      } catch (err) {
        const message = toMessage(err)
        // 推送被拒时先判断是不是"两条不相干的历史"，那种情况普通提示讲不清楚
        if (action === 'push' && /non-fast-forward|\[rejected\]/i.test(message)) {
          try {
            const relation = await api.remoteRelation(dir)
            if (relation.unrelated) {
              setDialog({ kind: 'unrelated' })
              return
            }
          } catch {
            // 查不出来就按普通错误处理
          }
        }
        setError(message)
        if (/Authentication failed|could not read Username|terminal prompts disabled|403/i.test(message)) {
          const host = snapshot?.repo.remoteUrl ? hostOfUrl(snapshot.repo.remoteUrl) : 'github.com'
          void openAuth(host || 'github.com')
        }
      } finally {
        setRemoteOp(null)
        setBusy(false)
      }
    },
    [dir, reload, snapshot, openAuth],
  )

  // 截图专用：GITBUDDY_SHOT_DIALOG=revert 时，用当前 HEAD 打开还原弹窗
  useEffect(() => {
    if (shotDialog !== 'revert' || !snapshot) return
    const head = snapshot.log[0]
    if (!head) return
    setDialog({ kind: 'revert', sha: head.hash, short: head.short, subject: head.subject })
  }, [shotDialog, snapshot])

  // 截图专用：GITBUDDY_SHOT_ACTION=pushfail 时自动推一次，把「推送被拒」的提示拍下来
  // 走的是和点按钮完全一样的 runRemote，这样拍到的就是真实行为
  useEffect(() => {
    if (shotAction !== 'pushfail' && shotAction !== 'push') return
    const timer = window.setTimeout(() => {
      if (currentDirRef.current) void runRemote('push')
    }, 2600)
    return () => window.clearTimeout(timer)
  }, [runRemote])

  useEffect(() => {
    if (dialog?.kind !== 'auth') return
    let alive = true
    api
      .credentialsList()
      .then((list) => {
        if (alive) setCredentials(list)
      })
      .catch(() => {
        if (alive) setCredentials([])
      })
    return () => {
      alive = false
    }
  }, [dialog])

  const saveCredential = useCallback(async () => {
    setBusy(true)
    try {
      await api.credentialsSave(authHost, authUser, authToken)
      setCredentials(await api.credentialsList())
      setAuthToken('')
      setCredHint(null)
      setFlash(`已保存 ${authHost} 的令牌（用系统加密存在本机）`)
    } catch (err) {
      setError(toMessage(err))
    } finally {
      setBusy(false)
    }
  }, [authHost, authUser, authToken])

  const removeCredential = useCallback(async (host: string) => {
    try {
      await api.credentialsRemove(host)
      setCredentials(await api.credentialsList())
    } catch (err) {
      setError(toMessage(err))
    }
  }, [])

  const doClone = useCallback(async () => {
    const url = cloneUrl.trim()
    const parent = cloneParent.trim()
    const name = cloneName.trim()
    if (!url || !parent || !name) return
    const target = `${parent.replace(/[\\/]+$/, '')}\\${name}`
    setBusy(true)
    setError(null)
    setRemoteProgress(null)
    setRemoteOp('克隆')
    try {
      await api.cloneRepo(url, target)
      setDialog(null)
      setCloneUrl('')
      setCloneName('')
      await openDir(target)
      setFlash('克隆完成')
    } catch (err) {
      const message = toMessage(err)
      setError(message)
      if (/Authentication failed|could not read Username|terminal prompts disabled|403/i.test(message)) {
        void openAuth(hostOfUrl(url) || 'github.com')
      }
    } finally {
      setRemoteOp(null)
      setBusy(false)
    }
  }, [cloneUrl, cloneParent, cloneName, openDir, openAuth])

  /* -------------------------------------------------------------- 撤销 */

  const runUndo = useCallback(async () => {
    const entry = undoStack[0]
    if (!entry) return
    setBusy(true)
    try {
      await entry.run()
      setUndoStack((prev) => prev.slice(1))
      setDialog(null)
      await reload(true)
      setFlash(`已撤销：${entry.label}`)
    } catch (err) {
      const message = toMessage(err)
      if (/Could not parse object|unknown revision/i.test(message)) {
        // 仓库被换过或场景重建过，这条记录已经没有意义了
        setUndoStack((prev) => prev.slice(1))
        setDialog(null)
        setError('这条撤销记录对应的提交已经不在仓库里了（可能换过仓库或重置过场景），已丢弃这条记录。')
      } else {
        setError(message)
      }
    } finally {
      setBusy(false)
    }
  }, [undoStack, reload])

  const requestUndo = useCallback(() => {
    if (undoStack.length === 0) return
    // 撤销是不可逆操作，哪怕是普通提交也先让用户看清要撤的是哪一步
    setDialog({ kind: 'undo' })
  }, [undoStack])

  /* -------------------------------------------------------------- 练习 */

  const loadPracticeState = useCallback(async (dir: string) => {
    try {
      setPracticeState(await api.practiceCheck(dir))
    } catch {
      setPracticeState(null)
    }
  }, [])

  useEffect(() => {
    if (!dir) {
      setPracticeState(null)
      return
    }
    let alive = true
    setPracticeLoading(true)
    api
      .practiceCheck(dir)
      .then((state) => {
        if (alive) setPracticeState(state)
      })
      .catch(() => {
        if (alive) setPracticeState(null)
      })
      .finally(() => {
        if (alive) setPracticeLoading(false)
      })
    return () => {
      alive = false
    }
  }, [dir, snapshot])

  useEffect(() => {
    if (dialog?.kind !== 'practice') return
    let alive = true
    api
      .practiceScenarios()
      .then((list) => {
        if (alive) setPracticeScenarios(list)
      })
      .catch(() => setPracticeScenarios([]))
    api
      .practiceDir()
      .then(async (info) => {
        if (!alive) return
        setPracticePath(info.dir)
        setPracticeLabel(info.label)
        try {
          const state = await api.practiceCheck(info.dir)
          if (alive) setPracticeState(state)
        } catch {
          if (alive) setPracticeState(null)
        }
      })
      .catch(() => setPracticeState(null))
    return () => {
      alive = false
    }
  }, [dialog])

  const startScenario = useCallback(
    async (id: string) => {
      setBusy(true)
      try {
        const result = await api.practiceBuild(id)
        setPracticePath(result.dir)
        setPracticeLabel(result.label)
        // 场景重建后，旧提交都不在了：命令历史和撤销栈都要清空
        setCommands([])
        setUndoStack([])
        currentDirRef.current = result.dir
        await openDir(result.dir)
        await loadPracticeState(result.dir)
        setFlash('练习场景已生成，按右边的任务一步步做')
      } catch (err) {
        setError(toMessage(err))
      } finally {
        setBusy(false)
      }
    },
    [openDir, loadPracticeState],
  )

  /** 打开任务对应的文件所在位置 */
  const revealTask = useCallback(
    async (file: string) => {
      const target = practicePath || dir
      if (!target) return
      try {
        const result = await api.revealPath(target, file)
        if (result && result.found === false) {
          setFlash(
            `${file} 现在不在这个仓库里（可能刚换过场景，或文件被删除/改名了）。已经帮你打开仓库文件夹。`,
          )
        }
      } catch (err) {
        setError(toMessage(err))
      }
    },
    [practicePath, dir],
  )

  /** 自动判定失败时的兜底：学生自己说"我已完成" */
  const markTask = useCallback(
    async (taskId: string, done: boolean) => {
      const target = practicePath || dir
      if (!target) return
      try {
        await api.practiceMark(target, taskId, done)
        await loadPracticeState(target)
        if (done) setFlash('已标记完成（手动）')
      } catch (err) {
        setError(toMessage(err))
      }
    },
    [practicePath, dir, loadPracticeState],
  )

  const layout = useMemo(() => layoutGraph(snapshot?.log ?? []), [snapshot])
  const selectedHash = selected?.hash ?? null

  const handleSelectCommit = useCallback((commit: Commit) => {
    setSelected(commit)
    setTab('commit')
  }, [])

  return (
    <div className="app">
      <header className="app-header">
        <button
          type="button"
          className="brand"
          title="关于 GitBuddy"
          onClick={() => setDialog({ kind: 'about' })}
        >
          <img className="brand-mark" src={brandIcon} alt="" />
          <span className="brand-name">GitBuddy</span>
        </button>
        {dir && (
          <div className="repo-path" title={dir}>
            {dir}
          </div>
        )}
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={undoStack.length === 0 || busy}
            title={undoStack[0] ? `撤销：${undoStack[0].label}` : '还没有可撤销的操作'}
            onClick={requestUndo}
          >
            撤销{undoStack.length > 0 ? ` ${undoStack.length}` : ''}
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            title="在沙盒仓库里练手"
            onClick={() => setDialog({ kind: 'practice' })}
          >
            练习
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            title="管理 GitHub / Gitee 的访问令牌"
            onClick={() =>
              void openAuth(
                snapshot?.repo.remoteUrl ? hostOfUrl(snapshot.repo.remoteUrl) || 'github.com' : 'github.com',
              )
            }
          >
            账号
          </button>
          <button type="button" className="btn btn-ghost" onClick={refresh} disabled={!dir || busy}>
            刷新
          </button>

          <div className="repo-menu-wrap">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              aria-haspopup="menu"
              aria-expanded={repoMenuOpen}
              onClick={() => setRepoMenuOpen((open) => !open)}
            >
              仓库
              <span className="caret">▾</span>
            </button>
            {repoMenuOpen && (
              <>
                <button
                  type="button"
                  className="repo-menu-backdrop"
                  aria-label="关闭菜单"
                  onClick={() => setRepoMenuOpen(false)}
                />
                <div className="repo-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRepoMenuOpen(false)
                      openRepo()
                    }}
                  >
                    打开仓库
                    <small>最近的仓库，或浏览文件夹</small>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRepoMenuOpen(false)
                      openCreateRepo()
                    }}
                  >
                    新建仓库
                    <small>相当于 git init，建一个空仓库</small>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setRepoMenuOpen(false)
                      openClone()
                    }}
                  >
                    克隆远程仓库
                    <small>从 GitHub / Gitee 拉一份下来</small>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {remoteOp && <RemoteProgressBar label={remoteOp} progress={remoteProgress} />}

      {error && (
        <button type="button" className="toast toast-error" onClick={() => setError(null)}>
          {error}
          <span className="toast-close">点击关闭</span>
        </button>
      )}

      {flash && (
        <button type="button" className="toast toast-ok" onClick={() => setFlash(null)}>
          {flash}
        </button>
      )}

      {snapshot ? (
        <main className="app-body">
          <Sidebar
            repo={snapshot.repo}
            status={snapshot.status}
            branches={snapshot.branches}
            commitCount={snapshot.log.length}
            onCreateBranch={() => {
              setNewBranch('')
              setSwitchAfterCreate(true)
              setDialog({ kind: 'create' })
            }}
            onSwitchBranch={handleSwitchBranch}
            onDeleteBranch={(name) => {
              setForceDelete(false)
              setDialog({ kind: 'delete', name })
            }}
            onCheckoutRemote={(ref) => setDialog({ kind: 'remote', ref })}
            onMergeBranch={(name) => {
              setNoFf(false)
              setDialog({ kind: 'merge', branch: name })
            }}
            onPull={() => void runRemote('pull')}
    onSetRemote={() => {
      setRemoteInput(snapshot?.repo.remoteUrl || '')
      setDialog({ kind: 'set-remote' })
    }}
            onPush={() => void runRemote('push')}
            busy={busy}
          />
          <section className="center" style={guideDock ? { paddingBottom: `${guideDock}px` } : undefined}>
            <div className="center-head">
              <span className="center-title">提交图</span>
              <span className="center-hint">
                {snapshot.log.length} 个提交 · 点一个提交看它改了什么 · 圆点是提交，线是父子关系 · 拖树形图右缘可调宽度
              </span>
              <SyncChip
                upstream={snapshot.status.upstream}
                ahead={snapshot.status.ahead}
                behind={snapshot.status.behind}
                hasRemote={Boolean(snapshot.repo.remoteUrl)}
                busy={busy}
                onCheck={() => void checkRemote()}
              />
            </div>
            <CommitGraph layout={layout} selected={selectedHash} onSelect={handleSelectCommit} />
            {practiceState && (
              <>
                <div
                  className="splitter"
                  title="拖动调整题目区高度（双击恢复默认）"
                  onPointerDown={(event) => {
                    const guide = (event.currentTarget.parentElement?.querySelector('.practice-guide') as HTMLElement) || null
                    dragRef.current = {
                      startY: event.clientY,
                      startH: guide?.offsetHeight ?? 320,
                    }
                    event.currentTarget.setPointerCapture(event.pointerId)
                  }}
                  onPointerMove={(event) => {
                    const drag = dragRef.current
                    if (!drag) return
                    const next = drag.startH + (drag.startY - event.clientY)
                    const max = Math.round(window.innerHeight * 0.82)
                    setGuideHeight(Math.max(150, Math.min(next, max)))
                  }}
                  onPointerUp={(event) => {
                    if (!dragRef.current) return
                    dragRef.current = null
                    event.currentTarget.releasePointerCapture(event.pointerId)
                    const guide = (event.currentTarget.parentElement?.querySelector('.practice-guide') as HTMLElement) || null
                    if (guide) window.localStorage.setItem(GUIDE_HEIGHT_KEY, String(Math.round(guide.offsetHeight)))
                  }}
                  onDoubleClick={() => {
                    setGuideHeight(null)
                    window.localStorage.removeItem(GUIDE_HEIGHT_KEY)
                  }}
                />
                <div className="guide-dock" ref={dockRef} style={{ maxHeight: `${guideMax}px` }}>
                  <PracticeGuide
                    state={practiceState}
                    hasUpstream={Boolean(snapshot.status.upstream)}
                    onRefresh={() => void loadPracticeState(snapshot.repo.toplevel)}
                    onChoose={() => setDialog({ kind: 'practice' })}
                    onReveal={(file) => void revealTask(file)}
                    onMark={(taskId, done) => void markTask(taskId, done)}
                    open={guideOpen}
                    onToggle={() => setGuideOpen((value) => !value)}
                  />
                </div>
              </>
            )}
            {!practiceState && practiceLoading && (
              <div className="practice-loading">正在读取练习进度……</div>
            )}
          </section>

          <aside className="detail">
            {snapshot.state.merging ? (
              <ConflictPanel
                dir={snapshot.repo.toplevel}
                state={snapshot.state}
                onRefresh={refreshSnapshot}
                onCompleted={handleMergeCompleted}
                onAbort={() => setDialog({ kind: 'abort' })}
                onError={(message) => setError(message)}
              />
            ) : (
              <div className="panel-content">
                <div className="panel-tabs">
                  <button
                    type="button"
                    className={`panel-tab${tab === 'changes' ? ' is-active' : ''}`}
                    onClick={() => setTab('changes')}
                  >
                    改动
                    {changedCount > 0 && <em>{changedCount}</em>}
                  </button>
                  <button
                    type="button"
                    className={`panel-tab${tab === 'commit' ? ' is-active' : ''}`}
                    onClick={() => setTab('commit')}
                  >
                    提交详情
                  </button>
                </div>

                {tab === 'changes' ? (
                  <WorkingPanel
                    dir={snapshot.repo.toplevel}
                    status={snapshot.status}
                    identity={snapshot.identity}
                    onRefresh={refreshSnapshot}
                    onCommitted={handleCommitted}
                    onError={(message) => setError(message)}
                    onUndo={pushUndo}
                  />
                ) : (
                  <DetailPanel
                    detail={detail}
                    activeFile={activeFile}
                    patch={patch}
                    onSelectFile={setActiveFile}
                    isHead={Boolean(detail && snapshot.repo.head === detail.hash)}
                    onUndoMerge={() => setDialog({ kind: 'undo-merge' })}
    onRevert={() =>
      detail &&
      setDialog({
        kind: 'revert',
        sha: detail.hash,
        short: detail.short,
        subject: detail.body.split('\n')[0] || '(没有提交说明)',
      })
    }
                  />
                )}
              </div>
            )}

            <CommandLog
              entries={commands}
              onClear={() => {
                void api.gitCommandsClear()
                setCommands([])
              }}
            />
          </aside>
        </main>
      ) : (
        <Welcome
          busy={busy}
          onPick={openRepo}
          onCreate={openCreateRepo}
          onClone={openClone}
        />
      )}

      {dialog?.kind === 'create' && (
        <Dialog
          title="新建分支"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !newBranch.trim()}
                onClick={handleCreateBranch}
              >
                创建
              </button>
            </>
          }
        >
          <p className="modal-tip">
            从当前分支 <code>{currentBranch}</code> 出发新建一条分支，相当于 <code>git branch</code>。
          </p>
          <p className="modal-tip">
            分支的作用是<strong>隔离一件事的改动</strong>：主线始终保持能跑，你的活在自己的线上慢慢做；
            做完合并回去，做砸了直接删掉，主线毫发无损。
          </p>
          <input
            className="commit-input"
            autoFocus
            value={newBranch}
            placeholder="新分支名，例如 feature/login"
            onChange={(event) => setNewBranch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && newBranch.trim() && !busy) void handleCreateBranch()
            }}
          />
          <label className="modal-check">
            <input
              type="checkbox"
              checked={switchAfterCreate}
              onChange={(event) => setSwitchAfterCreate(event.target.checked)}
            />
            创建后立即切换过去（git checkout -b）
          </label>
        </Dialog>
      )}

      {dialog?.kind === 'delete' && (
        <Dialog
          title="删除本地分支"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={handleDeleteBranch}>
                删除
              </button>
            </>
          }
        >
          <p className="modal-tip">
            要删除的是 <code>{dialog.name}</code>。如果它还有没合并进其它分支的提交，Git 会拒绝删除
            —— 这是保护机制，不是 bug。
          </p>
          <label className="modal-check">
            <input
              type="checkbox"
              checked={forceDelete}
              onChange={(event) => setForceDelete(event.target.checked)}
            />
            强制删除（未合并的提交会永久丢失）
          </label>
        </Dialog>
      )}

      {dialog?.kind === 'remote' && (
        <Dialog
          title="检出远程分支"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={handleCheckoutRemote}
              >
                检出
              </button>
            </>
          }
        >
          <p className="modal-tip">
            把 <code>{dialog.ref}</code> 检出到本地。如果本地还没有同名分支，会新建一个并跟踪它，
            相当于 <code>git checkout -b ... --track ...</code>。
          </p>
        </Dialog>
      )}

      {dialog?.kind === 'revert' && (
        <Dialog
          title="还原这个提交"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void doRevert()}>
                还原
              </button>
            </>
          }
        >
          <p className="modal-tip">
            对 <code>{dialog.short}</code>「{dialog.subject}」执行 <code>git revert {dialog.short}</code>。
          </p>
          <p className="modal-tip">
            它<strong>不会删掉历史</strong>，而是新增一条把这次改动抵消掉的提交。所以——
            <strong>已经推送到远程的提交也能安全还原</strong>，别人拉一下就行，不用强推。
          </p>
          <p className="modal-tip">
            和「撤销」的区别：撤销是<strong>把 HEAD 往回挪</strong>（历史被抹掉，只适合还没推送的提交）；
            还原是<strong>历史继续往前走</strong>，把内容退回去。
          </p>
          <p className="modal-tip">如果这次提交改的文件后来又被改过，可能会冲突，到时候在冲突面板里解决。</p>
        </Dialog>
      )}

      {dialog?.kind === 'unrelated' && (
        <Dialog
          title="两个仓库的历史对不上"
          onClose={() => setDialog(null)}
          footer={
            <button type="button" className="btn" onClick={() => setDialog(null)}>
              先不处理
            </button>
          }
        >
          <p className="modal-tip">
            这个本地仓库和远程仓库<strong>各自从零开始</strong>，第一个提交就不是同一个，Git 认为它们是
            两个不相干的仓库——所以普通推送永远是「快进不了」。
          </p>
          <p className="modal-tip">
            常见原因：远程仓库建好后，又在另一个文件夹里重新 <code>git init</code> 并推送过一次。
          </p>

          <div className="unrelated-options">
            <div className="unrelated-option">
              <div className="unrelated-head">
                <strong>用本地覆盖远程</strong>
                <span className="unrelated-tag is-warn">会改写远程</span>
              </div>
              <p>
                把远程变成和本地一模一样。适合「远程那份是早期的、内容本地都有」的情况。
                执行 <code>git push --force-with-lease</code>。
              </p>
              <p className="unrelated-risk">
                别人如果已经拉过远程，他们那边会报错，需要重新拉一次。团队协作前先说一声。
              </p>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void overwriteRemote()}>
                用本地覆盖远程
              </button>
            </div>

            <div className="unrelated-option">
              <div className="unrelated-head">
                <strong>合并两条历史</strong>
                <span className="unrelated-tag is-safe">一个提交都不丢</span>
              </div>
              <p>
                把远程那份接进来，两边提交都保留。执行{' '}
                <code>git pull --allow-unrelated-histories</code>，可能会产生冲突，解完再推送。
              </p>
              <p className="unrelated-risk">历史图里会出现两条并行的线，之后才合到一起。</p>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void joinHistories()}>
                合并两条历史
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {dialog?.kind === 'merge' && (
        <Dialog
          title="合并分支"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className={`btn ${(mergeInfo.analysis?.conflicts.length ?? 0) > 0 ? 'btn-danger' : 'btn-primary'}`}
                disabled={
                  busy ||
                  mergeInfo.loading ||
                  Boolean(mergeInfo.error) ||
                  !mergeInfo.analysis ||
                  mergeInfo.analysis.upToDate
                }
                onClick={() => void handleMerge((mergeInfo.analysis?.conflicts.length ?? 0) > 0)}
              >
                {(mergeInfo.analysis?.conflicts.length ?? 0) > 0 ? '仍然合并' : '合并'}
              </button>
            </>
          }
        >
          <p className="modal-tip">
            把 <code>{dialog.branch}</code> 合并进当前分支 <code>{currentBranch}</code>，相当于{' '}
            <code>git merge {dialog.branch}</code>。
          </p>

          {mergeInfo.loading && <div className="merge-state">正在检查会不会冲突……</div>}

          {mergeInfo.error && <div className="merge-state is-bad">{mergeInfo.error}</div>}

          {mergeInfo.analysis && (
            <>
              {mergeInfo.analysis.upToDate && (
                <div className="merge-state">当前分支已经包含它的全部提交，不需要合并。</div>
              )}

              {!mergeInfo.analysis.upToDate && mergeInfo.analysis.conflicts.length === 0 && (
                <div className="merge-state is-ok">
                  {mergeInfo.analysis.fastForward
                    ? '可以快进合并：历史会保持一条直线，不会产生合并提交。'
                    : '会产生一个合并提交：两边都有对方没有的内容，需要把两条历史接起来。'}
                </div>
              )}

              {mergeInfo.analysis.conflicts.length > 0 && (
                <div className="merge-state is-bad">
                  这 {mergeInfo.analysis.conflicts.length} 个文件会冲突，Git 不知道该听谁的：
                  <ul className="conflict-list">
                    {mergeInfo.analysis.conflicts.map((file) => (
                      <li key={file}>{file}</li>
                    ))}
                  </ul>
                  点「仍然合并」后，右边会出现冲突解决面板，逐个文件选一个版本。
                </div>
              )}

              {!mergeInfo.analysis.supported && (
                <div className="merge-state">
                  你的 Git 版本较老，无法预检冲突。合并可能会停在冲突状态。
                </div>
              )}
            </>
          )}

          <label className="modal-check">
            <input type="checkbox" checked={noFf} onChange={(event) => setNoFf(event.target.checked)} />
            总是生成合并提交（--no-ff，图上会多一条弯线）
          </label>
        </Dialog>
      )}

      {dialog?.kind === 'abort' && (
        <Dialog
          title="中止合并"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                继续解决
              </button>
              <button type="button" className="btn btn-danger" disabled={busy} onClick={handleAbortMerge}>
                中止合并
              </button>
            </>
          }
        >
          <p className="modal-tip">
            会执行 <code>git merge --abort</code>，把所有文件恢复到合并之前的样子。
            你刚才在冲突里做的选择和手动改动都会丢掉。
          </p>
        </Dialog>
      )}

      {dialog?.kind === 'create-repo' && (
        <Dialog
          title="新建仓库"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !createParent || !createName.trim()}
                onClick={() => void submitCreateRepo()}
              >
                创建仓库
              </button>
            </>
          }
        >
          <p className="modal-tip">
            在下面这个位置新建一个空的 Git 仓库，相当于 <code>git init</code>。
          </p>

          <div className="create-location">
            <span className="create-location-path" title={createParent}>
              {createParent || '还没选位置'}
            </span>
            <button
              type="button"
              className="ref-btn"
              disabled={busy}
              onClick={async () => {
                try {
                  const picked = await api.pickDirectory()
                  if (picked) setCreateParent(picked)
                } catch (err) {
                  setError(toMessage(err))
                }
              }}
            >
              选择文件夹…
            </button>
          </div>

          <input
            className="commit-input"
            value={createName}
            placeholder="仓库名，例如 my-first-project"
            onChange={(event) => setCreateName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void submitCreateRepo()
            }}
          />

          <label className="create-check">
            <input
              type="checkbox"
              checked={createReadme}
              onChange={(event) => setCreateReadme(event.target.checked)}
            />
            顺便创建 <code>README.md</code> 并做一次初始提交
          </label>

          <input
            className="commit-input"
            value={createRemote}
            placeholder="远程仓库地址（可选，例如 https://github.com/你/项目.git）"
            onChange={(event) => setCreateRemote(event.target.value)}
          />
          {createRemote.trim() && (
            <p className="modal-tip create-remote-hint">
              会执行 <code>git remote add origin …</code>
              {createReadme ? '，并在提交后尝试推送一次' : '；因为没建提交，先不推送'}。
              私有仓库需要先在「账号」里配好令牌。
            </p>
          )}

          <p className="modal-tip create-preview">
            {createParent && createName.trim() ? (
              <>
                完整路径：<code>{`${createParent.replace(/[\\/]+$/, '')}\\${createName.trim()}`}</code>
              </>
            ) : (
              '选好位置、填个名字，就能创建了。'
            )}
          </p>
        </Dialog>
      )}

      {dialog?.kind === 'set-remote' && (
        <Dialog
          title={snapshot?.repo.remoteUrl ? '修改远程地址' : '关联远程仓库'}
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !remoteInput.trim()}
                onClick={() => void saveRemote()}
              >
                保存
              </button>
            </>
          }
        >
          <p className="modal-tip">
            {snapshot?.repo.remoteUrl
              ? '改完之后，推送和拉取就会用新地址。'
              : '填上远程仓库地址，本地这个仓库就能和 GitHub / Gitee 上的那份连起来。'}
          </p>
          <input
            className="commit-input"
            value={remoteInput}
            placeholder="https://github.com/你/项目.git"
            onChange={(event) => setRemoteInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void saveRemote()
            }}
          />
          <p className="modal-tip">
            地址从网页上的「Clone」按钮复制。私有仓库需要先在顶部「账号」里配好令牌。
            <br />
            保存后不会自动推送——点左栏「远程仓库」的「推送」即可（第一次会自动建立上游分支）。
          </p>
        </Dialog>
      )}

      {dialog?.kind === 'open-repo' && (
        <Dialog
          title="打开仓库"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setDialog(null)
                  void pick()
                }}
              >
                浏览文件夹…
              </button>
            </>
          }
        >
          <p className="modal-tip">最近打开过的仓库，点一行直接进去。</p>

          <div className="recent-list">
            {recentRepos.length === 0 && <div className="empty">还没有打开过仓库</div>}
            {recentRepos.map((item) => {
              const missing = missingRepos.includes(item.path)
              return (
                <div key={item.path} className={`recent-row${missing ? ' is-missing' : ''}`}>
                  <button
                    type="button"
                    className="recent-main"
                    disabled={missing || busy}
                    onClick={() => {
                      setDialog(null)
                      void openDir(item.path)
                    }}
                  >
                    <span className="recent-name">{item.name}</span>
                    <span className="recent-time">
                      {missing ? '文件夹已不存在' : relativeTime(item.openedAt)}
                    </span>
                    <span className="recent-path" title={item.path}>
                      {item.path}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="ref-btn"
                    title="从列表里移除（不会删文件）"
                    onClick={() => forgetRecent(item.path)}
                  >
                    移除
                  </button>
                </div>
              )
            })}
          </div>
        </Dialog>
      )}

      {dialog?.kind === 'clone' && (
        <Dialog
          title="克隆仓库"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !cloneUrl.trim() || !cloneParent.trim() || !cloneName.trim()}
                onClick={doClone}
              >
                {busy ? '克隆中……' : '开始克隆'}
              </button>
            </>
          }
        >
          <p className="modal-tip">把远程仓库整个下载到本地，相当于 <code>git clone</code>。</p>
          <input
            className="commit-input"
            autoFocus
            value={cloneUrl}
            placeholder="仓库地址，例如 https://github.com/用户名/仓库.git"
            onChange={(event) => {
              const url = event.target.value
              setCloneUrl(url)
              const guessed = guessRepoName(url)
              if (guessed) setCloneName(guessed)
            }}
          />
          <div className="form-row">
            <input
              className="commit-input"
              value={cloneParent}
              placeholder="保存在哪个文件夹"
              onChange={(event) => setCloneParent(event.target.value)}
            />
            <button
              type="button"
              className="btn btn-small"
              onClick={async () => {
                const picked = await api.pickDirectory()
                if (picked) setCloneParent(picked)
              }}
            >
              选择
            </button>
          </div>
          <input
            className="commit-input"
            value={cloneName}
            placeholder="文件夹名"
            onChange={(event) => setCloneName(event.target.value)}
          />
          <p className="modal-tip">私有仓库要先用右上角「账号」配一个 Token。</p>
        </Dialog>
      )}

      {dialog?.kind === 'auth' && (
        <Dialog
          title="账号令牌"
          wide
          onClose={() => {
            setDialog(null)
            setCredHint(null)
          }}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                关闭
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || !authHost.trim() || !authToken.trim()}
                onClick={saveCredential}
              >
                保存
              </button>
            </>
          }
        >
          <div className="token-layout">
            <div className="token-col">
              <details className="token-help" open>
                <summary>怎么获取令牌？</summary>

                <div className="token-provider">
                  <div className="token-provider-head">
                    <strong>GitHub</strong>
                    <button
                      type="button"
                      className="ref-btn"
                      onClick={() => void api.openExternal('https://github.com/settings/tokens')}
                    >
                      打开令牌页面
                    </button>
                  </div>
                  <ol>
                    <li>
                      头像 → Settings → Developer settings → Personal access tokens →{' '}
                      <b>Tokens (classic)</b>
                    </li>
                    <li>
                      点 <b>Generate new token (classic)</b>，过期时间随便选，勾选 <b>repo</b> 这一项
                    </li>
                    <li>
                      拉到底点 <b>Generate token</b>，复制 <code>ghp_</code> 开头的那串——
                      <b>离开页面就再也看不到了</b>
                    </li>
                    <li>
                      回到右边粘贴，用户名<b>留空</b>，域名填 <code>github.com</code>
                    </li>
                  </ol>
                </div>

                <div className="token-provider">
                  <div className="token-provider-head">
                    <strong>Gitee</strong>
                    <button
                      type="button"
                      className="ref-btn"
                      onClick={() =>
                        void api.openExternal('https://gitee.com/profile/personal_access_tokens')
                      }
                    >
                      打开令牌页面
                    </button>
                  </div>
                  <ol>
                    <li>设置 → 私人令牌 → 生成新令牌</li>
                    <li>
                      勾选 <b>projects</b>
                    </li>
                    <li>提交后复制那串字符（同样只显示一次）</li>
                    <li>
                      回到右边粘贴，用户名<b>必须填</b>（你的 Gitee 登录名），域名填{' '}
                      <code>gitee.com</code>
                    </li>
                  </ol>
                </div>

                <p className="token-note">
                  令牌等于密码：别发群里、别写进代码。如果泄露了，回上面同一个页面把它删掉即可。
                </p>
              </details>
            </div>

            <div className="token-col">
              <p className="modal-tip">
                GitHub 和 Gitee 都不接受账号密码推送，必须用 <strong>Token（访问令牌）</strong>。
                令牌只用系统加密存在这台电脑上，不会写进仓库。
              </p>

              <input
                className="commit-input"
                value={authHost}
                placeholder="网站域名，例如 github.com 或 gitee.com"
                onChange={(event) => setAuthHost(event.target.value)}
              />
              <input
                className="commit-input"
                value={authUser}
                placeholder="用户名（GitHub 可留空，Gitee 需要填）"
                onChange={(event) => setAuthUser(event.target.value)}
              />
              <input
                className="commit-input"
                type="password"
                value={authToken}
                placeholder="粘贴 Token"
                ref={authTokenRef}
                onChange={(event) => setAuthToken(event.target.value)}
              />

              {credHint && <div className="cred-hint">{credHint}</div>}

              {credentials.length > 0 && (
                <div className="cred-list">
                  <div className="cred-title">
                    令牌管理 <em>{credentials.length} 个站点</em>
                  </div>
                  {credentials.map((entry) => (
                    <div key={entry.host} className="cred-row">
                      <div className="cred-main">
                        <span className="cred-host">{entry.host}</span>
                        <span className="cred-user">{entry.username || '未填用户名'}</span>
                        <span className={`cred-badge${entry.encrypted ? ' is-safe' : ''}`}>
                          {entry.encrypted ? '已加密' : '未加密'}
                        </span>
                      </div>
                      <div className="cred-actions">
                        {entry.savedAt > 0 && (
                          <span className="cred-time">
                            {new Date(entry.savedAt).toLocaleDateString('zh-CN')} 保存
                          </span>
                        )}
                        <button
                          type="button"
                          className="ref-btn"
                          title="把这行填回上面的输入框，方便换一个新令牌"
                          onClick={() => {
                            setAuthHost(entry.host)
                            setAuthUser(entry.username)
                            setAuthToken('')
                            setCredHint(
                              `已填入 ${entry.host}，把新令牌粘贴到上面的输入框，再点「保存」`,
                            )
                            authTokenRef.current?.focus()
                          }}
                        >
                          填入
                        </button>
                        <button
                          type="button"
                          className="ref-btn danger"
                          onClick={() => void removeCredential(entry.host)}
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}

      {dialog?.kind === 'practice' && (
        <Dialog
          title="练习模式"
          wide
          onClose={() => setDialog(null)}
          footer={
            <>
              <button
                type="button"
                className="btn"
                title="在资源管理器里打开 docs 文件夹（课程大纲、使用说明都在里面）"
                onClick={() => {
                  void api.openDocsFolder().catch((err) => setError(toMessage(err)))
                }}
              >
                打开文档文件夹
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void loadPracticeState(practicePath)}
              >
                刷新进度
              </button>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                关闭
              </button>
            </>
          }
        >
          <div className="practice-layout">
            <div className="practice-left">
              <div className="practice-left-head">
                <span>选一个场景</span>
                <em>{practiceScenarios.length} 章</em>
              </div>

              <div className="scenario-list">
                {practiceScenarios.map((scenario) => (
                  <div
                    key={scenario.id}
                    className={`scenario-row${practiceState?.scenarioId === scenario.id ? ' is-current' : ''}`}
                  >
                    <div className="scenario-text">
                      <div className="scenario-title">
                        <span className="scenario-chapter">{scenario.chapter}</span>
                        {scenario.title}
                      </div>
                      <div className="scenario-summary">{scenario.summary}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busy}
                      onClick={() => void startScenario(scenario.id)}
                    >
                      {practiceState?.scenarioId === scenario.id ? '重做' : '开始'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="practice-right">
              {practiceState ? (
                <>
                  <div className="practice-current">
                    {practiceState.chapter} {practiceState.title}
                    <em>
                      {practiceState.tasks.filter((t) => t.done).length}/{practiceState.tasks.length}
                    </em>
                  </div>
                  <p className="guide-bg">{practiceState.background}</p>
                  <p className="guide-goal">这一关要达成：{practiceState.goal}</p>
                  <PracticeTasks
                    tasks={practiceState.tasks}
                    onReveal={(file) => void revealTask(file)}
                    onMark={(taskId, done) => void markTask(taskId, done)}
                  />
                </>
              ) : (
                <div className="merge-state">
                  左边选一个场景点「开始」，会生成对应的练习仓库并自动打开。
                  练习仓库在 <code>{practiceLabel || '.practice\\练习仓库'}</code>，点「开始」会重建它。
                </div>
              )}
            </div>
          </div>
        </Dialog>
      )}

      {dialog?.kind === 'about' && (
        <Dialog
          title="关于 GitBuddy"
          wide
          onClose={() => setDialog(null)}
          footer={
            <>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void api.openDocsFolder().catch((err) => setError(toMessage(err)))
                }}
              >
                打开文档文件夹
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setDialog({ kind: 'practice' })}
              >
                去练习
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setDialog(null)}>
                关闭
              </button>
            </>
          }
        >
          <div className="about-layout">
            <div className="about-main">
              <div className="about-head">
                <img className="about-logo" src={brandIcon} alt="" />
                <div>
                  <div className="about-name">GitBuddy</div>
                  <div className="about-version">
                    {appInfo
                      ? `v${appInfo.version} · Electron ${appInfo.electron} · Chromium ${appInfo.chrome}`
                      : '读取版本信息……'}
                  </div>
                </div>
              </div>

              <p className="about-lead">
                面向大学生的 Git 图形化学习工具。每一次点击都对应真实的 git 命令——
                做一步，就能在右下角「命令历史」里看到它执行了什么、为什么这么执行。
              </p>

              <ul className="about-points">
                <li>
                  <b>看得懂</b>　提交图按车道排布，合并、分叉、标签一眼看清；改动和提交详情分两个标签页，
                  点一下就知道这次提交动了哪几行。
                </li>
                <li>
                  <b>练得会</b>　内置 11 个分章沙盒（四层模型 → 冲突 → 推送拉取），在你自己电脑上造一个假仓库慢慢练，
                  做错也弄不坏真实项目。
                </li>
                <li>
                  <b>不出事</b>　提交前能预览；冲突有四种解法；每一步都能撤销；提交信息为空时直接拦住。
                </li>
                <li>
                  <b>连得上</b>　GitHub / Gitee 用 Token 推送，令牌用系统加密保存，不写进仓库。
                </li>
              </ul>

              <p className="about-note">
                配套文档：课程大纲（含分支、reset/revert 两个专题）、使用说明，都在 <code>docs</code> 文件夹里。
              </p>
            </div>

            <aside className="about-sponsor">
              <div className="sponsor-title">赞助作者</div>
              {sponsorSrc ? (
                <img className="sponsor-qr" src={sponsorSrc} alt="微信收款码" />
              ) : (
                <div className="sponsor-missing">
                  二维码数据校验失败或缺失，已停止显示。
                  <br />
                  （文件可能被改动过，请重新安装 GitBuddy）
                </div>
              )}
              <p className="sponsor-note">
                如果 GitBuddy 帮你少踩了几个坑，可以扫码请作者喝杯咖啡。
                <br />
                完全自愿，不影响任何功能，也不会有任何"赞助版"。
              </p>
            </aside>
          </div>
        </Dialog>
      )}

      {dialog?.kind === 'undo' && undoStack[0] && (
        <Dialog
          title="撤销操作"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className={undoStack[0].destructive ? 'btn btn-danger' : 'btn btn-primary'}
                disabled={busy}
                onClick={() => void runUndo()}
              >
                确认撤销
              </button>
            </>
          }
        >
          <p className="modal-tip">
            撤销最近的一步：<strong>{undoStack[0].label}</strong>
            {undoStack.length > 1 && (
              <span className="undo-stack-note">
                （撤销栈里还有 {undoStack.length} 步，每点一次退一步）
              </span>
            )}
          </p>
          <p className="modal-tip">
            {undoStack[0].destructive
              ? '这一步会执行 git reset --hard，工作区里没提交的改动会一起丢掉，撤销之后无法再恢复。'
              : '这一步会执行 git reset --soft（或对应的反向操作），改动不会丢，会退回暂存区。'}
          </p>
        </Dialog>
      )}

      {dialog?.kind === 'undo-merge' && detail && (
        <Dialog
          title="撤销这次合并"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                取消
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={busy}
                onClick={() => void handleUndoMerge()}
              >
                确认撤销
              </button>
            </>
          }
        >
          <p className="modal-tip">
            会把分支退回到 <code>{detail.short}^</code>（合并前的那个提交），这次合并提交消失，
            被合并分支上的内容也不再出现在当前分支里。
          </p>
          <p className="modal-tip">
            执行的是 <code>git reset --hard</code>，工作区里没提交的改动会一起丢掉。
            <strong>如果这次合并已经推送到远程，撤销后要再推一次才能同步</strong>——强推会覆盖别人的提交，团队协作时先确认。
          </p>
        </Dialog>
      )}

      <footer className="status-bar">
        <span>{gitVersion ? `Git ${gitVersion}` : 'Git 版本未知'}</span>
        <span>{snapshot ? `${snapshot.log.length} 个提交` : '未打开仓库'}</span>

        <div className="zoom-box" title="界面缩放（Ctrl + / Ctrl - / Ctrl 0）">
          <button type="button" onClick={() => changeZoom(-0.1)} aria-label="缩小">
            −
          </button>
          <button type="button" className="zoom-value" onClick={() => changeZoom(0)}>
            {Math.round(zoom * 100)}%
          </button>
          <button type="button" onClick={() => changeZoom(0.1)} aria-label="放大">
            ＋
          </button>
        </div>

        <span className="status-tag">
          {snapshot && snapshot.identity.ready
            ? `以 ${snapshot.identity.name} 身份提交 · 当前 ${currentBranch}`
            : '阶段 2 · 暂存与提交'}
        </span>
      </footer>
    </div>
  )
}

function Welcome({
  busy,
  onPick,
  onCreate,
  onClone,
}: {
  busy: boolean
  onPick: () => void
  onCreate: () => void
  onClone: () => void
}) {
  return (
    <div className="welcome">
      <div className="welcome-card">
        <img className="welcome-logo" src={brandIcon} alt="" />
        <h1>GitBuddy</h1>
        <p className="welcome-sub">让「看不懂 Git」的人，第一次真正看懂</p>

        <div className="welcome-body">
          <div className="welcome-side">
            <p className="welcome-lead">
              一个把每次点击都翻译成真实 git 命令的桌面工具。
              <br />
              面向学生，也面向需要 Git 但一直没弄明白的开发者。
            </p>
            <ol className="welcome-steps">
              <li>
                <strong>看图</strong> 圆点是一次提交，线是「谁从谁改出来的」，弯进去的线就是合并。
              </li>
              <li>
                <strong>点一下</strong> 右边立刻显示这次提交改了哪些文件、具体改了哪几行。
              </li>
              <li>
                <strong>看左边</strong> 三个区（工作区 → 暂存区 → 本地仓库）告诉你东西现在停在哪一步。
              </li>
            </ol>
            <div className="welcome-chips">
              <span className="welcome-chip is-blue">git 命令实时翻译</span>
              <span className="welcome-chip is-green">11 个练习沙盒</span>
              <span className="welcome-chip is-amber">可连 github、gitee</span>
            </div>
          </div>

          <div className="welcome-actions">
            <button
              type="button"
              className="btn btn-primary btn-lg welcome-action"
              onClick={onPick}
              disabled={busy}
            >
              打开仓库
            </button>
            <button type="button" className="btn btn-lg welcome-action" onClick={onCreate} disabled={busy}>
              新建仓库
            </button>
            <button type="button" className="btn btn-lg welcome-action" onClick={onClone} disabled={busy}>
              克隆远程仓库
            </button>
          </div>
        </div>

        <p className="welcome-tip">
          还没有仓库？打开一个已有的、新建一个空的，或者从 GitHub / Gitee 克隆一份下来。
        </p>
      </div>
    </div>
  )
}

function toMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

/** 从远程地址里取主机名 */
function hostOfUrl(url: string): string {
  if (!url) return ''
  const scp = /^[^@\s]+@([^:\s]+):/.exec(url)
  if (scp) return scp[1].toLowerCase()
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 从仓库地址猜一个文件夹名：.../user/repo.git → repo */
function guessRepoName(url: string): string {
  const cleaned = url.trim().replace(/[\\/]+$/, '').replace(/\.git$/, '')
  const parts = cleaned.split(/[\\/:]/)
  return parts[parts.length - 1] || ''
}
