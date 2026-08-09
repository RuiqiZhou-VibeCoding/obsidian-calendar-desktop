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
assert(!config.nativeAllowList.includes("filesystem.remove"), "发布版本不应申请删除文件权限");

console.log("UI contract test passed");
