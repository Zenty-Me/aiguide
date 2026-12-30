---
title: "GitHub Copilot CLI 入门：安装登录、三种模式与 -p 权限规则实测"
description: "在 GitHub Copilot CLI 1.0.129 上实测安装登录、交互模式（ask/execute、plan、autopilot）、-p 非交互与 --allow-tool 权限规则，拆清指令文件、内置 Agent 和 MCP 的分工，附 Node 版本要求、Windows 路径和常见报错原文。"
category: agent
publishedAt: 2026-12-30
difficulty: 入门
order: 570
tags: ["Copilot", "CLI", "Agent", "权限"]
featured: false
setupNote: true
faq:
  - q: "GitHub Copilot CLI 和编辑器里的 Copilot 补全是什么关系？"
    a: "同一个 Copilot 订阅（或个人账号的 Copilot 权益），不同的入口。编辑器里的补全是内联建议；Copilot CLI 是终端里的 Agent，能读仓库、改文件、跑命令，并按你的授权规则决定哪些动作要问、哪些直接做。它按 AI credits 计费，子代理调用与上下文压缩也会计入消耗。"
  - q: "没有 Copilot 订阅能用 Copilot CLI 吗？"
    a: "官方安装文档说需要有效的 Copilot 订阅，或使用自带模型提供方、符合条件的 Microsoft Entra 账号登录（Entra 只在 Windows 与 macOS 支持）。用个人访问令牌时必须是带 Copilot Requests 权限的 fine-grained PAT，经典 ghp_ 令牌不支持，读取顺序是 COPILOT_GITHUB_TOKEN、GH_TOKEN、GITHUB_TOKEN。"
  - q: "-p 非交互为什么建不了文件？"
    a: "实测 1.0.129 上，不带任何权限规则执行 copilot -p \"Create a file hello.txt\" 时，会直接返回 I couldn't create hello.txt because file writes require user approval in this session.。非交互会话无法弹出审批窗口，所以需要显式放行，例如加 --allow-tool='write(path)'，或按最小范围写成 write(hello.txt)。"
  - q: "copilot init 报错退出码 2 是什么原因？"
    a: "在临时 git 仓库里实测，非交互状态下执行 copilot init 返回 I couldn't create .github/copilot-instructions.md because this session has no file-writing tool.，并以退出码 2 结束。init 需要写文件的工具权限，先交互运行或在命令里用 --allow-tool 放行写入，也可以在仓库里手动建指令文件。"
  - q: "autopilot 模式会一直跑下去吗？"
    a: "不会。官方帮助说明 autopilot 默认最多自动续 5 次，可以用 --max-autopilot-continues 调整。每次续跑都会消耗 AI credits，长任务前建议配合 --max-ai-credits 设上限，并用 /usage 查看当前会话用量。"
  - q: "AGENTS.md 和 .github/copilot-instructions.md 应该写哪个？"
    a: "两者都会被读取。实测 copilot instruction list 在只有一个 AGENTS.md 的仓库里输出 Repository instructions: • AGENTS.md from AGENTS.md。仓库已有 AGENTS.md（Codex、Claude Code 等工具共用）时不必重复建一份；如果团队更习惯 GitHub 原生命名，可以补一个 .github/copilot-instructions.md，内容是项目约定、测试命令和目录说明，不要写成长篇文档。"
---

**GitHub Copilot CLI 是一个终端里的编码 Agent，当前版本 1.0.129，安装后运行 `copilot` 进入交互界面，用 `copilot -p "..."` 以非交互方式接入脚本。** 本文的版本号、命令与报错原文来自 2026-12-30 在 Windows（Node v24.11.0）上的实测，安装渠道和权限规则对照官方文档整理。适合已经在用或准备评估另一款命令行 Agent 的开发者，不需要先买订阅也能读完。

## 先装好，再分清登录方式

官方安装文档列出的环境要求：有效的 Copilot 订阅（或自带模型提供方、符合条件的 Microsoft Entra 账号），运行时要求 Node 22 及以上；Windows 用 PowerShell，macOS 14 及以上，Linux 需要 OpenSSL 3 或配套的 1.1.1 库。安装渠道按平台选一条：

```bash
# npm（跨平台）
npm install -g @github/copilot
copilot --version

# Windows 包管理器
winget install GitHub.Copilot

# macOS Homebrew
brew install --cask copilot-cli

# macOS / Linux 安装脚本
curl -fsSL https://gh.io/copilot-install | bash
```

