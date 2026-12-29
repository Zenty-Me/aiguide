---
title: "用 Codex review 给 GitHub Actions 做 PR 自动审查：本地实测与可复制工作流"
description: "在 codex-cli 0.179.0 上实测 codex review 与 codex exec review 的参数边界、JSONL 事件和输出文件，并给出两类 GitHub Actions 写法：官方 codex-action 路线、只读审查与最小权限评论，以及 fork PR 的安全取舍。"
category: codex
publishedAt: 2026-12-29
difficulty: 进阶
order: 125
tags: ["Codex", "GitHub Actions", "Code Review", "CI"]
featured: false
setupNote: true
faq:
  - q: "codex review --base main 后面加中文提示词为什么报错？"
    a: "在 codex-cli 0.179.0 上实测，--base、--uncommitted、--commit 都不能和位置参数 [PROMPT] 同时使用，会直接以退出码 2 结束并提示参数冲突。仓库级审查规则请写进 AGENTS.md；需要完全自定义审查提示词时，用官方 openai/codex-action 的 prompt-file 输入，或走 codex exec 把要求写进提示词。"
  - q: "GitHub Actions 里能用 ChatGPT 订阅登录跑 Codex 吗？"
    a: "本文工作流走的是 API 凭据：把 OpenAI API Key 放进仓库 Secrets，由 openai/codex-action 读取；也可以按官方 action 文档配置 GitHub OIDC。不要把自己的 auth.json、ChatGPT 密码或浏览器 Cookie 放进 Secrets，也不要在 PR 工作流里回放个人登录态。"
  - q: "fork 提交的 PR 为什么没有自动审查评论？"
    a: "pull_request 事件触发的 fork PR 拿不到仓库 Secrets，API 凭据为空，审查步骤会失败或没有输出。示例工作流用 job 级 if 直接跳过 fork PR，避免浪费运行时间和泄露风险；外部贡献如需审查，应由维护者用受信任流程手动触发，不要在 pull_request_target 里直接检出并执行不可信 PR 代码。"
  - q: "Codex review 发现 bug 会让 PR 检查失败吗？"
    a: "不会自动失败。本地实测中 codex review 输出 Review comment 和具体问题行后，退出码仍然是 0；示例工作流也只负责把最终 Markdown 发成 PR 评论，不修改代码、不设置必需状态检查。是否阻止合并仍由分支保护里的人工审查或其他检查决定。"
  - q: "codex exec review 的 --json 与 -o 分别输出什么？"
    a: "--json 把运行过程以 JSONL 事件流写到 stdout，包含 thread.started、turn.started、item.started、item.completed、command_execution、tool_call、turn.completed 等类型；-o 或 --output-last-message 把最终 Markdown 审查意见写到单独文件。把 -o 指向 $RUNNER_TEMP 等仓库外路径，避免生成未跟踪文件被下一次审查纳入范围。"
  - q: "怎么控制 PR 自动审查的调用成本？"
    a: "示例工作流只在 opened、synchronize、reopened 时触发，并用 concurrency 取消同一 PR 的旧运行、timeout-minutes 限制最长执行时间。还可以按 paths 过滤只审代码目录，或让 prompt-file 要求只报高置信度问题。每次 push 都会重跑，团队应在测试仓库先观察一次 PR 的耗时与 token 消耗，再决定是否扩大触发范围。"
---

**给 GitHub 上的 PR 自动加一份只读 Codex 审查，可以用官方 `openai/codex-action@v1`：检出 PR 合并引用、以只读沙箱跑审查、再用 `GITHUB_TOKEN` 把最终 Markdown 发成一条可更新的 PR 评论。** 本文先在 codex-cli 0.179.0 上实测 CLI 的行为和参数边界，再给出可以直接抄进仓库的 workflow 与提示词文件。CLI 命令与参数在本地实测过，下面的 Actions 工作流按官方 action 文档编写，没有在你的仓库里实际运行；首次接入请先开测试 PR 验收。

## 为什么用 codex review 而不是把 diff 贴给聊天窗口

PR 审查和一次性问答的差别在于上下文。Codex review 读取当前仓库与 git diff，需要时能在只读沙箱里执行测试或命令核实问题，最后按文件与行号给出 `- [P1] ...` 形式的意见。它不会自动提交代码，也不等于替代 CI 测试和安全审计。把它当作“每个 PR 多一个看过仓库的审查者”，比期待它直接拦截合并更合适。

一个容易被忽略的行为是退出码：本地测试里，即使 `codex review` 明确写出 `Review comment:` 和 P1 问题，命令仍以 0 退出。因此不要指望靠这一步的退出状态自动卡住 PR，示例工作流只发评论，不改分支保护规则。

## 工作流全貌

