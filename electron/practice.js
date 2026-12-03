'use strict'

/**
 * 练习模式：分章沙盒。
 *
 * 每个场景 = 一个函数造出来的仓库 + 一组「按仓库真实状态判定」的任务。
 * 每个任务都带 why（为什么这么做）和 how（具体怎么点），因为练习时的关键是
 * 让学生知道"这一步在解决什么问题"，而不是照着点。
 */

const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const git = require('./git')

const MARKER = 'gitbuddy-scenario'
const PROGRESS = 'gitbuddy-progress.json'

/* -------------------------------------------------------------- 手动标记 */

function progressPath(dir) {
  return path.join(dir, '.git', PROGRESS)
}

function readProgress(dir) {
  try {
    return JSON.parse(fs.readFileSync(progressPath(dir), 'utf8')) || {}
  } catch {
    return {}
  }
}

function writeProgress(dir, data) {
  try {
    fs.writeFileSync(progressPath(dir), JSON.stringify(data, null, 2), 'utf8')
  } catch {
    // 写不进去就算了，下次再标记
  }
}

/** 自动判定失败时，允许学生自己点「我已完成」——记在仓库里，重开软件还在 */
function markTask(dir, taskId, done) {
  const data = readProgress(dir)
  if (done) data[taskId] = true
  else delete data[taskId]
  writeProgress(dir, data)
  return data
}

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

/**
 * 删除练习仓库。Windows 上文件经常被编辑器/资源管理器短暂占用，直接 rm 会 EPERM。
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

/**
 * 重建场景时优先"清空内容"而不是"删掉目录再建"。
 * 目录本身被删掉的话，已经打开的 Windows 资源管理器窗口会停在旧目录上，
 * 看起来就像"文件不见了"（窗口没刷新）。保留同一个目录可以避免这个错觉。
 */
function resetDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
    return
  }
  try {
    for (const name of fs.readdirSync(dir)) {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true, maxRetries: 6, retryDelay: 120 })
    }
  } catch {
    // 有文件被占用（编辑器锁着等）：退回"整个目录换掉"
    removeDir(dir)
    fs.mkdirSync(dir, { recursive: true })
  }
}

/** 给本地场景也接一个"假远程"：让学生随时看到"领先 N 个提交"，知道还有推送这回事 */
async function attachFakeRemote(dir) {
  const bare = remoteBarePath(dir)
  fs.rmSync(bare, { recursive: true, force: true })
  await git.run(['init', '--bare', '-b', 'main', bare, '--quiet'], dir)
  await git.run(['remote', 'add', 'origin', bare], dir)
  await git.run(['push', '-u', 'origin', 'main', '--quiet'], dir)
}

/* ------------------------------------------------------------------ 场景 */

