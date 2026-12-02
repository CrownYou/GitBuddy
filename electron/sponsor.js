const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

/**
 * 赞助二维码以加密形式随程序分发（assets/sponsor.dat）。
 *
 * 目的不是"防住有源代码的人"，而是：
 *   1. 别人不能直接把这个文件替换成自己的收款码让界面显示出来；
 *   2. 文件被改动过（哪怕一个字节）会解密失败 → 界面显示"二维码不可用"，而不是被骗。
 *
 * GCM 自带校验，密钥由 scrypt 从内置口令派生；更换图片需重新运行 scripts/make-sponsor.cjs。
 */
const SECRET = 'gitbuddy-sponsor-card-v1'
const SALT = 'gitbuddy-9f2c7e51d4a6b083'
const MAGIC = 'GBS1'
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47])

function archivePath() {
  const candidates = [
    path.join(__dirname, '..', 'assets', 'sponsor.dat'),
    path.join(process.resourcesPath || '', 'assets', 'sponsor.dat'),
  ]
  return candidates.find((file) => fs.existsSync(file)) || null
}

function decrypt() {
  const file = archivePath()
  if (!file) throw new Error('缺少赞助二维码数据')

  const raw = fs.readFileSync(file)
  if (raw.length < 4 + 12 + 16 + 8) throw new Error('赞助二维码数据不完整')
  if (raw.subarray(0, 4).toString('ascii') !== MAGIC) throw new Error('赞助二维码数据格式不符')

  const iv = raw.subarray(4, 16)
  const tag = raw.subarray(16, 32)
  const body = raw.subarray(32)

  const key = crypto.scryptSync(SECRET, SALT, 32)
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const plain = Buffer.concat([decipher.update(body), decipher.final()])

  if (!plain.subarray(0, 4).equals(PNG_SIGNATURE)) throw new Error('赞助二维码内容异常')
  return plain
}

/** 返回可直接放进 <img src> 的 data URL；失败返回 null */
function dataUrl() {
  try {
    const png = decrypt()
    return `data:image/png;base64,${png.toString('base64')}`
  } catch (error) {
    console.error('[gitbuddy] 赞助二维码读取失败：', error.message)
    return null
  }
}

module.exports = { dataUrl }
