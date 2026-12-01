interface Props {
  patch: string
}

const META_PREFIXES = [
  'diff --git',
  'index ',
  'new file mode',
  'deleted file mode',
  'old mode',
  'new mode',
  'similarity index',
  'rename from',
  'rename to',
  'Binary files',
]

export function DiffView({ patch }: Props) {
  if (!patch.trim()) {
    return <div className="diff-empty">这个提交没有文件改动，或者文件是二进制内容。</div>
  }

  const lines = patch.split('\n')

  return (
    <pre className="diff">
      {lines.map((line, i) => {
        const isHunk = line.startsWith('@@')
        const isFileHeader = line.startsWith('--- ') || line.startsWith('+++ ')
        const isMeta = META_PREFIXES.some((prefix) => line.startsWith(prefix))

        if (isHunk || isFileHeader || isMeta) {
          const kind = isHunk ? 'hunk' : isMeta ? 'meta' : 'file'
          return (
            <div key={i} className={`diff-line diff-${kind}`}>
              <span className="diff-sign" />
              <span className="diff-text">{line}</span>
            </div>
          )
        }

        const isAdd = line.startsWith('+')
        const isDel = line.startsWith('-')
        return (
          <div key={i} className={`diff-line diff-${isAdd ? 'add' : isDel ? 'del' : 'ctx'}`}>
            <span className="diff-sign">{isAdd ? '+' : isDel ? '-' : ''}</span>
            <span className="diff-text">{isAdd || isDel ? line.slice(1) : line}</span>
          </div>
        )
      })}
    </pre>
  )
}

export const STATUS_LABEL: Record<string, string> = {
  M: 'M',
  A: 'A',
  D: 'D',
  R: 'R',
  C: 'C',
  T: 'T',
  '?': 'U',
}
