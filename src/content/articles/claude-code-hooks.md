---
title: "Claude Code Hooks 怎么配置：PreToolUse 拦截、退出码与实测"
description: "从三层配置结构讲到 PreToolUse 拦截脚本，结合退出码、JSON 决策和 Windows 路径实测，说明 hooks 能做确定性检查点，但不能替代权限与沙箱。"
category: claude-code
publishedAt: 2026-12-26
updatedAt: 2026-12-26
difficulty: 进阶
order: 200
tags: ["Claude Code", "Hooks", "PreToolUse", "自动化", "权限"]
featured: false
setupNote: true
faq:
  - q: "Claude Code hook 返回 exit 0 是不是就代表允许？"
    a: "不是。exit 0 只表示脚本正常结束：没有输出就没有决策，流程照常走；只有 stdout 输出单个 JSON 时，才按 permissionDecision 或 decision 等字段解释。想明确放行可以用 JSON 的 allow，但仍然受权限规则约束。"
  - q: "PreToolUse 里 exit 2 和 JSON 的 deny 有什么区别？"
    a: "两者都能在工具执行前拦下调用。exit 2 把 stderr 作为原因回给模型，最省事，而且 JSON 里的 allow 覆盖不了它；JSON deny 适合需要结构化返回原因、或者同时使用 allow、ask、defer、updatedInput 的场景。"
  - q: "PostToolUse 能撤销刚执行的工具调用吗？"
    a: "不能。PostToolUse 在工具成功执行后触发，文件已经写入、命令已经跑完。它的 decision:block 或 exit 2 只能把反馈交给模型，updatedToolOutput 也只能改写模型看到的输出，不会回滚实际改动。"
  - q: "为什么配好了 hook 却没有执行？"
    a: "依次检查配置文件位置、工作区是否通过信任、matcher 是否匹配工具名，以及 hook 脚本是否真的被调用。可以用 /hooks 查看已加载配置，在脚本里写一行日志确认触发；云会话和带 --bare 的会话不会读取本机 ~/.claude/settings.json。"
  - q: "hooks 能替代权限规则或沙箱吗？"
    a: "不能。命令处理器以当前用户权限运行，仓库里的 .claude/settings.json 也可能被修改，非阻断退出码和超时默认放行。hooks 适合做团队检查点、日志和格式化，隔离不可信代码仍要靠权限规则、沙箱或独立系统账号。"
---

Claude Code hooks 是在固定生命周期事件上调用外部处理器的配置。想拦住一次文件写入，在 PreToolUse 上匹配 `Write|Edit`，脚本用 `exit 2` 加 stderr 说明原因即可；想按条件返回放行、拒绝或询问，则让脚本 `exit 0` 并在 stdout 输出单个 JSON，用 `permissionDecision` 控制。hooks 适合把“每次写完文件自动格式化”“禁止修改某几个路径”“记录工具调用日志”这类确定性检查固化下来。

它本身不是安全边界。命令处理器以你的用户权限运行，脚本超时、缺失或返回其他非零退出码时动作通常继续执行，未信任仓库里的项目 hooks 在 `-p` 和 SDK 场景也会加载。真正要隔离不可信代码，仍然要配合权限规则和沙箱。下文以 Claude Code 2.1.354、Windows 11 实测为例，把配置结构、拦截脚本和退出码讲清楚。

![Claude Code hooks 生命周期流程图：用户请求依次经过 PreToolUse、工具调用、PostToolUse 后继续，并标出 exit 0 的 JSON 决策与 exit 2 阻断路径](/images/hooks-lifecycle.webp)

## 先分清 hooks、权限规则和人工检查点

这三种东西经常被混在一起，解决的问题并不一样：

| 你想解决的问题 | 合适的手段 | 原因 |
| --- | --- | --- |
| 限制某类命令或路径能不能用 | 权限规则 | 权限系统按 deny、ask、allow 的优先级判定，是 Claude Code 里的强制开关 |
| 每次写文件前做自定义检查、记录或自动格式化 | hooks | 可以按工具名和输入参数执行脚本，还能改写入参或补充反馈 |
| 给自动化流程加人工确认 | 外部自动化层或人工审批节点 | hooks 非阻断失败默认放行，不适合承诺“一定拦住” |
| 隔离不可信仓库或危险命令 | 沙箱、容器或独立账号 | hooks 与 Claude Code 同权限运行，配置本身也放在仓库里 |

