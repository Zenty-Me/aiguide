---
title: "Claude Code 与 Codex 的上下文压缩：/compact 用法、自动阈值和压缩后丢什么"
description: "对照 code.claude.com 上下文文档与 openai/codex 源码，讲清 Claude Code 的 /compact、/autocompact、autoCompactWindow 与 CLAUDE_CODE_AUTO_COMPACT_WINDOW 优先级，Codex 的 model_auto_compact_token_limit 等六个配置键，压缩后哪些内容从磁盘重载、哪些只剩摘要，以及踩过的单位坑。"
category: claude-code
publishedAt: 2026-12-31
updatedAt: 2026-12-31
difficulty: 进阶
order: 590
tags: ["Claude Code", "Codex", "上下文", "compact"]
featured: false
setupNote: true
faq:
  - q: "Claude Code 自动压缩默认在多少 token 触发？"
    a: "按官方上下文文档，auto 档在原生 1M 上下文模型（文档列举 Fable 系列、Sonnet 5+、Haiku 5.5、Opus 4.7+）约 400K 触发，实际运行中约 367K 就把对话压掉，因为要给后续几轮留余量。Sonnet 4.6、Opus 4.6 这类没有扩展上下文的模型在 200K 边界压缩。设了 CLAUDE_CODE_DISABLE_1M_CONTEXT=1 也按 200K 算。"
  - q: "CLAUDE_CODE_AUTO_COMPACT_WINDOW=200 为什么没生效？"
    a: "环境变量不做单位换算，裸数字按 token 计，200 就是 200 tokens，远低于 100,000 的下限。命令行参数 /autocompact 200 才是 200,000。v2.1.304 起环境变量可以写 200k 或 1M 这样的后缀，之前的版本请直接写 200000。"
  - q: "压缩后项目规则为什么有时候不见了？"
    a: "项目根目录的 CLAUDE.md 和没有 paths 字段的 rules 每次压缩后都会从磁盘重载，不会丢。带 paths: frontmatter 的 rules、子目录里的 CLAUDE.md 和 .claude/rules/ 属于按需重载，可能被摘要掉。要跨多次压缩一直生效的约束，放进项目根 CLAUDE.md 或项目根下不带 paths 的 .claude/rules/ 文件。"
  - q: "Codex 的自动压缩阈值要写在哪，默认是多少？"
    a: "写在 Codex 配置里，键名是 model_auto_compact_token_limit，整数类型。total 模式下这一项不计入，压缩阈值直接取模型自带的 auto_compact_token_limit；body_after_prefix 模式下才先读你配置的 model_auto_compact_token_limit，没写再回落到模型默认值。模型完整的上下文窗口始终是硬上限，到了就强制压缩。"
  - q: "model_post_turn_compact_threshold_percent 填多少合适？"
    a: "这是 Codex 的轮末压缩开关，取 0 到 100 的百分比，省略或填 0 表示关闭。它只在最终回复之后判断，当前活跃上下文达到可用窗口的这个百分比（或已经触到强制压缩条件）就压缩一次。想少占上下文就填一个低于触发点的值，不想额外多出压缩动作就保持关闭。"
  - q: "压缩会把我正在跑的后台任务停掉吗？"
    a: "不会。Claude Code 文档明确写了后台命令与后台 subagent 在压缩后继续运行，会话里会提示它们仍在跑。被摘要掉的是它们在对话里留下的输出，任务本身不受影响。"
---

**Claude Code 侧的可调项是 `/autocompact`、settings 里的 `autoCompactWindow`、`--autocompact` 和 `CLAUDE_CODE_AUTO_COMPACT_WINDOW` 四个口径，原生 1M 模型默认约 400K 触发；Codex 侧是 `/compact` 加 `model_auto_compact_token_limit`、`model_context_window`、`model_post_turn_compact_threshold_percent` 等配置键，阈值默认取模型自带值。** 两边压缩后都会把对话换成一个摘要，但哪些东西重新从磁盘加载、哪些只剩一句话，决定了你该把长期约定写在哪。

文中 Claude Code 的阈值、行为与版本号对照 2026-12-31 的官方文档 code.claude.com/docs/en/context-window 与 /docs/en/model-config.md，并在本机 Claude Code 2.1.354 上核对过 `claude --help`；Codex 的键名与判断逻辑来自 openai/codex 仓库主分支的 `codex-rs/core/config.schema.json` 和 `codex-rs/core/src/session/context_window.rs`，本机版本 codex-cli 0.179.0。developers.openai.com 直读返回 403，Codex 侧按仓库 schema 与源码口径写，文中也标了这一点。

![一次 Claude Code 会话的上下文占用时间线](/images/claude-code-codex-context-compaction/context-window-timeline.webp)

## 上下文从启动那一刻就在涨

