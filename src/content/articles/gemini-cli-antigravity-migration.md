---
title: "Gemini CLI 还能用吗？2026 停服后的认证方式与 Antigravity CLI 迁移"
description: "2026-06-18 起 Gemini CLI 停止为个人免费账号与 Google AI Pro/Ultra 服务，个人用户迁往 Antigravity CLI（agy），企业 Code Assist 与 API Key 路线保留。核对官方公告、本地 npm 0.74.1 实测，并整理安装、认证、GEMINI.md、MCP 与 Skills 迁移对照。"
category: agent
publishedAt: 2026-12-27
difficulty: 入门
order: 470
tags: ["Gemini CLI", "Antigravity CLI", "Gemini", "CLI 迁移"]
featured: false
setupNote: true
faq:
  - q: "2026 年 12 月还能用个人 Google 账号登录 Gemini CLI 吗？"
    a: "按官方 README 和迁移公告，不能。2026-06-18 起个人免费账号与 Google AI Pro/Ultra 已迁往 Antigravity CLI，Gemini CLI 只面向 Gemini Code Assist Standard/Enterprise、Google Cloud 上的 Code Assist for GitHub 等企业 license，以及遗留的付费 API/Vertex key。"
  - q: "Gemini CLI 现在还能安装吗？"
    a: "能安装。2026-12-27 在 Windows 上用 npm 安装 @google/gemini-cli@0.74.1 成功，gemini --version 返回 0.74.1，--help 也能列出子命令与参数。能安装不等于个人账号能登录，用途要看你的账号类型。"
  - q: "个人用户现在该用哪一个命令行工具？"
    a: "用 Antigravity CLI，命令是 agy。官方 README 把免费个人账号、Google AI Pro/Ultra、Gemini 4 Argon 及更新模型和交互式多 Agent 编码终端都指向 agy。首次运行 agy 会检测旧 Gemini CLI 配置并提示迁移。"
  - q: "脚本和 CI 里想调用 Gemini 模型怎么办？"
    a: "看用途分两条路：Gemini CLI 保留 API key 与 Vertex AI 认证路线，适合已有付费 key 的脚本；官方 README 另外列出了 Gemini API CLI（命令 gemini-api），它是无状态 API CLI，面向脚本、CI 和自动化调用，不是编码 harness。需要交互式编码 Agent 则用 agy。"
  - q: "GEMINI.md 和 MCP 配置迁移后会失效吗？"
    a: "GEMINI.md 与 AGENTS.md 在工作区和 ~/.gemini/GEMINI.md 继续生效。变化较大的是 Skills 与 MCP：工作区 Skills 迁到 .agents/skills/，全局共享 Skills 放 ~/.gemini/config/skills/；MCP 改用 mcp_config.json，全局在 ~/.gemini/config/mcp_config.json，工作区在 .agents/mcp_config.json。"
  - q: "为什么 geminicli.com 文档里还写着个人账号配额？"
    a: "部分文档页面可能滞后于迁移公告。核对时官方 GitHub README 与迁移公告都明确个人免费/AI Pro/Ultra 已不归 Gemini CLI，而旧配额页仍保留每日请求数表。两者冲突时以迁移公告、README 和你账号登录后的实际提示为准，不要把旧配额表当作现行可用依据。"
---

**到 2026-12-27，个人 Google 账号（免费、Google AI Pro 或 Ultra）已经不能再用 Gemini CLI，应该改用 Antigravity CLI（命令 `agy`）。** `gemini` 这个命令仍可安装，继续服务持有 Gemini Code Assist Standard/Enterprise 或 Google Cloud 上 Code Assist for GitHub 的企业 license，以及遗留的付费 API/Vertex key 场景。如果你只是想在脚本或 CI 里调用 Gemini 模型，官方面向这类用途的是无状态 API CLI `gemini-api`，和编码用的 `agy`、`gemini` 不是同一个东西。

