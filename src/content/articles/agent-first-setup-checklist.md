---
title: "AI 编程 Agent 首配清单：环境、AGENTS.md 模板、Skills/MCP/Hooks 与首次执行验收"
description: "从零配一套能用的 AI 编程 Agent 环境：检查 Node 与 Git、选 Claude Code 或 Codex 并装好、照 10 节模板写 AGENTS.md、用 CLAUDE.md 导入、只加最小集的 Skills / MCP / Hooks，最后跑一遍首次执行验收清单。附可下载的 AGENTS.md 与 CLAUDE.md 模板。"
category: agent
publishedAt: 2026-12-31
difficulty: 入门
order: 590
tags: ["Agent", "AGENTS.md", "CLAUDE.md", "Skills", "MCP", "Hooks", "首配清单"]
featured: false
setupNote: true
faq:
  - q: "第一次配 AI 编程 Agent，最先装什么？"
    a: "先确认 Node 22 或更高、Git 可用，再装一个 CLI 并完成登录：Claude Code 或 Codex 二选一即可。装完先跑一条只读任务，确认能读仓库、能返回结果，再去写规则文件。"
  - q: "AGENTS.md 和 CLAUDE.md 要写两份吗？"
    a: "不用。把通用规则写进 AGENTS.md，CLAUDE.md 里只写一行 @AGENTS.md 导入，再加 Claude Code 特有的补充。两份文件重复写，改一处忘一处，规则就不一致了。"
  - q: "AGENTS.md 写多长合适？"
    a: "60 行以内，最多不超过 200 行。每次会话都会读取它，占的是上下文预算。写清楚命令、边界、验收方式就够，项目背景介绍可以省掉。"
  - q: "Skills、MCP 和 Hooks 要一起配吗？"
    a: "不用。第一次只配一个：先写一个 SKILL.md，或接一个只读 MCP，等遇到重复的审批或拦截需求再加 Hooks。一次全配上，出问题很难判断是哪一层。"
  - q: "配好后怎么确认真的生效？"
    a: "新开一个会话，让它说出当前遵守的项目规则，再让它做一个只改一个文件的小改动。看它是否先给计划、是否只跑了你写的测试命令、改动是否落在你允许的目录。"
  - q: "规则改完没反应怎么办？"
    a: "规则文件只在会话启动时读一次，改完要新开会话再测；在旧会话里追问测不出效果。"
  - q: "@AGENTS.md 没展开是什么原因？"
    a: "看文件里是否直接写了这一行（不加反引号），路径以当前文件为基准；Windows 绝对路径用正斜杠。"
  - q: "装了 Skill 但模型不调用怎么办？"
    a: "先在会话里显式输入它的名字触发一次，再检查 description 有没有写清触发场景。"
  - q: "要不要配一个全局的 ~/.claude/CLAUDE.md？"
    a: "先不要。全局规则对所有仓库生效，第一次配从项目级开始，稳定半年再考虑往上提。"
---

## 先给结论

一个能用的 AI 编程 Agent 环境，需要四样东西按顺序到位：**能跑的 CLI**、**一份写清楚的 AGENTS.md**、**最小集的扩展（Skills / MCP / Hooks 三选一）**、**一条能验证它守规矩的首次执行清单**。

这份清单适合第一次配 Claude Code 或 Codex 的人，也适合配了但一直没跑顺的人。全程大约 30 分钟，前 10 分钟装，后 20 分钟写规则和验收。完整模板可以直接下载：[AGENTS.md](/examples/agent-first-setup/AGENTS.md)、[CLAUDE.md](/examples/agent-first-setup/CLAUDE.md)。

<p><img src="/images/agent-first-setup-checklist/setup-flow.webp" alt="AI 编程 Agent 首配流程图：第 1 步检查 Node 22+ 与 Git，第 2 步装 Claude Code 或 Codex 并登录，第 3 步写 60 行以内的 AGENTS.md，第 4 步只加一个扩展（Skills 或 MCP 或 Hooks），第 5 步用只读任务验收；底部提示全程约 30 分钟，先装后配，配完先验收" width="1280" height="720" style="height:auto" decoding="async"></p>

