---
title: "Claude Desktop 的 Umber Finch 设备检测是什么：官方公告、影响范围与版本升级核查"
description: "2026 年 12 月 15 日至 27 日，Anthropic 在 Claude Desktop 里运行过一次反欺诈设备检测，覆盖使用桌面端的 Free / Pro / Max / Ultra 账号不到 10%，12 月 29 日公告称已关闭、删除数据并移除代码。本文按官方口径整理时间线、采集字段、未受影响的账号类型，以及如何确认本机版本已升级。"
category: claude-code
publishedAt: 2026-12-31
updatedAt: 2026-12-31
difficulty: 入门
order: 580
tags: ["Claude", "Claude Desktop", "隐私", "版本核查"]
featured: false
setupNote: true
faq:
  - q: "Umber Finch 设备检测是什么？"
    a: "是 Anthropic 2026 年 12 月 15 日至 27 日在 Claude Desktop 桌面客户端里运行的一次反欺诈测试，用来排查批量创建和转售账号等滥用行为。官方在 12 月 29 日更新的说明中称，测试已对所有用户关闭，收集的数据正在删除，相关代码已移除。"
  - q: "我用的 Claude 账号被检查了吗？"
    a: "官方给出的范围是使用 Claude Desktop 的 Free / Pro / Max / Ultra 账号，覆盖不到 10%；个人套餐即便装在工作设备上也可能被包含。Team、Enterprise、API 账号和终端里的 Claude Code 没有运行这次测试，第三方安装的 Claude 与 Claude for Government 也没有运行。"
  - q: "本地看到 umber-finch.bin 文件，说明数据被采集了吗？"
    a: "官方 FAQ 的说法是：看到这个文件不代表设备检查运行过，也不代表数据被采集。Claude Desktop 会先向服务器请求运行检查的权限，文件就是在这一步创建的，早于任何数据收集。Team 和 Enterprise 账号的检查从未运行。"
  - q: "升级到哪个版本才移除了测试代码？"
    a: "官方公布的是：stable 通道 20.3155.2，latest 通道 20.9373.0 或更高，staggered 通道 19.39161.8 或更高。Claude Desktop 默认自动更新，Linux 或由组织管理更新的设备需要手动处理：Linux 可用 apt 升级，组织管理的电脑联系 IT，也可以从 claude.ai/download 重新安装。"
  - q: "官方采集了哪些信息，有没有读我的聊天记录？"
    a: "官方承认这段代码的范围超出了测试所需，并可能导致访问到他们并未收集的数据。按官方披露，这次测试只收集设备标识（机器 ID、硬件序列号、TPM 公钥，先在电脑上哈希再发送）、硬件型号、系统与安全设置、网络连接类型（含是否使用 VPN 或代理）、时区语言国家、设备是否被远程访问或由雇主学校管理，以及是否装有伪装设备的工具。聊天内容、文档和任何输入的内容都没有收集。"
  - q: "我需要手动删除什么数据，或者换手机吗？"
    a: "不用。官方说删除不需要任何操作，数据正在按隐私政策处理，法律要求保留的有限情形除外。iOS 和 Android 应用里也有与类似测试相关的代码，官方称已关闭且不再收集，关联数据正在删除，后续应用更新会移除这些代码，现在无需操作。"
---

**2026 年 12 月 15 日至 27 日，Anthropic 在 Claude Desktop 桌面客户端里运行过一次反欺诈设备检测，覆盖使用桌面端的 Free / Pro / Max / Ultra 账号不到 10%。12 月 29 日官方更新说明称，测试已对所有用户关闭，收集的数据正在删除，相关代码已经移除。Team、Enterprise、API 账号和终端里的 Claude Code 未运行这次检测。** 下面按官方公告口径整理时间线、受影响范围、采集字段和版本核查办法，不提供任何绕过风控或规避检测的做法。

## 事件时间线

<p><img src="/images/claude-desktop-umber-finch-check/timeline.webp" alt="Claude Desktop 设备检测时间线信息图：12 月 15 日测试开始，12 月 27 日测试结束、覆盖使用桌面端的 Free/Pro/Max/Ultra 账号不到 10%，12 月 28 日研究者反编译发现 umber-finch.bin（媒体报道），12 月 29 日 Anthropic 公告撤除测试代码并删除数据，来源 Claude Help Center 2026-12-29 更新" width="1280" height="720" style="height:auto" decoding="async"></p>

官方支持文章在 12 月 29 日更新，页面最后的修改时间为 2026-12-29T00:52:55Z。在此之前，安全媒体 Cybernews 在 12 月 28 日报道有研究者反编译 Claude Desktop，发现了名为 `umber-finch.bin` 的文件，并给出了 153 项系统查询、136 个字段的说法。这些数字来自媒体和研究者一侧，官方公告里没有对应的披露，引用时建议分开标注。

官方在文章开头解释了背景：近几个月账号滥用明显增多，有人批量注册虚假账号，再转手卖给被封禁或不在支持地区的用户。这次测试是反欺诈工作的一部分。

## 哪些账号可能被覆盖，哪些从未运行

