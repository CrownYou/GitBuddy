import type { PracticeTask } from '../types'

interface Props {
  tasks: PracticeTask[]
  /** 打开任务对应的文件/文件夹 */
  onReveal?: (file: string) => void
  /** 自动判定失败时的兜底：学生自己标记完成 */
  onMark?: (taskId: string, done: boolean) => void
}

/** 把 **加粗** 渲染成真正的加粗，顺便保留换行 */
function rich(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>
    }
    return <span key={i}>{part}</span>
  })
}

export function PracticeTasks({ tasks, onReveal, onMark }: Props) {
  return (
    <ol className="level-list">
      {tasks.map((task, index) => (
        <li key={task.id} className={task.done ? 'is-done' : ''}>
          <span className="level-mark">{task.done ? '✓' : index + 1}</span>
          <div className="level-text">
            <div className="level-title">
              {task.title}
              {task.done && task.manual && !task.auto && <span className="manual-tag">手动标记</span>}
            </div>
            <div className="task-line">
              <span className="task-label why">为什么</span>
              <span className="task-body">{rich(task.why)}</span>
            </div>
            <div className="task-line">
              <span className="task-label how">怎么做</span>
              <span className="task-body">{rich(task.how)}</span>
            </div>

            {!task.done && task.stuck && (
              <div className="task-stuck">
                <span className="task-label stuck">还没通过</span>
                <span className="task-body">{rich(task.stuck)}</span>
              </div>
            )}

            {(task.files?.length > 0 || onMark) && (
              <div className="task-actions">
                {onReveal &&
                  (task.files ?? (task.file ? [task.file] : [])).map((file) => (
                    <button key={file} type="button" className="ref-btn" onClick={() => onReveal(file)}>
                      {file.includes('.') ? `打开 ${file} 所在位置` : `打开 ${file} 文件夹`}
                    </button>
                  ))}
                {onMark && !task.done && (
                  <button type="button" className="ref-btn" onClick={() => onMark(task.id, true)}>
                    我已完成
                  </button>
                )}
                {onMark && task.done && task.manual && (
                  <button type="button" className="ref-btn" onClick={() => onMark(task.id, false)}>
                    取消手动标记
                  </button>
                )}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}
