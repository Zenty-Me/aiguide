---
title: "Codex 退出登录与切换账号：5 步换号、4 层报错排查（codex logout）"
description: "换号后仍按旧账号计费、浏览器回调失败、手机验证反复触发、额度不足——按 4 层顺序定位：先用 codex login status 看认证方式，再 codex logout、无痕窗口 codex login 验收；附代码与 ~/.codex/config.toml 为何不会丢。"
category: codex
publishedAt: 2026-12-01
updatedAt: 2026-12-30
difficulty: 进阶
order: 100
tags: ["Codex", "切换账号", "登录排查", "认证", "故障排查"]
featured: false
setupNote: true
faq:
  - q: "Codex 怎么退出登录？切换账号的完整命令是什么？"
    a: "退出登录用 codex logout，切到另一个账号再执行 codex login，最后用 codex login status 验收。顺序是先用 codex login status 记录当前是 ChatGPT 登录还是 API Key，再退出、用无痕窗口或独立浏览器配置文件登录目标账号；无图形界面或回调被拦时改用 codex login --device-auth。退出只清当前 home 目录下缓存的凭据，代码、Git 历史、AGENTS.md 与 ~/.codex/config.toml 都会保留；会被换掉的只有 ~/.codex/auth.json 或系统钥匙串里的那一条登录记录。"
  - q: "明明重新 codex login 登录了新号，为什么还是按旧账号或 API 计费？"
    a: "先看 codex login status 报告的已保存认证方式，再逐层往回查：非交互场景（如 codex exec）是否还设着 CODEX_API_KEY，它会被优先读取；~/.codex/config.toml 是否切换到了自定义 model_provider 并配置了对应的 env_key（常见写法是 OPENAI_API_KEY）。内置 openai provider 本身不读 OPENAI_API_KEY，所以它不会无条件盖过订阅登录；只有当配置把你导向了读这个变量的自定义 provider 时，请求才会走 API 费率。另一个来源是 npm 与官方脚本混装了两份 codex，实际执行的是旧的那一个。"
  - q: "无头服务器或代理环境下浏览器回调一直失败怎么办？"
    a: "正常登录依赖浏览器把授权结果回传给本机的回调端口，端口被拦或浏览器在另一台机器上都会失败。无图形界面时改用 codex login --device-auth 走设备码；企业 TLS 拦截场景按官方文档用 CODEX_CA_CERTIFICATE 或 SSL_CERT_FILE 指定 CA 证书，不要用关闭证书校验来绕过。"
  - q: "多设备或频繁切 IP 触发手机/账号验证怎么避免？"
    a: "把登录环境稳定下来：固定出口与常用设备、不要短时间跨区切换、不要多人共享同一账号并发跑长会话。风控触发后按提示完成验证即可，但反复触发会持续打断工作流，根本办法是让账号的登录地点与使用节奏保持可解释。"
---

## 先给答案：Codex CLI 怎么退出登录、切换账号

Codex CLI 退出登录用 `codex logout`，切换账号再执行 `codex login`，最后用 `codex login status` 确认已经换成目标账号。完整命令顺序如下：

```bash
codex login status   # 0 表示有凭据，同时看是 ChatGPT 登录还是 API Key
codex logout         # 退出当前机器上的 Codex 登录
codex login          # 登录目标账号；无图形界面或回调被拦时用 codex login --device-auth
codex login status   # 再次确认认证方式已切换
```

关键前提是浏览器会话：用无痕窗口或独立的浏览器配置文件打开授权页，否则浏览器会自动带上旧账号的登录态，“切换”就变成了再登录一次旧号。`codex logout` 只清当前 home 目录下的凭据，Windows 原生、WSL 与远程服务器需要分别在各自环境执行。退出登录不会删除代码、Git 历史、`AGENTS.md` 或 `~/.codex/config.toml`，下一节把这三类数据分开列清楚。

## 目标：切号前先分清三类数据

“换账号会不会丢东西”这个问题没有统一答案，因为它取决于你指的是哪一类数据。Codex CLI 的数据分布在三个位置，切号只影响其中一处。

| 位置 | 典型内容 | 切号后 |
| --- | --- | --- |
| 本地仓库与工作区 | 代码、Git 历史、`AGENTS.md`、仓库内的项目配置 | 完全不动 |
| 本机用户目录 | `~/.codex/config.toml`、`~/.codex/auth.json`（或系统钥匙串）、日志与缓存 | 凭据被替换，配置保留 |
| 账号云端 | 订阅额度、Credits、云端任务记录 | 跟随新账号 |

所以正确的预期是：**换号换的是凭据，不是工作区**。真正的风险不在代码，而在两处——旧凭据没清干净，导致你以为在用新号、实际还在用旧号或 API Key；以及配置里写死了与账号绑定的假设（比如固定模型、固定额度预期），换号后行为与预期不符。

下面按“先只读、再切换、最后验收”的顺序走一遍，再给出四层报错的分诊表。

## 安全切换账号的五个步骤