如果本机 `~/.npmrc` 里设置了 `ignore-scripts=true`，npm 安装可能缺脚本步骤，官方建议临时用 `npm_config_ignore_scripts=false npm install -g @github/copilot`。预发布通道用 `@prerelease` 标签。

登录用 `copilot login`，交互界面里则是 `/login`。除浏览器登录外，也可以走设备码 `copilot login --device-code` 或令牌 `copilot login --with-token`。令牌方式需要个人账号下带 **Copilot Requests** 权限的 fine-grained PAT，经典 `ghp_` 令牌不支持；环境变量按 `COPILOT_GITHUB_TOKEN`、`GH_TOKEN`、`GITHUB_TOKEN` 的顺序读取。

## 交互界面：三种模式与 Shift+Tab

在仓库目录里运行 `copilot`，首次启动会询问是否信任该目录（Yes、Yes remember、No），之后进入带输入框的交互界面。模式用 Shift+Tab 切换，也有 `--mode interactive|plan|autopilot` 与 `--plan` 可直接指定。

<p><img src="/images/github-copilot-cli-guide/modes.webp" alt="Copilot CLI 三种模式信息图：ask / execute 读取与回答、执行前提问审批，plan 先给计划再动手，autopilot 连续自动执行且默认最多续 5 次，底部注明 Shift+Tab 切换模式" width="1280" height="720" style="height:auto" decoding="async"></p>

| 模式 | 行为 | 适合什么任务 |
| --- | --- | --- |
| ask / execute | 提问与只读分析直接回答；要执行命令或改文件时弹出审批 | 了解陌生仓库、确认改动方案 |
| plan | 先给出计划再动手，计划确认后才执行 | 多文件改动、需要先对齐步骤的活 |
| autopilot | 自动连续执行，默认最多自动续 5 次 | 边界清楚、能自己验收的批量修改 |

交互界面里常用的快捷操作（来自 `copilot help commands`）：`!` 开头的行直接跑 shell 命令；`@路径` 引用文件，也可以附加 jpg、png、webp、pdf 等附件；`/model` 切模型，`/context` 看上下文占用，`/compact` 压缩上下文，`/usage` 查看本次会话和账户的用量；`/add-dir` 与 `/cwd` 扩展或切换工作目录；`/sandbox` 控制本地沙箱；`/every` 和 `/after` 定时执行；`/agent`、`/review`、`/security-review`、`/rubber-duck` 调用不同的内置 Agent。会话可以通过 `--resume` 或 `--continue` 找回，`--resume` 会给出类似 `copilot --resume=<uuid>` 的续接命令。

## 非交互 -p 与权限规则

`copilot -p "..."` 适合把 Copilot 接进脚本或 CI。默认情况下它能读文件、回答，但遇到写文件、执行命令这类动作时没有审批窗口可用，只会拒绝。实测行为：

```bash
# 有放行规则时可以正常输出
copilot -p "reply with OK" --allow-tool='shell(git log)'

# 没有任何规则时，写文件请求被直接拒绝
copilot -p "Create a file hello.txt containing the word hi" -s
# I couldn't create `hello.txt` because file writes require user approval in this session.
```

<p><img src="/images/github-copilot-cli-guide/permissions.webp" alt="非交互 -p 权限规则信息图：终端示例 copilot -p \"...\" --allow-tool='shell(git log)' --output-format json，规则写法包含 shell(npm:*)、write(path)、url(domain)、mcp 服务名(工具名)，提示没有规则时 -p 无法弹审批会直接拒绝写文件，--deny-tool 优先于所有 allow" width="1280" height="720" style="height:auto" decoding="async"></p>

权限规则的写法是 `kind(argument)`，`copilot help permissions` 里给出的形式包括 `shell(npm:*)`、`shell(git push)`、`read(path)`、`write(path)`、`url(domain)`、`mcp 服务名(工具名)`，参数可以用 `*` 通配。规则搭配方式：

- `--allow-tool` 只放行列出的动作，粒度越细越好；
- `--deny-tool` 的优先级高于所有放行，包括 `--allow-all` 与 `--yolo`；
- `--allow-all-tools` 或 `--yolo` 放开全部动作，风险等同于把当前用户的本机权限交给模型；
- `--available-tools` / `--excluded-tools` 决定模型能看到哪些工具，不放行的工具连列表里都不出现；
- `--output-format json` 把过程输出成 JSONL，实测首条为 `session.start`，含 `copilotVersion`、`sessionId` 和 `cwd`；配合 `-s` 可以只保留结果。