以下结论依据 Gemini CLI 仓库 README、Gemini Code Assist 个人版停服公告和 Antigravity CLI 迁移文档，以及在 Windows 本地安装 npm 包 `@google/gemini-cli@0.74.1` 的实际结果。**未用个人 Google 账号、企业 license 或付费 API key 做登录与调用实测**，认证与配额结论以官方公告为准。

![Gemini CLI 关键日期时间线：2026-05-19 发布过渡公告，2026-06-18 个人免费、AI Pro 与 Ultra 迁往 Antigravity CLI，2026-12-27 复核 npm 仍可安装 0.74.1，企业 Code Assist 与 API Key 路线保留](/images/gemini-cli-antigravity-migration/gemini-cli-migration-timeline.webp)

## 2026-06-18 发生了什么

这场迁移有三个关键节点，旧教程最容易漏掉的是中间这一步：

| 日期 | 事件 | 对使用者的影响 |
| --- | ---: | --- |
| 2026-05-19 | Google Developers Blog 发布 Gemini CLI 向 Antigravity CLI 过渡的公告 | 预告个人版路线会迁移，企业 Code Assist 与 API 路线不动 |
| 2026-06-18 | 迁移正式生效，免费个人账号、Google AI Pro/Ultra 停止在 Gemini CLI 登录 | 个人账号不再能用 Gemini CLI；IDE 扩展的 individuals 版本同时停服，消费者账号迁往 Antigravity |
| 2026-12-05 | Google Code Assist 文档更新停服说明 | 官方文档口径与 README 一致；旧配额页未同步更新 |
| 2026-12-27 | 本次核对：npm 稳定版 `@google/gemini-cli` 为 0.74.1，可安装 | `gemini` 仍为企业和遗留 API/Vertex 场景维护，但不针对 Gemini 4 系列优化 |

GitHub 上的 Gemini CLI README 在安装说明前放了四条醒目提示，原文意思很明确：只面向 Enterprise Code Assist（Gemini Code Assist Standard/Enterprise 与 Google Cloud 上的 Code Assist for GitHub）；没有免费档或 Google AI 套餐，个人免费访问与 Google AI Pro/Ultra 已于 2026-06-18 迁往 Antigravity CLI；不针对 Gemini 4 系列（包括 Gemini 4 Argon）和后续版本优化；不要用 Gemini CLI 去跑 Gemini 模型的 benchmark，它的 harness 没针对 Gemini 4 调过，测出来的分数不具代表性。

换句话说，`gemini` 仍在维护，只是用户群变成了企业和 API 开发者。Individual 版的停服公告也写明，Gemini Code Assist 与 Gemini CLI 的 API key 认证不受影响。网上大量 2026 年年中的旧教程还在教“安装后选 Login with Google，每天 1000 次免费额度”，这些内容现在只对仍持有企业 license 的组织或旧文档有效，个人照做会卡在认证或资格提示上。

## 你现在该用哪个 Google CLI

先看账号和用途，再决定装哪一个，别先装 `gemini` 再研究为什么登录不上。

![Google CLI 选择决策图：个人免费、Google AI Pro 与 Ultra 用 Antigravity CLI（agy）；企业 Gemini Code Assist Standard/Enterprise 与 Code Assist for GitHub 用 Gemini CLI（gemini）；脚本、CI 调用模型用 Gemini API CLI（gemini-api）](/images/gemini-cli-antigravity-migration/gemini-cli-decision-tree.webp)