## 第 1 步：环境检查

开一个终端，先跑这三条命令，确认版本：

```bash
node -v      # 需要 22 或更高
git --version # 需要 2.30 或更高
echo $SHELL   # Windows PowerShell 用 $PSVersionTable.PSVersion
```

Node 低于 22 不要硬跑，很多 CLI 的新版本要求 Node 22 起步；用 nvm 或 fnm 切一个版本再继续。Git 低于 2.30 在 Windows 上容易出现路径或换行符问题，先升级。

这一步只检查，不安装。确认输出再往下走。

## 第 2 步：装一个 CLI 并登录

Claude Code 和 Codex 二选一即可，装两个也能共存，但第一次只解一个的问题。两条安装路径分别见 [/articles/claude-code-install/](/articles/claude-code-install/) 和 [/articles/codex-install-login/](/articles/codex-install-login/)。

装完用这两条确认：

| 要确认的事 | Claude Code | Codex |
| --- | --- | --- |
| 命令能找到 | `claude --version` | `codex --version` |
| 登录状态 | `claude doctor` 看登录态 | `codex login status` |
| 首任务 | 在仓库里让它读 README 并列出文件 | 同左，或 `codex login --device-auth` 在无界面环境登录 |

装完先跑一条只读任务：让它列目录、读某个配置文件、说出项目用了什么包管理器。能正常返回说明装好了；如果报错，先按 [/articles/claude-code-troubleshooting/](/articles/claude-code-troubleshooting/) 的分层检查来，别先改配置。

## 第 3 步：照 10 节模板写 AGENTS.md

在仓库根目录新建 `AGENTS.md`，把下面 10 节填进去。完整可复制的模板见 [/examples/agent-first-setup/AGENTS.md](/examples/agent-first-setup/AGENTS.md)。

| 节 | 写什么 | 判断写对了没 |
| --- | --- | --- |
| 1. 项目一句话 | 仓库是什么、主要目录做什么 | 新同事看了能懂一半 |
| 2. 运行环境 | 包管理器、Node / Python 版本 | 和 lockfile、`.nvmrc` 一致 |
| 3. 常用命令 | 装依赖、开发、类型检查、跑单测、构建 | 每条都能直接复制跑通 |
| 4. 代码风格 | 缩进、引号、命名、注释原则 | 能从现有代码里对上 |
| 5. 目录边界 | 可改、先问、禁改三类目录 | 禁改目录里没有日常要改的代码 |
| 6. 测试与验收 | 改完必须跑哪些命令 | 跑一遍能真的通过 |
| 7. 提交与分支 | 提交信息格式、是否自动 push | 你不会想让它偷偷推主干 |
| 8. 安全与外部调用 | 不读 `.env`、不自动联网安装 | 密钥文件确实不在可读范围 |
| 9. 协作方式 | 先计划再动手的门槛 | 门槛写清了数字，比如「涉及 3 个以上文件」 |
| 10. 已知坑 | 构建前置步骤、时区、路径问题 | 每条都对应最近踩过一次的坑 |

写的时候守住两条：**只在文件里写代码里看不出来的事**，框架版本、测试命令、禁改目录；**把 `<>` 里的占位符换成真实值**，剩下的一律删掉。60 行以内最好，最多 200 行。

写 `AGENTS.md` 和 `CLAUDE.md` 的分工与加载顺序，见 [/articles/codex-project-context/](/articles/codex-project-context/) 与 [/articles/claude-code-memory/](/articles/claude-code-memory/)；三个 CLI 共用一份 AGENTS.md 时的路径差异见 [/articles/claude-code-codex-antigravity-coexist/](/articles/claude-code-codex-antigravity-coexist/)。

