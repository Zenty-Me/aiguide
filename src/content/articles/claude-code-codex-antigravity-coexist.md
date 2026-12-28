---
title: "Claude Code、Codex、Antigravity CLI 同机共存：共享 AGENTS.md 与配置冲突排查"
description: "在 Windows 上同时使用 Claude Code 2.1.354、Codex 0.179.0 与 Antigravity CLI（agy）1.6.1 时，三家分别读取哪些指令文件、如何只维护一份 AGENTS.md、MCP 与 Skills 配置有哪些格式差异，以及规则不生效时的排查顺序。含官方文档核对与本机路径实测。"
category: agent
publishedAt: 2026-12-28
difficulty: 进阶
order: 560
tags: ["Claude Code", "Codex", "Antigravity CLI", "AGENTS.md", "CLI 配置"]
featured: false
setupNote: true
faq:
  - q: "同时在电脑上安装 Claude Code、Codex 和 Antigravity CLI 会互相覆盖吗？"
    a: "默认不会。三者使用各自独立的全局目录（~/.claude、~/.codex、~/.gemini）和登录态，npm 全局安装的 codex、claude 与独立安装的 agy 也各有入口。可能互相影响的是项目里的共享规则文件和重复配置的 MCP 服务，例如同名 MCP 在三个客户端里各启动一次，或 CLAUDE.md 存在后 Claude Code 默认不再读取 AGENTS.md。"
  - q: "能不能只写一份 AGENTS.md，让三个 CLI 都读到？"
    a: "Codex 与 Antigravity CLI 会直接读取项目根目录的 AGENTS.md。Claude Code 默认优先读 CLAUDE.md；工作目录及上层没有 CLAUDE.md 或 CLAUDE.local.md 时，它会回退读取 AGENTS.md。如果仓库里已经有 CLAUDE.md，可以在里面用 @AGENTS.md 导入，或在 /config 的 Project instructions 里设为同时读取 CLAUDE.md 与 AGENTS.md。"
  - q: "CLAUDE.md 里的 @AGENTS.md 导入有什么限制？"
    a: "按 Claude Code 官方记忆文档，导入语法最多展开 4 跳，相对路径相对当前文件解析，Windows 绝对路径建议用正斜杠。导入的文件会占用上下文，官方建议单个 CLAUDE.md 尽量控制在 200 行以内。"
  - q: "为什么我改了 AGENTS.md，Claude Code 没反应？"
    a: "先确认 Claude Code 实际加载的是哪份指令文件。如果当前目录或上层存在 CLAUDE.md 或 CLAUDE.local.md，默认模式下 Claude Code 不会读取 AGENTS.md；另外 .agents/ 目录下的文件不会被 Claude Code 当作指令读取，AGENTS.override.md 也不是它读取的项目指令文件。可以用 /context all 或 /memory 查看已加载的指令。"
  - q: "三个 CLI 的 MCP 配置能直接复制吗？"
    a: "格式和字段不同，不建议直接复制。Claude Code 项目用 .mcp.json，Codex 用 TOML 的 [mcp_servers.<name>] 表，Antigravity CLI 用 mcp_config.json；Antigravity 的远程 MCP 只接受 Streamable HTTP 的 serverUrl 或 url，旧的 httpUrl、sseUrl 不兼容。建议每个工具用各自的命令添加，再用 mcp list 检查实际状态。"
  - q: "修改配置后怎么确认真的生效？"
    a: "改完规则后新开一个会话，再用各工具自己的方式核对：Claude Code 用 /context all 或 /memory，Antigravity CLI 用 /memory show，Codex 可以在新会话直接问它当前遵守哪些项目规则并观察一次小改动是否符合规则。MCP 用 claude mcp list、codex mcp list、agy mcp list 检查，先确认命令和工作目录，再判断是配置路径、项目信任还是字段格式的问题。"
  - q: "用同一工作区同时跑三个 Agent 有什么风险？"
    a: "主要风险是并发写文件。三个 CLI 都能改代码，同时运行可能互相覆盖修改，也会同时触发构建或测试。把任务拆到不同仓库，或给每个 Agent 单独的 git worktree 与分支，最后按正常流程合并；共享规则文件先用提交或 stash 固定下来再开工，减少中途改动造成的规则不一致。"