| 你的情况 | 推荐工具 | 命令 | 依据与说明 |
| --- | --- | --- | --- |
| 个人免费、Google AI Pro 或 Ultra；想用 Gemini 4 Argon 及更新模型；交互式多 Agent 编码 | Antigravity CLI | `agy` | README 把这条路线整体指向 Antigravity CLI；2026-06-18 起个人账号已迁往那里 |
| 组织持有 Gemini Code Assist Standard/Enterprise，或使用 Google Cloud 上的 Code Assist for GitHub | Gemini CLI | `gemini` | README 明确继续为此维护；已有企业 license 的访问权限不变 |
| 脚本、CI、自动化调用 Gemini 模型、媒体生成或文件分析 | Gemini API CLI | `gemini-api` | README 描述为无状态 API CLI，不是编码 harness；也可直接用官方 SDK 或 API key |
| 手头还有遗留的付费 Gemini API / Vertex AI key | Gemini CLI 或 API 路线 | `gemini` | README 把 legacy paid API / Vertex keys 列入 Gemini CLI 的面向范围；先核对 key 的计费与配额 |

两个容易混淆的点：**Antigravity CLI 和 Gemini API CLI 都不是同一个包**，前者面向个人订阅和交互式编码，后者面向 API 调用；`gemini` 则是给企业 Code Assist 和遗留 API/Vertex key 的旧入口。另外，README 特别提醒不要用 `gemini` 测 Gemini 模型性能，如果你的目标是评估 Gemini 4 系列，应该换到 `agy` 或直接走 API 评测，别拿旧 harness 的分数做判断。

## Gemini CLI 仍可安装：2026-12-27 本地实测

为了确认 npm 包没有下架或改名，我在 Windows 11、Node v24.11.0、npm 11.6.1 环境下，把 `@google/gemini-cli` 装进一个独立测试目录。README 给出的安装方式仍然有效：

```bash
# 不安装，直接试运行
npx @google/gemini-cli

# 全局安装
npm install -g @google/gemini-cli

# macOS / Linux 还可以用 Homebrew
brew install gemini-cli
```

实测结果：

```text
$ gemini --version
0.74.1

$ gemini --help
# 子命令：mcp、extensions、skills、hooks、gemma、models
# 常用参数：-p/--prompt、-i/--prompt-interactive、-m/--model、
# --approval-mode default|auto_edit|yolo|plan、--sandbox、--worktree、
# --resume、--list-sessions、--list-models、-o text|json|stream-json
```

同一天 npm 最新稳定版为 0.74.1（2026-12-17 发布，要求 Node.js 20+）。本地验证只到“包装得上、命令能跑、参数存在”这一层，**没有继续做 Google 账号登录**：按官方公告个人账号已经停服，拿个人账号去试只会得到资格错误；我也没有企业 license 和付费 key 做端到端调用。如果你是企业用户，安装后按组织管理员给出的认证方式登录；如果是 API 路线，用环境变量提供凭据即可，例如：

```bash
# macOS / Linux / Git Bash
export GEMINI_API_KEY="你的 key"
# 或使用 Vertex AI
export GOOGLE_CLOUD_PROJECT="你的项目 ID"
export GOOGLE_CLOUD_LOCATION="us-central1"

# PowerShell
$env:GEMINI_API_KEY="你的 key"
```

官方认证文档还提到，可以把环境变量写进工作区的 `.gemini/.env` 或用户目录的 `~/.gemini/.env`，Gemini CLI 会读取第一个找到的文件，不会把两个文件合并。这两个文件都可能含密钥，记得加进 `.gitignore`，不要提交到仓库。无头或 CI 场景优先用 API key 或 Vertex AI，因为交互式 Google 登录需要浏览器与人工步骤，不适合跑在流水线里。

## GEMINI.md、配置与常用命令

企业团队或持有 API key 的读者，`gemini` 的上下文与交互命令仍然值得了解。项目指令默认文件名是 `GEMINI.md`，按以下顺序叠加加载：

1. 用户目录的 `~/.gemini/GEMINI.md`（全局规则）；
2. 工作区根目录及父目录里的 `GEMINI.md`；
3. 访问子目录时按需加载（JIT）该目录的 `GEMINI.md`。

