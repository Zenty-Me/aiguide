# AGENTS.md

> 把 `<>` 里的内容换成你仓库里的真实值，删掉用不到的节。控制在 60 行以内，模型每次会话都会读取它。

## 1. 项目一句话

<例如：Monorepo，pnpm workspaces；apps/web 是 Next.js 15，packages/ui 是共享组件库>

## 2. 包管理器与运行环境

- 包管理器：<pnpm 9 / npm 10 / bun 1.x>，不要混用
- Node 版本：<见 .nvmrc，当前 22.x>
- Python 版本：<见 .python-version，当前 3.12>

## 3. 常用命令

| 用途 | 命令 |
| --- | --- |
| 装依赖 | `<pnpm install>` |
| 本地开发 | `<pnpm dev>` |
| 类型检查 | `<pnpm typecheck>` |
| 单元测试（单个文件） | `<pnpm test src/foo.test.ts>` |
| 全量测试 | `<pnpm test>` |
| 构建 | `<pnpm build>` |

## 4. 代码风格

- 缩进与引号：<2 空格、单引号、无分号>
- 命名：<组件 PascalCase；hooks use 前缀；工具函数 camelCase>
- 注释：只在解释「为什么」时写；不要为显而易见的代码写注释

## 5. 目录边界

- 可以自由改：<src/、tests/>
- 改动前先问：<packages/ui/、数据库迁移>
- 禁止改：<dist/、generated/、.env*、lockfile（除非明确要求升级依赖）>

## 6. 测试与验收

- 改完代码必须跑：<`pnpm typecheck` 与相关的单个测试文件>
- 涉及公开行为变化时补测试，不删已有断言
- 不把 `any`、`@ts-ignore`、`skip` 当修复手段

## 7. 提交与分支

- 提交信息：<Conventional Commits，如 `fix(api): handle empty body`>
- 一个提交只做一件事；不要顺手格式化无关文件
- 不自动 push，不自动开 PR，除非用户明确要求

## 8. 安全与外部调用

- 不读取、不打印 `.env*` 与任何密钥文件
- 不执行用户未要求的外部网络请求与安装脚本
- 需要凭据时，给出需要哪些环境变量的名字，不要问用户要值

## 9. 协作方式

- 先给 1–3 行计划再动手；涉及 3 个以上文件或删除代码时先确认
- 遇到失败先读完整报错，同一错误修两次没解决就停下来重读上游代码
- 完成后用一句话说明改了什么、验证了什么、还有什么没验证

## 10. 已知坑

- <例如：`pnpm build` 需要先跑 `pnpm codegen`；Windows 上路径要加引号>
- <例如：测试环境时钟是 UTC，日期断言不要写本地时区>