写脚本时建议先用 `--output-format json` 观察模型请求了哪些工具，再按实际需要补充规则，不要一上来就 `--yolo`。在交互界面里审批一次命令时，界面会给出只同意这一次、为本仓库记住、整个会话记住三个选项，全局记住的规则保存在 `~/.copilot/permissions-config.json`。

## 让 Copilot 读懂仓库：指令文件、内置 Agent 与扩展

Copilot CLI 读取几类自定义指令：`.github/copilot-instructions.md`、`.github/instructions/**/*.instructions.md` 以及仓库根部的 `AGENTS.md`。在只有 AGENTS.md 的仓库里实测 `copilot instruction list`，输出是 `Repository instructions: • AGENTS.md from AGENTS.md`；加 `--json` 可以机读。可以用 `--no-custom-instructions` 临时屏蔽所有自定义指令。

<p><img src="/images/github-copilot-cli-guide/context.webp" alt="让 Copilot CLI 读懂仓库的分层信息图：指令文件层列出 .github/copilot-instructions.md、AGENTS.md 与 *.instructions.md，内置 Agent 层列出 Explore、Task、Code review、Rubber duck，扩展层列出 MCP 服务、Skills 与自定义 Agent，底部命令 copilot instruction list" width="1280" height="720" style="height:auto" decoding="async"></p>

内置的 custom agents 有 Explore、Task、General purpose、Code review、Research 和 Rubber duck，按任务类型分工，主对话负责汇总结果。自定义 Agent 放在 `~/.copilot/agents`、仓库的 `.github/agents`，组织级放在 `.github-private/agents`。扩展层面支持 MCP 服务器、Skills 与插件，连接配置可以从命令行临时注入（`--additional-mcp-config`），也可以用 `copilot mcp`、`copilot skill`、`copilot plugin` 管理。

习惯用 Codex 的可以直接沿用 AGENTS.md，[Codex 项目上下文](/articles/codex-project-context/)里讲过的写法在这里同样适用。同机装了多个 CLI 工具的话，[Codex、Claude Code 与 Antigravity 共存配置](/articles/claude-code-codex-antigravity-coexist/)给了共享规则文件的拆法；MCP 接法可参考[把本地 stdio MCP 服务器接到 Claude Code](/articles/claude-code-mcp/)，思路一致。

## 计费、沙箱与几个容易踩的坑

按 `copilot help billing` 的说明，Copilot CLI 有两种计量口径：新版按 AI credits，每次模型调用按 tokens 计费，子代理和上下文压缩也算在内；旧版按 premium requests 和模型倍率计算。`/usage` 能看当前会话和账户的用量，`--usage-output-file` 可以把用量写到文件，`--max-ai-credits` 能设上限。长任务里比较常见的问题是上下文塞满后成本上升，这时用 `/compact` 压缩，或把不相关的目录从 `--add-dir` 里去掉。

沙箱方面，交互界面里 `/sandbox enable` 开启本地沙箱，也提供 `copilot sandbox ca status|create|trust|rotate|remove` 管理证书；云端执行走 `copilot --cloud`。无论沙箱开没开，`--deny-tool` 里列出的动作都不会执行。

实测中另外两个坑：`copilot init` 在非交互环境里因为缺少文件写入权限直接失败，退出码 2，报错原文为 `I couldn't create .github/copilot-instructions.md because this session has no file-writing tool.`；`--allow-tool` 的参数在 PowerShell 里用单引号包住，`shell(git log)` 这类带空格的参数才能原样传入。

## 和其他命令行 Agent 的边界

Copilot CLI 的交互形态与 Codex CLI、Claude Code 接近：交互问答、可回收会话、权限规则、项目指令文件、MCP 接入、非交互模式。差别主要在生态与计费口径上，Copilot CLI 默认接 GitHub 账号与 Copilot 订阅并按 AI credits 计数，且提供 `/review`、`/security-review`、`/pr` 这类和 GitHub 流程贴近的内置命令。要比较几款 CLI 的实际成本，站内[Codex、Antigravity 与 Cursor 成本选择](/articles/codex-antigravity-cursor-cost-selection/)按订阅档位算过一轮；第一次上手可以顺着[Codex CLI 安装与登录](/articles/codex-install-login/)或[Claude Code 安装](/articles/claude-code-install/)的思路，先做只读任务再逐级放开权限。本文没有在同一任务上横向测过几款工具的表现，不做速度或质量排名，实际选型以自己仓库的验证结果为准。