在会话里输入 `/init` 可以分析当前目录并生成一份初版 `GEMINI.md`；`/memory show` 查看已加载内容，`/memory reload` 或 `/memory refresh` 重新加载，文件里还可以用 `@./components/instructions.md` 导入相对或绝对路径的说明文件。如果团队习惯维护 `AGENTS.md`，可以在 `.gemini/settings.json` 里把上下文文件名改掉：

```json
{
  "context": {
    "fileName": ["AGENTS.md", "GEMINI.md"]
  }
}
```

配置优先级从低到高是：内置默认值、系统默认文件、用户级 `~/.gemini/settings.json`、项目级 `.gemini/settings.json`、系统级覆盖。排查“为什么规则没生效”时按这个顺序检查就知道哪一层压住了谁。

常用斜杠命令速查：

| 命令 | 作用 | 注意点 |
| --- | --- | --- |
| `/model set <模型名> [--persist]` | 切换当前模型并可选持久化 | 企业环境可先 `/stats model` 看当前模型与配额 |
| `/plan` | 进入只读规划模式 | 默认启用，可在设置里用 `general.plan.enabled` 关闭 |
| `/rewind`、`/restore` | 回退对话或恢复工具修改前的项目文件 | `/rewind` 可按 Esc 两次触发；`/restore` 需要先配置 checkpointing |
| `/compress`、`/clear` | 压缩历史或清空上下文 | `Ctrl+L` 只清屏，不会删上下文 |
| `/mcp`、`/extensions`、`/hooks` | 查看已加载的 MCP、扩展与 hooks | 迁移到 Antigravity CLI 后配置位置会变，见下一节 |
| `/privacy`、`/quit --delete` | 隐私设置、退出并删除会话 | 共用机器上离开前建议清理会话记录 |

注意 `geminicli.com/docs` 的部分页面仍保留“Login with Google”的旧认证描述，企业在给成员发操作说明时应以管理员后台的现行认证方式和 README 口径为准。

## 迁往 Antigravity CLI：旧配置去哪了

个人用户迁移到 Antigravity CLI 后，指令文件不用重写，但 Skills、MCP、Hooks 和斜杠命令的路径与名称会变。官方迁移文档给出的对照如下：

![Gemini CLI 到 Antigravity CLI 迁移对照图：GEMINI.md 与 AGENTS.md 继续生效；扩展用 agy plugin import gemini 转换；MCP 改到 mcp_config.json；Skills 迁到 .agents/skills/；/compress 改为 /compact；非交互 gemini -p 改为 agy -p](/images/gemini-cli-antigravity-migration/antigravity-cli-migration-map.webp)

| Gemini CLI 旧位置 / 习惯 | Antigravity CLI 新位置 / 做法 | 说明 |
| --- | --- | --- |
| 直接运行 `gemini` | 下载并启动 `agy` | 首次运行会检测旧 Gemini CLI 配置并提示一键迁移 |
| 扩展 | `agy plugin import gemini` | 把旧 Gemini 扩展转换成 Antigravity 插件；也可以用 `agy plugin install` 装新插件 |
| 工作区指令 `GEMINI.md` / `AGENTS.md` | 继续生效 | 工作区文件与 `~/.gemini/GEMINI.md` 仍然会被读取 |
| 全局与工作区 MCP | 全局 `~/.gemini/config/mcp_config.json`；工作区 `.agents/mcp_config.json` | 不再从 `~/.gemini/settings.json` 内联读取；远程服务器改用 Streamable HTTP 的 `serverUrl` / `url` |
| 旧 SSE / HTTP MCP 地址 | 用 `npx -y mcp-remote <地址>` 做桥接，或直接换 Streamable HTTP 端点 | 旧的 `httpUrl`、`sseUrl` 不再支持，迁移后 MCP 报错先查这里 |
| Hooks | 改用 `hooks.json` | 事件名如 PreToolUse、PostToolUse 仍可沿用，配置文件位置变了 |
| 工作区 Skills | `.agents/skills/` | 旧 `.gemini/skills/` 需要迁过去；全局共享 Skills 放 `~/.gemini/config/skills/` |
| `/compress` | `/compact` | 命令更名 |
| checkpoints 与 `/rewind` | `/rewind`（别名 `/undo`）与 `/fork` | 回退会话或从某一步分叉 |
| `gemini -p "..."` | `agy -p "..."` | 非交互模式参数对应 `--print` |
| 设置文件 `~/.gemini/settings.json` |  `~/.gemini/antigravity-cli/settings.json` | `agy` 侧常用键包括 `agentMode`、`toolPermission`、`enableTerminalSandbox` 等 |

