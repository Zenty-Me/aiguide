---
title: "Codex 终端关了怎么接着聊？用 resume 找回会话，用 fork 另试方案"
description: "在原项目目录恢复 Codex CLI 对话，换目录时用 --all 找到旧会话。用同一个例子分清 resume、--last 和 fork，也能判断为什么列表里没有上次的运行。"
category: codex
publishedAt: 2026-12-08
difficulty: 入门
order: 105
tags: ["Codex", "CLI", "会话恢复", "工作目录"]
featured: false
setupNote: true
faq:
  - q: "Codex 上次的对话找不到了，先查什么？"
    a: "先回到上次启动 Codex 的项目目录，运行 codex resume。如果仍看不到，运行 codex resume --all，按 CWD 核对原工作目录。若上次跑的是 codex exec，还需把非交互会话纳入列表。"
  - q: "codex fork 会创建 Git 分支，或把项目文件还原到旧会话当时的状态吗？"
    a: "codex fork 从已有对话派生一个新会话。项目文件仍取决于当前工作区。要保留两套代码改动，可以另用 Git 分支或 worktree 隔离文件。"
---

关掉终端后，回到上次工作的项目目录，运行 `codex resume`，选中原来的对话就能继续。找不到那条记录时，先检查昨天是从哪个目录启动的 Codex。

## 在原来的项目里续上对话

假设昨天在一个项目里让 Codex 排查导出 CSV 时丢掉表头的问题，今天想接着写测试。打开项目目录下的终端，运行：

```sh
codex resume
```

选中昨天讨论 CSV 的那条会话，问一句“上次把表头丢失定位到哪一步？”。确认是同一个问题，再让 Codex 改文件。如果终端刚刚意外关闭，确定要继续最近一次会话，可以直接运行 `codex resume --last`。

## 换了目录，列表里没有昨天的任务

`codex resume` 默认按当前工作目录筛选。比如昨天在一个 Git worktree 里排查 CSV，今天从主仓打开终端，选择列表可能是空的。用下面这条命令扩大查找范围：

```sh
codex resume --all
```

查看列表里的 **CWD** 一列，也就是那次会话的工作目录。回到对应路径，再运行 `codex resume`，就可以在原工作区继续改代码。如果昨天用的是 WSL 或远程机器，今天也到那里查。各个环境可能分别保存自己的会话，跨目录搜索只覆盖当前环境能读到的记录。

![本机 Codex CLI 帮助摘录：--last 跳过选择列表，--all 显示其他目录，--include-non-interactive 把非交互会话也列出](/images/codex-resume-options.webp)

图中是 2026-12-08 在 Windows 上实测的 `codex-cli 0.172.0` 帮助摘录。若上次从脚本运行了 `codex exec`，这个版本还支持 `codex resume --all --include-non-interactive`，可以把非交互会话也列出来。遇到参数无法识别时，运行 `codex resume --help` 查看本机版本支持哪些选项。[Codex CLI 官方命令参考](https://learn.chatgpt.com/docs/developer-commands?surface=cli)

## 保留原对话，另试一个修法

假设昨天已在讨论改 CSV 导出函数，你想另外推演“只改调用方”会怎样。运行 `codex fork`，选中昨天的会话。新对话带着此前的讨论，可以直接问第二种方案。用 `codex resume` 仍可回到原对话。

两段对话如果操作同一目录，改的仍是同一批文件。只讨论方案时直接 fork 就够了。准备让两边分别改代码时，先用 `git status` 看清已有改动，再为两套方案准备各自的工作区。[用 Git worktree 隔离两套改动](/articles/codex-worktrees/)

如果找回了会话，但发送消息时被要求重新登录，再按[Codex 切号与登录排查](/articles/codex-account-switch-troubleshooting/)核对当前终端使用的凭据。
