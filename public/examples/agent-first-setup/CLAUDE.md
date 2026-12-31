# CLAUDE.md

项目通用规则都在 `AGENTS.md` 里，这里只放 Claude Code 特有的补充，避免两份文件各写一遍：

@AGENTS.md

## Claude Code 补充

- 计划模式：涉及 3 个以上文件、依赖升级或删除代码时，先用 plan 模式给出方案再动手
- 权限：`rm -rf`、`git push`、修改 CI 配置需要逐条确认
- 记忆：只把长期有效、每次都要遵守的约定写进本文件；临时任务说明放会话里
- 检查加载：新会话里用 `/context all` 确认 `AGENTS.md` 与 `CLAUDE.md` 都已读入
- 上下文：规则总量控制在 200 行以内，超出时把细节挪进 `.claude/rules/` 按路径加载
