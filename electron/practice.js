'use strict'

/**
 * 练习模式：分章沙盒。
 *
 * 每个场景 = 一个函数造出来的仓库 + 一组「按仓库真实状态判定」的任务。
 * 场景生成后会在 .git 里写一个标记文件，用来记住这个仓库属于哪个场景。
 */

const path = require('node:path')
const fs = require('node:fs')
const git = require('./git')

const MARKER = 'gitbuddy-scenario'

function writeFile(dir, rel, text) {
  const full = path.join(dir, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text, 'utf8')
}

function readMarker(dir) {
  try {
    return fs.readFileSync(path.join(dir, '.git', MARKER), 'utf8').trim()
  } catch {
    return ''
  }
}

function writeMarker(dir, id) {
  fs.writeFileSync(path.join(dir, '.git', MARKER), id, 'utf8')
}

function commitAll(dir, message, date) {
  const run = (args) => git.run(args, dir)
  return (async () => {
    await run(['add', '-A'])
    await run(['commit', '-m', message, '--quiet'])
    if (date) {
      const head = (await run(['rev-parse', 'HEAD'])).stdout.trim()
      // 用环境变量不好传，直接 amend 日期意义不大，这里省略
      return head
    }
  })()
}

/* ------------------------------------------------------------------ 场景 */

