---
title: "Claude Code 会话恢复与分叉：--continue、--resume、--fork-session 和后台会话"
description: "在 Claude Code 2.1.354 上对照 claude --help 与本机 ~/.claude 目录：-c 接着当前目录的最近对话，-r 按 ID 或名称恢复，--fork-session 另开新会话 ID，--bg 把会话放后台后用 agents、attach、logs、stop、rm 管理，会话记录落在哪个 jsonl 文件里也写清了。"
category: claude-code
publishedAt: 2027-01-01
updatedAt: 2027-01-01
difficulty: 入门
order: 600
tags: ["Claude Code", "CLI", "会话恢复", "后台任务"]
featured: false
setupNote: true
faq:
  - q: "关掉终端后怎么接着上次的 Claude Code 对话？"
    a: "回到上次启动 claude 的项目目录，运行 claude -c，继续当前目录最近一次对话。想从多条里挑一条，运行 claude -r，列表里可以输入关键词搜索，也可以选中带名字的会话。"
  - q: "claude -c 找不到昨天的会话怎么办？"
    a: "-c 和 --continue 只找当前目录最近的一次对话。先确认终端所在路径与昨天一致，包括 git worktree、WSL 和不同盘符；换了目录就回到原目录，或者用 claude -r <session-id> 按 ID 恢复，ID 可以在 ~/.claude/projects/<目录>/ 下按 jsonl 文件名找。"
  - q: "--fork-session 会把项目文件也复制一份吗？"
    a: "不会。帮助原文写的是 When resuming, create a new session ID instead of reusing the original，分叉的是对话记录和会话 ID，工作区文件仍是当前目录里的同一批。要让两套改法各自改代码，先给每套建一个 git worktree。"
  - q: "claude --bg 之后怎么找回那个后台会话？"
    a: "启动时终端会打印一个 id。用 claude agents 列出后台会话，claude attach <id|name> 把它接回当前终端，claude logs <id|name> 看输出，claude stop <id> 停止。停止后对话仍保留，claude --resume 还能列出并恢复。"
  - q: "claude rm 和 claude stop 有什么区别？"
    a: "帮助里 stop|kill 只停止后台会话，对话保留，claude attach 可重新打开；rm 会移除后台会话并删掉它的 worktree，对话同样保留，仍能出现在 claude --resume 列表里。要删的是项目全部 Claude Code 数据（transcripts、tasks、file history 和 ~/.claude.json 里的项目条目），用的是 claude purge [path]。"
  - q: "换了一个账号登录，还能恢复之前的会话吗？"
    a: "帮助里 --allow-account-switch 的说明是：恢复时让当前登录继续一个由其他账号或 API key 开启的会话，只对 --print 生效。交互式恢复如果遇到账号不一致的提示，按 Claude Code 登录与限额排查文章核对当前凭据与订阅。"
---

**接着上次对话用 `claude -c`，从多条会话里挑一条用 `claude -r`，保留原会话另开一支加 `--fork-session`，把会话放后台用 `claude --bg`，之后用 `claude agents`、`claude attach`、`claude logs`、`claude stop`、`claude rm` 管它。** 下面所有命令与帮助原文都来自本机 Claude Code 2.1.354（2027-01-01 核对 `claude --help` 和 `~/.claude` 目录），版本不同参数可能有增减，用之前先跑一次 `claude --help` 对一下。

![Claude Code 会话恢复与分叉示意图：同一条对话记录 A 分出三条路，claude -c 继续最近一次对话并沿用同一会话 ID，claude -r 指定 ID 或名称恢复同一会话，claude --resume 加 --fork-session 复制出新会话 ID 且原会话保留](/images/claude-code-session-resume/session-branch.webp)

## 继续、恢复、分叉各管什么

`claude --help` 里和会话相关的选项：

| 目的 | 命令 | 会话 ID | 原对话 |
| --- | --- | --- | --- |
| 继续当前目录最近一次对话 | `claude -c` / `claude --continue` | 不变 | 往后追加 |
| 从列表里挑一条旧对话 | `claude -r` / `claude --resume` | 不变 | 往后追加 |
| 按 ID 或名称直达 | `claude -r <session-id>` 或 `-r <名称>` | 不变 | 往后追加 |
| 保留原对话另开一支 | `claude -r <id> --fork-session` | 新 ID | 停在分叉前 |
| 找回 PR 关联的会话 | `claude --from-pr 123` | 不变 | 往后追加 |
| 后台启动并返回会话 id | `claude --bg` | 新建或沿用 | 按后台规则 |

帮助原文把几个边界写得清楚：`-c, --continue` 是 Continue the most recent conversation in the current directory；`-r, --resume [value]` 是 Resume a conversation by session ID or name, or pick from a list (optionally with a search term)；`--fork-session` 是 When resuming, create a new session ID instead of reusing the original (use with --resume or --continue)；`--from-pr [value]` 是 Resume a session linked to a PR by number or URL, or pick from a list。

![Claude Code 会话命令速查卡片：claude -c 继续当前目录最近会话，claude -r 打开列表或按名称搜索恢复，claude -r <id> --fork-session 分叉为新会话且原会话不动，claude --bg 后台启动并返回会话 id](/images/claude-code-session-resume/session-commands.webp)

## 给会话起个名字，比翻列表快