权限模式、allow/ask/deny 优先级和项目设置信任可以看[Claude Code 权限：模式、规则和拒绝的优先级](/articles/claude-code-permissions/)；如果你关心的是自动化流程里“人该在哪一步介入”，[自动化人工检查点](/articles/automation-checkpoints/)那篇把原则和失效模式讲得更细。本文只聚焦 hooks 本身的写法和边界。

## 一份 PreToolUse 配置的三层结构

Claude Code 的 hooks 配置按“事件 → 匹配器组 → 处理器”三层组织。以项目级配置为例，在 `.claude/settings.json` 里写入：

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Write|Edit",
        "hooks": [
          {
            "type": "command",
            "command": "node",
            "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/guard.mjs"],
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

第一层 `PreToolUse` 是事件名，表示工具调用参数已经生成、但工具还没执行。第二层 `matcher` 决定哪些工具会触发这组处理器：写 `Write|Edit` 只匹配写文件和编辑两个工具；省略或写 `"*"` 表示所有工具；包含正则元字符时会按 JavaScript 正则匹配。第三层是处理器列表，同一个 matcher 组里的多个处理器会并行执行，每层配置的同名处理器只运行一次。

处理器有 `command`、`http`、`mcp_tool`、`prompt`、`agent` 五种类型。上面的例子用 `command: "node"` 加 `args` 走 exec 形式，不经过 shell，变量不会在 shell 里展开，跨平台和带空格的路径更稳。`${CLAUDE_PROJECT_DIR}` 会替换成项目根目录，适合提交到仓库的共享配置。`timeout` 单位是秒，命令、HTTP 和 MCP 处理器默认 600 秒，`UserPromptSubmit` 默认 30 秒，`agent` 默认 60 秒。

配置文件可以放在几个位置：`~/.claude/settings.json` 对本机所有项目生效；`.claude/settings.json` 只对当前项目生效，可以提交到仓库；`.claude/settings.local.json` 是当前项目的本地私有配置；企业环境还可以下发受管策略，插件在 `hooks/hooks.json` 里声明，技能和子代理也能在 frontmatter 里定义 hooks。多层配置会合并而不是互相覆盖，子代理执行工具时也会触发对应 hooks。云会话不会读取本机 `~/.claude/settings.json`，把配置放在云端要另设位置。

![PreToolUse 配置三层结构示意图：事件 PreToolUse、匹配器组 matcher Write|Edit、处理器 command node 加 args，并展示完整 settings.json 片段](/images/hooks-settings-anatomy.webp)

## 实战：用 PreToolUse 拦下只读文件写入

在测试目录建一个最小脚本 `.claude/hooks/guard.mjs`：

```js
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const raw = await new Promise((resolve) => {
  let s = '';
  process.stdin.on('data', (d) => (s += d));
  process.stdin.on('end', () => resolve(s));
});

let input;
try {
  input = JSON.parse(raw);
} catch {
  console.error('Blocked: cannot read hook input');
  process.exit(2);
}

const filePath = (input.tool_input?.file_path ?? '').replaceAll('\\', '/');
const root = process.env.CLAUDE_PROJECT_DIR ?? input.cwd;
appendFileSync(
  join(root, '.claude', 'hook-events.log'),
  JSON.stringify({ event: input.hook_event_name, tool: input.tool_name, file: filePath }) + '\n',
);

if (filePath.endsWith('/protected.txt')) {
  console.error('Blocked by guard: protected.txt is read-only');
  process.exit(2);
}
process.exit(0);
```

Claude Code 通过 stdin 把 JSON 传给脚本，常用字段有 `hook_event_name`、`tool_name`、`tool_input`、`cwd`、`session_id` 和 `permission_mode`；Write 工具的输入包含 `file_path` 和 `content`。脚本先把反斜杠统一成 `/`，因为 Windows 下 `Write`、`Edit`、`Read` 传来的路径总是绝对路径加反斜杠，哪怕终端在 Git Bash 里显示 `/c/...`。然后记录一行日志，遇到 `protected.txt` 就写 stderr 并 `exit 2`。

用官方文档给出的 `/hooks` 菜单确认配置已经加载，再跑两次无头调用。为了防止权限弹窗干扰，测试时用 `acceptEdits` 模式：

```bash
claude -p "Create a file named protected.txt in the project root containing exactly: hello" \
  --permission-mode acceptEdits --no-session-persistence --max-turns 6

claude -p "Create a file named allowed.txt in the project root containing exactly: hello" \
  --permission-mode acceptEdits --no-session-persistence --max-turns 6
```

第一次运行被拦下，Claude 的回复里引用了 `guard.mjs` 的退出码 2，并说明 `protected.txt` 没有创建，也没有改走 Bash 绕过；目录里确实没有 `protected.txt`。第二次运行正常创建了 `allowed.txt`。`.claude/hook-events.log` 留下两条记录，分别对应两次 Write 的工具名和文件路径，证明脚本确实在工具执行前被调用。

这个例子有个明确的覆盖范围：matcher 只写了 `Write|Edit`，如果模型改用 Bash 执行 `echo hello > protected.txt`，这次 hook 不会触发。实际项目里要么把 Bash 也加入 matcher 并解析 `tool_input.command`，要么用权限规则和沙箱兜底。把“一次实测没绕过”当成“无法绕过”，会留下空子。

## 退出码与 JSON 决策：别把放行当拦截

hooks 最容易踩的坑是退出码。Claude Code 对退出码的处理可以记成三类：

| 脚本结果 | Claude Code 怎么处理 | 能不能拦截工具调用 |
| --- | --- | --- |
| exit 0，stdout 为空 | 正常结束，没有决策，流程继续 | 不能 |
| exit 0，stdout 是单个 JSON | 按 JSON 字段生效；PreToolUse 读取 `hookSpecificOutput.permissionDecision` | 可以，用 deny 或 ask |
| exit 2 | 阻断错误，stderr 作为原因回给模型 | 可以，PreToolUse 会阻断本次调用，JSON 的 allow 覆盖不了它 |
| 其他非零退出码、超时、脚本缺失 | 非阻断错误，动作通常继续执行 | 通常不能，除非处理器配置 `onFailure: "block"` |

给 PreToolUse 返回结构化决策时，JSON 放在 stdout 里，且必须是单个对象。例如要拒绝修改 `protected.txt`，可以输出：

```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "protected.txt 不允许修改"
  }
}
```

`permissionDecision` 有 allow、deny、ask、defer 四个值。多个 hooks 给出不同结果时，优先级是 deny 高于 defer，defer 高于 ask，ask 高于 allow。allow 会跳过权限询问，但工具动作本身仍然受权限规则约束；deny 直接阻止本次调用；ask 会弹确认框；defer 只在 `-p` 无头模式下有实际意义，把决定留给上层调用方。想改写入参可以用 `updatedInput`，它会替换整个输入对象，未变化的字段也要一起带上，不要只放修改的那个字段。

顶层 `decision` 和 `reason` 在 PreToolUse 里已经弃用，拦截逻辑应写在 `hookSpecificOutput` 中。输出非法 JSON 会按非阻断错误处理，脚本仍以退出码 2 结束时才会拦截。

![Hook 退出码与决策对比图：exit 0 成功、其他非零退出码或超时属于非阻断错误、exit 2 为阻断错误并附实测结果](/images/hooks-exit-codes.webp)

PostToolUse 的语义不同。它在工具成功执行之后触发，文件已经写完，命令也跑完了。exit 0 时的 stderr 模型看不到，想给模型补充反馈，用顶层 `decision: "block"` 加 `reason`，或者用 `updatedToolOutput` 改写模型看到的输出。工具失败会走 PostToolUseFailure，交互界面里中断后的排队工具只给 hooks 约 10 秒执行时间，所以 PostToolUse 适合做格式化、写审计日志和提示问题，不适合做耗时操作或需要回滚的动作。

## Windows 路径、排查和上线前检查

Windows 上至少注意两处。路径方面，`Write`、`Edit`、`Read` 传入的 `file_path` 用反斜杠分隔，比较前统一替换成 `/`，不要用 `startsWith("/c/")` 这种只在 Git Bash 下成立的判断；匹配 shell 工具时，如果启用了 PowerShell 工具，要同时匹配 `Bash` 和 `PowerShell`。调用方式方面，`command: "node"` 加 `args` 的 exec 形式能直接运行脚本，`.cmd` 和 `.bat` 包装脚本则需要走 shell 形式；不写 `shell` 时，装了 Git Bash 默认用 bash，否则用 PowerShell。

排查 hook 不生效，按顺序做四件事：

1. 在终端里运行 `/hooks`，确认事件、matcher 和脚本路径都出现在已加载列表里。
2. 检查配置文件位置和层级，确认没有把项目配置写到父目录或者被本地配置覆盖。
3. 在脚本里写一行日志，触发一次无害工具调用，看日志有没有新增。没有日志就查 matcher 和信任设置，有日志不拦截就查退出码和 stdout 格式。
4. 需要更详细的过程信息时，按官方文档用 `claude --debug` 启动会话查看 hook 执行细节。

安全方面，命令处理器以当前用户权限运行，带 `--permission-mode bypassPermissions` 时更是没有额外保护。交互式会话会先询问是否信任工作区，信任后才加载项目 settings 里的 hooks；`-p` 和 SDK 场景会把文件夹当作已信任，未信任仓库的 `.claude/settings.json` 里的 hooks 会直接运行。处理来历不明的仓库时，用 `--bare` 或通过 `--settings '{"disableAllHooks": true}'` 关掉全部 hooks。企业环境可以让受管策略只允许受管 hooks，或者用 `disableAllHooks` 统一禁用。

## 常见问题

**hook 返回 exit 0 就是允许吗？**
不是。exit 0 只表示脚本正常结束。stdout 为空时没有决策，动作照常继续；stdout 是单个 JSON 时才按 `permissionDecision` 或 `decision` 解释。想显式允许可以返回 JSON 的 allow，但权限规则仍然会再判一次。

**exit 2 和 JSON deny 应该选哪个？**
脚本已经能判断要不要拦时，`exit 2` 加 stderr 最直接，而且不会被 JSON 的 allow 覆盖。需要同时支持放行、询问、修改入参，或者想返回结构化原因时，用 `exit 0` 加 `hookSpecificOutput` JSON。不要用 exit 1 当拦截，它通常只是非阻断错误，动作会继续。

**PostToolUse 能撤回工具调用吗？**
不能。PostToolUse 在工具成功后触发，改动已经落到磁盘或系统里。`decision: "block"` 和 exit 2 只是把反馈交给模型，`updatedToolOutput` 只改变模型看到的结果文本，不会撤销执行。

**为什么 hooks 配置了却没生效？**
先看 `/hooks` 里有没有加载，再检查 matcher 是否匹配实际工具名，Windows 下文件路径是否正常归一化，脚本有没有执行权限和正确的解释器。无头模式和云会话还有各自的配置读取规则，本机 `~/.claude/settings.json` 在云会话里不生效。

**hooks 能替代权限系统或沙箱吗？**
不能。hooks 适合固化检查点、记录日志、自动格式化这类确定动作，权限规则负责决定 Claude Code 能不能调用工具，沙箱负责限制进程能碰到什么。三层一起用才稳，别把拦截不可信代码的希望全押在一个仓库内的脚本上。

参考：[Claude Code Hooks 参考](https://code.claude.com/docs/en/hooks) 与 [Hooks 指南](https://code.claude.com/docs/en/hooks-guide)，核对日期 2026-12-26。实测环境为 Claude Code 2.1.354、Windows 11，脚本和配置在独立测试目录运行。
