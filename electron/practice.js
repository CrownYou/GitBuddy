'use strict'

/**
 * 练习模式：生成一个沙盒仓库，并用「仓库当前状态」判断关卡是否完成。
 *
 * 关卡不靠打卡记录，全部由真实 git 状态推导 —— 学生换个方式做也能过，
 * 但伪造不了。
 */

const path = require('node:path')
const fs = require('node:fs')
const git = require('./git')

const PRACTICE_NAME = '练习仓库'

function writeFile(dir, rel, text) {
  const full = path.join(dir, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text, 'utf8')
}

async function buildPracticeRepo(dir) {
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })

  const run = (args) => git.run(args, dir)

  await run(['init', '-b', 'main', '--quiet'])
  await run(['config', 'user.name', '练习生'])
  await run(['config', 'user.email', 'practice@example.com'])
  await run(['config', 'core.autocrlf', 'false'])

  writeFile(dir, 'README.md', '# 练习仓库\n\n这是 GitBuddy 给你的一次性练习场，随便折腾，坏了可以重置。\n')
  writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
  await run(['add', '-A'])
  await run(['commit', '-m', '初始化练习项目', '--quiet'])

  writeFile(dir, 'src/main.c', 'int main(void) {\n    print_menu();\n    return 0;\n}\n')
  writeFile(dir, 'src/menu.c', 'void print_menu(void) {\n    /* 打印菜单 */\n}\n')
  await run(['add', '-A'])
  await run(['commit', '-m', '添加打印菜单函数', '--quiet'])

  return dir
}

/** 准备一个必然冲突的局面：两条分支改同一行 */
async function prepareConflict(dir) {
  const branches = await git.branches(dir)
  if (branches.some((b) => b.kind === 'local' && b.name === 'conflict/demo')) {
    return { created: false }
  }

  const run = (args) => git.run(args, dir)

  await run(['checkout', '-b', 'conflict/demo', '--quiet'])
  writeFile(dir, 'src/main.c', 'int main(void) {\n    print_menu();\n    return 1;\n}\n')
  await run(['add', '-A'])
  await run(['commit', '-m', '冲突分支：返回值改成 1', '--quiet'])

  await run(['checkout', 'main', '--quiet'])
  writeFile(dir, 'src/main.c', 'int main(void) {\n    print_menu();\n    return 2;\n}\n')
  await run(['add', '-A'])
  await run(['commit', '-m', '主干：返回值改成 2', '--quiet'])

  return { created: true }
}

async function checkLevels(dir) {
  // 先确认这个目录本身就是一个仓库。否则 git 会一路向上找到父仓库，
  // 把「在别的仓库里新建的空文件夹」误判成练习仓库。
  let info = null
  try {
    info = await git.repoInfo(dir)
  } catch {
    info = null
  }
  if (!info || path.resolve(info.toplevel) !== path.resolve(dir)) {
    throw new Error('这个目录还不是 Git 仓库。先点「打开练习仓库」建一个。')
  }

  const run = async (args, fallback = '') => {
    try {
      return (await git.run(args, dir)).stdout.trim()
    } catch {
      return fallback
    }
  }

  const status = await git.status(dir)
  const branches = await git.branches(dir)
  const locals = branches.filter((b) => b.kind === 'local')

  const mainCommits = Number(await run(['rev-list', '--count', 'main'], '0'))
  const mainMerges = Number(await run(['rev-list', '--merges', '--count', 'main'], '0'))
  const conflictMerge = await git.mergeEvidence(dir)

  return [
    {
      id: 'commit',
      title: '在 main 上完成 3 次提交',
      hint: '右边「改动」面板：暂存文件 → 写提交信息 → 提交。练习仓库现在有 2 次，再提交一次就够。',
      done: mainCommits >= 3,
    },
    {
      id: 'branch',
      title: '新建一个分支',
      hint: '左栏「本地分支」标题右边的 ＋，起个名字（比如 feature/login）。',
      done: locals.length >= 2,
    },
    {
      id: 'merge',
      title: '把一条分支合并进 main',
      hint: '切回 main，悬停那条分支点「合并」。想看到弯线就勾选「总是生成合并提交」。',
      done: mainMerges >= 1,
    },
    {
      id: 'conflict',
      title: '解决一次冲突',
      hint: '点下面的「准备冲突场景」，然后把 conflict/demo 合并进 main，会撞冲突。',
      done: conflictMerge,
    },
    {
      id: 'clean',
      title: '让工作区保持干净',
      hint: '把改动都提交掉，或者撤销掉。左栏「工作区」应该是 0。',
      done: status.files.length === 0,
    },
  ]
}

function defaultDir(documentsPath) {
  return path.join(documentsPath, 'GitBuddy练习', PRACTICE_NAME)
}

module.exports = { buildPracticeRepo, prepareConflict, checkLevels, defaultDir }
