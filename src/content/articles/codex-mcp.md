---
title: "Codex CLI 接 MCP 服务器：codex mcp add 的两种传输与工具审批"
description: "用 codex-cli 0.172.0 实测 codex mcp add / list / get / remove，拆开 stdio 与 streamable HTTP 两种传输写进 config.toml 的结构，并复现三种真实报错：重复注册静默覆盖、审批模式让非交互调用直接失败、required 服务器缺失时整个会话起不来。"
category: codex
publishedAt: 2026-12-10
difficulty: 进阶
order: 115
tags: ["Codex", "MCP", "CLI", "config.toml", "工具审批"]
featured: false
setupNote: true
faq:
  - q: "codex mcp add 之后 config.toml 里应该出现什么？"
    a: "会写入一个 [mcp_servers.<name>] 表。stdio 服务器写 command 与 args；用 --env 时另起 [mcp_servers.<name>.env] 子表；用 --url 时只写 url。三种写法都能用 codex mcp get <name> --json 回读确认。"
  - q: "为什么 codex mcp list 显示 enabled，实际调用却失败？"
    a: "list 只读配置、不启动进程。把 command 写成一个不存在的程序，list 依然显示 enabled。要确认连通，得让一次真实会话去调用工具，例如 codex exec 里让它调用该工具并检查返回。"
  - q: "codex exec 里调用 MCP 工具报 requires approval, but approval policy is never 怎么办？"
    a: "这是审批模式与执行环境的冲突：服务器的 default_tools_approval_mode 或单个工具的 approval_mode 要求人工确认，而 codex exec 是非交互环境、默认 approval_policy 为 never，于是调用被直接判失败。给该工具设 approval_mode = \"approve\"，或把服务器默认改成 auto / writes，再回到交互会话里复核。"
  - q: "给 stdio 服务器跑 codex mcp login 为什么报错？"
    a: "OAuth 登录只对 streamable HTTP 服务器开放。stdio 服务器的凭据来自它自己读取的环境变量，用 codex mcp add --env 传进去即可，不需要 mcp login。"
  - q: "required = true 有什么代价？"
    a: "它要求服务器在会话启动时就绪。实测把 command 写成不存在的程序并加 required = true 后，连一句 ping 都发不出去，直接报 Failed to create session: required MCP servers failed to initialize。只有确实离不开的服务器才开这个开关。"
---

MCP 服务器接进 Codex 有两条路：一条命令 `codex mcp add`，或者直接改 `~/.codex/config.toml`。两种方式最终落到同一张 `[mcp_servers.<name>]` 表，区别只在谁替你写。加进去只是一行命令的事，真正卡人的是后面三个问题：结构写对没有、`list` 显示的 enabled 算不算连通、非交互运行时工具为什么被拒。

本文用 **codex-cli 0.172.0**（Windows 11，2026-12-10 实测）把这三件事逐个跑一遍，所有命令和报错都是本机真实输出。不需要预先准备 MCP 服务器，第二、三节的配置和第四节的 30 行 Node 脚本就够。

![Codex CLI 接入 MCP 的两种传输与审批链：左侧 stdio 用 codex mcp add 启动本机子进程，右侧 streamable HTTP 用 --url 指向远端服务，两者都写进 [mcp_servers.<name>] 表；下方为 auto / prompt / writes / approve 四档审批，以及 codex exec 默认 approval_policy = never 时工具调用被判失败的报错](/images/codex-mcp-transports.webp)

## 实测环境与前置

```text
codex-cli 0.172.0
codex login status → Logged in using ChatGPT
```

`codex mcp` 这一组子命令有五件事：`list`、`get`、`add`、`remove`、`login`（另有 `logout`）。`codex mcp --help` 的原始描述是 `Manage external MCP servers for Codex`。

想先弄清楚 Codex 的配置分层（用户级、profile、项目级覆盖顺序），可以对照[Codex CLI 的 config.toml 怎么配](/articles/codex-config-profiles/)；本文只讲 MCP 这部分，默认你已经有一个能用的 `~/.codex/config.toml`。

## 第一步：先看清本机已经装了什么

```sh
codex mcp list
```

本机第一次跑时是一片空白，说明还没注册任何服务器。注册之后它输出一张表：

```text
Name  Command  Args                                     Env  Cwd  Status   Auth
demo  node     C:/tmp/codex-mcp-test/server.mjs         -    -    enabled  Unsupported
```

