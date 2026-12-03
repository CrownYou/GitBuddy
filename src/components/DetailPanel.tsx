import type { CommitDetail } from '../types'
import { Avatar } from './Avatar'
import { DiffView, STATUS_LABEL } from './DiffView'

interface Props {
  detail: CommitDetail | null
  activeFile: string | null
  patch: string
  onSelectFile: (path: string) => void
  /** 选中的这个提交是不是当前 HEAD */
  isHead: boolean
  /** 撤销这次合并（只在 HEAD 是合并提交时出现） */
  onUndoMerge: () => void
  /** 还原这个提交（git revert，新增一条反向提交） */
  onRevert: () => void
}

export function DetailPanel({ detail, activeFile, patch, onSelectFile, isHead, onUndoMerge, onRevert }: Props) {
  if (!detail) {
    return <div className="detail-empty">选中左边任意一个提交，这里会显示它改了什么。</div>
  }

  const [summary, ...rest] = detail.body.split('\n')

  return (
    <>
      <header className="detail-head">
        <div className="detail-subject">{summary || '(没有提交说明)'}</div>
        <div className="detail-meta">
          <Avatar name={detail.author} email={detail.email} size={24} />
          <div className="detail-who">
            <span className="detail-author">{detail.author}</span>
            <span className="detail-email">{detail.email}</span>
          </div>
          <span className="detail-time">
            {new Date(detail.time * 1000).toLocaleString('zh-CN')}
          </span>
        </div>
        <div className="detail-sha" title={detail.hash}>
          {detail.short}
          {detail.parents.length > 1 ? ' · 合并提交' : ''}
        </div>
        {detail.parents.length <= 1 && (
          <button type="button" className="btn btn-small detail-revert" onClick={onRevert}>
            还原这个提交（revert）
          </button>
        )}
        {isHead && detail.parents.length > 1 && (
          <button type="button" className="btn btn-small detail-undo-merge" onClick={onUndoMerge}>
            撤销这次合并（回到合并前）
          </button>
        )}
        {rest.join('\n').trim() && <pre className="detail-body">{rest.join('\n').trim()}</pre>}
      </header>

      <div className="file-list">
        <div className="file-list-head">
          改动的文件 <em>{detail.files.length}</em>
        </div>
        {detail.files.length === 0 && (
          <div className="empty">
            {detail.parents.length > 1
              ? '这次合并的结果和第一父提交完全一样（多半是冲突全选了某一侧），所以相对第一父提交没有文件变化。'
              : '没有文件改动'}
          </div>
        )}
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
    </>
  )
}
