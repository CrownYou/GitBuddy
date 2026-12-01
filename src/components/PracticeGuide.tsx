import { useState } from 'react'
import type { PracticeState } from '../types'
import { PracticeTasks } from './PracticeTasks'

interface Props {
  state: PracticeState
  onRefresh: () => void
  onChoose: () => void
  onReveal: (file: string) => void
  onMark: (taskId: string, done: boolean) => void
}

/**
 * 练习引导条：常驻在提交图上方。
 *
 * 练习时对话框是关着的，所以"为什么 / 怎么做"必须活在这个常驻条里，
 * 否则学生一边做事一边记不住指令。
 */
export function PracticeGuide({ state, onRefresh, onChoose, onReveal, onMark }: Props) {
  const [open, setOpen] = useState(true)
  const done = state.tasks.filter((task) => task.done).length

  return (
    <section className={`practice-guide${open ? ' is-open' : ''}`}>
      <header className="guide-head">
        <span className="guide-chapter">{state.chapter}</span>
        <span className="guide-title">{state.title}</span>
        <span className="guide-progress">
          {done}/{state.tasks.length}
        </span>
        <button type="button" className="ref-btn" onClick={onRefresh}>
          刷新进度
        </button>
        <button type="button" className="ref-btn" onClick={onChoose}>
          换场景
        </button>
        <button type="button" className="ref-btn" onClick={() => setOpen((value) => !value)}>
          {open ? '收起' : '展开'}
        </button>
      </header>

      {open && (
        <div className="guide-body">
          <p className="guide-bg">{state.background}</p>
          <p className="guide-goal">这一关要达成：{state.goal}</p>
          <PracticeTasks tasks={state.tasks} onReveal={onReveal} onMark={onMark} />
        </div>
      )}
    </section>
  )
}