---

**同一台 Windows 电脑上可以同时安装 Claude Code、Codex 与 Antigravity CLI（命令 `agy`），共用项目根目录的 `AGENTS.md` 作为共同规则底稿，前提是弄清每家读取指令的顺序。** 2026-12-28 在本机核对到 Claude Code 2.1.354、Codex 0.179.0、Antigravity CLI 1.6.1。以下路径和优先级依据官方文档与本机目录实测；登录后的交互行为没有用三个账号分别跑一轮任务验证，文末附可执行的核验清单。

## 三个命令与全局目录

先确认三个命令互不覆盖。2026-12-28 在 Windows 上用 `where.exe` 能找到三个独立入口：`codex` 与 `claude` 来自 npm 全局目录，`agy` 来自独立安装目录。`codex --version` 返回 `codex-cli 0.179.0`，`claude --version` 返回 `2.1.354`，`agy --version` 返回 `1.6.1`。

三家默认从各自的目录读取全局指令、登录态和会话记录，互不复制。项目层的指令文件名有差异，先看这张表：

| 工具 | 本机版本 | 全局指令文件 | 项目指令文件 | MCP 配置入口 |
| --- | --- | --- | --- | --- |
| Claude Code | 2.1.354 | `~/.claude/CLAUDE.md` | `CLAUDE.md`、`.claude/CLAUDE.md`、`CLAUDE.local.md`；没有这些时回退 `AGENTS.md` | 项目 `.mcp.json`，或用 `claude mcp add` 写到用户或本地作用域 |
| Codex | 0.179.0 | 先找 `~/.codex/AGENTS.override.md`，没有才读 `~/.codex/AGENTS.md` | 从仓库根目录到当前目录逐层读取 `AGENTS.md` | `~/.codex/config.toml` 的 `[mcp_servers.<name>]`；项目 `.codex/config.toml` 需信任项目后加载 |
| Antigravity CLI | 1.6.1 | `~/.gemini/GEMINI.md` | `GEMINI.md` 或 `AGENTS.md` | 全局 `~/.gemini/config/mcp_config.json`；工作区 `.agents/mcp_config.json` |

![Claude Code、Codex、Antigravity CLI 三套命令行工具的全局指令路径、项目指令文件与 MCP 配置入口对照图](/images/claude-code-codex-antigravity-coexist/three-cli-config-map.webp)

本机目录里还有个容易忽略的细节：`~/.claude/CLAUDE.md`、`~/.codex/AGENTS.md`、`~/.gemini/AGENTS.md` 与 `~/.agents/AGENTS.md` 的硬链接计数为 5，`find -samefile` 显示它们指向同一个 inode。改其中任意一个文件，另外几个路径的内容也会跟着变。这样的硬链接布局能少维护几份文件，但也会让“只改 Claude 的全局规则”变成三家一起改；想分开维护，先确认 `ls -li` 或文件哈希，再决定是否拆成独立文件。本机 `~/.gemini` 下没有 `GEMINI.md`，只有 `AGENTS.md`，这提示官方文档列出的默认文件与机器上的实际布局可能不同，排查时以 `agy` 内的 `/memory show` 为准。

## 一份 AGENTS.md 让三家都读到

共同规则放在仓库根目录的 `AGENTS.md`，Codex 与 Antigravity CLI 会直接读取它。Claude Code 的默认行为是优先找 `CLAUDE.md`：在官方记忆文档里，默认的 `claude-md-or-agents-md` 模式会读取各级 `CLAUDE.md`，只有在工作目录及其上层都没有 `CLAUDE.md` 和 `CLAUDE.local.md` 时，才改为读取 `AGENTS.md`。只要仓库里存在 `CLAUDE.md`，又没有触发导入或切换模式，`AGENTS.md` 对 Claude Code 就是不可见的。

一个够用的目录布局如下：

