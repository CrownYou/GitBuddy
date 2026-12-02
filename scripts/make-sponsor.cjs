// 把赞助二维码加密成 assets/sponsor.dat
// 格式：magic(4) + iv(12) + tag(16) + 密文
const fs = require('node:fs')
const crypto = require('node:crypto')
const path = require('node:path')

const SECRET = 'gitbuddy-sponsor-card-v1'
const SALT = 'gitbuddy-9f2c7e51d4a6b083'

const key = crypto.scryptSync(SECRET, SALT, 32)
const iv = crypto.randomBytes(12)
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)

const source = path.resolve('.tmp/sponsor-card.png')
const plain = fs.readFileSync(source)
const body = Buffer.concat([cipher.update(plain), cipher.final()])
const tag = cipher.getAuthTag()

const out = Buffer.concat([Buffer.from('GBS1', 'ascii'), iv, tag, body])
fs.writeFileSync('assets/sponsor.dat', out)

console.log(`encrypted ${plain.length} -> ${out.length} bytes`)
