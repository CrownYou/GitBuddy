import { useEffect, useRef } from 'react'
import type { CommandEntry } from '../types'

interface Props {
  entries: CommandEntry[]
  onClear: () => void
}

function formatTime(time: number): string {
  const date = new Date(time)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(
    date.getSeconds(),
  ).padStart(2, '0')}`
}

/**
 * 命令历史：把界面上每个写操作翻译成它实际执行的 git 命令。
 *
 * 目的是让学生把「点按钮」和「敲命令」对应起来——看得多了，命令行就不神秘了。
 */
export function CommandLog({ entries, onClear }: Props) {
  const listRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const node = listRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [entries])

  return (
    <section className="command-log">
      <header className="cmd-head">
        <span className="cmd-title">命令历史</span>
        <span className="cmd-sub">你点的每一步，实际执行的 git 命令</span>
        {entries.length > 0 && (
          <button type="button" className="ref-btn" onClick={onClear}>
            清空
          </button>
        )}
      </header>

      <div className="cmd-list" ref={listRef}>
        {entries.length === 0 && (
          <div className="cmd-empty">
            还没有执行写操作。试着暂存或提交一个文件，这里会立刻出现对应的命令。
          </div>
        )}
        {entries.map((entry) => (
          <div key={entry.id} className="cmd-row">
            <span className="cmd-time">{formatTime(entry.time)}</span>
            <div className="cmd-body">
              <code className="cmd-text">{entry.cmd}</code>
              {entry.note && <div className="cmd-note">{entry.note}</div>}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