Antigravity CLI 还提供了 `/migrate-agent-settings` 斜杠命令，可以从 Claude Code、Codex、Cursor 和 Gemini CLI 读取 MCP servers、Skills、斜杠命令、子 Agent 与指令文件并按提示迁移。除了迁移来的旧命令，`agy` 还有 `/plan`、`/goal`、`/swarm`、`/schedule`、`/browser`、`/usage`、`/statusline` 等新命令，常用子命令包括 `agy login`（支持 `--status` 查状态）、`agy models`、`agy mcp`、`agy plugin`、`agy update` 和 `agy usage`。

上述路径、命令和映射来自 Antigravity 官方迁移文档与 CLI 参考（2026-12-27 核对）。**本地没有安装 `agy`，也没有做实际迁移演练**：Windows 上的安装包、登录流程和图形界面差异未实测。真要在团队里批量迁移前，先在一台测试机上备份 `~/.gemini/` 和工作区 `.gemini/`，迁移后逐项检查 MCP 连接、Skills 加载和 hooks 触发，再推给其他人。

## 迁移前检查清单

- **先确认账号类型。** 个人免费、Google AI Pro 或 Ultra 的用户直接用 `agy`，不要继续给 `gemini` 配 Google 账号登录；企业成员先向管理员确认 license 是 Gemini Code Assist Standard/Enterprise 还是教育/个人版。
- **别混装两个包。** 交互式编码用 `agy`，脚本与 CI 调用模型用 `gemini-api` 或 SDK，测试模型能力不要用 `gemini` 跑 benchmark。
- **备份旧配置再迁移。** 把 `~/.gemini/GEMINI.md`、`~/.gemini/settings.json`、扩展目录和项目里的 `.gemini/` 打包备份；迁移后核对 Skills 是否在 `.agents/skills/`，MCP 是否还在用旧的 `sseUrl`。
- **密钥不进仓库。** `.gemini/.env` 和任何 API key 文件都加入 `.gitignore`；CI 里用 secret 变量注入，不要写进 `mcp_config.json` 或项目说明。
- **旧教程先看日期。** 2026-06-18 之前的 Gemini CLI 教程默认个人 Google 账号可登录、有每日免费配额；现在的配额页与 README 冲突时，以迁移公告和账号实际提示为准，别把时间浪费在反复重装或找“绕过登录”的偏方上。

延伸阅读：[Antigravity 资格排查](/start/google-antigravity-eligibility/)；如果你在比较订阅与 API 的成本，可以接着看[Codex、Antigravity、Cursor 的成本怎么选](/articles/codex-antigravity-cursor-cost-selection/)；刚接触命令行 Agent 的话，[Codex 安装与登录](/articles/codex-install-login/)和[Claude Code 安装与登录](/articles/claude-code-install/)里的权限与验证思路同样适用于 `agy`。

参考来源：[Gemini CLI README](https://github.com/google-gemini/gemini-cli/blob/main/README.md)、[Gemini Code Assist 个人版停服公告](https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals)、[Antigravity CLI 迁移指南](https://antigravity.google/docs/cli/gcli-migration)、[Antigravity CLI 参考](https://antigravity.google/docs/cli/reference)。官方信息核对日期 2026-12-27；本地安装与 `--version`、`--help` 验证于同日完成，账号登录与迁移演练未执行。