`-n, --name <name>` 给会话设显示名称，帮助里说名字会出现在提示框、`/resume` 选择器和终端标题里，也用于给新的 cloud 会话命名：

```sh
claude -n fix-csv
```

下次 `claude -r` 时按名字搜索就能定位。`--session-id <uuid>` 用来指定一个具体的会话 ID；`--no-session-persistence` 只在 `--print` 下有效，作用是会话不写磁盘，因此之后也无法恢复。脚本里跑一次性任务时，如果以后还想接着聊，就别加这个参数。

## 会话记录在磁盘上的位置

本机 `~/.claude` 目录里和会话有关的部分：

- `~/.claude/projects/<项目目录编码>/<session-id>.jsonl`：每个会话一个 jsonl 文件，文件名就是会话 ID，同目录下还有 `memory` 子目录。项目目录名由完整路径转写而来，盘符冒号、反斜杠和斜杠都变成短横线，例如 `C:\Users\me\AppData\Local\Temp` 对应 `C--Users-me-AppData-Local-Temp`。
- `~/.claude/history.jsonl`：每行一条输入记录，本机看到的字段有 `display`、`pastedContents`、`timestamp`、`project`、`sessionId`。用它对照哪条输入属于哪个会话。
- `~/.claude.json`：按项目路径记录 `allowedTools`、`mcpServers`、`hasTrustDialogAccepted` 等配置。

这也解释了 `claude -c` 为什么换个目录就找不到人：它只在当前目录对应的项目记录里找最近一条。昨天在 git worktree 里跑的会话，今天就回那个 worktree 目录执行 `-c`；或者在 `~/.claude/projects/` 里找到对应 jsonl 的文件名，用 `claude -r <session-id>` 按 ID 恢复。

## 想试第二种方案就分叉

昨天已经讨论出方案 A，想再推演方案 B 又不想打乱原来的上下文，用：

```sh
claude -r <session-id> --fork-session
```

帮助里还写明 `--fork-session` 可以和 `--continue` 配着用，即 `claude -c --fork-session`：从当前目录最近一次对话复制出一条新会话，新会话拿新 ID，原会话停在分叉前，两边都能用 `claude -r` 找回。

分叉复制的只有对话，不复制文件。两段会话如果在同一目录继续改代码，动的还是同一批文件。要并行修改，先给每套改动建一个 git worktree，做法见 [用 Git worktree 隔离工作区](/articles/codex-worktrees/)，分叉对话只负责两边的思路互不污染。会话轨迹太长想压缩的，见 [上下文压缩怎么配](/articles/claude-code-codex-context-compaction/)。

## 把会话放到后台

`--bg, --background` 的帮助原文是 Start the session in the background and return immediately. Prints the id that `claude attach`, `logs`, `stop` and `rm` take; `claude agents` lists them。加了 `--resume <session-id>` 时，它会在后台沿用这个 ID 继续那条会话，若该会话正在运行则另起一份拷贝并在输出里说明。配套子命令：

| 命令 | 作用 |
| --- | --- |
| `claude agents` | 列出后台会话 |
| `claude attach <id\|name>` | 把后台会话接回当前终端，接受短 ID 或名称的一部分 |
| `claude logs <id\|name>` | 查看后台会话输出 |
| `claude stop <id>` | 停止后台会话，对话保留；`claude attach` 可重开，`claude --resume` 能取回 |
| `claude rm <id>` | 移除后台会话并删掉它的 worktree，对话保留并出现在 `claude --resume` 列表 |
| `claude respawn [options] [id]` | 重启后台会话 |

![后台会话生命周期流程图：claude --bg 启动后返回会话 id，用 claude agents 查看、claude attach 接管、claude logs 看日志，claude stop 停止但对话保留，之后 claude --resume 仍能列出并恢复](/images/claude-code-session-resume/session-background.webp)

`--desktop` 让会话在 Claude Desktop 应用里打开而不是终端，配合 `--continue` 或 `--resume <id>` 指定要接的会话。`--cloud [description|session_id|url]` 按描述新建云会话，或按会话 ID 和 claude.ai/code 链接接上已有云会话；`--teleport [session]` 用来恢复 teleport 会话。

## 清理数据与换账号恢复

`claude purge [options] [path]` 删除某个项目的 Claude Code 数据，包括 transcripts、tasks、file history 以及 `~/.claude.json` 里的项目条目，只影响这台电脑。`claude rm <id>` 不删对话，别把两者弄混。

恢复会话时如果当前登录的账号和会话开启时的账号不同，帮助里有个 `--allow-account-switch`：允许当前登录继续由其他账号或 API key 开启的会话，仅对 `--print` 生效。交互式恢复碰到登录、限额或模型不可用提示，按 [Claude Code 登录与限额排查](/articles/claude-code-rate-limit-and-plan-choice/) 核对订阅和凭据。

## 和 Codex 的做法对照

Codex CLI 的恢复入口是 `codex resume`，换目录要用 `--all`，分叉是 `codex fork`，命令形态和 Claude Code 不一样，细节在 [Codex 终端关了怎么接着聊](/articles/codex-resume-session/)。两套工具都把会话按工作目录分库存放，换目录找不回会话的排查思路是相通的。Claude Code 侧的命令总表以官方 [命令参考](https://code.claude.com/docs/en/commands) 与本机 `claude --help` 为准，本文只写了 2.1.354 上能核对到的选项。
