import { useState } from 'react'
import type { PracticeState } from '../types'
import { PracticeTasks } from './PracticeTasks'

interface Props {
  state: PracticeState
  /** 这个练习仓库连着远程（第 1–7 章也有一个假远程） */
  hasUpstream?: boolean
  onRefresh: () => void
  onChoose: () => void
  onReveal: (file: string) => void
  onMark: (taskId: string, done: boolean) => void
  /** 展开/收起由外层控制（题目区高度是外层算的） */
  open?: boolean
  onToggle?: () => void
}

/**
 * 练习引导条：常驻在提交图上方。
 *
 * 练习时对话框是关着的，所以"为什么 / 怎么做"必须活在这个常驻条里，
 * 否则学生一边做事一边记不住指令。
 */
export function PracticeGuide({ state, hasUpstream, onRefresh, onChoose, onReveal, onMark, open = true, onToggle }: Props) {

  const done = state.tasks.filter((task) => task.done).length
  // 第 1–7 章只练本地操作，但仓库仍然连着远程，免得学生对"推送"毫无概念
  const showRemoteNote = hasUpstream && !state.scenarioId.startsWith('remote')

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
        <button type="button" className="ref-btn" onClick={() => onToggle?.()}>
          {open ? '收起' : '展开'}
        </button>
      </header>

      {open && (
        <div className="guide-body">
          <p className="guide-bg">{state.background}</p>
          <p className="guide-goal">这一关要达成：{state.goal}</p>
          {showRemoteNote && (
            <p className="guide-remote-note">
              这个仓库也连着一个<strong>假远程</strong>（origin）。你每提交一次，右上角都会显示
              「领先 origin/main 1 个提交」——真实项目里，这时候还得<b>推送</b>，队友才看得到。
              推送专门在第 8 章练，这里不用管。
            </p>
          )}
          <PracticeTasks tasks={state.tasks} onReveal={onReveal} onMark={onMark} />
        </div>
      )}
    </section>
  )
}