<p><img src="/images/codex-review-github-actions/workflow.webp" alt="Codex review 在 GitHub Actions 中运行 PR 审查的流程图：PR 触发、checkout 拉取完整历史并设置 fetch-depth 0、用 codex exec review --base origin/main 只读审查、把 review.md 输出为 PR 评论或 artifact" width="1280" height="720" style="height:auto" decoding="async"></p>

整条链路只有四步：

1. PR 打开、同步或重新打开时触发 workflow。
2. 检出 PR 的 merge ref，并拉取完整 git 历史（`fetch-depth: 0`），让 Codex 能看到 base 分支与完整 diff。
3. 使用只读沙箱运行 Codex 审查，把最终意见输出为 Markdown 字符串。
4. 找到带固定标记的旧评论就更新，没有就新建，避免同一 PR 每次 push 刷出多条评论。

## 本机实测：命令、输出与参数坑

实测环境是 codex-cli 0.179.0（2026-12-29，本机已登录状态），在临时 git 仓库里分别验证了工作区改动与 `--base` 两种入口。

<p><img src="/images/codex-review-github-actions/output.webp" alt="Codex review 输出结构示意图：命令行执行 codex exec review --base origin/main --json -o review.md，stdout 输出 JSONL 事件流，review.md 保存最终审查评论" width="1280" height="720" style="height:auto" decoding="async"></p>

先确认本机版本与可用参数：

```bash
codex --version
codex review --help
codex exec review --help
```

对未提交改动做一次审查：

```bash
codex review --uncommitted
```

输出以 `Review comment:` 开头，下面按优先级列出问题，例如 `- [P1] avg() 返回 NaN ... app.js:5-5`。测试过程中它实际运行了 `node` 验证数组为空时的返回值，说明审查会在只读沙箱里执行命令，而不是只读文本。注意 `--uncommitted` 会把未跟踪文件一起纳入范围：输出文件不要重定向到仓库目录里，否则下一次审查可能把临时输出也当作待审内容。

需要机器可消费的事件流时，用 `codex exec review` 并显式指定输出路径：

```bash
codex exec review --base main --json -o "$RUNNER_TEMP/review.md" \
  > "$RUNNER_TEMP/review.jsonl"
```

这条 `--base main` 命令在临时仓库里验证通过，退出码为 0，`-o` 写出了最终 Markdown。`--json` 写到 stdout 的是 JSONL，每种事件一行，实测出现的 `type` 包括 `thread.started`、`turn.started`、`item.started`、`item.completed`、`command_execution`、`tool_call`、`turn.completed`。`review.md` 留给人读或发 PR 评论，JSONL 留给日志与调试。

参数上有一个必须提前知道的限制：`codex review` 的位置参数 `[PROMPT]` 不能和 `--uncommitted`、`--base`、`--commit` 一起用。实测报错原文是：

```text
error: the argument '--uncommitted' cannot be used with '[PROMPT]'
error: the argument '--base <BRANCH>' cannot be used with '[PROMPT]'
```

所以别写 `codex review --base main "只检查空指针"`。仓库级规则放到 `AGENTS.md`，让 Codex 每次审查自动读取；需要完全自定义的审查提示词时，用官方 action 的 `prompt-file`，或者用 `codex exec` 把要求写进 prompt。

## 可复制的 Actions 工作流

下面的 workflow 走官方 `openai/codex-action@v1`，把 API Key 放在仓库 Secrets 的 `OPENAI_API_KEY`。它只授予读代码和写 PR 评论所需权限，检出时设置 `persist-credentials: false`，并用 job 级 `if` 跳过 fork PR。action 的版本在生产仓库建议按官方 README 固定到完整 commit SHA，下面为了便于阅读写成 `@v1`。

```yaml
name: Codex PR review

on:
  pull_request:
    types: [opened, synchronize, reopened]

permissions:
  contents: read
  pull-requests: write
  issues: write

concurrency:
  group: codex-review-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  review:
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v5
        with:
          ref: refs/pull/${{ github.event.pull_request.number }}/merge
          fetch-depth: 0
          persist-credentials: false

      - name: Run read-only Codex review
        id: run_codex
        uses: openai/codex-action@v1
        with:
          openai-api-key: ${{ secrets.OPENAI_API_KEY }}
          prompt-file: .github/codex/review-prompt.md
          sandbox: read-only
        env:
          BASE_REF: ${{ github.base_ref }}

      - name: Post or update PR comment
        uses: actions/github-script@v7
        env:
          REVIEW: ${{ steps.run_codex.outputs.final-message }}
        with:
          github-token: ${{ secrets.GITHUB_TOKEN }}
          script: |
            const marker = '<!-- codex-review -->';
            const review = (process.env.REVIEW || '').trim();
            if (!review) {
              core.setFailed('Codex review returned an empty message');
              return;
            }
            const body = `${marker}\n## Codex review\n\n${review}`.slice(0, 65000);
            const pr = context.payload.pull_request.number;
            const owner = context.repo.owner;
            const repo = context.repo.repo;
            const { data: comments } = await github.rest.issues.listComments({
              owner, repo, issue_number: pr, per_page: 100
            });
            const existing = comments.find((c) => c.body && c.body.includes(marker));
            if (existing) {
              await github.rest.issues.updateComment({
                owner, repo, comment_id: existing.id, body
              });
            } else {
              await github.rest.issues.createComment({
                owner, repo, issue_number: pr, body
              });
            }