### 第一步：只读核对当前凭据来源

```bash
codex login status
[ -n "${CODEX_API_KEY:-}" ] && echo "CODEX_API_KEY=set" || echo "CODEX_API_KEY=unset"
[ -n "${OPENAI_API_KEY:-}" ] && echo "OPENAI_API_KEY=set" || echo "OPENAI_API_KEY=unset"
```

第一条命令回答“本地有没有可用凭据、是哪种登录方式”，退出码为 0 表示有凭据。后两条只输出是否设置，**绝不要打印变量值**——把密钥贴进终端、日志或聊天窗口，等于把它交给了所有能读到这些地方的人。

阅读顺序很重要：先以 `codex login status` 的结论为主，它反映的是凭据库里实际保存的认证模式；再看两个变量是否存在。`CODEX_API_KEY` 在非交互、启用 env key 的执行分支里会优先于已保存的登录凭据；`OPENAI_API_KEY` 则要配合 `~/.codex/config.toml` 里的自定义 `model_provider` 才会生效，内置 openai provider 不读它。如果这里显示的认证方式是 API Key，而你期望的是订阅额度，那么后面的排查都会跑偏，先处理这一层。

### 第二步：退出旧登录

```bash
codex logout
```

这条命令清除当前机器上缓存的 Codex 凭据。它清的是“这一份”，不是“全部”：Windows 原生、WSL 与远程服务器各有自己的 home 目录，互不覆盖。

凭据存放位置取决于 `cli_auth_credentials_store` 配置：

- 配置为文件模式时，凭据在 `~/.codex/auth.json`（`CODEX_HOME` 指向其他目录时相应变化）；
- 配置为钥匙串模式时，凭据在操作系统的凭据管理器里，`codex logout` 会一并清理。

手工删除文件不是推荐做法，容易留下钥匙串里的残留条目；优先用命令退出，再确认 `codex login status` 返回非 0。如果 `codex logout` 之后仍显示旧账号，先检查是否还有别的 `CODEX_HOME`、其他终端会话或系统钥匙串条目持有旧凭据；`~/.codex/auth.json` 只代表文件模式下的那一份登录记录。

### 第三步：用隔离的浏览器会话登录目标账号

浏览器的会话复用是切号失败的高频原因：你在无痕窗口之外打开授权页，浏览器自动带上了旧账号的登录态，于是“切换”变成了“再登录一次旧号”。

做法很简单：用独立的浏览器配置文件或无痕窗口打开授权页，确认右上角显示的是目标账号，再继续。企业环境里如果浏览器被策略锁定，宁可换一台设备完成授权，也不要在错误的会话里点确认。

### 第四步：执行登录

```bash
codex login
# 无图形界面、SSH、容器或企业回调被拦时：
codex login --device-auth
```

设备码流程会给出一个链接和一次性代码，在任意能上网的设备上完成确认即可，不依赖本机回调端口。它在官方文档里仍标注为 beta，但在受限网络下通常比反复复制回调地址更稳。

登录完成后立刻回到第一步的命令，确认状态从“无凭据”变成“ChatGPT 登录”，且两个密钥变量仍为 unset。

### 第五步：用只读任务验收

```bash
codex --ask-for-approval never exec --sandbox read-only "用三句话说明这个项目的构建方式"
git status --short
```

第一条验证的是“凭据能用、模型可达、沙箱可读”；第二条验证的是“什么都没改”。两者都通过，才算切换完成。不要用“让它改个文件试试”来验收——那会把登录问题和代码改动混在一起。

## 四层报错分诊

登录类报错的表面现象高度相似，但修复手段完全不同。按下表先定位层级，再动手。

| 层 | 典型现象 | 先查什么 | 最小修复 |
| --- | --- | --- | --- |
| 层 1：凭据与环境冲突 | 登录显示新号，账单却走 API 或旧账号 | `codex login status` 的认证模式；`CODEX_API_KEY` 是否存在；`config.toml` 是否用了自定义 provider | 清掉变量或改回内置 provider；卸载多余安装 |
| 层 2：网络回调与代理 | 浏览器授权后一直不返回；证书校验失败 | 回调端口是否被拦；`CODEX_CA_CERTIFICATE` / `SSL_CERT_FILE`；是否跨了 WSL 与 Windows | 改用 `--device-auth`；配置企业 CA |
| 层 3：账号验证与并发风控 | 突然要求手机验证、会话被踢下线 | 出口 IP 是否短时间跨区；是否多人共用同一账号 | 固定出口与设备；账号独享、降低并发 |
| 层 4：登录成功但无权限 | 请求立刻失败，提示用量上限或计划不支持 | `Settings → Usage` 与账号计划 | 换计划、等重置或买额度，不要重装 |

### 层 1：环境变量与多安装源

这是最容易被忽略的一层，因为它不报错——只是行为不对。