列头能反推 Codex 认哪些字段：`Command`/`Args` 对应 stdio 的启动命令，`Env` 对应环境变量，`Cwd` 对应工作目录，`Status` 是启用状态，`Auth` 是 OAuth 状态。stdio 服务器这一列恒为 `Unsupported`——它不走 OAuth。

带 `--json` 时能拿到机器可读版本，字段比表格细：

```sh
codex mcp list --json
```

```json
[
  {
    "name": "demo",
    "enabled": true,
    "disabled_reason": null,
    "transport": {
      "type": "stdio",
      "command": "node",
      "args": ["C:/tmp/codex-mcp-test/server.mjs"],
      "env": null,
      "env_vars": [],
      "cwd": null
    },
    "startup_timeout_sec": null,
    "tool_timeout_sec": null,
    "auth_status": "unsupported"
  }
]
```

`startup_timeout_sec`、`tool_timeout_sec` 是 `null` 时表示用默认值（官方配置参考写的是 10 秒与 60 秒），不是没配置就报错。

## 第二步：加一个 stdio 服务器

先写一个最小服务器，一个 `echo` 工具，不依赖任何 npm 包：

```js
// server.mjs —— 最小 stdio MCP 服务器，只有一个 echo 工具
let buf = '';
process.stdin.on('data', (chunk) => {
  buf += chunk.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method === 'initialize') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {
        protocolVersion: msg.params?.protocolVersion ?? '2025-06-18',
        capabilities: { tools: {} },
        serverInfo: { name: 'demo-echo', version: '1.0.0' } } }) + '\n');
    } else if (msg.method === 'tools/list') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{
        name: 'echo', description: '回显输入文本', inputSchema: {
          type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }] } }) + '\n');
    } else if (msg.method === 'tools/call') {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: {
        content: [{ type: 'text', text: `echo: ${msg.params?.arguments?.text ?? ''}` }] } }) + '\n');
    }
  }
});
```

注册：

```sh
codex mcp add demo -- node "C:/tmp/codex-mcp-test/server.mjs"
```

```text
Added global MCP server 'demo'.
```

`--` 后面是启动命令，Codex 会把它拆成 `command` 与 `args` 写进配置。此时打开 `~/.codex/config.toml`，多出来的是：

```toml
[mcp_servers.demo]
command = "node"
args = ["C:/tmp/codex-mcp-test/server.mjs"]
```

路径用绝对路径。Codex 启动服务器时的当前目录未必是你的项目目录，相对路径会在别的目录下解析不到文件。

需要给服务器传密钥或开关时加 `--env`（可重复）：

```sh
codex mcp add demoenv --env API_KEY=abc123 -- node "C:/tmp/codex-mcp-test/server.mjs"
```

```toml
[mcp_servers.demoenv]
command = "node"
args = ["C:/tmp/codex-mcp-test/server.mjs"]

[mcp_servers.demoenv.env]
API_KEY = "abc123"
```

注意 `--env` 写进配置文件是明文。真正敏感的凭据更适合放在 `env_vars`（只写变量名，运行时从本机环境读取）：

```toml
[mcp_servers.demo]
command = "node"
args = ["C:/tmp/codex-mcp-test/server.mjs"]
env_vars = ["API_KEY"]
```

这样仓库里就算带了 `.codex/config.toml`，也不会有密钥本体。

## 第三步：加一个 streamable HTTP 服务器

远端服务器用 `--url`，与命令行参数互斥：

```sh
codex mcp add demohttp --url https://example.com/mcp
```

```toml
[mcp_servers.demohttp]
url = "https://example.com/mcp"
```

要带 Bearer 令牌，用 `--bearer-token-env-var` 指定变量名，而不是把 token 写进配置：

```sh
codex mcp add figma --url https://mcp.figma.com/mcp --bearer-token-env-var FIGMA_OAUTH_TOKEN
```

两种传输的字段不能混用。实测把 `--url` 与 `--env` 写在一起：

```text
Error: command is required
```

报错文字没提 `--env`，读起来像是漏了启动命令，实际是这两个参数组合本身不成立。HTTP 服务器要加自定义请求头，进配置文件写 `http_headers` 或 `env_http_headers`，不要用 `--env`。

`codex mcp list` 会把两种传输分两张表打印：

```text
Name      Url                      Bearer Token Env Var  Status   Auth
demohttp  https://example.com/mcp  -                     enabled  Unsupported
```

## 第四步：注册成功不等于连得上

这是最容易误判的一步。把 `command` 写成一个根本不存在的程序：

```toml
[mcp_servers.broken]
command = "definitely-not-a-command-xyz"
```

