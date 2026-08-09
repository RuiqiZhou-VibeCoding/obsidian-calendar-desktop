# Obsidian 兼容性说明

## 为什么不是社区插件包

Obsidian 官方社区插件的入口是 `main.js`，元数据位于 `manifest.json`；安装时 Obsidian 从 GitHub Release 获取 `manifest.json`、`main.js` 和可选 `styles.css`。官方说明可见 [obsidian-sample-plugin](https://github.com/obsidianmd/obsidian-sample-plugin) 与 [obsidian-releases](https://github.com/obsidianmd/obsidian-releases)。

日历桌面现有能力包括独立系统窗口、托盘菜单、位置锁定、置顶、最小化和 Windows“显示桌面”恢复。这些属于桌面进程能力，不能由标准社区插件安装产物可靠提供。因此本项目采用 Neutralino 便携应用分发，而没有放置一个会误导用户的 Obsidian `manifest.json`。

## 与 Obsidian 的集成方式

- 直接读取和写入用户明确选择的仓库内 Markdown。
- 使用 `obsidian://open` 打开笔记。
- 监听相关目录，在 Obsidian 或同步工具修改文件后刷新。
- 不需要关闭 Obsidian，也不需要开启 Obsidian 社区插件权限。

## 未来可选方向

如果需要进入 Obsidian 社区插件商店，应另建一个真正的插件前端，使用 Obsidian Plugin API 在应用内部提供视图，并把桌面托盘等能力视为另一个伴侣程序。该方案会成为“两件式安装”，不能与当前便携应用的下载方式混为一谈。
