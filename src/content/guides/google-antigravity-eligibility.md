---
title: "Antigravity eligibility check failed：反重力地区不可用怎么解决"
description: "出现 eligibility check failed: your current account is not eligible for Antigravity，因为账号关联地区不可用？别急着换 IP：按账号条款地区、账号类型、年龄验证、Google One 订阅区域与第三方工具风控五层定位，并给出修复原号或换号的取舍。"
kicker: "账号排查"
order: 8
updatedAt: 2026-12-20
faq:
  - q: "Antigravity 提示 eligibility check failed、反重力地区不可用怎么解决？"
    a: "先读整句：eligibility check failed 后面的 “your current account is not eligible for Antigravity, because it is not currently available in your location” 说明账号资格与账号关联地区两项都没通过。仅更换代理 IP 或修改 Google Payments / Google Play 的地区，并不能证明账号在 Google 条款（Terms of Service）下关联的国家/地区已变更。先打开 Google 条款页确认账号当前关联地区，不符时按官方表单提交变更申请；再按账号类型、年龄验证与订阅区域逐层排除。原号确实修不动时，再用地区合规的个人 Gmail 账号或 Google Cloud 按量计费作为替代。"
  - q: "公司域名邮箱（Google Workspace）能用 Google Antigravity 吗？"
    a: "自建域名的 Workspace 或 Cloud Identity 账号（哪怕只有一个人）默认不包含 Antigravity 付费计划、更高额度或 AI 点数，只给一份有限的体验额度，前提是管理员没有关闭个人访问。需要更高用量时，官方给的三条路是换个人 Gmail 账号、用自有 Google Cloud 项目走按 token 付费，或由管理员开通 Gemini Enterprise 许可证。"
  - q: "Google AI Pro 试用版和付费版在 Antigravity 里有区别吗？"
    a: "官方 FAQ 明确提示，Google AI Pro 的免费试用版可能不包含与付费版相同的新模型访问权与配额。如果试用期内发现可用模型明显少、额度很快见底，先确认账号处于试用还是付费状态，按官方指引结束试用并切到付费订阅，而不是反复重装客户端。"
  - q: "可以把 Antigravity 登录或 agy -p 接到第三方编程代理工具里吗？"
    a: "不行。官方 FAQ 把在第三方软件或代理工具中使用消费级 Antigravity 登录（包括把 agy -p 无头模式包装进其他编程 Agent、做自动化切号轮换）列为违反条款的行为，可能导致账号受限或封禁。需要接入第三方 Agent 时，应使用 Gemini Enterprise 或 Google AI Studio 的 API Key。"
---

## 先说结论：这句报错是什么意思

`eligibility check failed: your current account is not eligible for Antigravity, because it is not currently available in your location.` 这句话的意思是：这个 Google 账号当前不符合 Antigravity 资格，且账号关联地区不在支持范围内。反重力地区不可用的常见原因不是网络出口，而是账号在 Google 条款下关联的国家/地区没有变更——换代理、改 Google Payments 或 Google Play 地区、清缓存都不会改变它。先确认条款关联地区，再依次检查账号类型、年龄验证、订阅区域与第三方工具使用方式。

## 先说范围

本文说的是 Google 推出的 **Google Antigravity**（`antigravity.google`，包含 App 与 `agy` CLI，背后是 Gemini 模型与 Google 账号体系）。它与本站教程里那条 Claude Code CLI 协作路线是两个产品，账号体系、额度和报错文案都不通用——排查时不要拿另一边的经验套过来。

判断依据只有一个：官方 FAQ。下面每一条都对应 `https://antigravity.google/docs/faq/` 的现行表述，个别条目随版本调整，遇到冲突以官方页面为准。

## 报错原文

典型的拦截文案是：

```text
eligibility check failed: your current account is not eligible for antigravity,
because it is not currently available in your location.
```

有的界面会先显示一行 `Sorry, this account is ineligible to use Antigravity.`，后半句相同。

这句话把两个原因合并在一句里：**账号不符合资格**，以及**所在地区不可用**。它的措辞容易让人直接去做“换 IP”的动作，但真正被校验的维度有五个，顺序如下。

## 五层排查

| 层 | 校验对象 | 典型误判 | 处理方向 |
| --- | --- | --- | --- |
| 1 | Google 账号条款关联地区 | 以为换代理或改付款资料就够 | 查条款页关联地区，不符则提交变更申请 |
| 2 | 账号类型（个人 / Workspace / Enterprise） | 以为有 Workspace 就有同等待遇 | 换个人账号、走 Cloud 按量或开 Enterprise |
| 3 | 年龄验证 | 成年用户被误判为未满 18 | 到 Google 账号页完成年龄验证 |
| 4 | Google One AI 订阅的区域差异 | 把 Antigravity 可用区等同订阅可用区 | 确认所在地区是否支持对应订阅 |
| 5 | 第三方工具与多号轮换 | 把消费级登录接进别的 Agent | 改用 Enterprise 或 AI Studio API Key |

### 第一层：账号条款关联地区

这是最常见、也最容易被“技术手段”误导的一层。

Antigravity 校验的是账号在 Google 服务条款下**关联的国家或地区**，这个值必须落在官方支持列表内（美洲、欧洲、非洲与亚太各自有一批支持地区）。需要区分清楚的是：出口 IP 只决定请求从哪里发出，Google Payments 或 Google Play 里的国家只影响计费，它们都不能证明账号的条款关联地区已经变更。

