import type { Commit } from '../types'
import { LANE_WIDTH, ROW_HEIGHT, edgePath, laneX, rowY, type GraphLayout } from '../graph'
import { Avatar } from './Avatar'
import { RefMark } from './RefMark'

interface Props {
  layout: GraphLayout
  selected: string | null
  onSelect: (commit: Commit) => void
}

const AUTHOR_COLUMN = 130

export function CommitGraph({ layout, selected, onSelect }: Props) {
  const { rows, laneCount } = layout
  const graphWidth = laneCount * LANE_WIDTH + 20
  const totalHeight = rows.length * ROW_HEIGHT

  return (
    <div className="graph-scroll">
      <div className="graph-canvas" style={{ height: totalHeight }}>
        <svg className="graph-svg" width={graphWidth} height={totalHeight} aria-hidden="true">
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

        <div className="graph-rows">
          {rows.map((row) => {
            const commit = row.commit
            return (
              <button
                key={commit.hash}
                type="button"
                className={`graph-row${selected === commit.hash ? ' is-selected' : ''}`}
                style={{ height: ROW_HEIGHT, paddingLeft: graphWidth }}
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
