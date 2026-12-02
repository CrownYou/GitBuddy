import { useEffect, useState } from 'react'

export interface RemoteProgress {
  /** 最近一次能识别出来的阶段，例如「上传」「下载」 */
  phase: string
  /** 0–100，识别不出来时是 null */
  percent: number | null
  /** 例如 1.23 MiB/s */
  speed: string
  /** 原始行，给不怕看英文的人 */
  text: string
}

const PHASES: Array<[RegExp, string]> = [
  [/^Enumerating objects/i, '统计对象'],
  [/^Counting objects/i, '统计对象'],
  [/^Compressing objects/i, '压缩对象'],
  [/^Writing objects/i, '上传'],
  [/^Receiving objects/i, '下载'],
  [/^Resolving deltas/i, '计算差异'],
  [/^Updating files|^Checking out files/i, '更新文件'],
  [/^Total\b/i, '打包完成'],
  [/^remote:/i, '远程'],
  [/^Cloning into/i, '准备克隆'],
  [/^Unpacking objects/i, '解包'],
]

/** 把 git 的一行进度输出翻译成界面要的东西 */
export function parseProgress(line: string): RemoteProgress {
  const percentMatch = /(\d{1,3})%/.exec(line)
  const percent = percentMatch ? Math.min(100, Number(percentMatch[1])) : null
  const speedMatch = /([\d.]+\s*(?:[KMGT]i?B)\/s)/i.exec(line)
  const speed = speedMatch ? speedMatch[1].replace(/\s+/g, ' ') : ''

  let phase = ''
  for (const [pattern, label] of PHASES) {
    if (pattern.test(line)) {
      phase = label
      break
    }
  }

  return { phase, percent, speed, text: line }
}

interface Props {
  /** 正在做什么：推送 / 拉取 / 克隆 / 检查远程 */
  label: string
  progress: RemoteProgress | null
}

export function RemoteProgressBar({ label, progress }: Props) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const startedAt = Date.now()
    setElapsed(0)
    const timer = window.setInterval(() => {
      setElapsed(Math.round((Date.now() - startedAt) / 1000))
    }, 500)
    return () => window.clearInterval(timer)
  }, [label])

  const percent = progress?.percent ?? null
  const phase = progress?.phase || ''
  const speed = progress?.speed || ''

  return (
    <section className="remote-progress" role="status" aria-live="polite">
      <div className="remote-progress-head">
        <span className="remote-progress-spinner" aria-hidden="true" />
        <span className="remote-progress-title">正在{label}…</span>
        <span className="remote-progress-time">{elapsed}s</span>
      </div>

      <div className={`remote-progress-track${percent === null ? ' is-indeterminate' : ''}`}>
        <div className="remote-progress-fill" style={{ width: percent === null ? '35%' : `${percent}%` }} />
      </div>

      <div className="remote-progress-meta">
        <span>
          {phase || '连接中'}
          {percent !== null ? ` ${percent}%` : ''}
        </span>
        {speed && <span className="remote-progress-speed">{speed}</span>}
      </div>

      {progress?.text && (
        <div className="remote-progress-raw" title={progress.text}>
          {progress.text}
        </div>
      )}
    </section>
  )
}
