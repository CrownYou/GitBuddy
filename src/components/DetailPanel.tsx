import type { CommitDetail } from '../types'
import { DiffView, STATUS_LABEL } from './DiffView'

interface Props {
  detail: CommitDetail | null
  activeFile: string | null
  patch: string
  onSelectFile: (path: string) => void
}

export function DetailPanel({ detail, activeFile, patch, onSelectFile }: Props) {
  if (!detail) {
    return (
      <aside className="detail">
        <div className="detail-empty">选中左边任意一个提交，这里会显示它改了什么。</div>
      </aside>
    )
  }

  const [summary, ...rest] = detail.body.split('\n')

  return (
    <aside className="detail">
      <header className="detail-head">
        <div className="detail-subject">{summary || '(没有提交说明)'}</div>
        <div className="detail-meta">
          <span>{detail.author}</span>
          <span>{new Date(detail.time * 1000).toLocaleString('zh-CN')}</span>
        </div>
        <div className="detail-sha" title={detail.hash}>
          {detail.short}
          {detail.parents.length > 1 ? ' · 合并提交' : ''}
        </div>
        {rest.join('\n').trim() && <pre className="detail-body">{rest.join('\n').trim()}</pre>}
      </header>

      <div className="file-list">
        <div className="file-list-head">
          改动的文件 <em>{detail.files.length}</em>
        </div>
        {detail.files.length === 0 && <div className="empty">没有文件改动</div>}
        {detail.files.map((file) => (
          <button
            key={`${file.status}-${file.path}`}
            type="button"
            className={`file-item${activeFile === file.path ? ' is-active' : ''}`}
            onClick={() => onSelectFile(file.path)}
            title={file.origPath ? `${file.origPath} → ${file.path}` : file.path}
          >
            <span className={`file-status status-${file.status}`}>{STATUS_LABEL[file.status] ?? file.status}</span>
            <span className="file-path">{file.path}</span>
          </button>
        ))}
      </div>

      <div className="patch-box">
        <DiffView patch={patch} />
      </div>
    </aside>
  )
}
