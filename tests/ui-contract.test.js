const assert = require("assert");
const fs = require("fs");
const path = require("path");

const projectRoot = path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(projectRoot, "src", "index.html"), "utf8");
const renderer = fs.readFileSync(path.join(projectRoot, "src", "renderer.js"), "utf8");
const config = JSON.parse(fs.readFileSync(path.join(projectRoot, "neutralino.config.json"), "utf8"));

const htmlIds = [...html.matchAll(/\sid="([^"]+)"/gu)].map((match) => match[1]);
assert.strictEqual(new Set(htmlIds).size, htmlIds.length, "HTML id 必须唯一");

const elementBlock = renderer.match(/const elements = Object\.fromEntries\(\[([\s\S]*?)\]\.map/um)?.[1] || "";
const referencedIds = [...elementBlock.matchAll(/"([A-Za-z][A-Za-z0-9]+)"/gu)].map((match) => match[1]);
for (const id of referencedIds) assert(htmlIds.includes(id), `renderer 引用了不存在的元素 #${id}`);

for (const requiredId of [
  "settingsModalBackdrop", "settingsForm", "settingsVaultPath", "chooseVaultButton",
  "settingsDailyFolder", "settingsTaskSection", "settingsSubmitButton",
]) {
  assert(referencedIds.includes(requiredId), `首次设置缺少绑定元素 #${requiredId}`);
}

assert(
  html.indexOf('<script src="neutralino-bridge.js"></script>') < html.indexOf('<script src="renderer.js"></script>'),
  "bridge 必须在 renderer 之前加载",
);
assert.strictEqual(config.tokenSecurity, "one-time");
assert(config.nativeAllowList.includes("window.beginDrag"), "拖动窗口需要 window.beginDrag 权限");
assert(config.nativeAllowList.includes("filesystem.removeWatcher"), "重新配置时需要释放旧文件监听器");
assert(!config.nativeAllowList.includes("filesystem.remove"), "发布版本不应申请删除文件权限");
assert.strictEqual(config.modes.window.exitProcessOnClose, true, "系统关闭窗口必须能够彻底退出进程");
assert(htmlIds.includes("exitButton"), "标题栏必须提供明确的退出按钮");
assert(htmlIds.includes("hideToTrayButton"), "隐藏到托盘必须保留独立入口");
assert.match(renderer, /setTimeout\(\(\) => window\.close\(\), 300\)/u, "退出按钮必须提供 WebView 级兜底");
assert.match(renderer, /REFRESH_TIMEOUT_MS\s*=\s*20_000/u, "仓库读取必须有超时恢复");
assert.match(renderer, /WRITE_TIMEOUT_MS\s*=\s*20_000/u, "日程写入必须有超时恢复");
assert.match(renderer, /writeWithTimeout\(api\.addTask/u, "新增日程不能永久锁住表单");
assert.match(renderer, /refreshQueued/u, "刷新期间的新事件必须合并而不是丢失");

console.log("UI contract test passed");
