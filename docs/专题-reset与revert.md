# 专题：`git reset` 的三种模式 与 `git revert`

> 配第 7 章「撤销」使用。本文所有输出都是在真实仓库里跑出来的，不是示意。

## 一、先记住三个"层"

理解 reset 只需要一张图：

```
        提交历史                暂存区                工作区
      （.git 里）            （下次提交的内容）      （你正在编辑的文件）

  A ── B ── C ← HEAD              index              main.c
```

- **HEAD**：当前分支指向哪个提交
- **暂存区（index）**：下一次 `commit` 会打包进去的内容
- **工作区**：磁盘上你正在编辑的文件

`git reset` 做的事只有一句：**把 HEAD 挪到某个提交，然后按"模式"决定要不要顺手覆盖暂存区和工作区。**

三种模式的区别，就是"覆盖到哪一层"：

| 模式 | 移动 HEAD | 重置暂存区 | 重置工作区 | 一句话 |
|---|:---:|:---:|:---:|---|
| `--soft` | ✅ | ❌ | ❌ | 只退提交，改动全留着（在暂存区） |
| `--mixed`（默认） | ✅ | ✅ | ❌ | 退提交，改动退回工作区 |
| `--hard` | ✅ | ✅ | ✅ | 连文件一起退回去，改动没了 |

---

## 二、实测：同一个操作，三种结果

准备一个仓库，三个提交：

```
d8fa5e1 C 加 init（这次提交想撤掉）
2151028 B 加菜单
0bb1b3a A 初始化
```

`src/main.c` 当前内容是：

```c
int main(void) {
    print_menu();
    init();
    return 0;
}
```

### 1. `git reset --soft HEAD~1`

```
$ git log --oneline
2151028 B 加菜单
0bb1b3a A 初始化

$ git status --short --branch
## main
M  src/main.c

$ cat src/main.c
int main(void) {
    print_menu();
    init();
    return 0;
}
```

**看到了什么**：

- C 这个提交消失了
- `M ` 的第一列是 `M`（`M ` 表示"暂存区有改动"）
- 文件内容**一个字没变**，`init();` 还在

**等价于**：把 C 的改动原样放回暂存区，等着你重新提交。

### 2. `git reset --mixed HEAD~1`（也就是不带参数的 `git reset HEAD~1`）

```
$ git log --oneline
2151028 B 加菜单
0bb1b3a A 初始化

$ git status --short --branch
## main
 M src/main.c

$ cat src/main.c
int main(void) {
    print_menu();
    init();
    return 0;
}
```

**和 soft 的区别只有一个空格**：`M ` 变成了 ` M`——`M` 跑到了第二列，意思是"**工作区**有改动，暂存区是干净的"。

文件内容还是没变。所以：

- `--soft`：改动在**暂存区**，可以直接 `commit`
- `--mixed`：改动在**工作区**，要重新 `add` 再 `commit`

### 3. `git reset --hard HEAD~1`

```
$ git log --oneline
2151028 B 加菜单
0bb1b3a A 初始化

$ git status --short --branch
## main

$ cat src/main.c
int main(void) {
    print_menu();
    return 0;
}
```

**这次文件真的变了**：`init();` 那行没了，工作区干净。

**只有 `--hard` 会动你的文件。** 这也是它唯一危险的地方——没提交的改动会一起消失。

---

## 三、什么时候用哪个

### `--soft`：提交早了，想补充内容

```bash
git commit -m "写了一半的功能"     # 提交完发现还有两行没加
# 继续改代码...
git add .
git commit --amend                  # 或者 reset --soft 后重新提交
```

最常见的用法是"刚才那次提交漏了文件"。

### `--mixed`：提交早了，而且想重新挑文件

```bash
git reset HEAD~1        # 提交没了，改动全部退回工作区
git add src/main.c      # 这次只提交 main.c，不带 README
git commit -m "..."
```

### `--hard`：彻底不要了

```bash
git reset --hard HEAD~1   # 这次提交和改动我都不想要
```

⚠️ **执行前先确认**：`git status` 里有没有你还没提交、但想保留的东西。`--hard` 会连它们一起丢。

### 后悔药：`git reflog`

`--hard` 之后也不是真的没了。Git 保留了一段时间的操作日志：

```bash
git reflog
# d8fa5e1 HEAD@{1}: reset: moving to HEAD~1
# d8fa5e1 HEAD@{2}: commit: C 加 init
git reset --hard d8fa5e1     # 找回来
```

**只要 reflog 里还有那条记录，就能救回来。** 这是 Git 里最有用的一条救命命令。

---

## 四、`git revert`：开倒车，不是回到过去

`reset` 是"把历史抹掉"，`revert` 是"**新增一个提交，内容是某个老提交的反向操作**"。