```

提示词文件放在 `.github/codex/review-prompt.md`。重点是把审查范围、严重度和输出格式定清楚，不要只写“帮我看看代码”：

```markdown
你是本次 PR 的代码审查者，只做只读审查，不修改任何文件。

1. 读取环境变量 BASE_REF，先运行 git diff --stat origin/$BASE_REF...HEAD 了解改动范围。
2. 重点检查逻辑错误、边界条件、并发问题、安全漏洞和缺失测试。
3. 只报告高置信度问题，必须带上文件路径与行号，并解释触发条件和建议修复。
4. 用简体中文输出 Markdown；没有发现问题时直接说明，不要凑数。
```

这个工作流有两个权限细节需要按团队情况确认。第一，PR 评论走 issues comments API，所以同时给了 `issues: write` 与 `pull-requests: write`；如果你的仓库策略不允许 issues 写权限，改用 review comments API 或 `gh pr comment` 时要重新核对最小权限。第二，`openai/codex-action` 也支持 GitHub OIDC：配置 `github-oidc: true` 并授予 `id-token: write`，与 `openai-api-key` 二选一，适合不想在仓库里长期保存 API Key 的团队。OIDC 的具体可用范围以官方 README 为准。

## 两条路线怎么选

<p><img src="/images/codex-review-github-actions/routes.webp" alt="两条落地路线对比图：纯 CLI 路线使用 codex exec review --base 并自行编写 GitHub Actions，适合想完全控制流程的团队；官方 codex-action 内置权限与安全策略，适合快速接入自定义审查" width="1280" height="720" style="height:auto" decoding="async"></p>

| 路线 | 怎么落地 | 适合谁 | 要注意什么 |
| --- | --- | --- | --- |
| 官方 `openai/codex-action@v1` | 在 workflow 里传入 `prompt-file`、`sandbox: read-only`、API Key 或 OIDC，输出 `final-message` | 想快速接入，又需要自定义审查提示词的团队 | 关注 action 版本固定、默认安全策略与用户白名单配置 |
| 纯 CLI 路线 | 自己安装 Codex CLI，运行 `codex exec review --base origin/$BASE_REF --json -o` | 想完全控制安装、缓存、鉴权与后处理的团队 | 需要自己处理安装版本、API 凭据、输出文件和评论脚本 |

如果选纯 CLI，本地已验证的输出命令是 `codex exec review --base main --json -o "$RUNNER_TEMP/review.md"`；放进 Actions 时，鉴权要显式提供 API Key 凭据（例如通过 `CODEX_API_KEY`），不要依赖个人登录态。无论哪条路线，都要把 `-o` 的输出写到 `$RUNNER_TEMP`，避免把生成文件留在工作区。

## 接入时的安全与成本边界

- **fork PR 默认跳过**：`pull_request` 不向 fork 暴露 Secrets；示例用 job 级 `if` 只审同仓库分支。不要在 `pull_request_target` 里直接检出并运行不可信 PR 代码，那会把写权限 Token 和代码执行放在同一个上下文里。
- **只读与最小权限**：`sandbox: read-only`、不授予 `contents: write`、检出关闭凭据持久化。Codex 只产出评论，不自动提交修复，也不根据评论自动合并。
- **提示注入仍要防**：PR 里的代码、注释、README 都可能包含诱导模型忽略规则的文本。别把 Codex 评论当成安全审批，涉及敏感仓库时限制触发用户或只对受信任分支运行。
- **触发频率与成本**：每次 `synchronize` 都会重跑。示例用 `concurrency` 取消旧任务并限制 20 分钟超时；如果 PR 很多，再加 `paths` 只审关键目录，或让提示词只报高置信度问题。

## 上线前核验清单

1. 在测试仓库开一个包含已知 bug 的 PR，确认 workflow 触发、评论出现，并检查旧评论是否被更新而不是重复新增。
2. 检查运行日志中的权限、checkout 引用与 `BASE_REF` 是否正确，确认没有向工作区写入临时文件。
3. 再开一个来自 fork 的 PR，确认 job 被跳过且没有报 Secret 缺失的红色失败。
4. 把 `openai/codex-action` 固定到评审过的完整 commit SHA，给工作流加好超时与并发限制，再决定是否把它设为合并前的参考项。

如果你只想先在自己机器上试一次，运行 `codex review --uncommitted` 看真实输出，再决定是否值得接到每个 PR 上。
