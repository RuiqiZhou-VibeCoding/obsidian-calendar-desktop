# 日历桌面

日历桌面是一个面向 Windows 的 Obsidian 桌面伴侣：它直接连接本地仓库，在透明桌面窗口中集中展示日历、今日日程、长期项目、打卡计划，以及可选的物序、席间、联系人和 Inbox 工作流。

> 重要：它不是 Obsidian 社区插件商店中的 `main.js + manifest.json` 插件，而是独立运行的桌面应用。这样才能保留托盘、置顶、位置锁定和 Windows“显示桌面”恢复等能力。两种分发模型的区别见 [Obsidian 兼容性说明](docs/OBSIDIAN-COMPATIBILITY.md)。

## 主要特点

- 首次启动选择仓库，不含固定盘符或用户名。
- 日记目录、模板路径、四个 Markdown 标题和所有扩展模块路径均可配置。
- 只依赖本地 Markdown；换电脑时迁移仓库和应用设置即可。
- 日历读取、任务勾选、快速随笔、Inbox 捕获和打卡计划均使用稳定标记避免重复写入。
- 物序支持买入、想买、卖出、赠送、报废和丢失；席间支持到访、想吃、人数、总价、人均、评分和再访意愿。
- 仓库外部编辑后自动刷新；所有核心信息仍可直接在 Obsidian 中编辑。
- 合并密集文件事件并回收旧监听器；读取超时后可直接重试，避免长期停在“同步中”。
- 无账号、无遥测、无云端数据库。

完整能力与缺失目录时的行为见 [功能说明](docs/FUNCTIONS.md)。

## 下载与首次使用

1. 在 GitHub 仓库右侧打开 **Releases**，下载 `CalendarDesktop-windows-x64-v版本号.zip`。
2. 解压到一个长期保留的文件夹。不要直接在压缩包内运行。
3. 双击 `CalendarDesktop-win_x64.exe`。
4. 首次启动选择含 `.obsidian` 文件夹的仓库根目录。
5. 核对日记目录、模板和标题；路径均相对于仓库根目录。
6. 保存后，先新增一条测试任务并在 Obsidian 中确认写入位置。

Windows 需要 WebView2 Runtime。较新的 Windows 通常已经包含；若应用提示 WebView 初始化失败，请安装 Microsoft Edge WebView2 Runtime。

详细操作、字段解释和故障排查见 [使用手册](docs/USER-GUIDE.md)。

## 最小可用结构

日历桌面只要求所选文件夹是一个 Obsidian 仓库。日记目录不存在时会在首次写入时创建，日记模板不存在时使用内置模板。

推荐结构：

```text
你的仓库/
├─ .obsidian/
├─ 日记&日程安排/
├─ Templates/
│  ├─ Diary Template.md
│  └─ Contact.md
├─ Inbox/
└─ 汇总/
```

示例模板位于 [`examples/Templates`](examples/Templates)。物序、席间、联系人和中枢页面是可选模块，不存在时核心日历仍然可用。

## 数据安全

- 首次试用前先备份仓库，或使用测试仓库。
- 应用只允许配置仓库内相对路径，拒绝绝对路径与 `..` 路径穿越。
- Native API 使用显式白名单，详见 [SECURITY.md](SECURITY.md)。
- 文件写入按队列串行执行；生日、打卡和流水使用隐藏 marker 保持幂等。
- 标题栏 `×` 会彻底退出应用；需要后台驻留时，可从主页菜单选择“隐藏到托盘”。
- 桌面应用不会替代 Obsidian Sync、Git 或其他备份方案。

## 从源码运行

要求 Node.js 18+；推荐 Node.js 20。

```powershell
npm ci
npx neu update
npm run dev
```

验证与构建：

```powershell
npm run check
npm test
npm run build
npm run release
```

`npm run release` 会按照 Neutralino 的便携式分发方式在 `dist` 中生成 ZIP。发布流程见 [发布指南](docs/RELEASE.md)。

## 文档

- [功能说明](docs/FUNCTIONS.md)
- [使用手册](docs/USER-GUIDE.md)
- [迁移指南](docs/MIGRATION.md)
- [Obsidian 兼容性说明](docs/OBSIDIAN-COMPATIBILITY.md)
- [发布指南](docs/RELEASE.md)
- [更新日志](CHANGELOG.md)
- [上传到 GitHub](docs/PUBLISH-TO-GITHUB.md)
- [安全说明](SECURITY.md)

## 技术与许可

界面使用原生 HTML、CSS 和 JavaScript，桌面外壳使用 Neutralinojs 6.8.0。项目采用 [MIT License](LICENSE)，第三方说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。Obsidian 是 Dynalist Inc. 的商标，本项目不是 Obsidian 官方产品。

参考资料：[Obsidian 官方示例插件](https://github.com/obsidianmd/obsidian-sample-plugin)、[Obsidian 社区插件分发规则](https://github.com/obsidianmd/obsidian-releases)、[Neutralino 便携式分发](https://neutralino.js.org/docs/distribution/overview/)。
