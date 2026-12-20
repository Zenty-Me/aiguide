---
title: "Codex CLI 登录报错、地区不可用与 Credits 扣费：分层排查清单"
description: "从 codex login status 开始逐层排查：浏览器回调失败与本机 1455 端口占用、地区限制、ChatGPT 订阅与 API Key 计费混淆、Credits 与 API 额度用尽；每层给出可复跑命令和停止条件。"
category: codex
publishedAt: 2026-12-20
updatedAt: 2026-12-20
difficulty: 进阶
order: 120
tags: ["Codex", "登录排查", "地区限制", "Credits", "计费"]
featured: false
setupNote: true
faq:
  - q: "codex login 时浏览器回调失败，或者本机 1455 回调端口打不开，怎么办？"
    a: "先确认 1455 端口没有被别的进程占用，并确认浏览器和 CLI 在同一台机器上。远程开发机、容器或无图形界面环境改用 codex login --device-auth 走设备码；必须在远程机器上完成浏览器回调时，用 ssh -L 1455:127.0.0.1:1455 user@remote 建隧道（127.0.0.1 即远程回环地址），再在 SSH 会话里执行 codex login，并在本地打开它打印的地址。"
  - q: "提示 OpenAI's services are not available in your country，换个节点能解决吗？"
    a: "这条报错表示当前出口地区不在 OpenAI 支持列表内。正确做法是先核对终端实际出口国家，再对照官方支持列表；如果确实不在支持范围，应停止在该地区使用，而不是反复切换节点绕过。官方明确说明，在不受支持的国家访问或提供服务可能导致账号被封禁或暂停。若人已回到支持地区仍看到旧报错，官方建议在确认当前地区受支持后清理站点数据或用无痕窗口重试。"
  - q: "我明明登录了 ChatGPT 订阅，为什么 Codex 还在扣 API 费用？"
    a: "先跑 codex login status 看当前认证模式。非交互场景（如 codex exec）里的 CODEX_API_KEY 会优先于已保存的登录；如果 config.toml 把 model_provider 指到自定义 provider，并以 OPENAI_API_KEY 作为 env_key，请求也会走 API 计费。内置 openai provider 本身不读 OPENAI_API_KEY。确认后清掉对应变量，或 codex logout 再 codex login 回到订阅登录。"
  - q: "insufficient_quota 和 ChatGPT 套餐额度用完有什么区别？"
    a: "insufficient_quota 是 OpenAI API 侧的标准 429 错误，表示 API 账户余额或额度不足，升级 ChatGPT Plus/Pro 不会修复它；套餐额度用完则是 ChatGPT 计划内的 allowance 耗尽，需要等重置、使用 credits 或换计划。两者看的地方不同：API 看 platform 的 Billing/Usage，套餐看 chatgpt.com/codex/settings/usage 和 CLI 的 /usage。"
  - q: "ChatGPT 的 Credits 和 API 余额是同一个钱包吗？"
    a: "不是。ChatGPT Credits 挂在 ChatGPT 账号上，Plus/Pro 在计划内额度用完后，符合条件的请求可以自动使用已有 credits，买更多 credits 也不会改变计划档位；API 侧则是独立的平台余额/额度，按标准 API 费率计费。codex login status 显示的是当前用哪套凭据，充值前先确认自己缺的是哪一个钱包。"
---

## 先看结论：报错属于哪一层

Codex CLI 的“登录失败”经常被当成一个问题，实际至少分四层：凭据、浏览器回调、地区限制、计费来源。层与层之间不会互相修复——重装 CLI 不会让不受支持的地区变得可用，升级 ChatGPT 套餐也不会补上 API 余额。