因此，下列操作不能作为“地区已合规”的依据：

- 挂代理或换节点；
- 修改 Google Payments 的账单地址；
- 修改 Google Play 的国家/地区；
- 清理浏览器缓存后反复重登。

正确的动作是先确认：打开 Google 条款页面，看账号当前关联的地区是哪里。如果与你的实际所在地或支持列表不符，按官方提供的表单提交地区关联变更申请，等审核结果。审核期间反复刷新登录页不会改变审核状态。

### 第二层：账号类型

个人 `@gmail.com` 账号在免费版、Google AI Pro、Google AI Ultra 下都可以使用 Antigravity，前提是地区与年龄合格。问题集中在自建域名的组织账号上。

官方 FAQ 的表述是：带 Gemini 功能的 Google Workspace 计划**不包含** Antigravity 计划、更高额度或 AI 点数；这类账号默认只拿到一份有限的体验额度，除非组织管理员关闭了个人访问。也就是说，“公司买了 Workspace”不等于“公司里每个人都能拿到完整的 Antigravity 用量”。

需要更高用量时，官方给出三条路：

1. 换用个人 Gmail 账号（地区的限制仍然适用）；
2. 通过自有的 Google Cloud 项目走 Pay As You Go，按 token 付费；
3. 由管理员开通 Gemini Enterprise 许可证，并在对应区域启用 AI developer tools。

第三条有一个容易忽略的边界：Enterprise 登录支持 App、CLI 与 IDE 扩展，但**不支持独立的 Antigravity IDE**。如果你的工作流依赖那个独立 IDE，Enterprise 路线并不能完整替代。

### 第三层：年龄验证

Antigravity 不向 18 岁以下用户开放。成年用户也可能因为账号资料缺失被误判，表现为同样的“不符合资格”。

处理方式是到 `https://myaccount.google.com/age-verification` 完成验证，而不是换账号重试。年龄验证的审核与生效时长以 Google 账号页面实际提示为准；重新登录后仍被拦，回到第一层检查地区。

### 第四层：Antigravity 可用区 ≠ Google One AI 订阅可用区

这两个区域列表并不重合，官方 FAQ 专门点明了这一点：有些地区可以使用 Antigravity，但 Google One AI 订阅尚未开放（土耳其是官方举例之一，另有文莱、法罗群岛、格陵兰、科索沃、黑山、新喀里多尼亚等）。

这会带来一种很别扭的状态：产品本身能用，但你买不到对应档位的订阅，只能停留在免费额度或按量路线。遇到“功能能用、升级入口不可用”，先查订阅可用区，不要怀疑账号被封。

同一层还包括试用版与付费版的差别：Google AI Pro 的免费试用可能不包含付费版的全部前沿模型与配额。试用期内模型列表偏少、额度掉得快，先确认订阅状态，再决定是否按官方指引结束试用并切到付费。

### 第五层：第三方中转、封装与多号轮换

这一层是硬性条款问题，不是配置问题。

官方 FAQ 明确：在第三方软件或代理工具中使用消费级 Antigravity 登录属于违反条款的行为，包括把 `agy` 的 `-p` 无头模式包装进其他编程 Agent、或做自动化切号轮换；后果可能是账号受限或封禁。`agy -p` 本身是给直接脚本与 CI 场景用的，把它当成“给别的 Agent 供额度”的接口，就越界了。

需要接入第三方编程 Agent 时，官方给出的两条合规路径是：

- **Gemini Enterprise**：适合组织已采购、需要统一管理的场景；
- **Google AI Studio API Key**：适合个人与小团队按量调用。

两条路都按各自规则计费，与消费级订阅的额度互不相通。

## 什么时候修原号，什么时候换方案

先给一个判断顺序，避免在错误的路上耗时间：

- **地区关联不对**：走变更申请。审核结果出来前，仅靠更换网络环境无法证明关联地区已变更；如果审核周期不可接受，准备一个地区合规的个人账号作为替代。
- **Workspace 限制**：管理员能开就开 Enterprise；开不了就换个人账号，或把用量拆到 Google Cloud 按量。
- **年龄验证**：按账号页面的提示完成验证，审核与生效时长以页面实际显示为准。
- **订阅区域不支持**：留在免费额度，或直接走 API 按量，不要为了一个订阅反复改账号资料。
- **想接第三方 Agent**：不要用消费级登录，改走 Enterprise 或 AI Studio API Key。

如果最终结论是“这个号修不动”，就需要评估替代方案的账号归属与售后边界：先看 [订阅、API Key 与成品号](/start/account-types/) 分清三种凭据的差别，再用 [怎么判断账号卖家靠不靠谱](/start/pick-a-seller/) 核对交付与售后。

## 下一步

账号层面的排查做完，接下来通常是两件事：确认这个账号能承载多少用量，以及把日常协作流程固定下来。额度结构见 [Claude 限额与档位](/articles/claude-code-rate-limit-and-plan-choice/)（同一类滚动窗口的读法），档位选择见 [ChatGPT Plus 与 Pro 怎么选](/start/chatgpt-plus-vs-pro/)。

口径说明（2026-12-01）：本文逐条对照 Google Antigravity 官方 FAQ 撰写，未加入未在官方文档中出现的地域清单或配额数字；支持地区、订阅可用区与账号政策会调整，操作前以官方页面当前内容为准。