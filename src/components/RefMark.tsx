interface Props {
  kind: 'head' | 'local' | 'remote' | 'tag'
  size?: number
}

/**
 * 引用类型的小标记。
 *
 * 颜色对色盲用户不可靠，所以四类引用用四种不同的几何形状：
 *   当前分支 = 实心圆   ●
 *   本地分支 = 实心方块 ■
 *   远程分支 = 空心菱形 ◇
 *   标签     = 实心三角 ▲
 * 即使把界面变成灰度，也能一眼分清。
 */
export function RefMark({ kind, size = 7 }: Props) {
  const s = size
  const c = s / 2

  return (
    <svg
      width={s}
      height={s}
      viewBox={`0 0 ${s} ${s}`}
      className={`ref-mark ref-mark-${kind}`}
      aria-hidden="true"
    >
      {kind === 'head' && <circle cx={c} cy={c} r={c - 0.8} fill="currentColor" />}
      {kind === 'local' && <rect x={0.6} y={0.6} width={s - 1.2} height={s - 1.2} rx={1} fill="currentColor" />}
      {kind === 'remote' && (
        <path
          d={`M ${c} 0.8 L ${s - 0.8} ${c} L ${c} ${s - 0.8} L 0.8 ${c} Z`}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.3}
        />
      )}
      {kind === 'tag' && (
        <path d={`M ${c} 0.8 L ${s - 0.8} ${s - 0.8} L 0.8 ${s - 0.8} Z`} fill="currentColor" />
      )}
    </svg>
  )
}