| 报错或现象 | 大概率原因 | 第一动作 |
| --- | --- | --- |
| 浏览器授权后 CLI 一直等待；本机 1455 端口拒绝连接 | 回调端口被占用、浏览器与 CLI 不在同一台机器、容器/远程环境 | 查 1455 端口；改用 `--device-auth` 或 SSH 隧道 |
| `OpenAI's services are not available in your country.` | 出口 IP 所在地区不在支持列表 | 核对终端出口国家；不在列表内就停止使用 |
| 反复要求登录，`codex login status` 非 0 | 凭据缺失、`CODEX_HOME` 指错、实际运行的是另一份旧安装 | 重登、检查 `CODEX_HOME` 与 `which -a codex` |
| 订阅有效，却按 API 费率扣费 | `CODEX_API_KEY` 覆盖、自定义 provider 读取 `OPENAI_API_KEY` | `codex login status`；清变量；回到 ChatGPT 登录 |
| `429` 且带 `insufficient_quota` | API 账户余额/额度不足 | 查 platform Billing，或改用 ChatGPT 登录 |
| 计划额度用完，提示等待重置 | ChatGPT/Codex 共享 allowance 耗尽 | 看 usage dashboard；等重置或用 credits |

先定位层，再执行修复。最常见的两个误判是：明明是 API Key 计费，却去升级 ChatGPT 套餐；明明是地区限制，却反复卸载重装 CLI。

## 第 0 层：确认你跑的是哪一份 Codex

同一台机器上可能同时存在 npm、Homebrew、官方脚本安装的多份 `codex`，实际执行的是 PATH 里最靠前的那一份。旧版本可能没有 `--device-auth`，也可能带着旧的登录逻辑。

```bash
codex --version
which -a codex          # Windows: where codex
codex login --help      # 确认当前版本支持哪些登录参数
```

如果 `codex --version` 与 `codex login --help` 的行为对不上，先卸载多余安装，只保留一份。不要在没有确认版本的情况下照抄旧教程的参数。

## 第 1 层：凭据到底存了什么

```bash
codex login status
printenv CODEX_HOME || echo "CODEX_HOME unset"
```

`codex login status` 退出码为 0 表示有可用凭据，同时会告诉你当前是 ChatGPT 登录还是 API Key。先把这个结论记下来，它决定后面所有计费判断。

- **凭据位置**：`~/.codex/auth.json`，或系统钥匙串，取决于 `cli_auth_credentials_store`。如果 `CODEX_HOME` 指向别的目录，CLI 读的是那个目录下的配置与凭据；指向旧的测试目录时，会出现“我明明登录过”的假象。
- **退出登录**：`codex logout` 会同时移除 API Key 和 ChatGPT 两种凭据，不只是清掉其中一种。
- **回到订阅登录**：`codex logout` 后执行 `codex login`，再用 `codex login status` 验收。不要手工删 `auth.json`，容易留下钥匙串残留。

环境变量只做“是否存在”的布尔检查，不要 `echo` 出值：

```bash
for v in CODEX_API_KEY OPENAI_API_KEY; do
  printenv "$v" >/dev/null && echo "$v=set" || echo "$v=unset"
done
```

判断规则：

- `CODEX_API_KEY` 在非交互分支（如 `codex exec`）会优先于已保存的登录凭据。CI 里设了它，却以为在用订阅额度，是最常见的“登录了还扣 API”来源。
- 内置 `openai` provider **不读** `OPENAI_API_KEY`。只有当 `~/.codex/config.toml` 把 `model_provider` 指到自定义 provider，并把 `OPENAI_API_KEY` 配成它的 `env_key` 时，这个变量才会生效。
- 需要临时验证是不是变量导致时，在 Unix 上可以用干净环境启动：`env -u CODEX_API_KEY -u OPENAI_API_KEY codex`。PowerShell 用 `Remove-Item Env:CODEX_API_KEY`，只影响当前窗口。

## 第 2 层：浏览器回调失败

`codex login` 默认在本机起一个回调服务，浏览器授权后跳回本机 1455 端口。失败通常不是账号问题，而是这个回环链路断了。

### 先查端口

macOS / Linux：

```bash
lsof -nP -iTCP:1455 -sTCP:LISTEN
```

Windows PowerShell：

```powershell
Get-NetTCPConnection -LocalPort 1455 -State Listen
```

有输出说明端口被占用。先确认占用者是不是上一次没退出的 `codex login`；是就结束它再重试，不要直接杀掉不认识的进程。

### 远程机器、容器与无图形界面

浏览器跑在你的笔记本上，CLI 跑在远程主机或容器里时，回调会落到远程机器的 1455 端口，本地浏览器自然打不开。官方给的方案是 SSH 端口转发：

