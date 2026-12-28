---
title: "Codex CLI 的 config.toml 怎么配？用分层 profile 文件切换模型、审批与项目环境"
description: "按官方配置优先级拆解 ~/.codex/config.toml、独立 profile 文件（<name>.config.toml）与受信任项目 .codex/config.toml 的覆盖顺序，说明多账号切换时如何用 profile 隔离模型、审批与项目环境，并给出 codex-cli 0.172.0 实测验证步骤。"
category: codex
publishedAt: 2026-12-09
difficulty: 进阶
order: 110
tags: ["Codex", "CLI", "config.toml", "Profile", "配置管理"]
featured: false
setupNote: true
faq:
  - q: "为什么在 config.toml 里写 [profiles.work] 和 profile = \"work\" 会报错？"
    a: "从 Codex 0.134.0 起，--profile 不再读取 config.toml 内的 [profiles.<name>] 表，顶层 profile = \"<name>\" 也已停用。需要改为在 ~/.codex/ 下新建独立的 <name>.config.toml，直接写顶层配置键，并用 codex --profile <name> 调用。"
  - q: "项目里的 .codex/config.toml 为什么没有生效，或者提示部分键被忽略？"
    a: "有两个常见原因：一是项目目录尚未标记为受信任（trusted），Codex 会跳过整个 .codex/ 目录；二是文件里写了被禁止在项目层覆盖的键（如 model_provider、openai_base_url、profile、profiles、notify、otel 等），这些键只允许放在用户级配置。"
  - q: "给 codex doctor 传 --profile 为什么直接报错？"
    a: "在 codex-cli 0.172.0 实测中，--profile 只适用于运行时命令（如 codex、codex exec、codex review、codex resume、codex fork、codex sandbox、codex debug prompt-input）以及 codex mcp、codex migrate-nfs-db，不支持 codex doctor。"
  - q: "怎样在不实际发请求、不改本机真实配置的前提下验证配置覆盖是否生效？"
    a: "用临时目录设置 CODEX_HOME，配合 codex --profile <name> debug prompt-input 查看实际生效的沙箱与审批指令，再用 codex exec --strict-config 检查是否存在拼错或废弃的配置键。"
---

在多个仓库间来回切换时，反复敲 `--model`、`--sandbox` 和 `-a` 很容易漏参数。更稳妥的做法是把通用默认值留在 `~/.codex/config.toml`，把不同场景的差异拆到独立的 `~/.codex/<name>.config.toml` 文件，运行时用 `codex --profile <name>` 叠加加载；项目级约束则交给受信任仓库里的 `.codex/config.toml`。

## 先看清配置优先级：谁会覆盖谁