```
$ git revert --no-edit HEAD
[main 60be3bd] Revert "C 加 init（这次提交想撤掉）"
 1 file changed, 1 deletion(-)

$ git log --oneline
60be3bd Revert "C 加 init（这次提交想撤掉）"     ← 新提交
d8fa5e1 C 加 init（这次提交想撤掉）             ← 原来那个还在
2151028 B 加菜单
0bb1b3a A 初始化

$ cat src/main.c
int main(void) {
    print_menu();
    return 0;
}
```

**关键点**：

- 历史**没有被改写**，而是又往前走了一步
- 文件内容回到了"没有 init() 的样子"
- 原来那个提交仍然在历史里，两个提交并排存在

### 为什么需要 revert

因为**已经推到远程的历史不能随便改**。你 `reset` 之后再强推，队友本地的历史就和你不一致了，下一次他拉取会一团乱。

所以团队协作的规矩是：

> 已经推送出去的提交，用 `revert` 撤销；只在自己本地、还没推的提交，才用 `reset`。

### revert 一个"中间"的提交

```bash
$ git revert --no-edit 2151028
Auto-merging src/main.c
CONFLICT (content): Merge conflict in src/main.c
```

这是刚才实测的结果：B 加了 `print_menu()`，C 又在这行下面加了 `init()`。你想撤销 B，但 C 依赖 B 的位置，**Git 撞冲突了**。

revert 和 merge 一样会产生冲突，处理方式也一样：改文件 → `git add` → `git revert --continue`（或者 `git revert --abort` 放弃）。

---

## 五、reset 与 revert 对照

| | `git reset` | `git revert` |
|---|---|---|
| 历史 | **改写**（提交消失） | **不变**（新增一个反向提交） |
| 安全 | 本地未推送时安全 | 任何时候都安全 |
| 已推送的提交 | ❌ 会导致别人的历史对不上 | ✅ 推荐 |
| 撤销多个提交 | 一次退到位 | 逐个 revert |
| 冲突 | 无（直接覆盖） | 可能有 |
| 在 GitBuddy 里 | 「撤销」按钮 = `--soft`；「撤销这次合并」= `--hard` | 暂未提供图形入口，用命令行 |

---

## 六、怎么选：一张判断图

```
你想撤销的是……
│
├─ 还没提交的改动？
│    └─ 不是 reset 的事 → 取消暂存 / 直接改回去
│
└─ 已经提交的？
     │
     ├─ 这个提交已经推送到远程了吗？
     │    │
     │    ├─ 推了  → git revert（保留历史）
     │    └─ 没推  → git reset
     │
     └─ 用哪种 reset？
          ├─ 改动还要，想直接重新提交     → --soft
          ├─ 改动还要，想重新挑文件       → --mixed（默认）
          └─ 改动不要了                   → --hard（先看 git status！）
```

---

## 七、常见误解

**❌ "`reset --hard` 之后东西就永远没了"**
→ 大多数情况能从 `git reflog` 里找回来（Git 默认会把操作记录和游离对象保留几十天，具体时长看 `gc.reflogExpire`）。

**❌ "`git reset` 会动别人的仓库"**
→ 只动你自己的本地仓库。真正影响别人的是"reset 之后再强推"。

**❌ "`revert` 会删掉那个提交"**
→ 不会，原来那个提交还在历史里，只是又多了一个反向提交。

**❌ "`--mixed` 也会改文件"**
→ 不会。三种模式里只有 `--hard` 碰工作区的文件。

**❌ "撤销提交 = 删除文件"**
→ 完全两回事。撤销提交只动历史，文件还在。

---

## 八、自测题

1. 提交后想补一个文件进去，用哪种 reset？
2. 提交后发现整个提交都是垃圾，改动也不想留，用哪种？
3. 已经把错误提交推到 GitHub 了，应该用 reset 还是 revert？
4. `reset --hard` 之后还救得回来吗？怎么救？
5. `git status` 显示 `M  a.c` 和 ` M a.c` 有什么区别？

<details>
<summary>答案</summary>

1. `--soft`（改动留在暂存区，直接再提交）
2. `--hard`（唯一会动工作区文件的模式）
3. `revert`（改写已推送的历史会让队友炸）
4. 大概率能，用 `git reflog` 找到原来的提交号，再 `reset --hard` 回去
5. `M ` 第一列：暂存区相对 HEAD 有改动；` M` 第二列：工作区相对暂存区有改动

</details>

---

## 九、命令速查

```bash
# reset
git reset --soft HEAD~1      # 撤销最近一次提交，改动留在暂存区
git reset HEAD~1             # 撤销提交，改动退回工作区（= --mixed）
git reset --hard HEAD~1      # 撤销提交，并丢弃改动
git reset --hard <提交号>     # 回到某个提交
git reset HEAD <文件>         # 只把某个文件移出暂存区（不碰历史）

# revert
git revert <提交号>           # 生成一个反向提交
git revert --no-edit <提交号>  # 不打开编辑器，用默认说明
git revert --continue         # 解决冲突后继续
git revert --abort            # 放弃这次 revert

# 后悔药
git reflog                    # 看操作历史
git reset --hard <提交号>      # 从 reflog 里找回来后用这个回去
```