```text
repo/
├─ AGENTS.md                # 共同项目规则
├─ CLAUDE.md                # 可只写 @AGENTS.md 与 Claude 专属内容
├─ .claude/
│  ├─ rules/                # 仅 Claude Code 读取
│  └─ skills/               # Claude Code 项目 Skills
├─ .codex/
│  └─ config.toml           # 项目信任后才加载
└─ .agents/
   ├─ skills/               # Antigravity 工作区 Skills
   └─ mcp_config.json       # Antigravity 工作区 MCP
```

![一份 AGENTS.md 的目录布局图：仓库根的 AGENTS.md 作为共同规则，CLAUDE.md 用 @AGENTS.md 导入，Codex 直接读 AGENTS.md，Antigravity CLI 读 AGENTS.md 或 GEMINI.md](/images/claude-code-codex-antigravity-coexist/shared-agents-md-layout.webp)

保留 `CLAUDE.md` 时，可以只写一行 `@AGENTS.md`，再加 Claude Code 专属的规则或 `.claude/rules/` 引用。导入语法 `@path/to/import` 最多展开 4 跳，相对路径按当前文件所在目录解析，Windows 绝对路径建议写成 `@C:/Users/me/docs/api-conventions.md` 这样使用正斜杠。官方建议单个 `CLAUDE.md` 控制在 200 行以内，因为导入内容最终都会占用上下文。

另一种做法是切换 Claude Code 的加载模式。在 `/config` 的 Project instructions 里选择同时读取 `CLAUDE.md` 与 `AGENTS.md`，或在 `~/.claude/settings.json`、`--settings` 参数或托管设置里配置：

```json
{
  "pluginConfigs": {
    "cc-plugin-agents-md@builtin": {
      "options": {
        "instructionFiles": "claude-md-and-agents-md"
      }
    }
  }
}
```

按 Claude Code 官方文档，`claude-md-and-agents-md` 会在每个目录先读 `CLAUDE.md` 再读 `AGENTS.md`，并跳过已经通过导入或软链接加载过的 `AGENTS.md`，不会重复注入。该选项要求 Claude Code 2.1.277 及以上，2.1.285 起使用新的插件 ID；项目级和本地级设置不支持这个键，本机 2.1.354 已满足版本要求。

三个容易忽略的边界：

- Claude Code 不会把 `AGENTS.local.md`、`AGENTS.override.md` 或 `.agents/` 里的文件当作项目指令读取；`AGENTS.override.md` 是 Codex 的全局覆盖文件。
- Codex 的全局规则只取第一个非空文件，存在 `~/.codex/AGENTS.override.md` 时就不会读 `~/.codex/AGENTS.md`；项目规则从仓库根向下叠加，只读当前启动目录及以上的层级。
- Antigravity CLI 的工作区指令同时接受 `GEMINI.md` 与 `AGENTS.md`，不需要为了 `agy` 单独复制一份 `GEMINI.md`。

## MCP 与 Skills 的配置差异

三家的 MCP 配置格式不同，把一个工具的 JSON 或 TOML 直接复制给另一家通常不会生效。Skills 的目录结构与 `SKILL.md` 元数据格式可以通用，但安装路径各按各的客户端来。2026-12-28 核对到的入口如下：

| 工具 | MCP 配置位置 | 常用检查命令 | 工作区 Skills | 全局 Skills |
| --- | --- | --- | --- | --- |
| Claude Code | 项目 `.mcp.json`（首次使用需批准）；用户/本地作用域由 `claude mcp add` 管理 | `claude mcp list` | `.claude/skills/<name>/SKILL.md` | `~/.claude/skills/` |
| Codex | `~/.codex/config.toml` 的 `[mcp_servers.<name>]`；项目 `.codex/config.toml` 信任后生效 | `codex mcp list` | 按 Codex 官方 Skill 文档或项目约定放置 | `~/.codex/skills/` |
| Antigravity CLI | 全局 `~/.gemini/config/mcp_config.json`；工作区 `.agents/mcp_config.json` | `agy mcp list` | `.agents/skills/` | `~/.gemini/config/skills/` |