Codex 读取配置时按固定顺序合并，**排在前面的层优先级更高**（依据 2026-12-09 核对的 [Codex 官方配置基础文档](https://learn.chatgpt.com/docs/config-file/config-basic)）：

| 优先级 | 配置来源 | 适用范围与生效条件 |
| ---: | --- | --- |
| 1 | 命令行参数与 `-c` / `--config` | 单次运行临时覆盖，例如 `--model` 或 `-c approval_policy="never"` |
| 2 | 项目配置 `.codex/config.toml` | 从项目根走到当前工作目录，越靠近当前目录越优先；**仅受信任项目加载** |
| 3 | Profile 文件 `~/.codex/<name>.config.toml` | 通过 `codex --profile <name>` 显式指定，叠加在用户基础配置之上 |
| 4 | 用户基础配置 `~/.codex/config.toml` | 个人全局默认值（可通过 `CODEX_HOME` 更换根目录） |
| 5 | 云端托管默认配置 | 登录工作区下发的默认 `config.toml`（如有） |
| 6 | 系统级配置 | Unix 下的 `/etc/codex/config.toml`（如存在） |
| 7 | 内置默认值 | 以上各层都未声明时生效 |

**项目里的 `.codex/config.toml` 优先级高于 `--profile`**：如果你传了 `--profile` 却发现审批策略没变，先检查当前受信任仓库里是否放了 `.codex/config.toml`。

![Codex 配置优先级与覆盖实测：左侧为命令行、项目、profile、用户、云端、系统、内置共 7 层优先级，右侧为隔离 CODEX_HOME 的四步 debug prompt-input 实测结果](/images/codex-config-layers.webp)

## 第一步：把通用默认值放进基础 `config.toml`

先在 `~/.codex/config.toml`（Windows 上同样对应 `$CODEX_HOME/config.toml`）只写所有场景共用的保守默认值，不要把高权限参数写死在全局：

```toml
# ~/.codex/config.toml
model = "gpt-5.4"
approval_policy = "on-request"
sandbox_mode = "read-only"
```

如果你的日常环境需要频繁改代码，也可以把基础 `sandbox_mode` 设为 `workspace-write`，保留 `approval_policy = "on-request"`。关于沙箱和审批两个开关的分工，可对照[Codex 权限：沙箱和审批是两个开关](/articles/codex-permissions/)。

## 第二步：用独立 `<name>.config.toml` 建场景 Profile

从 **Codex 0.134.0** 起，官方已移除旧版写在 `config.toml` 里的 `[profiles.<name>]` 表和顶层 `profile = "<name>"` 选择器，改为**每个 profile 一个独立 TOML 文件**，命名格式为 `~/.codex/<name>.config.toml`。名称只允许字母、数字、连字符 `-` 和下划线 `_`，不能包含 `/` 或路径字符。[Codex 高级配置官方文档](https://learn.chatgpt.com/docs/config-file/config-advanced)

Profile 文件里**直接写顶层键**，不要再套 `[profiles.deep-review]`，而且只需写和基础配置不同的字段：

```toml
# ~/.codex/deep-review.config.toml
model = "gpt-5.4"
model_reasoning_effort = "high"
approval_policy = "never"
sandbox_mode = "workspace-write"
```

按需切换：

```sh
# 交互式会话使用 deep-review 配置层
codex --profile deep-review

# 非交互批处理或代码评审同样支持 -p / --profile
codex exec --profile deep-review "检查这次改动是否遗漏边界测试"
codex review --profile deep-review
```

在 2026-12-09 实测的 `codex-cli 0.172.0` 中，如果把旧版 `profile = "old"` 留在基础配置里，启动时会直接报错提示迁移：

```text
Error: legacy `profile = "old"` config is no longer supported; use `--profile old` with `old.config.toml` instead
```

同时注意：`--profile` 只适用于运行时子命令（`codex`、`exec`、`review`、`resume`、`fork`、`sandbox`、`debug prompt-input` 等）以及 `codex mcp`、`codex migrate-nfs-db`。对 `codex doctor` 传 `--profile` 会直接返回错误，这不是配置文件写错了。

## 第三步：项目级 `.codex/config.toml` 与受限键边界

需要跟着仓库走、让团队成员共享的设置，放进仓库的 `.codex/config.toml`。如果仓库有子目录，Codex 会从项目根（默认以 `.git` 判定，可用 `project_root_markers` 调整）一路向下读取沿途的 `.codex/config.toml`，离当前目录越近越优先。

```toml
# <repo>/.codex/config.toml
approval_policy = "on-request"
sandbox_mode = "read-only"
```

项目层有两个硬边界：

1. **未受信任的项目会整层跳过**：在 `~/.codex/config.toml` 里尚未将该路径标记为 `trust_level = "trusted"` 时，`.codex/config.toml`、项目级 hooks 与 rules 都不会加载。项目信任机制与 `AGENTS.md` 的配合见[Codex 项目上下文：AGENTS.md 写什么、config.toml 边界在哪](/articles/codex-project-context/)。
2. **敏感路由与环境键在项目层会被忽略**：为了防止克隆陌生仓库就劫持凭据或外发数据，Codex 会忽略项目级 `.codex/config.toml` 中的 `openai_base_url`、`chatgpt_base_url`、`apps_mcp_product_sku`、`model_provider`、`model_providers`、`notify`、`profile`、`profiles`、`experimental_realtime_ws_base_url` 和 `otel`，并在启动时打印警告。这些键只能写在用户级 `~/.codex/config.toml`。

## 第四步：不碰真实配置，5 分钟本地实测覆盖链

下面这组命令在 2026-12-09 的 Windows 环境（`codex-cli 0.172.0`）实测通过。它用临时目录隔离 `CODEX_HOME`，不会改动你本机的 `~/.codex/`，也不消耗模型额度：

```sh
# 1. 准备隔离的 CODEX_HOME 与测试仓库
TMP_HOME=$(mktemp -d)
TMP_REPO=$(mktemp -d)
mkdir -p "$TMP_REPO/.git" "$TMP_REPO/.codex"

cat > "$TMP_HOME/config.toml" <<'EOF'
model = "gpt-5.4"
approval_policy = "on-request"
sandbox_mode = "read-only"

[projects."/path/to/your/TMP_REPO"]
trust_level = "trusted"
EOF

cat > "$TMP_HOME/deep-review.config.toml" <<'EOF'
approval_policy = "never"
EOF
```

> 上面的 `[projects."..."].trust_level = "trusted"` 需替换成 `$TMP_REPO` 的实际绝对路径（Windows 路径中的反斜杠在 TOML 双引号字符串里要写成双反斜杠 `\\`）。

接着按由低到高的覆盖顺序，用 `codex debug prompt-input` 观察输出里 `<permissions instructions>` 段的 `Approval policy` 变化：

```sh
# 验证 1：只读基础 config.toml → 审批策略为 on-request
CODEX_HOME="$TMP_HOME" codex -C "$TMP_REPO" debug prompt-input

# 验证 2：叠加 --profile deep-review → 变为 Approval policy is currently never
CODEX_HOME="$TMP_HOME" codex --profile deep-review -C "$TMP_REPO" debug prompt-input

# 验证 3：写入项目级 .codex/config.toml 覆盖回 on-request → 项目层压过 profile
printf 'approval_policy = "on-request"\n' > "$TMP_REPO/.codex/config.toml"
CODEX_HOME="$TMP_HOME" codex --profile deep-review -C "$TMP_REPO" debug prompt-input

# 验证 4：命令行 -c 再次覆盖 → 变回 Approval policy is currently never
CODEX_HOME="$TMP_HOME" codex --profile deep-review -c 'approval_policy="never"' -C "$TMP_REPO" debug prompt-input
```

写完或改完配置后，还可以用 `--strict-config` 检查是否拼错了字段名（注意该选项用于 `codex` / `codex exec` 等命令，`codex debug` 不支持）：

```sh
CODEX_HOME="$TMP_HOME" codex exec --strict-config --ephemeral "ping"
```

如果文件里混入了本机版本不认识的键（例如拼写错误的 `unknown_test_key = true`），会立刻在发请求前退出并指明行号：

```text
Error loading config.toml:
.../config.toml:2:1: unknown configuration field `unknown_test_key`
```

## 常见踩坑与排查顺序

- **传了 `--profile` 却报 `invalid --profile value`**：检查名称是否带了 `.config.toml` 后缀或路径分隔符（例如写成 `--profile deep-review.config.toml` 或 `work/dev`）。命令里只传文件名去掉后缀的纯名称，如 `--profile deep-review`。
- **Profile 没生效，但也没报错**：先确认文件确实在 `$CODEX_HOME/<name>.config.toml` 而不是 `$CODEX_HOME/profiles/<name>.toml`；再检查当前受信任仓库里是否有 `.codex/config.toml` 把同名键覆盖了回去。
- **命令行 `-c` 解析结果不对**：`-c` / `--config` 的值按 TOML 解析，包含空格、数组或字符串时用单引号包住外层，避免被 Shell 拆词，例如 `-c 'shell_environment_policy.include_only=["PATH","HOME"]'`。
- **想彻底隔离账号、会话历史和配置**：`--profile` 只做配置叠加，不隔离 `auth.json` 和会话库。需要完全隔离两套工作环境时，直接为不同环境指定各自的 `CODEX_HOME` 目录；如果遇到切号与凭据冲突，继续对照[Codex 切号与登录排查](/articles/codex-account-switch-troubleshooting/)。想把某次配置跑过的对话续上或另试方案，参考[Codex 终端关了怎么接着聊：resume 与 fork](/articles/codex-resume-session/)。

## 参考来源

- Codex 配置基础与优先级：[Config basics | ChatGPT Learn](https://learn.chatgpt.com/docs/config-file/config-basic)
- Codex 分层 Profile、CLI `-c` 覆盖与项目配置限制：[Advanced Configuration | ChatGPT Learn](https://learn.chatgpt.com/docs/config-file/config-advanced)
- 分层 Profile 实现与行为变更：[openai/codex PR #17141](https://github.com/openai/codex/pull/17141) · [PR #20098](https://github.com/openai/codex/pull/20098) · [PR #22647](https://github.com/openai/codex/pull/22647)