```bash
ssh -L 1455:127.0.0.1:1455 user@remote
# 在这个 SSH 会话里执行：
codex login
```

然后在本地浏览器打开 CLI 打印的地址，授权结果会通过隧道回到远程。容器环境同理，需要把 1455 映射出来；如果映射链路仍然不通，直接用设备码。

### 设备码

```bash
codex login --device-auth
```

CLI 会给出一个验证地址和一次性代码，在任意有浏览器的设备上完成授权即可。这条路径不依赖本机回调端口，适合服务器、WSL、容器和公司网络；官方目前把设备码流程标注为 beta。

### 其他常见拦截

- 浏览器插件、隐私模式或安全软件拦截本机 1455 端口；换一个浏览器或无痕窗口排除。
- 公司 TLS 拦截导致授权请求证书校验失败；按官方文档用 `CODEX_CA_CERTIFICATE` 或 `SSL_CERT_FILE` 指定企业 CA，不要关闭证书校验。
- 浏览器把 `localhost` 强制跳转到 HTTPS；确认打开的是 `http` 而不是 `https`，且端口仍是 1455。
- WSL 与 Windows 浏览器跨边界时 `localhost` 转发不稳定；优先设备码。

验收只有一个标准：`codex login status` 退出码为 0。浏览器显示“授权成功”不等于 CLI 已经拿到凭据。

## 第 3 层：地区不可用

典型报错是：

```text
OpenAI's services are not available in your country.
```

它表示当前请求的出口地区不在 OpenAI 的支持范围内，不是登录参数写错，也不是 CLI bug。先确认终端实际走的是哪个出口，而不是只看浏览器：

```bash
curl -sS https://ipinfo.io/country
```

输出是两位国家代码。这个请求会把出口 IP 暴露给 ipinfo；介意时改看代理客户端显示的出口地区。注意浏览器、系统代理、终端代理可能不是同一条链路：浏览器能打开 ChatGPT，不代表 `codex` 的请求也走了同一个出口。

然后对照官方支持列表：

- ChatGPT 支持的国家和地区：<https://help.openai.com/en/articles/7947663-chatgpt-supported-countries>

处理边界要清楚：

1. **出口国家不在列表内**：停止在该地区使用。官方明确说明，在不受支持的国家访问或提供服务可能导致账号被封禁或暂停；反复切换节点不是修复，反而把账号置于风险中。
2. **人在支持地区，但公司/机房出口在别处**：让网络管理员提供合规出口，或改用个人网络；不要用“能连上”作为合规判断。
3. **刚从不受支持地区回来仍报错**：官方说明这类报错可能残留。确认当前地区受支持后，清理 `chatgpt.com` / `openai.com` 的站点数据，或用无痕窗口重试；人仍在不支持地区时，这些清理步骤不适用。
4. **浏览器正常、只有 CLI 报错**：回到第 1、2 层查代理变量、CA 和凭据，不要先把问题归因到地区。

查看当前 shell 有没有代理变量时，只列变量名，不打印值：

```bash
env | cut -d= -f1 | grep -iE '^(http|https|all|no)_proxy$'
```

如果公司代理是必需的，确保 `NO_PROXY` 包含 `localhost`，否则本地回调也可能被代理接管。

## 第 4 层：ChatGPT 额度、API Key 与 Credits 是三个钱包

先把三套账分开：

| 登录方式 | 扣的是什么 | 在哪里看 | 典型错误 |
| --- | --- | --- | --- |
| ChatGPT 登录（Plus/Pro/Business 等） | 计划内 allowance；本地消息与云端 Codex 任务共享 | `https://chatgpt.com/codex/settings/usage`；TUI `/usage` | 用量上限、等待重置 |
| `codex login --with-api-key` 或 `CODEX_API_KEY` | OpenAI API 按 token 的标准费率 | platform 的 Billing / Usage | `429 insufficient_quota`、`401 invalid_api_key` |
| 自定义 `model_provider` + `env_key` | 该 provider 自己的计费 | 对应 provider 控制台 | 401/429，报错里带 provider 信息 |

### 订阅与 API Key 的边界

