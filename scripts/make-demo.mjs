/**
 * 生成一个「练习用」演示仓库。
 *
 * 用法：node scripts/make-demo.mjs [目标目录]
 * 默认生成到 .tmp/demo-repo，包含两条功能分支、两次合并、一个标签，
 * 以及若干未提交改动，用来演示「三个区」和提交图。
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const GIT = process.env.GITBUDDY_GIT || 'C:\\Program Files\\Git\\cmd\\git.exe'
const repo = path.resolve(process.argv[2] || '.tmp/demo-repo')

function git(args, extraEnv = {}) {
  return execFileSync(GIT, args, {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, ...extraEnv },
  })
}

function write(rel, text) {
  const full = path.join(repo, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, text, 'utf8')
}

function commitFile(message, date) {
  const msgFile = path.join(os.tmpdir(), `gitbuddy-msg-${Date.now()}.txt`)
  fs.writeFileSync(msgFile, message, 'utf8')
  git(['add', '-A'])
  git(['commit', '-F', msgFile, '--quiet'], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  })
  fs.rmSync(msgFile, { force: true })
}

function merge(branch, message, date) {
  const msgFile = path.join(os.tmpdir(), `gitbuddy-merge-${Date.now()}.txt`)
  fs.writeFileSync(msgFile, message, 'utf8')
  git(['merge', '--no-ff', '--no-commit', branch])
  git(['commit', '-F', msgFile, '--quiet'], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  })
  fs.rmSync(msgFile, { force: true })
}

fs.rmSync(repo, { recursive: true, force: true })
fs.mkdirSync(repo, { recursive: true })

git(['init', '-b', 'main', '--quiet'])
git(['config', 'user.name', '小张'])
git(['config', 'user.email', 'xiaozhang@example.com'])
git(['config', 'core.autocrlf', 'false'])

write('README.md', '# 学生信息管理系统\n\n一个用来练习 Git 的小项目。\n')
write('src/main.c', 'int main(void) {\n    return 0;\n}\n')
commitFile('初始化项目：添加 README 和主程序入口', '2026-11-01T09:12:00+08:00')

write('src/main.c', 'int main(void) {\n    print_menu();\n    return 0;\n}\n')
write('src/student.c', 'void print_menu(void) {\n    /* 打印主菜单 */\n}\n')
commitFile('加上主菜单和学生模块', '2026-11-02T14:30:00+08:00')

git(['checkout', '-b', 'feature/login', '--quiet'])
write('src/login.c', 'int login(const char *user, const char *pass) {\n    return 0;\n}\n')
commitFile('实现登录函数', '2026-11-03T10:05:00+08:00')
write(
  'src/login.c',
  'int login(const char *user, const char *pass) {\n    if (!user || !pass) return -1;\n    return check_password(user, pass);\n}\n',
)
commitFile('修复登录密码框不显示的问题', '2026-11-04T16:40:00+08:00')

git(['checkout', 'main', '--quiet'])
git(['checkout', '-b', 'feature/api', '--quiet'])
write('src/api.c', 'int fetch_weather(void) {\n    return 200;\n}\n')
commitFile('增加天气接口', '2026-11-05T11:20:00+08:00')
write(
  'src/api.c',
  'int fetch_weather(void) {\n    for (int i = 0; i < 3; i++) {\n        if (try_once()) return 200;\n    }\n    return 500;\n}\n',
)
commitFile('接口支持失败重试', '2026-11-06T09:55:00+08:00')

git(['checkout', 'main', '--quiet'])
write('docs/使用说明.md', '# 使用说明\n\n1. 编译：make\n2. 运行：./student\n')
commitFile('补充中文使用说明', '2026-11-07T15:10:00+08:00')

merge('feature/api', '合并天气接口分支', '2026-11-08T10:00:00+08:00')
merge('feature/login', '合并登录功能', '2026-11-10T17:25:00+08:00')

git(['tag', '-a', 'v1.0.0', '-m', '第一个版本'], { GIT_COMMITTER_DATE: '2026-11-10T18:00:00+08:00' })

write('README.md', '# 学生信息管理系统 v1.0.0\n\n一个用来练习 Git 的小项目。\n\n## 功能\n- 登录\n- 天气接口\n')
commitFile('更新版本号到 1.0.0', '2026-11-12T08:30:00+08:00')

// 留一些未提交的改动，用来演示三个区
write('src/main.c', 'int main(void) {\n    init();\n    print_menu();\n    return 0;\n}\n')
write('src/todo.md', '- 加单元测试\n- 写课程设计报告\n')
git(['add', 'src/todo.md'])

console.log('演示仓库已生成：' + repo)
console.log(git(['log', '--all', '--oneline', '--graph', '--decorate']))
console.log(git(['status', '--short', '--branch']))
