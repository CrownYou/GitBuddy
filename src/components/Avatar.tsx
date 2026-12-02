interface Props {
  name: string
  email?: string
  size?: number
}

/**
 * 用姓名首字/末字 + 稳定配色生成的"头像"。
 * 不依赖网络、不读 Gravatar，同一个邮箱永远同一个颜色。
 */
const COLORS = [
  '#e69f00',
  '#56b4e9',
  '#009e73',
  '#f0e442',
  '#0072b2',
  '#d55e00',
  '#cc79a7',
  '#8ecae6',
  '#b8de6f',
  '#f49ac2',
]

export function avatarColor(seed: string): string {
  let hash = 0
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  return COLORS[Math.abs(hash) % COLORS.length]
}

export function initials(name: string): string {
  const text = (name || '').trim()
  if (!text) return '?'
  // 中文名取最后一个字，比取第一个字更容易区分
  if (/[\u3400-\u9fff]/.test(text)) return text.slice(-1)
  const parts = text.split(/[\s._-]+/).filter(Boolean)
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  return text.slice(0, 2).toUpperCase()
}

export function Avatar({ name, email, size = 18 }: Props) {
  const label = email ? `${name} <${email}>` : name
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.48),
        background: avatarColor(email || name || '?'),
      }}
      title={label}
      aria-label={label}
    >
      {initials(name)}
    </span>
  )
}
