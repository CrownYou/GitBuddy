/**
 * 生成一个「练习用」演示仓库。
 *
 * 用法：node scripts/make-demo.mjs [目标目录]
 * 默认生成到 .tmp/demo-repo，包含两条功能分支、两次合并、一个标签，
 * 以及若干未提交改动，用来演示「三个区」和提交图。
 */
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { buildFixture } from './fixture.mjs'

const GIT = process.env.GITBUDDY_GIT || 'C:\\Program Files\\Git\\cmd\\git.exe'
const repo = path.resolve(process.argv[2] || '.tmp/demo-repo')

buildFixture(repo, { pending: true })

const git = (args) => execFileSync(GIT, args, { cwd: repo, encoding: 'utf8' })

console.log('演示仓库已生成：' + repo)
console.log(git(['log', '--all', '--oneline', '--graph', '--decorate']))
console.log(git(['status', '--short', '--branch']))
