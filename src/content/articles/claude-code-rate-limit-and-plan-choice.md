---
title: "Claude Code 触发 429 与 5 小时限额：用 /usage 判断 Pro、Max 5x 还是 Max 20x"
description: "按报错文本分清 5 小时会话限额、周限额、模型限额与服务端限流；用 /usage、/context 记录两周消耗，按 /compact、子代理与上下文清单节流，再判断该留在 Pro 还是升级 Max 5x / 20x。"
category: claude-code
publishedAt: 2026-12-20
updatedAt: 2026-12-20
difficulty: 进阶
order: 190
tags: ["Claude Code", "429", "额度", "Max", "成本优化"]
featured: false
setupNote: true
faq:
  - q: "5 小时限额和周限额有什么区别？为什么等了 5 小时还是不能用？"
    a: "5 小时是会话窗口（session limit），窗口结束后会释放；周限额（weekly limit）按账号固定的每周重置时间恢复。两者同时计数，所以周限额已经用尽时，等 5 小时窗口重置并不会恢复访问。报错文案会直接写是 session 还是 weekly，先按文案判断，不要靠重启或重登试探。"
  - q: "同一个任务以前能跑完，现在跑到一半就没额度了，是模型变差了吗？"
    a: "更常见的原因是上下文膨胀：每一轮请求都会带上完整对话和这一轮的工具结果，会话越长、CLAUDE.md 越大、MCP 工具越多、测试日志越啰嗦，单次请求就越贵。提示缓存只能降低重复读取的价格，缓存失效后仍要重新处理整段上下文。先用 /context 和 /usage 的归因确认消耗项，再决定是否升级。"
  - q: "/usage 显示还有余量，为什么仍然报 429？"
    a: "这时通常不是套餐额度问题。可能是服务端短时限流（Server is temporarily limiting requests）、自定义网关或 API 供应商限流（Request rejected 429），也可能是因为环境里设置了 ANTHROPIC_API_KEY，请求走了另一套按量计费的凭据。先看完整报错，再用 /status 确认当前认证方式。"
  - q: "升级 Max 能让定时任务和 CI 稳定跑吗？"
    a: "不能把订阅额度当成 API 用。Pro、Max、Ultra 的额度面向交互式使用，自动化、定时任务和 CI 应走 Claude Console 的 API 按量计费；Max/Ultra 附带的月度 API credits 也不能在 Claude Code 里使用。升级只解决“人在环内”的用量上限，不解决无人值守的计费与配额模型。"
---

## 先给结论：429 不都等于“额度用完”

Claude Code 里的 429 至少分四层：套餐的 5 小时会话限额、周限额、按模型家族的限额，以及服务端/网关限流。处理方式完全不同，第一步永远是读完整报错，而不是重启、重登或换网络。

| 报错或现象 | 真实含义 | 第一动作 |
| --- | --- | --- |
| `You've hit your session limit · resets 3:45pm` | 5 小时会话窗口用尽 | 等文案里的重置时间；窗口内先节流 |
| `You've hit your weekly limit · resets Mon 12:00am` | 周限额用尽，与 5 小时窗口同时计数 | 等周重置、用 usage credits，或改用 API |
| `You've hit your Opus limit` / `Sonnet limit` | 该模型家族的单独限额 | `/model` 切到另一家族可继续；共享限额仍生效 |
| `Server is temporarily limiting requests (not your usage limit)` | 服务端短时限流，与套餐无关 | 等待；较新版本会自动重试，同时降低并发 |
| `API Error: Request rejected (429)` | API 供应商、网关或代理在限流 | `/status` 查凭据；查网关控制台；降并发 |
| `Usage credits required for 1M context` | 1M 上下文权益未开通，不是额度耗尽 | `/usage-credits` 购买，或 `/model` 选不带 `[1m]` 的模型 |

只要文案里出现 `session limit` 或 `weekly limit`，重启、重登、切换 Wi-Fi 都不会恢复额度；这些动作只影响认证和网络层。反过来，如果 `/usage` 显示两条额度都还有余量，就不要再等重置，直接查限流、网关和凭据。

## 5 小时窗口、周限额与模型限额怎么叠加

- **5 小时会话窗口**：官方称 session limit，也就是常说的 5 小时滚动窗口；窗口结束后释放。报错会给出具体重置时间，不是自然日或整点。
- **周限额**：按账号固定的每周重置时间恢复。它和会话窗口**同时计数**，一次大规模并行 fanout 可能在 5 小时窗口重置前就把周额度打满。
- **跨端共享**：同一账号在 Claude 网页/桌面端和 Claude Code 里的用量共享同一份额度；在聊天里跑重任务，会占掉终端里的余量。
- **模型家族限额**：部分计划还会单独计算 Opus 或 Sonnet 的限额。切到另一个家族可以绕开这条家族限额，但绕不开共享的会话与周限额。
- **切换模型不是省额度手段**：每个模型有独立的提示缓存，切过去会以冷缓存重新读取整段对话。额度紧张时频繁 `/model` 反而可能更贵。

