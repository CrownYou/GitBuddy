const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const git = require('./git')

/**
 * 首次打开软件时给一个"能看能点"的示例仓库。
 *
 * 内容和一个真实小项目差不多：两次分支开发、两次合并、一个标签、
 * 几条不同作者的提交，以及未提交的改动——这样提交图、三个区、命令历史
 * 一打开就都是有内容的，而不是一个空界面。
 */
async function ensureDemo(dir) {
  if (fs.existsSync(path.join(dir, '.git'))) return dir

  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })

  const run = (args) => git.run(args, dir)

  const write = (rel, text) => {
    const full = path.join(dir, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, text, 'utf8')
  }

  const commit = async (message, date) => {
    const msgFile = path.join(os.tmpdir(), `gitbuddy-demo-${Date.now()}.txt`)
    fs.writeFileSync(msgFile, message, 'utf8')
    await run(['add', '-A'])
    await run(['commit', '-F', msgFile, '--quiet'])
    fs.rmSync(msgFile, { force: true })
    return date
  }

  const merge = async (branch, message) => {
    const msgFile = path.join(os.tmpdir(), `gitbuddy-demo-merge-${Date.now()}.txt`)
    fs.writeFileSync(msgFile, message, 'utf8')
    await run(['merge', '--no-ff', '--no-commit', branch])
    await run(['commit', '-F', msgFile, '--quiet'])
    fs.rmSync(msgFile, { force: true })
  }

  await run(['init', '-b', 'main', '--quiet'])
  await run(['config', 'user.name', '小张'])
  await run(['config', 'user.email', 'xiaozhang@example.com'])
  await run(['config', 'core.autocrlf', 'false'])

  write('README.md', '# 学生信息管理系统\n\n一个用来练习 Git 的小项目。\n')
  write('src/main.c', 'int main(void) {\n    return 0;\n}\n')
  await commit('初始化项目：添加 README 和主程序入口')

  write('src/main.c', 'int main(void) {\n    print_menu();\n    return 0;\n}\n')
  write('src/student.c', 'void print_menu(void) {\n    /* 打印主菜单 */\n}\n')
  await commit('加上主菜单和学生模块')

  await run(['checkout', '-b', 'feature/login', '--quiet'])
  write('src/login.c', 'int login(const char *user, const char *pass) {\n    return 0;\n}\n')
  await commit('实现登录函数')
  write(
    'src/login.c',
    'int login(const char *user, const char *pass) {\n    if (!user || !pass) return -1;\n    return check_password(user, pass);\n}\n',
  )
  await commit('修复登录密码框不显示的问题')

  await run(['checkout', 'main', '--quiet'])
  await run(['checkout', '-b', 'feature/api', '--quiet'])
  write('src/api.c', 'int fetch_weather(void) {\n    return 200;\n}\n')
  await commit('增加天气接口')
  write(
    'src/api.c',
    'int fetch_weather(void) {\n    for (int i = 0; i < 3; i++) {\n        if (try_once()) return 200;\n    }\n    return 500;\n}\n',
  )
  await commit('接口支持失败重试')

  await run(['checkout', 'main', '--quiet'])
  write('docs/使用说明.md', '# 使用说明\n\n1. 编译：make\n2. 运行：./student\n')
  await commit('补充中文使用说明')

  await merge('feature/api', '合并天气接口分支')
  await merge('feature/login', '合并登录功能')

  await run(['tag', '-a', 'v1.0.0', '-m', '第一个版本'])

  write(
    'README.md',
    '# 学生信息管理系统 v1.0.0\n\n一个用来练习 Git 的小项目。\n\n## 功能\n- 登录\n- 天气接口\n',
  )
  await commit('更新版本号到 1.0.0')

  // 留一点没提交的改动，打开就能看到「三个区」不是空的
  write('src/main.c', 'int main(void) {\n    init();\n    print_menu();\n    return 0;\n}\n')
  write('src/todo.md', '- 加单元测试\n- 写课程设计报告\n')
  await run(['add', 'src/todo.md'])

  return dir
}

module.exports = { ensureDemo }