- **ChatGPT 订阅不覆盖 API 用量**。用 API Key 跑 Codex，按标准 API 费率单独计费；反过来，API 余额也不能当 ChatGPT 套餐额度用。
- **本地与云端共享套餐额度**。在 CLI 里跑本地消息，和在 Codex 云端发起任务，消耗的是同一份 allowance；周限额可能同时生效。
- **Plus/Pro 在计划额度用完后，符合条件的请求可以自动使用已有 credits**；也可以直接购买更多 credits，不需要改计划。Business/Edu/Enterprise 的灵活计价则走 workspace credits。
- **credits 不是升档**。买 credits 只增加余额，不改变计划本身；如果每周都靠 credits 续命，应该重新算套餐，而不是无限充值。
- **credits 也用完时**，请求会继续被拦到额度重置或补充 credits，不会自动切换到 API 计费；反过来，API 余额不足也不会自动消耗 ChatGPT credits。

### 常见计费报错怎么读

- `429` + `insufficient_quota` + `You exceeded your current quota, please check your plan and billing details.`：API 账户余额或额度不足。充值/提高限额，或 `codex logout` 后重新用 ChatGPT 登录。
- `429` + `rate_limit_exceeded`：请求过快，不是余额问题；降低并发、重试。
- `401 invalid_api_key`：Key 被撤销、复制不完整或不属于当前组织；重新生成并用 `printenv OPENAI_API_KEY | codex login --with-api-key` 写入。
- 计划额度用完：看 dashboard 的重置时间；等待、使用 credits，或明确切到 API Key 计费。

TUI 里可以直接查：

```text
/status
/usage
/usage daily
```

`/status` 显示当前会话的配置、token 用量与剩余上下文；`/usage` 显示按日、按周、累计的 token 活动，也支持 `/usage weekly`、`/usage cumulative`。这些是本地视角，最终额度以 usage dashboard 为准。

### 从 API Key 切回订阅

```bash
codex logout
codex login
codex login status
```

`codex logout` 会清掉两种凭据，所以之后必须重新登录。若你确实要用 API Key，明确写入，不要依赖残留环境变量：

```bash
printenv OPENAI_API_KEY | codex login --with-api-key
```

这条命令从 stdin 读 Key，不会把值写进命令历史；仍然不要在共享终端或录屏环境里执行。

## 一条命令跑完的分层检查

```bash
codex --version
which -a codex
codex login status
printenv CODEX_HOME || echo "CODEX_HOME unset"
for v in CODEX_API_KEY OPENAI_API_KEY; do
  printenv "$v" >/dev/null && echo "$v=set" || echo "$v=unset"
done
lsof -nP -iTCP:1455 -sTCP:LISTEN     # Windows: Get-NetTCPConnection -LocalPort 1455 -State Listen
curl -sS https://ipinfo.io/country
```

按输出从上往下判断：版本是否唯一、凭据模式是什么、有没有环境变量覆盖、回调端口是否被占、出口国家是否受支持。任何一步已经能解释报错，就停在那一步处理，不要继续叠加修改。

## 接下来

- 安装与首次登录的完整顺序：[Codex CLI 安装与登录](/articles/codex-install-login/)
- 切换账号后仍按旧账号计费：[Codex 账号切换排查](/articles/codex-account-switch-troubleshooting/)
- 5 小时窗口、周限与 Credits 的计费结构：[Codex 额度与 Credits](/articles/codex-quota-credits-reset/)
- 先分清订阅与 API 的边界：[账号类型说明](/start/account-types/)

## 参考来源

- Codex 认证文档：<https://developers.openai.com/codex/auth>
- Codex CLI 命令参考：<https://developers.openai.com/codex/cli/reference>
- Codex 定价与用量：<https://developers.openai.com/codex/pricing>
- ChatGPT 支持的国家和地区：<https://help.openai.com/en/articles/7947663-chatgpt-supported-countries>
- ChatGPT Credits 说明：<https://help.openai.com/en/articles/12642688>

核验范围（2026-12-20）：登录参数、回调端口、报错文案与计费边界以官方文档为准；CLI 版本迭代较快，执行前用 `codex --version` 和 `codex login --help` 复核本机行为。地区支持列表与 credits 规则会调整，以官方页面和账号内 dashboard 为准。