Antigravity CLI 的远程 MCP 还有单独的兼容性要求。官方迁移文档写明，远程服务器要使用 Streamable HTTP 的 `serverUrl` 或 `url`，旧的 `httpUrl`、`sseUrl` 已不支持；遇到只提供旧协议的服务，可以在配置里用 `npx -y mcp-remote <地址>` 做桥接。Codex 的 MCP 配置是 TOML，Claude Code 的项目配置是 JSON，两边的超时、环境变量和审批字段名也不同，换客户端时重新用各自的命令添加一次，比手工改文件更可靠。

Skills 目录不建议用软链接把一个位置硬挂到所有客户端。目录格式通用，但各家的搜索路径、加载顺序和版本更新节奏不同，用链接复用会让改一处影响三家；更稳妥的做法是保留一份受版本控制的源目录，需要时复制到各自的搜索路径，升级后再分别核对加载结果。

两个客户端都提供了从其他工具读取配置的入口。Claude Code 2.1.354 的 `claude import --help` 显示可从 `codex`、`gemini`、`cursor` 导入，并支持 `--dry-run`；Antigravity CLI 提供 `/migrate-agent-settings`，可以从 Claude Code、Codex、Cursor 与 Gemini CLI 导入 MCP、Skills 和指令。本文没有实际执行导入，使用前先备份 `~/.claude`、`~/.codex`、`~/.gemini` 与项目配置，再看预览结果，避免把不想要的旧 MCP 或旧规则一起带进来。

## 规则不生效时的排查顺序

![规则不生效时的 4 步排查图：查入口与工作目录、开新会话、查指令加载结果、查项目信任与 MCP 重复](/images/claude-code-codex-antigravity-coexist/cli-coexist-troubleshooting.webp)

碰到“改了规则没反应”，先查入口和加载结果，不要先重装。

1. 查命令与启动目录。在 PowerShell 或 cmd 中用 `where.exe codex`、`where.exe claude`、`where.exe agy` 确认三个入口分别来自哪里，再执行 `codex --version`、`claude --version`、`agy --version`。然后确认终端的当前目录是项目根目录，避免在子目录或用户主目录里启动；Codex 与 Antigravity 的项目规则按启动目录向上查找，启动错位置读到的是另一套文件。
2. 开新会话再验证。多数指令文件在会话启动时加载，旧会话里看不到新改动。改完 `AGENTS.md`、`CLAUDE.md` 或配置文件后，结束当前会话，从项目根目录重新启动。
3. 看每个工具实际加载了什么。Claude Code 用 `/context all` 或 `/memory` 查看已加载的指令文件，2.1.283 及以上还可以用 `/doctor prompt-audit` 检查；Antigravity CLI 用 `/memory show`；Codex 可以在新会话里直接问它当前遵守哪些项目规则，再让它做一个小改动，观察是否按规则执行。可以用一条只放在测试分支里的可识别规则做交叉验证，例如要求提交信息带某个前缀，看谁遵守、谁没遵守。
4. 查信任、批准与重复配置。Codex 的项目级 `.codex/config.toml` 只有项目被信任后才加载；Claude Code 项目里的 `.mcp.json` 首次使用需要批准；Antigravity CLI 的权限相关设置位于 `~/.gemini/antigravity-cli/settings.json`。再用 `claude mcp list`、`codex mcp list`、`agy mcp list` 检查是否有同名服务器被重复添加，重复的 MCP 进程会占用额外资源，也可能让工具列表看起来不一致。

| 排查目标 | Claude Code | Codex | Antigravity CLI |
| --- | --- | --- | --- |
| 指令是否加载 | `/context all`、`/memory`、`/doctor prompt-audit` | 新会话询问规则并观察一次小改动 | `/memory show` |
| MCP 状态 | `claude mcp list` | `codex mcp list` | `agy mcp list` |
| 项目信任/批准 | `.mcp.json` 首次使用需批准 | 信任项目后才读 `.codex/config.toml` | 看工作区权限设置 |
| 配置导入辅助 | `claude import codex --dry-run` | 不适用 | `/migrate-agent-settings` |