还有一个容易误判的文案：`Usage limit reached · wrapping up`。它只允许正在生成的回复收尾，额度很小且有上限，仍然计入周用量；Pro 每个周周期最多一次，Max 每个 5 小时窗口一次。看到它不代表额度已经恢复。

`Usage credits required for 1M context` 也不是“额度用完”，而是当前模型的长上下文需要额外权益。要么用 `/usage-credits` 开通后重启，要么换一个不带 `[1m]` 的模型。

## 为什么同一个任务越跑越贵

Claude Code 的计费单位是 token，但体感上更像“上下文重量”。同样一句“继续”，在不同会话里价格可能差一个数量级，原因通常是：

1. **每轮都重发完整对话**。工具调用不是免费的旁路：每一批工具结果都会触发一次新请求，历史越长，每次请求带的上下文越大。
2. **提示缓存只打折，不免费**。缓存命中时重复读取按缓存价格计费，但只问一句话仍然要为整段对话付费；休息一段时间后缓存失效，下一次请求会重新处理完整上下文。
3. **CLAUDE.md、MCP 工具定义和日志一起膨胀**。项目说明、工具 schema、测试输出都会进入上下文；MCP 工具默认延迟加载，但启用得越多，可被拉进来的内容越多。
4. **后台任务在你看不见的地方消耗**。会话回顾、空闲压缩、提示建议、定时任务、后台命令检查、跨会话消息，都会产生请求；接近上限时部分功能会自动跳过，但它们仍属于用量来源。

`/usage` 会把消耗归因到 skills、subagents、plugins 和 MCP servers，并按占比给出建议（例如“25% Trim ~/code/api/CLAUDE.md · 49k tokens per request”）。先看归因，再决定是清上下文还是升级套餐，顺序不要反。

## 用 /usage 做一次可复跑的体检

在 Claude Code 里依次执行：

```text
/status
/usage
/context
```

`/status` 先确认当前认证方式。如果是订阅登录，额度走 Pro/Max/Ultra；如果显示 API key，说明请求按 token 计费，套餐额度根本不参与。常见坑是 shell 里残留了 `ANTHROPIC_API_KEY`，Claude Code 会优先用它，而不是你的订阅。只检查是否存在，不要打印值：

```bash
printenv ANTHROPIC_API_KEY >/dev/null && echo "ANTHROPIC_API_KEY=set" || echo "ANTHROPIC_API_KEY=unset"
```

显示 `set` 时，先决定这是不是你要的计费方式；不确定就先 `unset ANTHROPIC_API_KEY` 再开新会话，然后回 `/status` 复核。

`/usage` 里重点看三块：

- **套餐额度条与重置时间**：确认卡住的是 session 还是 weekly，以及具体何时恢复。
- **Session 区块**：展示当前会话的 API token 用量；订阅用户看到的 “Estimated cost” 不是账单金额，不要拿它当扣费依据。
- **归因与建议**：按 `d` / `w` 切换最近 24 小时 / 7 天；按 `f` 让 Claude Code 应用它能自动处理的建议。历史只在本地近似统计，不包含其他设备或 claude.ai 的用量。

需要更长的本地报告时，可以跑 `/insights`，输出在 `~/.claude/usage-data/report.html`，最多分析 200 个会话；生成报告本身也计入用量，别在额度见底时反复跑。

`/context` 则回答另一个问题：到底是什么占满了窗口。是系统提示、CLAUDE.md、MCP 工具，还是某次测试的完整日志。只有看清这点，`/compact` 才知道该保留什么。

### 记录两周，再谈升级

不要凭一次“今天特别卡”就升级。每个工作日结束前记一行，连续记两周：

| 日期 | 当日最满的 session % | 当周累计 % | 触发限额次数 | 主要消耗项（/usage 归因） |
| --- | --- | --- | --- | --- |
| 例 | 100% | 62% | 1 次 session | 子代理 38%，CLAUDE.md 22% |

判断规则：

- **经常撞 5 小时窗口，但周累计不高**：典型突发型。优先把重任务排在窗口开始、减少并行 fanout；升级买到的是“少等待”，不是更多总量。
- **周累计连续两周超过 80%–90%，session 也经常满**：持续型，升一档通常合理。
- **升到 Max 5x 后仍然每周打满，且消耗主要来自真实产出**：再考虑顶档，而不是继续加节流规则。
- **两条额度都有余量却频繁 429**：不是套餐问题，回到本文第一张表查限流、网关和凭据。
- **消耗主要来自定时任务、CI 或批处理**：订阅不是正确工具，改用 Console API。

## 节流清单：先做不花钱的部分

按收益从高到低排，前四条通常比升级更快见效：

