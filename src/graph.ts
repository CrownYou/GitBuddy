import type { Commit } from './types'

export const ROW_HEIGHT = 30
export const LANE_WIDTH = 18
export const GRAPH_PADDING = 10

// 色盲友好配色（基于 Okabe-Ito 调色板，按深色背景调亮）。
// 顺序刻意做成「明 → 暗 → 明 → 暗」交替，这样即使完全灰度化，
// 相邻车道的明度也拉得开，不会糊成一片同样的灰。
const PALETTE = [
  '#F0E442', // 黄（最亮）
  '#D55E00', // 朱红（暗）
  '#56B4E9', // 天蓝（亮）
  '#009E73', // 蓝绿（暗）
  '#CC79A7', // 粉紫（中）
  '#7AA6FF', // 亮蓝（亮）
  '#E69F00', // 橙（中）
  '#E8E8E8', // 浅灰（最亮）
]

export interface GraphEdge {
  toRow: number
  toLane: number
  color: string
}

export interface GraphRow {
  commit: Commit
  lane: number
  color: string
  edges: GraphEdge[]
}

export interface GraphLayout {
  rows: GraphRow[]
  laneCount: number
}

/**
 * 车道（lane）分配。
 *
 * 规则很简单，和人看历史的方式一致：
 *  1. 从上往下扫（新的在上），每个提交占用一条车道；
 *  2. 它的第一个父提交继承这条车道（分支继续往下走）；
 *  3. 其余父提交（合并进来的那条分支）去占用一条空车道；
 *  4. 车道空了就压缩，避免出现又细又长的空白列。
 *
 * 另外：如果出现了**几条互不相干的历史**（没有共同祖先，比如本地和远程各自
 * 从零开始），它们会被放到并排的不同车道里——否则两条线会叠成一条直线，
 * 看起来就像"一切正常"。
 */
export function layoutGraph(commits: Commit[]): GraphLayout {
  const index = new Map<string, number>()
  commits.forEach((commit, i) => index.set(commit.hash, i))

  // 先把提交按"连通分量"分组：互相有父子关系的算一组
  const group = new Map<string, string>()
  const find = (hash: string): string => {
    let root = hash
    while (group.get(root) !== undefined && group.get(root) !== root) root = group.get(root)!
    return root
  }
  const union = (a: string, b: string) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) group.set(ra, rb)
  }
  for (const commit of commits) {
    if (!group.has(commit.hash)) group.set(commit.hash, commit.hash)
    for (const parent of commit.parents) {
      if (!index.has(parent)) continue
      if (!group.has(parent)) group.set(parent, parent)
      union(commit.hash, parent)
    }
  }

  // 按"第一次出现的行号"给分量排序，保证主历史在最左边
  const componentOrder: string[] = []
  const rowsOf = new Map<string, number[]>()
  commits.forEach((commit, i) => {
    const root = find(commit.hash)
    if (!rowsOf.has(root)) {
      rowsOf.set(root, [])
      componentOrder.push(root)
    }
    rowsOf.get(root)!.push(i)
  })

  const rowLane: number[] = new Array(commits.length).fill(0)
  let offset = 0

  for (const root of componentOrder) {
    const rowsInOrder = rowsOf.get(root)!
    const laneOf = layoutOneLine(rowsInOrder.map((i) => commits[i]))
    rowsInOrder.forEach((globalRow, localRow) => {
      rowLane[globalRow] = offset + laneOf[localRow]
    })
    offset += laneOf.reduce((max, lane) => Math.max(max, lane + 1), 1)
  }

  const rows: GraphRow[] = commits.map((commit, i) => ({
    commit,
    lane: rowLane[i],
    color: PALETTE[rowLane[i] % PALETTE.length],
    edges: [],
  }))

  for (let i = 0; i < rows.length; i++) {
    for (const parent of rows[i].commit.parents) {
      const toRow = index.get(parent)
      if (toRow === undefined) continue
      const toLane = rows[toRow].lane
      rows[i].edges.push({ toRow, toLane, color: PALETTE[toLane % PALETTE.length] })
    }
  }

  const laneCount = rows.reduce((max, row) => Math.max(max, row.lane + 1), 1)
  return { rows, laneCount }
}

/** 给一条连续的历史分配车道（从 0 开始） */
function layoutOneLine(commits: Commit[]): number[] {
  const index = new Map<string, number>()
  commits.forEach((commit, i) => index.set(commit.hash, i))

  const pending = new Map<string, number>()
  const rowLane: number[] = new Array(commits.length).fill(0)
  let lanes: Array<string | null> = []

  const compact = () => {
    let write = 0
    for (let read = 0; read < lanes.length; read++) {
      const hash = lanes[read]
      if (hash === null) continue
      lanes[write] = hash
      if (write !== read) pending.set(hash, write)
      write += 1
    }
    lanes.length = write
  }

  for (let i = 0; i < commits.length; i++) {
    const commit = commits[i]
    let lane = pending.has(commit.hash) ? pending.get(commit.hash)! : -1
    if (lane < 0 || lane >= lanes.length || lanes[lane] !== commit.hash) {
      const free = lanes.indexOf(null)
      lane = free >= 0 ? free : lanes.length
    }

    pending.delete(commit.hash)
    lanes[lane] = commit.hash
    rowLane[i] = lane

    const parents = commit.parents.filter((parent) => index.has(parent))
    if (parents.length === 0) {
      lanes[lane] = null
    } else {
      lanes[lane] = parents[0]
      pending.set(parents[0], lane)
      for (const parent of parents.slice(1)) {
        if (pending.has(parent)) continue
        let slot = lanes.indexOf(null)
        if (slot < 0) {
          slot = lanes.length
          lanes.push(null)
        }
        lanes[slot] = parent
        pending.set(parent, slot)
      }
    }

    compact()
  }

  return rowLane
}

export function laneX(lane: number): number {
  return GRAPH_PADDING + lane * LANE_WIDTH + LANE_WIDTH / 2
}

export function rowY(row: number): number {
  return row * ROW_HEIGHT + ROW_HEIGHT / 2
}

export function edgePath(fromRow: number, fromLane: number, toRow: number, toLane: number): string {
  const x1 = laneX(fromLane)
  const y1 = rowY(fromRow)
  const x2 = laneX(toLane)
  const y2 = rowY(toRow)
  if (x1 === x2) return `M ${x1} ${y1} L ${x2} ${y2}`
  const mid = (y2 - y1) * 0.5
  return `M ${x1} ${y1} C ${x1} ${y1 + mid} ${x2} ${y2 - mid} ${x2} ${y2}`
}
