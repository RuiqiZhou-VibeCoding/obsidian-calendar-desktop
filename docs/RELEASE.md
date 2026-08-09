# 发布指南

## 版本规则

项目使用语义化版本。每次发布同时更新：

- `package.json` 的 `version`；
- `neutralino.config.json` 的 `version`；
- `app-versions.json`。

## 本地预检

```powershell
npm ci
npm run check
npm test
npx neu update
npm run release
```

在 `dist` 中解压 `CalendarDesktop-windows-x64-v版本号.zip`，至少验证：首次选仓、刷新、新增任务、勾选任务、托盘隐藏/恢复和退出。

## GitHub 自动发布

1. 将仓库推送到 GitHub，默认分支命名为 `main`。
2. 确认 CI 通过。
3. 创建与应用版本一致的标签，例如 `v1.0.0`。
4. 推送标签：`git push origin v1.0.0`。
5. `Release` 工作流会验证标签、测试、构建并创建 GitHub Release。

本项目是桌面伴侣，因此标签使用常见的 `v1.0.0` 格式。Obsidian 社区插件要求 Release 标签与插件清单版本完全一致且通常不带 `v`；该规则不适用于本项目，但不要把当前 ZIP 提交到社区插件列表。

## 发布检查表

- Release 来自干净提交，未包含真实仓库、日志、本机路径或 `.storage`。
- ZIP 内只包含 Windows x64 可执行文件、`resources.neu`、许可和使用文档，不混入其他平台二进制。
- README 的下载名与实际产物一致。
- 从一个未配置环境完成首次选仓。
- 写入测试使用临时仓库。
- Release notes 说明数据格式、设置和兼容性变化。