不同版本对斜杠命令的名称与提示略有差异。输入命令后若提示未知命令，先用 `/help` 查看当前版本支持列表，再对照官方文档，不要照搬旧截图里的命令。`claude import` 的具体参数以 `claude import --help` 为准；本文只在本地查看过帮助，没有执行实际导入。

## 同机并行的注意事项

第一次在同一台机器上配置三家 CLI 时，先找一个临时空仓库做验证，不要直接拿正在开发的主仓库试规则。临时仓库里只放一个 `AGENTS.md` 和一条可识别的规则，分别启动三家跑一遍，确认都能遵守后，再迁移到正式仓库。这样出问题时更容易判断是规则文件内容不对，还是版本、项目信任或路径顺序的问题。

三个 Agent 同时在一个仓库里改代码，会互相覆盖修改，也会同时触发构建和测试。并行任务建议给每个 CLI 单独的 git worktree 或分支，完成后按正常评审流程合并；共享规则文件先提交或暂存固定下来，避免一个 Agent 改了 `AGENTS.md`，另一个还按旧规则执行。

登录态和会话记录各自独立保存，不要把 `~/.codex/auth.json`、`~/.claude` 里的凭据、Gemini 目录下的登录文件互相复制，也不要提交到仓库。全局规则如果用了硬链接或多处副本，改之前先用 `ls -li` 看 inode，确认不会连带改掉另一家正在使用的文件。MCP 服务器需要 API Key 时，把密钥放在各自的环境变量或本机私有配置里，不要写进会提交的 `.mcp.json`、`.codex/config.toml` 或 `.agents/mcp_config.json`。

## 本地核验清单

- [ ] `where.exe codex`、`where.exe claude`、`where.exe agy` 都能找到入口，三个 `--version` 与预期一致。
- [ ] 在测试仓库根目录放一份带可验证标记的 `AGENTS.md`，分别启动三家 CLI，确认都能复述该标记；Claude Code 用 `/context all` 确认读到的是回退的 `AGENTS.md`，还是 `CLAUDE.md` 导入后的内容。
- [ ] 若仓库同时保留 `CLAUDE.md` 与 `AGENTS.md`，确认 `CLAUDE.md` 已用 `@AGENTS.md` 导入，或在 `/config` 里选了同时读取两类文件。
- [ ] `claude mcp list`、`codex mcp list`、`agy mcp list` 与预期一致，没有重复 server；Antigravity 的远程 MCP 使用 `serverUrl` 或 `url`。
- [ ] 并行运行多个 Agent 时，各自使用独立工作树或分支，规则文件没有在任务中途被另一家改写。

延伸阅读：[Claude Code 记忆与 CLAUDE.md](/articles/claude-code-memory/)、[Codex 项目上下文](/articles/codex-project-context/)、[Claude Code MCP 配置](/articles/claude-code-mcp/)、[Codex MCP 配置](/articles/codex-mcp/)、[Antigravity CLI 迁移](/articles/gemini-cli-antigravity-migration/)、[Agent Skills 第一课](/articles/skills-first-skill/)。

## 参考来源

- [Claude Code 记忆与 CLAUDE.md](https://code.claude.com/docs/en/memory)
- [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- [Codex 指令发现顺序](https://learn.chatgpt.com/docs/agent-configuration/agents-md)
- [Codex 配置文件](https://learn.chatgpt.com/docs/config-file/config-basic.md)
- [Antigravity CLI 迁移指南](https://antigravity.google/docs/cli/gcli-migration)
- [Antigravity CLI 参考](https://antigravity.google/docs/cli/reference)

核验范围（2026-12-28）：官方信息依据上述页面核对；本地完成了三个 CLI 的 `--version`、`--help`、`where.exe`、`mcp list` 与配置目录存在性检查，并确认本机四个全局规则路径为同一 inode。未用三个账号分别完成登录与端到端模型调用，未执行 `claude import` 或 `/migrate-agent-settings` 的实际导入；斜杠命令、项目信任流程与配置字段随版本变化，执行前以本机版本的帮助和官方文档为准。