const SCENARIOS = [
  {
    id: 'four-zones',
    chapter: '第 1 章',
    title: '四层模型',
    summary: '两个改动等着你搬进暂存区再提交，感受工作区 → 暂存区 → 仓库的移动。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      writeFile(dir, 'README.md', '# 练习：四层模型\n\n把两个改动搬进暂存区，再提交。\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化练习仓库', '--quiet'])

      writeFile(dir, 'src/main.c', 'int main(void) {\n    print_menu();\n    return 0;\n}\n')
      writeFile(dir, 'src/menu.c', 'void print_menu(void) {\n    /* 打印菜单 */\n}\n')
    },
    tasks: [
      {
        id: 'commit',
        title: '完成一次提交',
        hint: '右边「改动」面板：点「全部暂存」，写一句提交信息，再点「提交」。',
        check: (ctx) => ctx.log.length >= 2,
      },
      {
        id: 'both-files',
        title: '这次提交里要包含 src/main.c 和 src/menu.c',
        hint: '两个文件都要进同一个提交——这正是「暂存区」的意义。',
        check: async (ctx) => {
          const files = await ctx.headFiles()
          return files.some((f) => f.endsWith('main.c')) && files.some((f) => f.endsWith('menu.c'))
        },
      },
      {
        id: 'clean',
        title: '让工作区回到干净状态',
        hint: '提交之后工作区自然就空了，看左边「工作区」是不是 0。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'first-commit',
    chapter: '第 2 章',
    title: '第一次提交',
    summary: '只提交该提交的文件：先单独提交 src/main.c，再提交 notes.txt。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      writeFile(dir, 'README.md', '# 练习：第一次提交\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    // TODO: 补完这里的说明\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])

      writeFile(dir, 'notes.txt', '随手记：明天带学生证\n')
    },
    tasks: [
      {
        id: 'edit',
        title: '把 src/main.c 的 TODO 补完',
        hint: '用编辑器打开 src/main.c，把 TODO 那行改成一句正经注释，保存。',
        check: (ctx) => ctx.readFile('src/main.c').indexOf('TODO') === -1 && ctx.readFile('src/main.c').length > 20,
      },
      {
        id: 'commit-main',
        title: '提交 src/main.c 的改动',
        hint: '先只暂存 src/main.c，再提交。',
        check: (ctx) => ctx.log.length >= 2,
      },
      {
        id: 'commit-notes',
        title: '把 notes.txt 也提交掉',
        hint: 'notes.txt 现在是「未跟踪」文件，暂存后提交。',
        check: (ctx) => ctx.log.length >= 3 && ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'read-history',
    chapter: '第 3 章',
    title: '找出问题提交',
    summary: '加法函数被改成了减法，从当前文件反查是哪次提交干的，然后修好。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      writeFile(dir, 'README.md', '# 练习：读懂历史\n\n一个计算器项目，最近算加法总是不对。\n')
      writeFile(dir, 'src/calc.c', 'int add(int a, int b) {\n    return a + b;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化计算器项目', '--quiet'])

      writeFile(dir, 'src/calc.c', 'int add(int a, int b) {\n    return a + b;\n}\n\nint sub(int a, int b) {\n    return a - b;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '增加减法函数', '--quiet'])

      writeFile(dir, 'src/calc.c', 'int add(int a, int b) {\n    return a - b;\n}\n\nint sub(int a, int b) {\n    return a - b;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '整理代码格式', '--quiet'])

      writeFile(dir, 'src/ui.c', 'void render(void) {\n    /* 画界面 */\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '增加界面模块', '--quiet'])
    },
    tasks: [
      {
        id: 'fixed',
        title: '把加法改对',
        hint: '打开 src/calc.c，看 add 函数——它现在在算减法。改成 a + b。',
        check: (ctx) => /return\s+a\s*\+\s*b\s*;/.test(ctx.readFile('src/calc.c')),
      },
      {
        id: 'committed',
        title: '提交这次修复',
        hint: '提交说明写清楚：修正加法实现。',
        check: (ctx) => ctx.log.length >= 5,
      },
      {
        id: 'clean',
        title: '工作区干净',
        hint: '提交之后自然就干净了。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'branch-basic',
    chapter: '第 4 章',
    title: '分支初体验',
    summary: '开一条 feature/login 分支，在上面提交，再切回 main 看它没被影响。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      writeFile(dir, 'README.md', '# 练习：分支\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])

      writeFile(dir, 'src/student.c', 'void student_list(void) {\n    /* 学生列表 */\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '增加学生列表', '--quiet'])
    },
    tasks: [
      {
        id: 'branch',
        title: '新建分支 feature/login',
        hint: '左栏「本地分支」右边的 ＋，名字写 feature/login，勾选立即切换。',
        check: (ctx) => ctx.locals.some((b) => b.name === 'feature/login'),
      },
      {
        id: 'commit-on-branch',
        title: '在 feature/login 上提交一次',
        hint: '随便改个文件（比如新建 src/login.c），暂存后提交。',
        check: async (ctx) => (await ctx.aheadOf('feature/login')) >= 1,
      },
      {
        id: 'back',
        title: '切回 main，并让工作区干净',
        hint: '双击 main 切换回去。注意 src/login.c 会从文件夹里消失——它只在分支上存在。',
        check: (ctx) => ctx.status.branch === 'main' && ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'merge-basic',
    chapter: '第 5 章',
    title: '两种合并',
    summary: '一条分支能快进，一条分支必须三方合并。对比两者的提交图。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      writeFile(dir, 'README.md', '# 练习：两种合并\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])

      // feature/three-way 从"现在"分出去，之后 main 再往前走一步 → 必然三方合并
      await run(['checkout', '-b', 'feature/three-way', '--quiet'])
      writeFile(dir, 'src/three.c', 'void three_way(void) {}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '三方合并分支的改动', '--quiet'])
      await run(['checkout', 'main', '--quiet'])

      writeFile(dir, 'src/search.c', 'void search(void) {}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '主干增加搜索模块', '--quiet'])

      // feature/ff 从 main 的最新提交分出去，main 不再动 → 合并时能快进
      await run(['checkout', '-b', 'feature/ff', '--quiet'])
      writeFile(dir, 'src/ff.c', 'void fast_forward(void) {}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '可快进的改动', '--quiet'])
      await run(['checkout', 'main', '--quiet'])
    },
    tasks: [
      {
        id: 'merge-ff',
        title: '合并 feature/ff（它会快进）',
        hint: '悬停 feature/ff 点「合并」。主分支没动过，所以是快进——不会产生合并提交，看图上是不是一条直线。',
        check: async (ctx) => ctx.isAncestor('feature/ff', 'main'),
      },
      {
        id: 'merge-three',
        title: '合并 feature/three-way（会产生合并提交）',
        hint: '这次主线也往前走了，所以必须造一个合并提交——图上会出现弯线。',
        check: (ctx) => ctx.mergesOnMain >= 1,
      },
      {
        id: 'clean',
        title: '工作区干净',
        hint: '合并完成后自动就是干净的。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'conflict-basic',
    chapter: '第 6 章',
    title: '解决冲突',
    summary: '两条分支改了同一行，合并必然冲突。看清楚三方再决定保留谁。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      writeFile(dir, 'README.md', '# 练习：解决冲突\n\n两条分支都改了 main.c 的返回值。\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    print_menu();\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])

      await run(['checkout', '-b', 'conflict/demo', '--quiet'])
      writeFile(dir, 'src/main.c', 'int main(void) {\n    print_menu();\n    return 1;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '分支：返回值改成 1', '--quiet'])

      await run(['checkout', 'main', '--quiet'])
      writeFile(dir, 'src/main.c', 'int main(void) {\n    print_menu();\n    return 2;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '主干：返回值改成 2', '--quiet'])
    },
    tasks: [
      {
        id: 'merged',
        title: '把 conflict/demo 合并进 main（会撞冲突）',
        hint: '悬停 conflict/demo 点「合并」，预检会告警，点红色「仍然合并」。',
        check: async (ctx) => ctx.state.merging || (await ctx.mergeEvidence()),
      },
      {
        id: 'resolved',
        title: '解决冲突并完成合并',
        hint: '右边冲突面板：逐个文件选「用我的 / 用他的 / 两个都要」，全部解决后填说明点「完成合并」。',
        check: async (ctx) =>
          !ctx.state.merging && ctx.mergesOnMain >= 1 && (await ctx.mergeEvidence()),
      },
      {
        id: 'clean',
        title: '工作区干净',
        hint: '合并提交完成后自动干净。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },
]

/* ------------------------------------------------------------------ 接口 */

function listScenarios() {
  return SCENARIOS.map(({ id, chapter, title, summary }) => ({ id, chapter, title, summary }))
}

function findScenario(id) {
  const scenario = SCENARIOS.find((item) => item.id === id)
  if (!scenario) throw new Error(`没有这个练习场景：${id}`)
  return scenario
}

/**
 * 删除练习仓库。
 * Windows 上文件经常被编辑器/资源管理器短暂占用，直接 rm 会 EPERM。
 * 先重试几次，还不行就改名丢到一边——不阻塞学生继续练习。
 */
function removeDir(dir) {
  if (!fs.existsSync(dir)) return
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
    return
  } catch {
    const trash = path.join(path.dirname(dir), `__gitbuddy-trash-${Date.now()}`)
    try {
      fs.renameSync(dir, trash)
    } catch {
      throw new Error(
        `练习仓库删不掉：${path.basename(dir)} 可能正被编辑器或资源管理器打开着。关掉它再试一次。`,
      )
    }
    try {
      fs.rmSync(trash, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
    } catch {
      // 改名成功就够了，剩下的垃圾下次再说
    }
  }
}

async function buildScenario(dir, id) {
  const scenario = findScenario(id)
  removeDir(dir)
  fs.mkdirSync(dir, { recursive: true })
  await scenario.build(dir)
  writeMarker(dir, id)
  return { dir, scenarioId: id }
}

function scenarioOf(dir) {
  return readMarker(dir)
}

async function checkScenario(dir) {
  const id = readMarker(dir)
  const scenario = SCENARIOS.find((item) => item.id === id)
  if (!scenario) {
    throw new Error('这个文件夹不是练习仓库。先在上面选一个场景点「开始」。')
  }

  const info = await git.repoInfo(dir)
  if (path.resolve(info.toplevel) !== path.resolve(dir)) {
    throw new Error('这个目录不是一个独立的 Git 仓库。')
  }

  const snapshot = await git.openRepo(dir)
  const raw = async (args, fallback = '') => {
    try {
      return (await git.run(args, dir)).stdout.trim()
    } catch {
      return fallback
    }
  }

  const ctx = {
    dir,
    status: snapshot.status,
    log: snapshot.log,
    branches: snapshot.branches,
    state: snapshot.state,
    locals: snapshot.branches.filter((b) => b.kind === 'local'),
    mergesOnMain: Number(await raw(['rev-list', '--merges', '--count', 'main'], '0')),
    async mergeEvidence() {
      return git.mergeEvidence(dir)
    },
    async isAncestor(branch, target) {
      try {
        await git.run(['merge-base', '--is-ancestor', branch, target], dir)
        return true
      } catch {
        return false
      }
    },
    async aheadOf(branch) {
      return Number(await raw(['rev-list', '--count', `main..${branch}`], '0'))
    },
    async headFiles() {
      const out = await raw(['show', '--name-only', '--format=', 'HEAD'])
      return out.split('\n').map((line) => line.trim()).filter(Boolean)
    },
    readFile(rel) {
      try {
        return fs.readFileSync(path.join(dir, rel), 'utf8')
      } catch {
        return ''
      }
    },
  }

  const tasks = []
  for (const task of scenario.tasks) {
    let done = false
    try {
      done = Boolean(await task.check(ctx))
    } catch {
      done = false
    }
    tasks.push({ id: task.id, title: task.title, hint: task.hint, done })
  }

  return { scenarioId: id, chapter: scenario.chapter, title: scenario.title, tasks }
}

function defaultDir(documentsPath) {
  return path.join(documentsPath, 'GitBuddy练习', '练习仓库')
}

module.exports = {
  listScenarios,
  buildScenario,
  checkScenario,
  scenarioOf,
  defaultDir,
}
