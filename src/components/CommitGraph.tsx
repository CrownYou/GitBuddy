import { useEffect, useRef, useState } from 'react'
import type { Commit } from '../types'
import { LANE_WIDTH, ROW_HEIGHT, edgePath, laneX, rowY, type GraphLayout } from '../graph'
import { Avatar } from './Avatar'
import { RefMark } from './RefMark'
import { api } from '../api'

interface Props {
  layout: GraphLayout
  selected: string | null
  onSelect: (commit: Commit) => void
}

const AUTHOR_COLUMN = 130

/** 图列最窄 40px，再窄连一个圆点都放不下 */
const MIN_COLUMN = 40
/** 右侧至少留这么多给提交说明，拖到尽头也不能把它挤没 */
const MIN_TEXT_AREA = 280
/** 没拖过时，图列最多占列表宽度的百分比 */
const DEFAULT_RATIO = 0.35
export function CommitGraph({ layout, selected, onSelect }: Props) {
  const { rows, laneCount } = layout
  const naturalWidth = laneCount * LANE_WIDTH + 20
  const totalHeight = rows.length * ROW_HEIGHT

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [containerWidth, setContainerWidth] = useState(0)
  const [customWidth, setCustomWidth] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    let alive = true
    api
      .settingsGet()
      .then((settings) => {
        if (!alive) return
        const saved = Number(settings.graphWidth)
        if (saved > 0) setCustomWidth(saved)
      })
      .catch(() => {
        // 读不到就用默认宽度
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const node = scrollRef.current
    if (!node) return
    const measure = () => setContainerWidth(node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // 容器还没测到宽度时先用自然宽度，量到后下一帧就回到上限内
  const maxAllowed = containerWidth
    ? Math.max(MIN_COLUMN, containerWidth - MIN_TEXT_AREA)
    : naturalWidth
  const defaultWidth = containerWidth
    ? Math.min(naturalWidth, Math.max(MIN_COLUMN, Math.round(containerWidth * DEFAULT_RATIO)))
    : naturalWidth
  const columnWidth = Math.round(
    Math.min(maxAllowed, Math.max(MIN_COLUMN, customWidth ?? defaultWidth)),
  )
  const clipped = naturalWidth > columnWidth

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = columnWidth
    setDragging(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    let latest = startWidth
    const onMove = (moveEvent: PointerEvent) => {
      const next = startWidth + (moveEvent.clientX - startX)
      latest = Math.round(Math.min(maxAllowed, Math.max(MIN_COLUMN, next)))
      setCustomWidth(latest)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      setDragging(false)
      void api.settingsSet({ graphWidth: latest }).catch(() => {
        // 存不了就算了，这次拖动仍然生效
      })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const resetWidth = () => {
    setCustomWidth(null)
    void api.settingsSet({ graphWidth: null }).catch(() => {
      // 忽略
    })
  }

  return (
    <div className="graph-scroll" ref={scrollRef}>
      <div className="graph-canvas" style={{ height: totalHeight }}>
        <div className="graph-viewport" style={{ width: columnWidth, height: totalHeight }}>
          <svg className="graph-svg" width={naturalWidth} height={totalHeight} aria-hidden="true">
            {rows.map((row, i) =>
              row.edges.map((edge, j) => (
                <path
                  key={`e-${i}-${j}`}
                  d={edgePath(i, row.lane, edge.toRow, edge.toLane)}
                  stroke={edge.color}
                  strokeWidth={2}
                  fill="none"
                  opacity={0.75}
                />
              )),
            )}
            {rows.map((row, i) => (
              <g key={`n-${row.commit.hash}`}>
                <circle
                  cx={laneX(row.lane)}
                  cy={rowY(i)}
                  r={selected === row.commit.hash ? 5.5 : 4.5}
                  fill={row.color}
                  stroke="#0e1116"
                  strokeWidth={2}
                />
                {row.commit.parents.length > 1 && (
                  <circle
                    cx={laneX(row.lane)}
                    cy={rowY(i)}
                    r={8}
                    fill="none"
                    stroke={row.color}
                    strokeWidth={1.2}
                    opacity={0.9}
                  />
                )}
              </g>
            ))}
          </svg>
        </div>

        <div className="graph-rows">
          {rows.map((row) => {
            const commit = row.commit
            return (
              <button
                key={commit.hash}
                type="button"
                className={`graph-row${selected === commit.hash ? ' is-selected' : ''}`}
                style={{ height: ROW_HEIGHT, paddingLeft: columnWidth }}
                onClick={() => onSelect(commit)}
                title={`${commit.short} · ${commit.subject}`}
              >
                <span className="row-subject">
                  {commit.refs.map((ref) => (
                    <span
                      key={`${ref.kind}-${ref.name}`}
                      className={`badge badge-${ref.kind}`}
                      title={ref.name}
                    >
                      <RefMark kind={ref.kind} size={7} />
                      {ref.name}
                    </span>
                  ))}
                  <span className="row-message">
                    {commit.subject || '(没有提交说明)'}
                  </span>
                </span>
                <span className="row-author" style={{ width: AUTHOR_COLUMN }}>
                  <Avatar name={commit.author} email={commit.email} size={18} />
                  <span className="row-author-name">{commit.author}</span>
                </span>
                <span className="row-date">{formatDate(commit.time)}</span>
                <span className="row-sha">{commit.short}</span>
              </button>
            )
          })}
        </div>

        <div
          className={`graph-resizer${dragging ? ' is-dragging' : ''}`}
          style={{ left: columnWidth }}
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整树形图宽度"
          title={
            clipped
              ? '树形图被裁掉了，往右拖可以看到更多车道；双击还原'
              : '拖动调整树形图宽度，双击还原'
          }
          onPointerDown={startDrag}
          onDoubleClick={resetWidth}
        />
      </div>
    </div>
  )
}

function formatDate(unixSeconds: number): string {
  if (!unixSeconds) return ''
  const date = new Date(unixSeconds * 1000)
  const now = new Date()
  const sameYear = date.getFullYear() === now.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mi = String(date.getMinutes()).padStart(2, '0')
  return sameYear ? `${mm}-${dd} ${hh}:${mi}` : `${date.getFullYear()}-${mm}-${dd}`
}