`codex mcp list` 依然显示：

```text
Name    Command                       Args  Env  Cwd  Status   Auth
broken  definitely-not-a-command-xyz  -     -    -    enabled  Unsupported
```

`list` 只解析配置，不启动进程。它能回答「这条写进去了没有」，回答不了「能不能用」。想确认 Codex 真的读懂了这一条，用 `get` 回读：

```sh
codex mcp get demo --json
```

```json
{
  "name": "demo",
  "enabled": true,
  "disabled_reason": null,
  "transport": { "type": "stdio", "command": "node", "args": ["C:/tmp/codex-mcp-test/server.mjs"], "env": null, "env_vars": [], "cwd": null },
  "enabled_tools": null,
  "disabled_tools": null,
  "startup_timeout_sec": null,
  "tool_timeout_sec": null
}
```

这里能看到 `enabled_tools` / `disabled_tools` 是否生效、超时是否被读进来。两样都只证明配置解析对了，进程有没有起来仍不知道。

真正验证连通只有一条路：让会话去调用它。

## 第五步：跑通一次真实调用

非交互跑一次，要求它必须调用工具才能答对：

```sh
codex exec --json --skip-git-repo-check \
  "调用 echo 工具，text 传 hi，把工具返回的内容原样告诉我"
```

输出里会出现两条 `mcp_tool_call` 事件（开始与完成各一条）：

```json
{"type":"item.started","item":{"type":"mcp_tool_call","server":"demo","tool":"echo","arguments":{"text":"hi"},"status":"in_progress"}}
{"type":"item.completed","item":{"type":"mcp_tool_call","server":"demo","tool":"echo",
  "result":{"content":[{"type":"text","text":"echo: hi"}]},"status":"completed"}}
```

看到 `status: completed` 且 `result.content[0].text` 是服务器返回的那句话，调用链才算通。模型只回一句「我会调用 echo 工具」而没有 `mcp_tool_call` 事件，说明它没真调——检查工具名是否被 `enabled_tools` 过滤掉、或服务器根本没启动。

`--skip-git-repo-check` 只是为了在临时目录里跑；如果你在正常仓库里测，可以去掉。

## 第六步：审批四档，以及非交互环境的坑

默认情况下 Codex 把那台服务器暴露的工具当成可能需要确认的操作。审批模式四档，官方配置参考与源码里的枚举一致：`auto`、`prompt`、`writes`、`approve`。

- `prompt`：每次调用都问。
- `writes`：只对未声明只读的工具问。
- `approve`：不问，直接执行。
- `auto`：交给 Codex 自己的规则判断。

写错值会被当场拦下，报错把可选项也列了出来：

```toml
[mcp_servers.demo.tools.echo]
approval_mode = "nope"
```

```text
Error: failed to load bootstrap configuration

Caused by:
    unknown variant `nope`, expected one of `auto`, `prompt`, `writes`, `approve`
    in `mcp_servers.demo.tools.echo.approval_mode`
```

接着是本节真正的坑。把服务器默认设成 `prompt`，再跑同一条 `codex exec`：

```toml
[mcp_servers.demo]
default_tools_approval_mode = "prompt"
```

```json
{"type":"item.completed","item":{"type":"mcp_tool_call","server":"demo","tool":"echo","status":"failed",
  "error":{"message":"MCP tool call requires approval, but approval policy is never"}}}
```

`codex exec` 是非交互环境，默认 `approval_policy` 是 `never`，没法弹出确认框，于是需要审批的调用直接被判失败。这行报错与服务器本身无关，是审批模式撞上了运行环境（codex-cli 0.172.0 原文，升级后文案可能变）。

处理方式按场景挑一种。先只放开出问题的那个工具，其余保持默认：

```toml
# 只放开这一个工具，其余保持默认
[mcp_servers.demo.tools.echo]
approval_mode = "approve"
```

改完重跑，事件里的 `status` 回到 `completed`。

只在确认整台服务器都安全时，再动服务器默认：

```toml
[mcp_servers.demo]
default_tools_approval_mode = "approve"
```

这一步等于把服务器暴露的每个工具都当免确认操作，一个能改文件的工具就够出事。交互会话里仍用 `prompt` / `writes`，只给 CI 里那几个确实只读的工具开 `approve`。

## 第七步：白名单、超时与 required

服务器暴露几十个工具时，让模型看到全部既浪费上下文也增加误用面。`enabled_tools` 是白名单，`disabled_tools` 是黑名单且在白名单之后生效：

