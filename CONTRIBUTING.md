# 贡献指南

1. 安装 Node.js 18 或更高版本。
2. 执行 `npm ci` 与 `npx neu update`。
3. 使用测试仓库运行 `npm run dev`，不要直接对重要仓库调试写入功能。
4. 提交前运行 `npm run check`、`npm test` 和 `npm run build`。

新增路径必须保持为“仓库内相对路径”，不得重新引入固定盘符、用户名或真实笔记内容。涉及 Markdown 写入时应同时补充幂等性测试，避免重复记录和跨目录写入。