- **先确认认证模式，再查环境变量。** `codex login status` 显示的是凭据库里保存的模式；如果它已经是 ChatGPT 登录，却仍然按 API 计费，再往下看变量与配置。非交互分支（如 `codex exec`）会优先读取 `CODEX_API_KEY`，它比已保存的登录凭据优先；`OPENAI_API_KEY` 只有在 `config.toml` 把 `model_provider` 指到以它为 `env_key` 的自定义 provider 时才会被读取，内置 openai provider 的 `env_key` 为空，不会无条件覆盖订阅登录。判断方式只有布尔检查，不要 `echo` 出来。
- **两份 codex 共存。** npm 全局安装与官方安装脚本各装一份时，`codex --version` 与实际执行的可能是不同版本，登录状态也可能对不上。用 `command -v codex`（PowerShell 用 `Get-Command codex`）确认路径，只保留一个来源。
- **`CODEX_HOME` 被改过。** 指向自定义目录时，凭据和配置都跟着搬家；如果只改了其中一个终端的变量，两个终端就会表现出不同的登录状态。

### 层 2：网络回调与企业代理

正常登录是“本机起回调 → 浏览器授权 → 结果回传”的闭环，任何一环断开都会卡住：

- **回调端口被拦。** 公司网络或本机防火墙阻止本地端口时，浏览器显示授权成功但 CLI 一直等。改用 `codex login --device-auth`。
- **TLS 拦截。** 企业代理替换证书链时，按官方文档用 `CODEX_CA_CERTIFICATE`（或 `SSL_CERT_FILE`）指向企业根证书。不要用关闭证书校验来“解决”，那会把中间人风险变成默认配置。
- **环境不互通。** WSL 里的 `~/.codex` 与 Windows 原生目录是两份，浏览器在 Windows 上授权、CLI 在 WSL 里等结果，是常见错配。要么统一在一边操作，要么在两边分别登录。
- **先跑诊断。** `codex doctor` 会检查启动、连通性与性能相关问题，比逐项猜测快。

### 层 3：账号验证与并发风控

这一层的特征是“昨天还好好的”。触发条件通常不是客户端，而是账号的使用模式：

- 短时间内在多个地区切换出口 IP；
- 多人共享同一账号，同时跑多个长会话；
- 自动化脚本高频发起请求。

结果是被要求额外验证、会话被踢下线，甚至临时限制。修复方向不是重装客户端，而是让登录环境稳定：固定常用出口与设备、账号尽量独享、把并发降下来。风控提示出现时按页面流程完成验证，不要用不断重试来对抗。

### 层 4：登录成功但没有权限或额度

客户端一切正常、`codex login status` 为 0，但请求立刻失败并提示用量上限——这已经不是认证问题。

先去 `Settings → Usage` 看合并剩余量与下次重置时间，再确认账号计划是否包含你要用的功能。此时重装 CLI、换网络、清缓存都不会有任何效果。额度结构、重置门槛与 Credits 的边界见 [Codex 额度与重置规则](/articles/codex-quota-credits-reset/)。

## 验收清单

- [ ] `codex login status` 退出码为 0，且能说清当前是 ChatGPT 登录还是 API Key。
- [ ] 已确认 `CODEX_API_KEY` 与 `OPENAI_API_KEY` 是否设置，且 `config.toml` 没有把请求导向意外的自定义 provider。
- [ ] `command -v codex` 只指向一个安装来源。
- [ ] 浏览器授权页显示的是目标账号，而不是被自动复用的旧会话。
- [ ] 只读任务返回了有效回答，且 `git status --short` 与任务前一致。
- [ ] 若仍失败，能明确说出卡在四层中的哪一层。

## 接下来

多账号切换后想用不同 profile 隔离模型、审批和项目配置，配置优先级见 [Codex CLI 的 config.toml 与分层 profile](/articles/codex-config-profiles/)。首次安装与登录的基础流程在 [Codex 安装与登录](/articles/codex-install-login/)；如果你在判断该用订阅、API Key 还是现成账号，先看 [订阅、API Key 与成品号](/start/account-types/)，再参考 [怎么判断账号卖家靠不靠谱](/start/pick-a-seller/) 核对账号归属与售后边界。

切换之后如果发现额度掉得比预期快，先按 [Codex 额度与重置规则](/articles/codex-quota-credits-reset/) 分清是共享额度、5 小时窗口还是 Credits 在扣。

## 参考来源

- [Codex 认证与登录](https://learn.chatgpt.com/docs/auth)
- [Codex CLI 使用说明](https://learn.chatgpt.com/docs/codex/cli)
- [Codex CLI 参数参考](https://learn.chatgpt.com/docs/cli/reference)
- [How resets work in Codex](https://help.openai.com/en/articles/20001498-how-resets-work-in-codex)

核验范围（2026-12-01）：本文对照上述官方页面核对登录、退出、设备码与凭据存储的命令与配置项；四层分诊中的风控与代理现象来自通用工程排查经验，具体报错文案随版本与网络环境变化，执行前以本机 `codex --help`、`codex login --help` 与账号页面为准。