<p><img src="/images/claude-desktop-umber-finch-check/scope.webp" alt="Umber Finch 检测影响范围信息图：可能被包含的是 Free/Pro/Max/Ultra 中使用 Claude Desktop 的账号（不到 10%）以及装在工作设备上的个人套餐；未运行的是 Team 与 Enterprise 账号、API 账号和终端里的 Claude Code；官方称没有读取聊天、文档或用户输入的任何内容" width="1280" height="720" style="height:auto" decoding="async"></p>

| 账号或客户端 | 官方说法 |
| --- | --- |
| 使用 Claude Desktop 的 Free / Pro / Max / Ultra | 覆盖不到 10% |
| 装在工作设备上的个人套餐 | 可能被包含 |
| Team、Enterprise 账号 | 未运行 |
| API 账号 | 未运行 |
| 终端里的 Claude Code | 未运行 |
| 第三方安装的 Claude | 未运行 |
| Claude for Government | 未运行 |
| iOS / Android 应用 | 另有与类似测试相关的代码，已关闭，不再收集 |

表格之外还有一条容易忽略的说明：官方表示即使使用个人套餐，只要装在雇主配备的电脑上，也可能落入这次的覆盖范围。判断自己是否受影响，看的是账号档位与所用客户端，而不是设备归属。

## 官方披露的采集字段

官方说采集内容会因设备而异，列出的大类有这些：

- **设备标识**：机器 ID、硬件序列号、TPM 公钥。官方称发送前已在电脑上做哈希，例外是应用自己生成的公钥，存储前也会哈希。
- **硬件信息**：处理器、内存、显卡和磁盘型号。
- **系统与安全设置**：操作系统版本、磁盘加密状态、杀毒软件状态。
- **网络设置**：连接类型，包括是否使用了 VPN 或代理。
- **区域设置**：时区、语言和国家。
- **设备用途**：电脑是否被远程访问，或由雇主、学校管理。
- **特定工具**：是否安装了某些工具，例如用于伪装设备的工具。

同一篇文章写明了没有收集的内容：聊天记录、文档，以及用户输入的任何内容。官方也承认，这段代码的作用范围超出了测试本身所需，可能导致访问到他们并未收集的数据，并表示后续会在透明度上改进。

## 如何确认版本并升级

<p><img src="/images/claude-desktop-umber-finch-check/versions.webp" alt="移除测试代码的版本与升级方式信息图：stable 通道 20.3155.2，latest 通道 20.9373.0 及以上，staggered 通道 19.39161.8 及以上；桌面端默认自动更新，Linux 用 sudo apt update && sudo apt upgrade，组织管理找 IT，或到 claude.ai/download 下载；更新后会移除设备上的停用代码" width="1280" height="720" style="height:auto" decoding="async"></p>

| 通道 | 已移除测试代码的版本 |
| --- | --- |
| stable | 20.3155.2 |
| latest | 20.9373.0 及以上 |
| staggered | 19.39161.8 及以上 |

Claude Desktop 默认自动更新，所以多数人不需要手动做什么。两种例外：

1. **Linux 用 apt 安装的**：官方给出的命令是 `sudo apt update && sudo apt upgrade`。
2. **由组织统一管理更新**：联系公司的 IT 管理员，由他们推送新版本。

其余情况可以从 `claude.ai/download` 重新下载安装。更新完成后，设备上不活跃的测试代码会被移除。

## 关于 `umber-finch.bin` 文件

官方 FAQ 专门回应了这个问题：本地看到名叫 Umber Finch 的文件，并不表示设备检查运行过，也不代表数据被采集。Claude Desktop 会先向服务器请求运行检查的权限，这个文件在请求权限时创建，早于任何数据收集动作；Team 和 Enterprise 账号的检查没有运行。

另外一个常见担忧是应用能否控制电脑。官方的回答是不能，只收集了上文列出的信息，没有控制设备的能力。

## 现在还需要做什么

按官方的说法，数据删除不需要用户操作，会按隐私政策处理，仅保留法律要求保留的有限情形。iOS 和 Android 端的相关代码已经关闭，不再收集数据，正在删除关联数据，后续的应用版本更新会移除这些代码，手机端目前无需处理。

如果你习惯用终端版 Claude Code，可以放心：它没有运行这次设备检测。想了解 Claude Code 的用量与订阅档位差异，可以看[Claude Code 限额与档位选择](/articles/claude-code-rate-limit-and-plan-choice/)；还没装终端工具的，从[Claude Code 安装](/articles/claude-code-install/)开始，遇到启动或登录报错则直接查[Claude Code 排错手册](/articles/claude-code-troubleshooting/)。

## 参考来源

- Anthropic 官方说明：<https://support.claude.com/en/articles/19289096-removing-a-fraud-prevention-test-from-claude>（2026-12-29 更新）
- Cybernews 2026-12-28 报道：<https://cybernews.com/security/anthropic-claude-desktop-umber-finch-tracking/>（研究者的反编译发现，属于媒体披露，非官方口径）
- Privacy Guides 2026-12-30 报道：<https://www.privacyguides.org/news/2026/12/30/anthropic-admits-it-collected-device-data-through-claude-desktop/>