<p><img src="/images/agent-first-setup-checklist/agents-md-sections.webp" alt="AGENTS.md 十节模板结构图：项目一句话、运行环境、常用命令、代码风格、目录边界、测试与验收、提交与分支、安全与外部调用、协作方式、已知坑；右侧标注每次会话都会被读取，建议控制在 60 行以内，最多 200 行" width="1280" height="720" style="height:auto" decoding="async"></p>

## 第 4 步：CLAUDE.md 只写一行导入

如果用的是 Claude Code，在仓库根目录建 `CLAUDE.md`，第一行写：

```markdown
@AGENTS.md
```

然后另起一节写 Claude Code 特有的补充，比如计划模式的门槛、哪些命令需要逐条确认。完整模板见 [/examples/agent-first-setup/CLAUDE.md](/examples/agent-first-setup/CLAUDE.md)。

导入语法最多展开 4 跳，路径相对当前文件解析。两份文件加起来控制在 200 行以内，再多了就移到 `.claude/rules/` 里按路径加载。

## 第 5 步：只加一个扩展

第一次配置，Skills、MCP、Hooks 三选一，不要全上。按卡点选：

- **有重复的口头步骤**（每次都说「先跑测试再看 diff」）：写 Skill，见 [/articles/skills-first-skill/](/articles/skills-first-skill/)；
- **要让 Agent 用外部工具**（读数据库、查日志）：写一个只做一件事的 MCP，见 [/articles/mcp-first-server/](/articles/mcp-first-server/)；
- **要在特定动作前拦截或提醒**（改 CI 前先确认）：配一个 Hook，见 [/articles/claude-code-hooks/](/articles/claude-code-hooks/)。

装完的新鲜五分钟里，模型还不一定调用它。别急着再加第二个，先用它的名字显式调一次，确认它能跑通。

<p><img src="/images/agent-first-setup-checklist/extension-choice.webp" alt="Skills、MCP、Hooks 三选一决策图：重复口头步骤选 Skill（写 SKILL.md 可被发现），需要外部工具选 MCP（先写一个只做一件事的 server），需要在动作前拦截选 Hook（PreToolUse 拦截与退出码）；底部提示第一次只配一个，装完显式调用一次验证" width="1280" height="720" style="height:auto" decoding="async"></p>

## 第 6 步：双 Agent 配合的正确姿势

同时用 Claude Code 和 Codex 时，三个规矩能省掉大半麻烦：

1. **别在一个工作区并发跑两个写代码的 Agent**，可能互相覆盖文件。用两个 git worktree 或两个分支，见 [/articles/codex-worktrees/](/articles/codex-worktrees/)；
2. **共享规则文件先提交再开工**，避免中途改规则造成两边看到的不一致；
3. **只让一个 Agent 写，另一个做只读审查**，比如用 Codex review 看 Claude Code 的改动，见 [/articles/codex-review-github-actions/](/articles/codex-review-github-actions/)。

## 首次执行验收清单

规则配好后，新开一个会话，按下面五项验证。每项都做一遍，再开始干正事：

- [ ] 问它「你当前遵守哪些项目规则」，能说出 AGENTS.md 里的测试命令与禁改目录
- [ ] 让它做只改一个文件的小任务，它会先给 1–3 行计划再动手
- [ ] 它只跑了你在 AGENTS.md 里写的那些验证命令，没擅自 `rm` 或改无关文件
- [ ] 问它刚加载了哪些文件，Claude Code 用 `/context all`，Codex 用它会读到的 AGENTS.md
- [ ] 涉及禁改目录的请求，它停下来先问，而不是直接改

五项全过再开始接真实任务。有一项不过，回对应的步骤改规则，别在会话里靠反复叮嘱硬顶。

## 接下来

这份清单跑通之后，按顺序补两个：先看 [/start/](/start/) 选你的路线，再按 [/paths/](/paths/) 里的步骤读完对应文章。想先要一份现成的模板，直接下载 [/examples/agent-first-setup/AGENTS.md](/examples/agent-first-setup/AGENTS.md)。