Claude Code 文档把启动时的固定占用列了出来，示例数值是这样的：系统提示 4,200、auto memory 的 MEMORY.md 680、环境信息 280、MCP 工具名 120、skill 描述 450、用户级 `~/.claude/CLAUDE.md` 320、项目级 CLAUDE.md 1,800。光启动就接近 8K，还没读第一个文件。文档明确说这些都是示意值，真实差异来自你挂了多少 skill 和 MCP server。

工作期继续累加的部分包括每次读文件的内容、路径规则、PostToolUse hook 打印出的文本、命令输出。文档里的示例会话在 `/compact` 前是 22,225 tokens，压缩后 10,195，其中摘要本身 1,725 tokens。看自己现场的数字用 `/context`，全屏模式下还有 `/context all` 按文件拆开明细。

文档建议把大块阅读交给 subagent，让它用自己的上下文窗口，只把结论带回主会话。这个做法比事后压缩干净，代价是 subagent 也有自己的窗口上限和调用开销。Claude Code 的子代理配置见 [子代理用法](/articles/claude-code-subagents/)。

## 自动压缩什么时候触发

`auto` 档在原生 1M 上下文的模型上约 400K 触发，文档点名的有 Fable 系列、Sonnet 5+、Haiku 5.5、Opus 4.7+，实测大概在 367K 就开始压缩。Sonnet 4.6 和 Opus 4.6 没有扩展上下文，在 200K 边界压缩。环境变量 `CLAUDE_CODE_DISABLE_1M_CONTEXT=1` 同样把窗口压回 200K。走自定义网关、模型 ID 是别名而官方认不出来时，Claude Code 会按假定的窗口去压缩，这种情况下手动写死窗口更稳。

| 设置方式 | 写法 | 生效范围 | 注意点 |
| --- | --- | --- | --- |
| 会话内命令 | `/autocompact 500k` 或 `/autocompact auto` | 写入当前模型的 modelSettings，v2.1.288 起按模型分别保存 | 命令本身 v2.1.221 起才有 |
| 全局 settings.json | `"autoCompactWindow": 200000` | 全局设置 | 会被命令行参数覆盖 |
| 命令行参数 | `claude --autocompact 500k` | 单次会话，覆盖包含 managed 在内的所有设置 | 本机 2.1.354 的 `--help` 写的是 `--autocompact <auto\|tokens>`，最小 100k |
| 环境变量 | `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000` | 优先于以上全部，适合脚本与云环境 | 值非法会被忽略；裸数字按 token 计；v2.1.304 起支持 `200k`、`1M` 后缀 |

优先级从低到高是会话命令、settings、命令行参数、环境变量，环境变量最高。单 subagent 还能单独设窗口。窗口最小 100,000 tokens，上限是模型本身的上下文。settings 里另有两个开关：`autoCompactEnabled`（在 `/config` 里叫 Auto-compact）和 `idleCompaction`，后者管空闲会话的压缩。v2.1.334 起默认阈值改成 400K，文档里也有 `/autocompact 1M` 能在 1M 模型跑到约 967K 的说法。

单位问题是实际踩得最多的一处。`/autocompact 200` 等于 200,000，而 `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200` 是 200 tokens，低于下限。同一个数字在命令和环境变量里含义不同，用环境变量时直接写满六位或者带 `k` 后缀。

## Codex 的压缩配置

Codex CLI 手动触发是 `/compact`，把之前的轮次换成摘要，和 Claude Code 的 `/compact` 类似。自动压缩由一组配置键控制，官方开发者文档在这里直读 403，以下按 openai/codex 主分支 schema 与源码写：

| 配置键 | 作用 | 取值与行为 |
| --- | --- | --- |
| `model_context_window` | 覆盖模型上下文窗口 | 整数；最终会被模型上限 clamp 到有效值 |
| `model_auto_compact_token_limit` | 自动压缩阈值 | 整数；`body_after_prefix` 模式下先读它，没写才回落到模型默认的 `auto_compact_token_limit()` |
| `model_auto_compact_token_limit_scope` | 阈值按哪部分算 | `total` 按全部活跃上下文算，此时阈值取模型默认；`body_after_prefix` 只算已携带前缀之后新增的部分 |
| `model_post_turn_compact_threshold_percent` | 轮末压缩 | 0 到 100 的百分比，省略或 0 关闭；触发在最终回复之后 |
| `tool_output_token_limit` | 工具输出进入上下文的预算 | 控制单次工具输出占多少 token |
| `compact_prompt` | 自定义摘要提示词 | 连带的还有 `experimental_compact_prompt_file` |

源码里的判断顺序：`total` 模式直接用模型自带的阈值；`body_after_prefix` 模式先取配置值再取模型默认值，基线是已携带窗口前缀的 token 数。无论哪种模式，模型完整上下文窗口都是硬上限，`full_context_window_limit_reached` 和 `token_limit_reached` 两个条件任一成立就会强制压缩。轮末阈值判断用当前活跃上下文乘以 100 与窗口乘以百分比的比较，已经触到强制压缩条件时也会触发。

