import type { PracticeTask } from '../types'

interface Props {
  tasks: PracticeTask[]
}

export function PracticeTasks({ tasks }: Props) {
  return (
    <ol className="level-list">
      {tasks.map((task, index) => (
        <li key={task.id} className={task.done ? 'is-done' : ''}>
          <span className="level-mark">{task.done ? '✓' : index + 1}</span>
          <div className="level-text">
            <div className="level-title">{task.title}</div>
            <div className="task-line">
              <span className="task-label why">为什么</span>
              <span className="task-body">{task.why}</span>
            </div>
            <div className="task-line">
              <span className="task-label how">怎么做</span>
              <span className="task-body">{task.how}</span>
            </div>
          </div>
        </li>
      ))}
    </ol>
  )
}