const SCENARIOS = [
  {
    id: 'four-zones',
    chapter: '第 1 章',
    title: '四层模型',
    summary: '把两个改动搬进暂存区再提交，走完工作区 → 暂存区 → 仓库这一趟。',
    background:
      '你已经改了 src/main.c，还新建了 src/menu.c，但它们现在只躺在「工作区」——Git 还没打算把它们存档。这一关要你把它们一路搬进「本地仓库」，并看清每一步东西停在哪一层。',
    goal: '理解：改动 → 暂存 → 提交，是三次不同的动作，不是一次。',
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
        why: '提交才是"存档"。你改了文件但不提交，历史里就没有这次改动，别人也看不到。Git 只认提交里的内容。',
        how: '右边「改动」面板 → 点「全部暂存」→ 在提交信息框写一句（比如"加上菜单模块"）→ 点「提交」。',
        check: (ctx) => ctx.log.length >= 2,
      },
      {
        id: 'both-files',
        title: '这次提交里要同时包含 src/main.c 和 src/menu.c',
        why: '暂存区决定"这一次提交包含什么"。只有进了暂存区的文件才会被打包进提交，没进的会留到下一次。',
        how: '提交前先看「暂存区」里是不是有两个文件。如果只暂存了一个，把另一个也点「暂存」，再一起提交。',
        check: async (ctx) => {
          const files = await ctx.headFiles()
          return files.some((f) => f.endsWith('main.c')) && files.some((f) => f.endsWith('menu.c'))
        },
      },
      {
        id: 'clean',
        title: '让工作区回到干净状态',
        why: '工作区为 0 意味着"所有改动都已经存进历史了"。这时切分支、拉取代码都不会有顾虑。',
        how: '看左栏「工作区」那张卡片的数字，应该是 0。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'first-commit',
    chapter: '第 2 章',
    title: '第一次提交',
    summary: '两个不同的改动，要分成两次提交——一个提交只讲一件事。',
    background:
      '这次有两个互不相干的改动：补完 src/main.c 的注释，和记下一条笔记 notes.txt。它们不该混在同一个提交里，否则将来想单独回退其中一个就麻烦了。',
    goal: '学会"只提交该提交的那部分"，并理解未跟踪文件必须先 add 才会进提交。',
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
        title: '改一下 src/main.c（比如补完那条 TODO）',
        why: '提交之前得先有内容。真实的工作流永远是"先改代码，再提交"，不存在"先提交再改"。',
        how: '用记事本或 VS Code 打开 src/main.c，把 `// TODO: 补完这里的说明` 改成一句正经注释（或者随便加一行也行），保存，然后回 GitBuddy 点右上角「刷新」。',
        file: 'src/main.c',
        check: async (ctx) =>
          (await ctx.headContent('src/main.c')) !== ctx.readFile('src/main.c').trim(),
        stuck: async (ctx) =>
          (await ctx.headContent('src/main.c')) === ctx.readFile('src/main.c').trim()
            ? 'src/main.c 看起来还没改动过：打开它改点内容（把 TODO 换掉，或加一行注释），保存后点「刷新」。'
            : '',
      },
      {
        id: 'commit-main',
        title: '只提交 src/main.c 的改动',
        why: '一个提交只讲一件事。这次只讲"补完注释"，把笔记一起带进去，将来回看历史就分不清了。',
        how: '在「改动」里只把 src/main.c 那一行点「暂存」（**不要**点「全部暂存」），写信息后提交。',
        files: ['src/main.c'],
        check: (ctx) => ctx.log.length >= 2,
      },
      {
        id: 'commit-notes',
        title: '把 notes.txt 也提交掉',
        why: 'notes.txt 现在标着 `U`（未跟踪）——Git 完全不认识它，不会自动进提交。这是新手最常见的"我明明提交了，怎么没有"的原因。',
        how: '点「刷新」，notes.txt 出现在工作区 → 点它右边的「暂存」→ 再提交一次。',
        files: ['notes.txt'],
        check: (ctx) => ctx.log.length >= 3 && ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'read-history',
    chapter: '第 3 章',
    title: '找出问题提交',
    summary: '加法算出来是错的，从当前文件反查是哪次提交改坏的。',
    background:
      '这个计算器项目现在算加法总是不对。学生最容易的做法是"把整个文件重写一遍"，但职业做法是：先在代码里定位问题，再从历史里找出是哪次提交引入的。这一关练的就是这条链路。',
    goal: '学会用「提交详情 + 文件差异」从结果反查原因。',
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
        title: '把加法函数改对',
        why: '先定位问题在代码的哪一行，再谈是谁改的。`add` 函数里返回 a - b，这就是 bug 本身。',
        how: '打开 src/calc.c，找到 `int add(...)` 里的 `return a - b;`，改成 `return a + b;`，保存后回软件点「刷新」。',
        file: 'src/calc.c',
        check: (ctx) => /return\s+a\s*\+\s*b\s*;/.test(ctx.readFile('src/calc.c')),
      },
      {
        id: 'committed',
        title: '提交这次修复',
        why: '修复也要留痕。将来别人问"这个 bug 什么时候修的、为什么这么修"，答案应该能从历史里读出来。',
        how: '暂存 src/calc.c → 写提交信息"修正加法实现" → 提交。',
        files: ['src/calc.c'],
        check: (ctx) => ctx.log.length >= 5,
      },
      {
        id: 'clean',
        title: '工作区干净',
        why: '干净的工作区意味着"所有改动都已存档"。这是接手下一个任务前的标准状态。',
        how: '看左栏「工作区」是不是 0。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'branch-basic',
    chapter: '第 4 章',
    title: '分支初体验',
    summary: '开一条 feature/login 分支，在上面提交，再切回 main 看它没被影响。',
    background:
      '主线正在开发，你临时要做登录功能。如果直接在主线上改，做到一半提交了，主线就带着半成品，别人拉下来就跑不起来。分支就是为了把"未完成的工作"隔离出去：主线永远是能跑的，你的活在自己的线上慢慢做。',
    goal:
      '理解分支只是一个指针（新建它不复制文件），并看懂"什么时候图上才会出现分叉"。',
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
        why: '分支只是一个 41 字节的引用文件，指向某个提交——新建它不复制任何文件，所以"为每件事开一条分支"几乎没有成本。分支的意义正在于此：① 没做完的活放在分支上，主线随时能跑；② 几个人各写各的分支，只在合并时才碰面；③ 实验失败直接删掉分支，主线毫发无损。',
        how: '左栏「本地分支」标题右边的 **＋** → 输入 `feature/login` → 勾选「创建后立即切换」→ 点「创建」。',
        check: (ctx) => ctx.locals.some((b) => b.name === 'feature/login'),
      },
      {
        id: 'commit-on-branch',
        title: '在 feature/login 上提交一次',
        why: '提交只记在"你当前所在的分支"上。所以动手前先看左栏「当前分支」是不是 feature/login —— 这是新手最容易搞错的一步。',
        how: '新建 src/login.c（写一行函数就行）→ 回软件点「刷新」→ 暂存 → 提交。',
        file: 'src',
        check: async (ctx) => (await ctx.aheadOf('feature/login')) >= 1,
      },
      {
        id: 'back',
        title: '切回 main，并让工作区干净',
        why: '切回去你会看到 src/login.c 从文件夹里消失了——它属于分支，不属于磁盘。另外注意：**提交图上这时还是一条直线**，这也是对的——main 没有自己的新提交，两条分支的指针只是一前一后，没有真正岔开。',
        how: '双击 main。如果提示有未提交的改动，先提交再切。切完看左栏工作区是不是 0。',
        check: (ctx) => ctx.status.branch === 'main' && ctx.status.files.length === 0,
      },
      {
        id: 'diverge',
        title: '在 main 上再提交一次，让图上出现分叉',
        why: '刚才一直是直线，因为只有一条线在往前走。要让"分叉"显形，两条线都得各自迈一步：main 有了自己的新提交之后，它和 feature/login 就会从共同的那个提交处分开，变成两条并行的线——这才是"分支"在图上真正的样子。',
        how: '确认左栏「当前分支」是 main（不是就双击 main 切回去），打开 README.md 加一行字，回软件「刷新」→ 暂存 → 提交。然后看提交图：两条线从一个点分开。',
        file: 'README.md',
        check: async (ctx) =>
          (await ctx.countRange('main..feature/login')) >= 1 &&
          (await ctx.countRange('feature/login..main')) >= 1,
      },
    ],
  },

  {
    id: 'merge-basic',
    chapter: '第 5 章',
    title: '两种合并',
    summary: '一条分支能快进，一条必须三方合并。对比它们在图上的样子。',
    background:
      '两条分支都做完了，要合回主线。但合并有两种：一种是"直接挪指针"，一种是"造一个新提交把两条线缝起来"。什么时候用哪种，取决于主线有没有自己往前走。',
    goal: '亲眼看到快进合并和三方合并的区别，并能解释原因。',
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
        why: '快进的条件是"当前分支是对方的祖先"——主分支一步都没走，所以只要把指针往前挪，不需要新提交。合并后你会看到 main 和 feature/ff 的徽标挤在同一个提交上：图没有变长，也没有新的连线。这正是快进的样子——它什么新东西都没创造，只是把 main 这个名字移到了前面。',
        how: '悬停 feature/ff → 点「合并」→ 弹窗应显示绿色的「可以快进合并」→ 点「合并」。合并后看图：main 和 feature/ff 指向同一个提交。旁边 feature/three-way 那条线还没合并，所以它仍然独立在一边——这是正常的，下一步才轮到它。',
        check: async (ctx) => ctx.isAncestor('feature/ff', 'main'),
      },
      {
        id: 'merge-three',
        title: '合并 feature/three-way（会产生合并提交）',
        why: '这条分支分出去之后，主线又往前走了一步。两条线分叉了，谁也不是谁的祖先，Git 没法"挪指针"了事，必须造一个"两个爸爸"的提交，把两段历史缝起来——这就是图上那条弯线和套了一圈的圆点。对比一下上一步：快进不画线，三方合并才画线。',
        how: '悬停 feature/three-way → 点「合并」→ 提示会变成「会产生一个合并提交」→ 点「合并」。看图：feature/three-way 那条线现在和主干连起来了，交点就是新造的合并提交。',
        check: (ctx) => ctx.mergesOnMain >= 1,
      },
      {
        id: 'clean',
        title: '工作区干净',
        why: '合并完成后，工作区不应该残留未提交的改动。有残留说明还有文件没处理。',
        how: '看左栏「工作区」是不是 0。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'conflict-basic',
    chapter: '第 6 章',
    title: '解决冲突',
    summary: '两条分支改了同一行，合并必然冲突。看清三方，再做裁决。',
    background:
      '两个人改了同一个文件的同一处：一个把返回值改成 1，一个改成 2。Git 没有立场判断谁对，只能停下来问人。冲突不是错误，是"需要你拍板"的信号。',
    goal: '学会用共同祖先判断两边各自改了什么，然后做出决定并完成合并。',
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
        why: '合并前 GitBuddy 会先用 merge-tree 做一次"假合并"，所以它能在动手之前就告诉你哪几个文件会冲突——用这个预检，你就不会糊里糊涂掉进冲突状态。',
        how: '悬停 conflict/demo → 点「合并」→ 弹窗红色警告列出 src/main.c → 点「仍然合并」。',
        files: ['src/main.c'],
        check: async (ctx) => ctx.state.merging || (await ctx.mergeEvidence()),
      },
      {
        id: 'resolved',
        title: '解决冲突并完成合并',
        why: '解决冲突 = 决定这个文件最终长什么样。用我的 = 整个文件换成当前分支（main）的版本；用他的 = 整个文件换成被合并分支（conflict/demo）的版本；两个都要 = 两份内容原样拼在一起——只有"两边各加了一段互不相干的东西"时才合适，像这里的 main 函数拼两遍直接就是语法错误。所以要先看「共同祖先」，才知道两边各自改了什么。',
        how: '右边冲突面板 → 点「共同祖先」看一眼 → 回到「用我的 / 用他的 / 两个都要」选一个 → 填合并说明 → 点「完成合并」。选完又反悔？点右上「中止合并」重新来。',
        check: async (ctx) =>
          !ctx.state.merging && ctx.mergesOnMain >= 1 && (await ctx.mergeEvidence()),
      },
      {
        id: 'clean',
        title: '工作区干净',
        why: '合并提交完成之后，冲突文件就变成普通文件了，不该再有任何残留标记。',
        how: '看左栏「工作区」是不是 0。',
        check: (ctx) => ctx.status.files.length === 0,
      },
    ],
  },

  {
    id: 'undo-basic',
    chapter: '第 7 章',
    title: '后悔药怎么吃',
    summary: '先做一个不太想留的提交，再把它撤掉，最后干净地重做一次。',
    background:
      '刚提交完就发现"这行调试代码不该提交"——这是每天都会发生的事。撤销提交不是"删文件"，而是把 HEAD 往回挪一格，改动会原样退回暂存区，你还有机会改。这个场景让你亲手走一遍：提交 → 撤销 → 改干净 → 重新提交。',
    goal: '分清"撤销提交"和"删掉代码"，并理解撤销之后改动去哪了。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      await run(['config', 'core.autocrlf', 'false'])
      writeFile(dir, 'README.md', '# 练习：撤销\n\n先随便提交一次，再把它撤掉。\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])
      writeFile(dir, 'src/util.c', 'int helper(void) {\n    return 42;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '增加工具函数', '--quiet'])
    },
    tasks: [
      {
        id: 'commit',
        title: '故意做一个"不该留"的提交',
        why: '要学撤销，得先有个可以被撤销的提交。真实开发里这类提交很常见：调试用的 printf、临时的注释、写错的文案。',
        how: '打开 src/main.c，在 `return 0;` 上面加一行 `printf("DEBUG: 调试输出\\n");`，保存 → 回软件「刷新」→ 暂存 → 提交（说明随便写，比如"临时加调试"）。',
        file: 'src/main.c',
        check: (ctx) => ctx.log.length >= 3,
      },
      {
        id: 'undo',
        title: '用「撤销」把刚才那次提交退掉',
        why: '撤销提交 = `git reset --soft HEAD~1`：只把 HEAD 往回挪一格，提交没了，但改动原封不动退回暂存区。它和"把文件删了"完全是两回事——你的调试那一行还在。',
        how: '点顶部「撤销」，弹框里会显示要撤销的是哪一步（就是你刚提交的那条），点「确认撤销」。然后看左栏：提交数回到 2，但「暂存区」里多了 src/main.c。',
        files: ['src/main.c'],
        check: (ctx) =>
          ctx.log.length === 2 &&
          ctx.status.files.some((file) => file.x !== ' ' && file.x !== '?'),
      },
      {
        id: 'redo',
        title: '清掉调试代码，然后提交一个正经的改动',
        why: '撤销只是"把提交退回来"，改动仍然躺在暂存区里。如果你根本不想留这次改动，还得再走一步：取消暂存 → 删掉调试那行。这就是"撤销提交"和"丢弃改动"的区别——前者可逆，后者是你主动放弃。清干净之后再接着干活。',
        how: '① 「改动」面板点 src/main.c 的「取消」；② 编辑器里把 printf 那行删掉，保存 → 刷新；③ 给 README.md 加一行说明，暂存后提交。',
        files: ['src/main.c', 'README.md'],
        check: (ctx) =>
          ctx.log.length >= 3 &&
          ctx.status.files.length === 0 &&
          !ctx.readFile('src/main.c').includes('DEBUG'),
      },
    ],
  },

  {
    id: 'revert-basic',
    chapter: '第 7 章 · 进阶',
    title: '已经推上去的怎么撤',
    summary: '不小心把本机配置推给队友了。先撤掉，再补一份正确的示例配置，最后推上去。',
    background:
      '你把一份写着本机路径的 config.json 提交并推送了，队友拉下去直接跑不起来。' +
      '这时不能用「撤销」——那会改写历史，只能强推覆盖。要用 revert：新增一条反向提交把内容抵消掉。' +
      '但撤掉只是止损，配置本身还得有，所以最后还要补一份不含真实路径的示例配置。',
    goal: '分清 reset 和 revert，并体会"撤销之后还要重做正确的"才算收尾。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      await run(['config', 'core.autocrlf', 'false'])
      writeFile(dir, 'README.md', '# 学生信息管理\n\n一个用来练习的小项目。\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])
      await attachFakeRemote(dir)

      // 坏提交：把写着本机路径的配置推了上去
      writeFile(dir, 'config.json', '{\n  "repoPath": "D:\\\\我的项目\\\\代码",\n  "editor": "记事本"\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '加一份本机配置', '--quiet'])
      await run(['push', 'origin', 'main', '--quiet'])
    },
    tasks: [
      {
        id: 'revert',
        title: '先把那条提交撤下来',
        why:
          '它已经在远程了。用「撤销」把 HEAD 往回挪，只会让本地和远程分叉，最后还得强推覆盖——队友那边就乱了。' +
          'revert 是"往前再走一步，把内容退回去"，历史不会断，谁都好拉。',
        how: '在提交图上点最上面那条「加一份本机配置」→ 右边「还原这个提交（revert）」→ 确定。',
        files: ['config.json'],
        check: (ctx) => Boolean(ctx.log[0]?.subject.startsWith('Revert')),
        stuck: async (ctx) =>
          ctx.log[0]?.subject.startsWith('Revert')
            ? ''
            : '还没有反向提交：选中那条「加一份本机配置」，点右边的「还原这个提交（revert）」。',
      },
      {
        id: 'recreate',
        title: '再正确地做一遍：补一份示例配置',
        why:
          '撤掉只是"止损"，配置本身还是得有。问题是：真配置里写着**你这台电脑的路径**，队友拿走根本跑不起来。' +
          '所以团队里的惯例是——**真配置留自己电脑上、不提交；仓库里放一份示例配置（config.example.json）**，' +
          '把路径写成占位符，谁需要就复制一份、改成自己的。',
        how:
          '在练习仓库文件夹里新建 config.example.json，内容照抄这一行（路径必须写成占位符，不能是你电脑上的真实路径）：\n' +
          '{"repoPath": "<你的项目路径>", "editor": "记事本"}\n' +
          '保存 → 回软件点「刷新」→ 在「改动」面板里「暂存」它 → 提交（说明写"补一份示例配置"）。',
        files: ['config.example.json'],
        check: (ctx) => {
          const text = ctx.readFile('config.example.json')
          // 模板里不能出现本机路径（D:\ 或 C:/ 这种），否则别人拿去也用不了
          const hasRealPath = /[A-Za-z]:[\\/]/.test(text)
          return text.includes('repoPath') && !hasRealPath && ctx.status.files.length === 0
        },
        stuck: async (ctx) => {
          if (ctx.status.files.length > 0) {
            return '工作区还有没提交的改动：把 config.example.json 暂存并提交，这一步才算做完。'
          }
          // ctx.readFile 读不到文件时返回空字符串，所以先判空
          const text = ctx.readFile('config.example.json')
          if (!text.trim()) return '还没找到 config.example.json：在练习仓库文件夹里新建它。'
          if (!text.includes('repoPath')) return '文件里没有 repoPath 这个字段，照抄题目里那一行就行。'
          if (/[A-Za-z]:[\\/]/.test(text)) {
            return '文件里还写着本机路径（比如 D:\\）：换成占位符 <你的项目路径>，队友才能用。'
          }
          return ''
        },
      },
      {
        id: 'push',
        title: '把这两条提交都推上去',
        why: 'revert 产生的也是普通提交，推送它就是普通快进推送，不会覆盖队友的东西。队友拉一下就能拿到正确版本。',
        how: '点左栏「推送」。',
        check: async (ctx) => {
          const remote = await ctx.remoteMain()
          return Boolean(remote) && remote === ctx.head
        },
      },
    ],
  },
  {
    id: 'remote-basic',
    chapter: '第 8 章',
    title: '推送与拉取',
    summary: '用本机的一个"假远程"练 push 和 pull，不需要注册账号、不需要网络。',
    background:
      '真实协作里有两份仓库：你电脑上这份，和服务器上那份。别人先推了一个提交到服务器，你的本地就落后了——这时直接推送会被拒绝，必须先拉。这个场景在你自己电脑上造了一个"假服务器"（一个裸仓库），把这一整套走一遍：先被拒绝，再拉取，再推送，最后两边一致。前面几章你可能已经顺手点过「推送」了——那正是这一章要讲清楚的事：推送到底推了什么、什么时候会被拒绝。',
    goal: '理解 origin、上游分支、ahead / behind，并亲手完成一次"先拉后推"。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      const bare = remoteBarePath(dir)

      // 1. 造一个干净的"服务器"
      fs.rmSync(bare, { recursive: true, force: true })
      await run(['init', '--bare', '-b', 'main', bare, '--quiet'])

      // 2. 本地仓库，两个提交
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      await run(['config', 'core.autocrlf', 'false'])
      writeFile(dir, 'README.md', '# 练习：推送与拉取\n\n这个仓库的 origin 指向本机的一个裸仓库。\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])
      writeFile(dir, 'src/student.c', 'void student_list(void) {}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '增加学生列表', '--quiet'])

      // 3. 连上"服务器"并推一次，建立上游分支
      await run(['remote', 'add', 'origin', bare])
      await run(['push', '-u', 'origin', 'main', '--quiet'])

      // 4. 模拟队友：克隆一份、加个提交、推回"服务器"
      const mate = path.join(os.tmpdir(), `gitbuddy-mate-${Date.now()}`)
      fs.rmSync(mate, { recursive: true, force: true })
      try {
        await run(['clone', bare, mate, '--quiet'])
        await git.run(['config', 'user.name', '队友小美'], mate)
        await git.run(['config', 'user.email', 'teammate@example.com'], mate)
        fs.writeFileSync(path.join(mate, '队友的更新.md'), '# 队友小美加的文件\n\n她先推送了。\n', 'utf8')
        await git.run(['add', '-A'], mate)
        await git.run(['commit', '-m', '队友：补充更新说明', '--quiet'], mate)
        await git.run(['push', 'origin', 'main', '--quiet'], mate)
      } finally {
        try {
          fs.rmSync(mate, { recursive: true, force: true })
        } catch {
          // 临时目录删不掉不影响练习
        }
      }
    },
    tasks: [
      {
        id: 'check',
        title: '先「检查远程」：看看自己和远程差多少',
        why: '点「检查远程」执行的是 git fetch——它只把远程的最新情况取回来，不改你的工作区、也不动你的提交。做完之后，提交图上会多出队友那一行（挂着 origin/main 徽标），你就能先看清他改了什么，再决定要不要拉。这一步的意义在于：不检查就直接拉，等于闭着眼睛把别人的代码合进来。',
        how: '点提交图右上角的「检查远程」。然后看那个标签：它会从「同步」变成「落后 origin/main 1 个提交」，图上也会多出一行「队友：补充更新说明」。注意这时你的 main 还没动。',
        check: async (ctx) =>
          // 已经拉过（说明也检查过了），或者刚刚检查出"远程有我还没有的提交"
          ctx.pulled() || (await ctx.trackingAhead()),
      },
      {
        id: 'pull',
        title: '把队友的提交拉下来',
        why: '拉取 = 检查远程（fetch）+ 合并（merge）。它会把远程的新提交真正接进你的分支，文件也会出现在你的工作区。远程比你多一个提交时，直接推送会被 Git 拒绝——因为推上去等于让服务器丢掉队友的工作。正确顺序永远是先拉、再推。',
        how: '先点「推送」试一下——会被拒绝（! [rejected]，fetch first），这是正常的，记住这个提示。然后点「拉取」，队友那个提交和「队友的更新.md」就一起下来了。',
        check: async (ctx) => ctx.pulled() && (await ctx.remoteMergedIntoHead()),
        stuck: (ctx) =>
          ctx.pulled()
            ? ''
            : '「队友的更新.md」还没出现：点左栏「远程仓库」里的「拉取」。只点「检查远程」不会把文件拿下来。',
      },
      {
        id: 'push',
        title: '在本地改点东西，推送上去',
        why: '拉取之后，你的本地包含了远程的全部历史，这时推送才是"快进"，服务器会接受。推送成功后，远程的 main 和你的 HEAD 会指向同一个提交。',
        how: '打开 README.md 加一行字 → 回软件「刷新」→ 暂存 → 提交 → 点「推送」。',
        file: 'README.md',
        check: async (ctx) => {
          const remote = await ctx.remoteMain()
          return ctx.log.length >= 4 && Boolean(remote) && remote === ctx.head
        },
      },
      {
        id: 'sync',
        title: '确认本地和远程完全一致',
        why: '「本地仓库」这张卡片显示的就是你和上游的差距：↑ 是还没推的，↓ 是还没拉的。两个都没有，才说明两边同步了。',
        how: '看左栏「本地仓库」是不是 ✓、「远程仓库」是不是没有 ↓ 数字，工作区是不是 0。',
        check: async (ctx) =>
          ctx.log.length >= 4 &&
          ctx.status.files.length === 0 &&
          ctx.status.ahead === 0 &&
          ctx.status.behind === 0 &&
          (await ctx.remoteMain()) === ctx.head,
      },
    ],
  },

  {
    id: 'remote-conflict',
    chapter: '第 8 章 · 进阶',
    title: '拉取撞上冲突',
    summary: '队友改了你也在改的那一行——先合并、再解决、最后推送。',
    background:
      '上一关是"远程多一个提交、你本地没动"，快进一下就完事了。真实情况往往更麻烦：队友改的正好是你也在改的那一行。这时 git pull 会直接失败（不能快进），Git 不会替你决定留谁的版本。正确做法是把远程分支合并进来，正面处理这次冲突。',
    goal: '掌握"本地与远程分叉"时的完整流程：检查 → 合并远程分支 → 解决冲突 → 完成合并 → 推送。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      const bare = remoteBarePath(dir)

      fs.rmSync(bare, { recursive: true, force: true })
      await run(['init', '--bare', '-b', 'main', bare, '--quiet'])

      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      await run(['config', 'core.autocrlf', 'false'])
      writeFile(dir, 'README.md', '# 练习：拉取撞上冲突\n\n队友和你改了同一个文件的同一行。\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '初始化项目', '--quiet'])
      writeFile(dir, 'src/student.c', 'void student_list(void) {}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '增加学生列表', '--quiet'])

      await run(['remote', 'add', 'origin', bare])
      await run(['push', '-u', 'origin', 'main', '--quiet'])

      // 队友改的正是同一行：return 0; → return 2;
      const mate = path.join(os.tmpdir(), `gitbuddy-mate-${Date.now()}`)
      fs.rmSync(mate, { recursive: true, force: true })
      try {
        await run(['clone', bare, mate, '--quiet'])
        await git.run(['config', 'user.name', '队友小美'], mate)
        await git.run(['config', 'user.email', 'teammate@example.com'], mate)
        fs.writeFileSync(path.join(mate, 'src/main.c'), 'int main(void) {\n    return 2;\n}\n', 'utf8')
        await git.run(['add', '-A'], mate)
        await git.run(['commit', '-m', '队友：返回值改成 2', '--quiet'], mate)
        await git.run(['push', 'origin', 'main', '--quiet'], mate)
      } finally {
        try {
          fs.rmSync(mate, { recursive: true, force: true })
        } catch {
          // 临时目录删不掉不影响练习
        }
      }
    },
    tasks: [
      {
        id: 'check',
        title: '先看看远程有什么变化',
        why: '点「检查远程」执行 git fetch。这时标签会变成"落后 1 个提交"——队友把他那份也推上去了，而你本地还停在老版本。',
        how: '点提交图右上角的「检查远程」，看标签是不是变成「落后 origin/main 1 个提交」。',
        check: async (ctx) => ctx.pulled() || (await ctx.trackingAhead()),
        stuck: async (ctx) =>
          (await ctx.trackingAhead())
            ? ''
            : '还没看到远程的新提交：点右上角「检查远程」，等标签变成「落后 … 1 个提交」。',
      },
      {
        id: 'edit',
        title: '本地也改同一行，并提交',
        why: '要制造分叉，你本地也得往前走一步。故意改同一行，等会儿才会撞上冲突——这正是真实协作里最常见的情形：两个人不约而同修了同一个地方。',
        how: '打开 src/main.c，把 `return 0;` 改成 `return 1;`，保存 → 刷新 → 暂存 → 提交（说明写"本地：返回值改成 1"）。',
        file: 'src/main.c',
        check: (ctx) => ctx.status.ahead >= 1 && ctx.status.behind >= 1,
      },
      {
        id: 'merge',
        title: '合并远程分支，并解决冲突',
        why: '现在点「拉取」会失败——提示不能快进，因为两边都往前走了。这不是错误，是 Git 在说"得先合并"。正确做法：在左栏「远程分支」里对 origin/main 点「合并」，弹窗会预告冲突，点「仍然合并」，然后逐个文件选一个版本，最后点「完成合并」。',
        how: '① 先点一次「拉取」看看它怎么拒绝你（正常现象）；② 左栏「远程分支」→ origin/main →「合并」→「仍然合并」；③ 右边冲突面板选「用我的」或「用他的」；④ 点「完成合并」。',
        file: 'src/main.c',
        check: (ctx) =>
          !ctx.state.merging &&
          ctx.mergesOnMain >= 1 &&
          !ctx.readFile('src/main.c').includes('<<<<<<<'),
        stuck: (ctx) => {
          if (ctx.state.merging) return '还在合并中：冲突面板里选一个版本，然后点「完成合并」。'
          if (ctx.mergesOnMain < 1) {
            return '还没有合并提交：左栏「远程分支」→ origin/main →「合并」→「仍然合并」。'
          }
          return 'src/main.c 里还留着冲突标记，需要重新解决。'
        },
      },
      {
        id: 'push',
        title: '推送上去，两边重新一致',
        why: '合并之后你的本地包含了双方的历史，远程的 main 成了你的祖先，这次推送才是快进，服务器会接受。',
        how: '点左栏「远程仓库」里的「推送」。',
        check: async (ctx) => {
          const remote = await ctx.remoteMain()
          return Boolean(remote) && remote === ctx.head
        },
      },
    ],
  },

  {
    id: 'unrelated-basic',
    chapter: '第 9 章 · 进阶',
    title: '两条历史对不上',
    summary: '远程是别人先建的仓库，和你本地那份毫无关系。把它们接上，再推上去。',
    background:
      '有时候你会在 GitHub 上先建一个仓库（带 README），又在本地重新 init 了一份——两个仓库的第一个提交都不是同一个。' +
      '这时 git 认为它们是两个无关的仓库，普通推送永远 non-fast-forward。这个场景让你亲手遇到它，并选一条路走通。',
    goal: '看懂「无关历史」是怎么回事，并会用「合并两条历史」把两个仓库接成一条线。',
    async build(dir) {
      const run = (args) => git.run(args, dir)
      const bare = remoteBarePath(dir)
      fs.rmSync(bare, { recursive: true, force: true })
      await run(['init', '--bare', '-b', 'main', bare, '--quiet'])

      // 1. 先造"远程那份"：另起一个仓库，历史从零开始，第一个人叫组长
      const shelf = path.join(path.dirname(bare), '.remote-build')
      fs.rmSync(shelf, { recursive: true, force: true })
      fs.mkdirSync(shelf, { recursive: true })
      await git.run(['init', '-b', 'main', '--quiet'], shelf)
      await git.run(['config', 'user.name', '组长'], shelf)
      await git.run(['config', 'user.email', 'leader@example.com'], shelf)
      await git.run(['config', 'core.autocrlf', 'false'], shelf)
      writeFile(shelf, 'README.md', '# 团队仓库\n\n这个仓库是组长先在网页上建的。\n')
      await git.run(['add', '-A'], shelf)
      await git.run(['commit', '-m', '初始化团队仓库', '--quiet'], shelf)
      writeFile(shelf, 'CONTRIBUTING.md', '## 贡献说明\n\n提 PR 之前先跑一遍测试。\n')
      await git.run(['add', '-A'], shelf)
      await git.run(['commit', '-m', '补一份贡献说明', '--quiet'], shelf)
      await git.run(['remote', 'add', 'origin', bare], shelf)
      await git.run(['push', '-u', 'origin', 'main', '--quiet'], shelf)
      fs.rmSync(shelf, { recursive: true, force: true })

      // 2. 本地这份也是从零开始，而且改了同一行 README，等下合并会冲突
      await run(['init', '-b', 'main', '--quiet'])
      await run(['config', 'user.name', '练习生'])
      await run(['config', 'user.email', 'practice@example.com'])
      await run(['config', 'core.autocrlf', 'false'])
      writeFile(dir, 'README.md', '# 我的项目\n\n这是我在本地从零开始写的。\n')
      writeFile(dir, 'src/main.c', 'int main(void) {\n    return 0;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '本地从零开始', '--quiet'])
      writeFile(dir, 'src/helper.c', 'int helper(void) {\n    return 1;\n}\n')
      await run(['add', '-A'])
      await run(['commit', '-m', '加一个辅助函数', '--quiet'])
      await run(['remote', 'add', 'origin', bare])
      // 不设上游：让学生自己撞一次墙
      await run(['fetch', 'origin', '--quiet'])
    },
    tasks: [
      {
        id: 'join',
        title: '让 Git 把两条历史接起来',
        why:
          '两个仓库的第一个提交不同，Git 就认为它们毫无关系，推送永远是 non-fast-forward。' +
          '要接上，得显式告诉 Git「允许合并无关历史」（git pull --allow-unrelated-histories）。',
        how: '点左栏「推送」，会弹出「两个仓库的历史对不上」，选「合并两条历史」。注意图上会出现两条互不相连的线——这是对的。',
        check: (ctx) => ctx.state.merging || ctx.mergesOnMain >= 1,
      },
      {
        id: 'resolve',
        title: '解决 README.md 的冲突',
        why:
          '两边都改了 README 的第一行，合并必然冲突。这正是真实项目里最常见的情形：' +
          '你在本地写了标题，远程那份也有自己的标题，到底留哪个得人来决定。',
        how: '右边冲突面板里选一个版本（或者自己改成一个都能接受的标题），点「标记已解决」，再把合并完成。',
        files: ['README.md'],
        check: (ctx) => !ctx.state.merging && ctx.mergesOnMain >= 1,
        stuck: async (ctx) => {
          if (ctx.state.merging) return '还在合并中：冲突面板里选一个版本，然后点「完成合并」。'
          if (ctx.mergesOnMain < 1) return '还没有产生合并提交——先完成这次合并。'
          return ''
        },
      },
      {
        id: 'push',
        title: '推上去，两边终于是同一条线了',
        why: '合并之后本地包含了双方的全部历史，这时推送就是普通的快进推送，不会再被拒绝。',
        how: '点左栏「推送」。',
        check: async (ctx) => {
          const remote = await ctx.remoteMain()
          return Boolean(remote) && remote === ctx.head
        },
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

async function buildScenario(dir, id) {
  const scenario = findScenario(id)
  resetDir(dir)
  await scenario.build(dir)

  // 远程场景自己造好了 origin；其余场景补一个假远程，
  // 让每一次提交都会显示"领先 N 个提交"——提醒学生提交之后还有推送这一步。
  if (!(await hasOrigin(dir))) {
    try {
      await attachFakeRemote(dir)
    } catch {
      // 场景里没有提交（理论上不会发生）就跳过
    }
  }

  writeMarker(dir, id)
  return { dir, scenarioId: id }
}

async function hasOrigin(dir) {
  try {
    const info = await git.remoteInfo(dir)
    return Boolean(info && info.url)
  } catch {
    return false
  }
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
  let remoteCache = null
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
    head: snapshot.repo.head,
    locals: snapshot.branches.filter((b) => b.kind === 'local'),
    mergesOnMain: Number(await raw(['rev-list', '--merges', '--count', 'main'], '0')),
    /** 读"假服务器"上的 main 指向哪个提交（一次检查只查一趟） */
    async remoteMain() {
      if (remoteCache !== null) return remoteCache
      const bare = remoteBarePath(dir)
      remoteCache = fs.existsSync(bare)
        ? (await raw(['--git-dir', bare, 'rev-parse', 'main'], '')).trim()
        : ''
      return remoteCache
    },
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
    /**
     * 远程的 main 是不是已经在我的历史里（= 真的拉下来了）。
     * 注意不能用"日志里有没有这条提交"来判断——git log --all 会把
     * fetch 回来的远程提交也列出来，那样只点一下「检查远程」就会误判成已拉取。
     */
    async remoteMergedIntoHead() {
      const remote = await ctx.remoteMain()
      if (!remote || !ctx.head) return false
      return git.isAncestor(dir, remote, 'HEAD')
    },
    /** 队友那个文件真的出现在工作区了（只有 pull 才会写下来） */
    pulled: () => fs.existsSync(path.join(dir, '队友的更新.md')),
    /**
     * 本地的 origin/main（远程跟踪分支）是不是比 HEAD 新。
     * 只有 fetch 才会更新这个引用，所以它能区分"检查过远程"和"没检查过"。
     * 注意不能拿裸仓库里的 main 来判断——那是真实远程，一直比本地新。
     */
    async trackingAhead() {
      const track = (await raw(['rev-parse', '--verify', '--quiet', 'origin/main'], '')).trim()
      if (!track) return false
      return !(await git.isAncestor(dir, track, 'HEAD'))
    },
    async aheadOf(branch) {
      return Number(await raw(['rev-list', '--count', `main..${branch}`], '0'))
    },
    async countRange(range) {
      return Number(await raw(['rev-list', '--count', range], '0'))
    },
    /** HEAD 里某个文件的内容（用来判断"工作区到底改了没有"） */
    async headContent(file) {
      return raw(['show', `HEAD:${file.split(path.sep).join('/')}`])
    },
    async headFiles() {
      const out = await raw(['show', '--name-only', '--format=', 'HEAD'])
      return out
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    },
    readFile(rel) {
      try {
        return fs.readFileSync(path.join(dir, rel), 'utf8')
      } catch {
        return ''
      }
    },
  }

  const progress = readProgress(dir)
  let changed = false
  const tasks = []
  // 关卡按顺序解锁：前一步没完成，后面的一律不算 —— 否则「撤销」这种
  // 判定条件（提交数 + 暂存区有东西）会被"单纯暂存一下"提前满足。
  let previousDone = true
  for (const task of scenario.tasks) {
    let auto = false
    if (previousDone) {
      try {
        auto = Boolean(await task.check(ctx))
      } catch {
        auto = false
      }
    }
    const recorded = progress[task.id]
    // 一旦达标就记下来：像"撤销提交"这种操作，做完之后仓库状态又变回去了，
    // 不锁住的话刚刚变绿的任务会莫名其妙退回未完成。
    if (auto && recorded === undefined) {
      progress[task.id] = 'auto'
      changed = true
    }
    const done = auto || recorded !== undefined
    // 没通过时给一句"还差什么"，避免学生明明改了却不知道差在哪
    let stuck = ''
    if (!done && previousDone && typeof task.stuck === 'function') {
      try {
        stuck = (await task.stuck(ctx)) || ''
      } catch {
        stuck = ''
      }
    }
    tasks.push({
      id: task.id,
      title: task.title,
      why: task.why,
      how: task.how,
      file: task.file || '',
      // 一个任务可能要改好几个文件（比如既改 src/main.c 又改 README.md）
      files: task.files || (task.file ? [task.file] : []),
      stuck,
      auto,
      manual: recorded === true,
      done,
    })
    previousDone = done
  }
  if (changed) writeProgress(dir, progress)

  return {
    scenarioId: id,
    chapter: scenario.chapter,
    title: scenario.title,
    background: scenario.background,
    goal: scenario.goal,
    tasks,
  }
}

/**
 * 练习仓库放哪：优先放在"软件自己所在的文件夹"（跟着软件走所在的磁盘），
 * 这样装在 D 盘的用户不会往 C 盘塞东西。软件目录不可写时才退回「文档」。
 * 需要强制指定时用环境变量 GITBUDDY_PRACTICE_ROOT。
 */
function practiceRoot(documentsPath, appRoot) {
  const fromEnv = process.env.GITBUDDY_PRACTICE_ROOT
  if (fromEnv && fromEnv.trim()) return path.resolve(fromEnv.trim())

  // appRoot 由主进程传入（开发时是项目目录，打包后是安装目录的上一级）
  const base = appRoot && appRoot.trim() ? appRoot : process.cwd()
  const local = path.join(base, '.practice')
  try {
    fs.mkdirSync(local, { recursive: true })
    fs.accessSync(local, fs.constants.W_OK)
    return local
  } catch {
    return path.join(documentsPath, 'GitBuddy练习')
  }
}

function defaultDir(documentsPath, appRoot) {
  return path.join(practiceRoot(documentsPath, appRoot), '练习仓库')
}

/** 首次启动时展示的示例仓库，和练习仓库放同一个根目录 */
function demoDir(documentsPath, appRoot) {
  return path.join(practiceRoot(documentsPath, appRoot), '示例仓库')
}

/** 界面上展示用的相对位置，别甩一长串绝对路径给用户 */function dirLabel(documentsPath, appRoot) {
  const dir = defaultDir(documentsPath, appRoot)
  const base = appRoot && appRoot.trim() ? appRoot : process.cwd()
  const rel = path.relative(base, dir)
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return rel
  const underDocs = path.relative(documentsPath, dir)
  if (underDocs && !underDocs.startsWith('..') && !path.isAbsolute(underDocs)) {
    return path.join('文档', underDocs)
  }
  return path.basename(dir)
}

/** 远程场景用的「假服务器」：放在练习仓库旁边的一个裸仓库 */
function remoteBarePath(dir) {
  return path.join(path.dirname(dir), 'GitBuddy远端.git')
}

module.exports = {
  SCENARIOS,
  listScenarios,
  buildScenario,
  checkScenario,
  scenarioOf,
  defaultDir,
  demoDir,
  dirLabel,
  markTask,
}