![Claude Code 与 Codex CLI 压缩配置对照图](/images/claude-code-codex-context-compaction/claude-vs-codex-compact.webp)

想把 Codex 的配置放到不同项目和不同机器之间切换，写法见 [Codex 配置概览](/articles/codex-config-profiles/)；这类压缩键和模型、审批级别一起放在同一份配置里就行。

## 压缩后哪些东西还在

这部分是文档里最值钱的一张表，也是决定「为什么我写过的约定下次又没了」的原因。

| 内容 | 压缩后 | 你该怎么做 |
| --- | --- | --- |
| 系统提示与输出风格 | 继续生效 | — |
| 项目根 CLAUDE.md、不带 `paths` 的 rules | 从磁盘重载 | 长期约定放这里 |
| auto memory（MEMORY.md） | 从磁盘重载 | 记笔记代替在对话里反复交代 |
| skill 描述 | 按当前 skills 重建，需 v2.1.304+ | — |
| 被调用的 skill 正文 | 按单 skill 与总量上限加回，最旧先丢，截断保留开头 | 关键指令放 SKILL.md 顶部 |
| 带 `paths:` 的 rules、子目录 CLAUDE.md、`.claude/rules/` | 按需重载，可能只剩摘要 | 要跨压缩保留就搬到根目录 |
| 读过或改过的文件内容 | v2.1.345+ 只给最近改动的至多 5 个文件路径 | 需要内容时得重新读 |
| 命令输出、hooks 早先注入的上下文、中间推理 | 随对话一起进摘要 | 重要发现写进 CLAUDE.md 或 memory |
| plan mode 的 plan | 从磁盘重载 | — |
| git 状态快照 | 重读 | — |
| 匹配 `compact` 的 SessionStart hook | 重新运行并把输出注入压缩后的上下文 | 适合补回固定检查清单 |
| 后台命令与后台 subagent | 继续运行，压缩后提醒仍在跑 | 不用重起 |

![压缩后内容分三类：从磁盘重载、随对话被摘要、按需重载](/images/claude-code-codex-context-compaction/compaction-keep-drop.webp)

按这张表能推出一条写法：跨多轮要一直生效的规则，不要指望它在对话里出现过一次就够，写进项目根 CLAUDE.md、根目录无边界的 rules 文件或 auto memory，压缩时会被重新读回磁盘版本。靠对话里说过的内容撑住的约定，压缩一轮就没了。memory 的写法见 [Claude Code 记忆管理](/articles/claude-code-memory/)。

## 什么时候手动压，什么时候直接清

- `/compact` 后接聚焦说明，比如 `/compact focus on the auth bug fix`，摘要会偏向那件事，比无参数压缩保留的有用信息多。
- `/rewind` 选中一条消息，可以选 Summarize from here 或 Summarize up to here，只压缩某一截，适合中途接手某个操作后回落。
- 换任务用 `/clear`，别用 `/compact`。摘要里留着的旧任务结论会干扰新任务，而且清掉之后上下文直接归零。
- Codex 侧保留原对话再试另一套修法，用 fork 而不是一直往下堆，操作在 [Codex 会话续聊与分叉](/articles/codex-resume-session/)里。
- 压缩后的会话找不到之前读过的文件内容，让它重新读一遍，或者把文件路径直接贴回提示里。

## 改完怎么看生效没有

改阈值之前先用 `/context` 拍一张当前占用，记住那几个数字，改完回到同一会话再看一次。调整 `/autocompact` 后当次会话即生效，不需要重开；改 settings.json 或环境变量要新开会话才读到。`settings.json` 是 JSON 格式，改完用编辑器或 `python -m json.tool` 校验一遍再保存。

环境变量那一项优先级最高，如果发现 settings 里的窗口被覆盖了，先在 shell 配置里搜一遍 `CLAUDE_CODE_AUTO_COMPACT_WINDOW`，别在 settings 上反复改。上网关或代理的子账号，记得按上面的说明把窗口写死到网关实际上限，不然模型 ID 没被认出来时按假定窗口压，可能白白提前压缩。

Codex 侧改的是配置文件，改完新开一个会话，让它读一次带工具调用的任务，看它有没有过早压缩。想对比自己设的阈值和模型默认值的差别，先把 `model_auto_compact_token_limit` 去掉跑一轮，再加回来跑一轮，两边的会话长度差异就是你要的结果。

同一个仓库里两个 CLI 混用的时候，规则文件和行为差异会在两边同时出现，共存配置看 [Codex、Claude Code 与 Antigravity 共存](/articles/claude-code-codex-antigravity-coexist/)。