```toml
[mcp_servers.demo]
command = "node"
args = ["C:/tmp/codex-mcp-test/server.mjs"]
enabled_tools = ["echo"]
startup_timeout_sec = 20.0
tool_timeout_sec = 45.0
```

写完用 `codex mcp get demo --json` 能读回 `enabled_tools: ["echo"]`、`startup_timeout_sec: 20.0`、`tool_timeout_sec: 45.0`，说明这三个字段都被接受。

`enabled = false` 可以只停用、不删除配置，适合那些一个月才用一次的服务器：

```toml
[mcp_servers.demo]
enabled = false
```

`required = true` 是另一回事：它要求这台服务器在会话启动时就绪。实测给那台写错命令的服务器加上它：

```text
Failed to create session: required MCP servers failed to initialize: broken: program not found
```

整句 `ping` 都没发出去，会话直接建不起来。所以 `required` 只留给「没有它这个会话就没意义」的服务器，别为了「早发现错误」给所有服务器加上。

## 常见坑速查

| 现象 | 真实原因 | 处理 |
| --- | --- | --- |
| `codex mcp add` 同名再执行一次，没有任何报错 | 同名会被静默覆盖，不是追加 | 改完用 `codex mcp get <name> --json` 回读确认 |
| `--url` 与 `--env` 一起用，报 `Error: command is required` | 两种传输的字段不能混用 | HTTP 服务器改用 `--bearer-token-env-var` 或 `http_headers` |
| 给 stdio 服务器跑 `codex mcp login`，报 `OAuth login is only supported for streamable HTTP servers` | OAuth 只服务 HTTP 传输 | stdio 服务器用 `--env` 或 `env_vars` 传凭据 |
| `list` 显示 enabled，调用却没反应 | `list` 不启动进程 | 用一次 `codex exec` 看是否出现 `mcp_tool_call` 事件 |
| `codex exec` 里工具调用 failed，报 `requires approval, but approval policy is never` | 审批模式与非交互环境冲突 | 该工具设 `approval_mode = "approve"`，或在交互会话里跑 |
| 改了配置没生效 | 改的是项目级 `.codex/config.toml`，但项目未受信任 | 先信任该目录，或把配置放到用户级 `~/.codex/config.toml` |
| 服务器启动超时 | 首次 `npx` 拉包超过默认 10 秒 | 加 `startup_timeout_sec`，或先手动预热一次包缓存 |

## 验收清单

1. `codex mcp list` 里能看到目标服务器，`Command`/`Url` 与自己写的一致。
2. `codex mcp get <name> --json` 里 `enabled` 为 `true`，`enabled_tools`、超时字段符合预期。
3. 一次真实会话里出现 `mcp_tool_call` 事件且 `status` 为 `completed`。
4. 非交互任务（CI、脚本）单独跑过一次，确认没有卡在审批上。
5. 凭据只以 `env_vars`、`--bearer-token-env-var` 或 `env_http_headers` 的形式出现，配置文件里搜不到明文。

第 4 条最值得单独花五分钟：交互会话里一切正常、CI 里天天失败，多半就是这一条没过。

## 接下来

- 想把 MCP 服务器的配置文件按场景拆开（比如只在评审场景开浏览器工具），用[Codex CLI 的分层 profile](/articles/codex-config-profiles/)。
- 想自己写一个能被 Codex 调用的服务器，从[写第一个 MCP Server](/articles/mcp-first-server/)开始，里面有 Inspector 的协议层验证。
- 工具注册成功但调用总是不对，看[MCP 调试](/articles/mcp-debugging/)。
- 还没定用哪个订阅档位跑这些实验，[ChatGPT Plus 与 Pro 怎么选](/start/chatgpt-plus-vs-pro/)把额度与价格的边界放在一张表里。

## 参考来源

- 官方配置参考（`mcp_servers` 全部键、审批枚举、超时默认值）：[Configuration Reference | ChatGPT Learn](https://learn.chatgpt.com/docs/config-file/config-reference)
- 官方示例配置（stdio 与 streamable HTTP 两段注释模板）：[Sample Configuration](https://learn.chatgpt.com/docs/config-file/config-sample.md)
- 审批枚举与传输字段的类型定义：[codex-rs/config/src/mcp_types.rs](https://github.com/openai/codex/blob/main/codex-rs/config/src/mcp_types.rs)
- CLI 行为以本机 `codex mcp --help`、`codex mcp add --help` 输出为准（codex-cli 0.172.0，2026-12-10）