1. **无关任务之间 `/clear`**。不要在同一个会话里从重构切到写文档再切回来；需要保留的会话用 `/resume` 找回。
2. **用带焦点的压缩**。例如 `/compact Focus on code samples and API usage`；把长期有效的压缩要求写进 CLAUDE.md 的 `# Compact instructions` 段落，避免每次口述。
3. **按 `/usage` 的建议修剪 CLAUDE.md**。一条 49k tokens/request 的项目说明，会在每次请求里重复收费；删掉过期规范比升级更划算。
4. **关掉不用的 MCP server**。用 `/mcp` 查看并禁用；能用 CLI 工具完成的事，不必挂成 MCP 工具。MCP 工具默认延迟加载，但禁用仍然能减少可被拉入的 schema。
5. **把啰嗦操作丢给子代理，但给它小模型**。跑测试、读文档、扫日志适合隔离在子代理里；子代理的请求仍然计入你的用量，所以在定义里指定较小模型（如 `model: haiku`）才真正省钱。
6. **日常任务切到 Sonnet**。Opus 单 token 更贵；在 `/model` 选择器里按 `s` 只对当前会话生效，避免下次忘记切回。注意切模型会冷缓存重读上下文，别在一轮长任务中途反复切。
7. **降低并发**。看到 `Request rejected (429)` 时，先减少并行子代理和同时开的会话；这类限流不是靠等 5 小时解决的。
8. **重活放在窗口开始**。周限额和 5 小时窗口同时计数，把大规模 fanout 放在刚重置后，比在窗口末尾硬跑更不容易触发周限额。

## Pro、Max 5x、Max 20x 怎么选

先说明命名：2026 年 12 月官方定价页在售的是 Pro、Max 5x 和顶档 Ultra；早期资料和社区常把顶档叫 “Max 20x”。两者不是同一套计量口径，不能按倍数直接换算，下单前以账号内的档位说明和结算页为准。

| 档位 | 2026-12 官方口径 | 适合谁 | 什么时候不该升 |
| --- | --- | --- | --- |
| Pro | 基础额度；5 小时会话限额 + 周限额 | 每天 1–3 小时、单项目、偶尔用子代理 | 全天并行 worktree；消耗主要来自自动化 |
| Max 5x | Pro 的 5 倍用量，按每 5 小时和每周计算；含月度 API credits | 全职开发、多仓库、日常跑子代理与评审 | 上下文膨胀没解决；只是月底偶尔超一次 |
| Max 20x / 现 Ultra | 旧资料称 20x；当前顶档以 Ultra 出售：10 倍 Pro 周额度，验证用户无 5 小时限制 | 全天 agent、并行 worktree、等待时间直接换算成成本 | 没有两周数据；用量突发；把订阅当 API |

两个容易忽略的边界：

- **附带的月度 API credits 不能在 Claude Code 里用**。它适用于 Console/API 侧，不要为了这笔 credits 升级，然后指望它抵扣 Claude Code 的超额。
- **订阅超额的正规出口是 usage credits**。在 Pro/Max/Ultra 上用 `/usage-credits` 购买额外用量；Team/Enterprise 需要管理员开通。它适合偶发冲刺，不适合长期替代升档。

一个简单的成本判断：把上一个周期购买 usage credits 的支出，和下一档的月费差价对比。如果连续两个月接近或超过差价，升档更省心；如果只是月底偶尔买一次，credits 更便宜。

## 什么时候不该升级

- **429 但 `/usage` 有余量**：查服务端限流、网关和 `ANTHROPIC_API_KEY`，升级不会修好。
- **上下文膨胀**：升级只是买到更多余量，单次请求的燃烧速度没变；先 `/compact`、修剪 CLAUDE.md、关 MCP。
- **多人共用同一订阅**：消耗成倍增加，升级会掩盖账号共享带来的边界问题。
- **定时任务、CI、无人值守**：改用 Console API；订阅额度不适合当 API 配额。
- **只是撞了模型家族限额**：`/model` 切到另一家族就能继续，不必升档；但要接受冷缓存带来的额外消耗。

## 接下来

- 先确认安装与登录方式：[Claude Code 安装与登录](/articles/claude-code-install/)
- 排查非额度类故障：[Claude Code 常见故障排查](/articles/claude-code-troubleshooting/)
- 用子代理隔离冗长操作：[Claude Code 子代理](/articles/claude-code-subagents/)
- 需要判断订阅档位本身：[Claude Pro 限额说明](/start/claude-pro-limits/)
- 在 ChatGPT 与 Claude 之间选订阅：[ChatGPT Plus 与 Pro 对比](/start/chatgpt-plus-vs-pro/)

## 参考来源

- Claude Code 错误说明：<https://code.claude.com/docs/en/errors>
- Claude Code 成本与用量：<https://code.claude.com/docs/en/costs>
- 在 Pro、Max、Ultra 计划中使用 Claude Code：<https://support.claude.com/en/articles/11145838-use-claude-code-with-your-pro-max-or-ultra-plan>
- Claude 定价页：<https://claude.com/pricing>

核验范围（2026-12-20）：报错文案、slash 命令与额度结构以官方文档为准；具体额度百分比、重置时间、usage credits 价格随账号、地区和活动变化，以 `/usage`、`/usage-credits` 和结算页为准。本文不写具体价格，避免过期。