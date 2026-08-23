const assert = require("assert");
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const vm = require("vm");

const projectRoot = path.resolve(__dirname, "..");
const testVault = path.join(projectRoot, ".test-vault");
const dailyFolder = path.join(testVault, "日记&日程安排");
const templateFolder = path.join(testVault, "Templates");
const summaryFolder = path.join(testVault, "汇总");
const inboxFolder = path.join(testVault, "Inbox");
const contactFolder = path.join(testVault, "关系", "通讯录");
const assetFolder = path.join(testVault, "TO DO LIST", "TO DO LIST", "TO GET", "物序", "记录");
const mealFolder = path.join(testVault, "TO DO LIST", "TO DO LIST", "TO GET", "席间", "记录");

function occurrences(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

async function main() {
  await fsp.rm(testVault, { recursive: true, force: true });
  await fsp.mkdir(dailyFolder, { recursive: true });
  await fsp.mkdir(templateFolder, { recursive: true });
  await fsp.mkdir(contactFolder, { recursive: true });
  await fsp.writeFile(path.join(templateFolder, "Diary Template.md"), "# Tasks Today\n\n# Clock in Plan\n\n# Feelings & Summary\n\n# 物序 · 席间\n", "utf8");
  await fsp.writeFile(
    path.join(templateFolder, "Contact.md"),
    [
      "---",
      "type: contact",
      'contact_id: ""',
      'name: ""',
      'birthday: ""',
      "remind_days: [7, 1, 0]",
      'created: "{{date:YYYY-MM-DD}}"',
      'updated: "{{date:YYYY-MM-DD}}"',
      "---",
      "",
      "# {{title}}",
      "",
      "## Contact",
      "",
      "## Notes",
      "",
      "## Commitments",
      "",
    ].join("\n"),
    "utf8",
  );

  const listeners = new Map();
  const storage = new Map();
  let watcherId = 0;
  let minimized = false;
  let visible = true;
  let showCount = 0;
  let unminimizeCount = 0;
  let vaultChangedCount = 0;
  let exitCount = 0;
  const removedWatcherIds = [];
  const openedUris = [];
  const fakeWindow = {
    __WIDGET_TEST_VAULT__: testVault,
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent(event) {
      if (event?.type === "vault-changed") vaultChangedCount += 1;
    },
  };
  const Neutralino = {
    init() {},
    events: {
      async on(name, callback) {
        listeners.set(name, callback);
        if (name === "ready") setTimeout(callback, 0);
      },
    },
    filesystem: {
      async readFile(filePath) { return fsp.readFile(filePath, "utf8"); },
      async writeFile(filePath, data) { return fsp.writeFile(filePath, data, "utf8"); },
      async getStats(filePath) { return fsp.stat(filePath); },
      async createDirectory(dirPath) { return fsp.mkdir(dirPath, { recursive: true }); },
      async readDirectory(dirPath) {
        const entries = await fsp.readdir(dirPath, { withFileTypes: true });
        return entries.map((entry) => ({ entry: entry.name, type: entry.isDirectory() ? "DIRECTORY" : "FILE" }));
      },
      async createWatcher() { watcherId += 1; return watcherId; },
      async removeWatcher(id) { removedWatcherIds.push(id); },
    },
    storage: {
      async getData(key) {
        if (!storage.has(key)) throw new Error("missing");
        return storage.get(key);
      },
      async setData(key, value) { storage.set(key, value); },
    },
    window: {
      async setAlwaysOnTop() {},
      async setDraggableRegion() {},
      async unsetDraggableRegion() {},
      async getPosition() { return { x: 120, y: 80 }; },
      async move() {},
      async hide() { visible = false; },
      async show() { visible = true; showCount += 1; },
      async minimize() { minimized = true; },
      async unminimize() { minimized = false; unminimizeCount += 1; },
      async isMinimized() { return minimized; },
      async isVisible() { return visible; },
    },
    os: {
      async setTray() {},
      async open(uri) { openedUris.push(uri); },
    },
    app: { async exit() { exitCount += 1; } },
  };

  const context = vm.createContext({
    window: fakeWindow,
    Neutralino,
    document: { querySelector: () => ({}) },
    Event: class Event { constructor(type) { this.type = type; } },
    console,
    setTimeout,
    clearTimeout,
    Date,
    Promise,
  });
  const source = await fsp.readFile(path.join(projectRoot, "src", "neutralino-bridge.js"), "utf8");
  vm.runInContext(source, context, { filename: "neutralino-bridge.js" });
  const api = fakeWindow.obsidianWidget;

  const setup = await api.getSetupStatus();
  assert.strictEqual(setup.valid, true);
  assert.strictEqual(setup.settings.vaultPath, testVault);
  await assert.rejects(api.updateSettings({ dailyFolder: "../escape" }), /仓库内路径无效/u);

  const initialWatcherIds = Array.from({ length: watcherId }, (_, index) => index + 1);
  const watchFile = listeners.get("watchFile");
  await watchFile({ detail: { id: watcherId } });
  await watchFile({ detail: { id: watcherId } });
  await watchFile({ detail: { id: watcherId } });
  await new Promise((resolve) => setTimeout(resolve, 475));
  assert.strictEqual(vaultChangedCount, 1, "同一批文件事件应只触发一次界面刷新");
  await api.updateSettings({ noteSection: setup.settings.noteSection });
  assert.deepStrictEqual(removedWatcherIds.sort((a, b) => a - b), initialWatcherIds, "重新配置前应移除旧监听器");

  const inboxEntry = {
    text: "梳理长期旅行计划",
    type: "trip",
    source: "desktop",
    captured: "2098-12-20 09:08",
    recordId: "inbox-format-test",
  };
  const firstCapture = await api.captureInbox(inboxEntry);
  const duplicateCapture = await api.captureInbox(inboxEntry);
  assert.strictEqual(firstCapture.duplicate, false);
  assert.strictEqual(duplicateCapture.duplicate, true);
  const inboxContent = await fsp.readFile(path.join(inboxFolder, "Inbox.md"), "utf8");
  assert.strictEqual(occurrences(inboxContent, /\^inbox-format-test$/gmu), 1);
  assert.match(
    inboxContent,
    /- \[ \] 梳理长期旅行计划 \[type:: trip\] \[captured:: 2098-12-20 09:08\] \[source:: desktop\].*\^inbox-format-test$/mu,
  );

  const homeHub = await api.openHub("home", "2098-12-29");
  const weeklyHub = await api.openHub("weeklyReview", "2098-12-29");
  const monthlyHub = await api.openHub("monthlyReview", "2098-12-29");
  const relationshipHub = await api.openHub("relationships", "2098-12-29");
  const travelHub = await api.openHub("travel", "2098-12-29");
  assert.strictEqual(homeHub.path, "汇总/Home.md");
  assert.match(weeklyHub.path, /^复盘\/周复盘\/2099-W01\.md$/u);
  assert.strictEqual(monthlyHub.path, "复盘/月复盘/2098-12.md");
  assert.strictEqual(relationshipHub.path, "汇总/关系与承诺.md");
  assert.strictEqual(travelHub.path, "汇总/旅行中枢.md");
  assert.strictEqual(openedUris.length, 5);

  const newContact = await api.createContact({
    name: "模板联系人",
    birthday: "08-17",
    birthYear: "2001",
    relation: "同学",
    remindDays: "7, 1, 0",
  });
  assert.match(newContact.path, /^关系\/通讯录\/模板联系人\.md$/u);
  const newContactContent = await fsp.readFile(path.join(contactFolder, "模板联系人.md"), "utf8");
  assert.match(newContactContent, /^type: "contact"$/mu);
  assert.match(newContactContent, /^contact_id: "contact-[A-Za-z0-9-]+"$/mu);
  assert.match(newContactContent, /^record_id: "contact-[A-Za-z0-9-]+"$/mu);
  assert.match(newContactContent, /^birthday: "08-17"$/mu);
  assert.match(newContactContent, /^birth_year: 2001$/mu);
  assert.match(newContactContent, /^remind_days: \[7,1,0\]$/mu);
  assert.match(newContactContent, /^# 模板联系人$/mu);
  assert.match(newContactContent, /^## Commitments$/mu);
  await assert.rejects(api.createContact({ name: "无效生日", birthday: "02-30" }), /生日日期无效/u);

  await fsp.writeFile(
    path.join(contactFolder, "跨年联系人.md"),
    [
      "---",
      "type: contact",
      "contact_id: contact-new-year",
      'name: "跨年联系人"',
      'birthday: "01-05"',
      "remind_days: [7,0]",
      "---",
      "",
      "## Commitments",
      "",
    ].join("\n"),
    "utf8",
  );
  await fsp.writeFile(
    path.join(contactFolder, "闰日联系人.md"),
    [
      "---",
      "type: contact",
      "contact_id: contact-leap-day",
      'name: "闰日联系人"',
      'birthday: "02-29"',
      "birth_year: 2000",
      "remind_days: [1,0]",
      "---",
      "",
      "## Commitments",
      "",
    ].join("\n"),
    "utf8",
  );

  const newYearReminder = await api.syncBirthdayReminders("2098-12-29");
  const duplicateNewYearReminder = await api.syncBirthdayReminders("2098-12-29");
  assert.strictEqual(newYearReminder.inserted, 1);
  assert.strictEqual(duplicateNewYearReminder.inserted, 0);
  const newYearNote = await fsp.readFile(path.join(dailyFolder, "2098-12-29-Mon.md"), "utf8");
  assert.strictEqual(occurrences(newYearNote, /zrq-birthday:contact-new-year:2099-01-05:7/gu), 1);
  assert.match(newYearNote, /7 天后是 跨年联系人 的生日 \[\[关系\/通讯录\/跨年联系人\|跨年联系人\]\]/u);
  assert.doesNotMatch(newYearNote, /\d+ 岁/u, "缺失 birth_year 时不应显示年龄");
  const birthdayToday = await api.syncBirthdayReminders("2099-01-05");
  assert.strictEqual(birthdayToday.inserted, 1);
  const birthdayTodayNote = await fsp.readFile(path.join(dailyFolder, "2099-01-05-Mon.md"), "utf8");
  assert.match(birthdayTodayNote, /今天是 跨年联系人 的生日/u);
  assert.match(birthdayTodayNote, /zrq-birthday:contact-new-year:2099-01-05:0/u);

  const nonLeapReminder = await api.syncBirthdayReminders("2103-02-28");
  assert.strictEqual(nonLeapReminder.due, 0, "2 月 29 日生日不应被改写为非闰年的 2 月 28 日");
  const leapReminder = await api.syncBirthdayReminders("2104-02-28");
  const duplicateLeapReminder = await api.syncBirthdayReminders("2104-02-28");
  assert.strictEqual(leapReminder.inserted, 1);
  assert.strictEqual(duplicateLeapReminder.inserted, 0);
  const leapNote = await fsp.readFile(path.join(dailyFolder, "2104-02-28-Thu.md"), "utf8");
  assert.strictEqual(occurrences(leapNote, /zrq-birthday:contact-leap-day:2104-02-29:1/gu), 1);
  assert.match(leapNote, /1 天后是 闰日联系人 的生日（104 岁）/u);

  const locked = await api.windowAction("toggle-lock");
  assert.strictEqual(locked.positionLocked, true);
  assert.deepStrictEqual({ ...locked.lockedPosition }, { x: 120, y: 80 });
  const unlocked = await api.windowAction("toggle-lock");
  assert.strictEqual(unlocked.positionLocked, false);

  minimized = true;
  visible = true;
  const restored = await api.recoverFromShowDesktop();
  assert.strictEqual(restored.recovered, true);
  assert.strictEqual(restored.reason, "minimized");
  assert.strictEqual(minimized, false);
  assert.strictEqual(unminimizeCount, 1);
  assert.strictEqual(showCount, 0);

  await api.windowAction("minimize");
  const manualMinimize = await api.recoverFromShowDesktop();
  assert.strictEqual(manualMinimize.recovered, false);
  assert.strictEqual(manualMinimize.reason, "minimized");
  assert.strictEqual(unminimizeCount, 1);

  minimized = false;
  const resumedManualWindow = await api.recoverFromShowDesktop();
  assert.strictEqual(resumedManualWindow.recovered, false);
  assert.strictEqual(resumedManualWindow.reason, "visible");
  assert.strictEqual(showCount, 0);
  assert.strictEqual(unminimizeCount, 1);

  visible = false;
  const restoredHiddenWindow = await api.recoverFromShowDesktop();
  assert.strictEqual(restoredHiddenWindow.recovered, true);
  assert.strictEqual(restoredHiddenWindow.reason, "hidden");
  assert.strictEqual(showCount, 1);

  await api.windowAction("hide");
  const manualHide = await api.recoverFromShowDesktop();
  assert.strictEqual(manualHide.recovered, false);
  assert.strictEqual(manualHide.reason, "hidden");
  visible = true;

  await api.windowAction("exit");
  assert.strictEqual(exitCount, 1);

  await api.addTask({ date: "2099-01-01", startTime: "08:30", endTime: "09:20", text: "桌面部件写入测试" });
  await api.addNote({ date: "2099-01-01", text: "桌面部件记录测试" });
  let dashboard = await api.getDashboard("2099-01");
  assert.strictEqual(dashboard.calendar["2099-01-01"].tasks.length, 1);
  assert.strictEqual(dashboard.calendar["2099-01-01"].tasks[0].text, "桌面部件写入测试");
  await api.toggleTask(dashboard.calendar["2099-01-01"].tasks[0]);
  dashboard = await api.getDashboard("2099-01");
  assert.strictEqual(dashboard.calendar["2099-01-01"].tasks[0].completed, true);

  const planResult = await api.saveClockInPlan({
    name: "每日复盘",
    startDate: "2099-01-01",
    duration: 3,
  });
  assert.strictEqual(planResult.plan.end, "2099-01-03");
  assert.strictEqual(planResult.syncedNotes, 1);
  const duplicatePlan = await api.saveClockInPlan({
    name: "每日复盘",
    startDate: "2099-01-01",
    endDate: "2099-01-03",
  });
  assert.strictEqual(duplicatePlan.duplicate, true);
  dashboard = await api.getDashboard("2099-01");
  assert.strictEqual(dashboard.calendar["2099-01-01"].clockIns.length, 1);
  assert.strictEqual(dashboard.calendar["2099-01-01"].clockIns[0].text, "每日复盘");
  assert.strictEqual(dashboard.clockInPlans.length, 1);
  await api.toggleTask(dashboard.calendar["2099-01-01"].clockIns[0]);
  dashboard = await api.getDashboard("2099-01");
  assert.strictEqual(dashboard.calendar["2099-01-01"].clockIns[0].completed, true);

  const notePath = path.join(dailyFolder, "2099-01-01-Thu.md");
  const noteContent = await fsp.readFile(notePath, "utf8");
  assert.match(noteContent, /# Tasks Today[\s\S]*- \[x\] 08:30 - 09:20 桌面部件写入测试 ✅/u);
  assert.match(noteContent, /# Clock in Plan[\s\S]*- \[x\] 每日复盘 <!-- zrq-clock-in:clock-[^>]+ --> ✅/u);
  assert.match(noteContent, /# Feelings & Summary[\s\S]*桌面部件记录测试/u);
  const planFile = await fsp.readFile(path.join(summaryFolder, "Clock in Plans.md"), "utf8");
  assert.strictEqual(occurrences(planFile, /zrq-clock-in-plan:/gu), 1);

  const bought = await api.saveLedgerEntry({
    action: "asset-buy",
    name: "测试相机",
    date: "2099-01-02",
    price: 1200,
    category: "摄影",
    purpose: "自用",
  });
  assert.match(bought.path, /物序\/记录\/测试相机\.md$/u);
  let life = await api.getLifeDashboard();
  const camera = life.assets.records.find((item) => item.name === "测试相机");
  assert(camera);
  assert.match(camera.id, /^asset-/u);
  assert.strictEqual(camera.price, 1200);
  assert.strictEqual(camera.category, "摄影");

  const buyDiary = await fsp.readFile(path.join(dailyFolder, "2099-01-02-Fri.md"), "utf8");
  assert.match(buyDiary, /^## 物序 · 席间$/mu);
  assert.match(buyDiary, /买入 \[\[TO DO LIST\/TO DO LIST\/TO GET\/物序\/记录\/测试相机\|测试相机\]\]/u);
  assert.match(buyDiary, /# Clock in Plan[\s\S]*- \[ \] 每日复盘 <!-- zrq-clock-in:clock-[^>]+ -->/u);
  assert.match(buyDiary, /<!-- zrq-ledger:asset-[^>]+:asset-buy:2099-01-02 -->/u);
  const cameraFile = await fsp.readFile(path.join(assetFolder, "测试相机.md"), "utf8");
  assert.match(cameraFile, /record_id: "asset-/u);
  assert.match(cameraFile, /diary: "\[\[日记&日程安排\/2099-01-02-Fri\]\]"/u);
  await fsp.writeFile(
    path.join(assetFolder, "测试相机.md"),
    cameraFile.replace('tags: ["ledger/asset","物序/active"]', "tags:\n  - ledger/asset\n  - 物序/active"),
    "utf8",
  );

  const sale = {
    action: "asset-sell",
    recordPath: bought.path,
    name: "测试相机",
    date: "2099-01-03",
    price: 900,
  };
  await api.saveLedgerEntry(sale);
  await api.saveLedgerEntry(sale);
  const saleDiary = await fsp.readFile(path.join(dailyFolder, "2099-01-03-Sat.md"), "utf8");
  assert.strictEqual(occurrences(saleDiary, /zrq-ledger:asset-[^:]+:sell:2099-01-03/gu), 1);
  assert.match(saleDiary, /^## 物序 · 席间$/mu);
  assert.match(saleDiary, /卖出并退役 \[\[TO DO LIST\/TO DO LIST\/TO GET\/物序\/记录\/测试相机\|测试相机\]\] · 回收 ¥900\.00/u);
  const soldCameraFile = await fsp.readFile(path.join(assetFolder, "测试相机.md"), "utf8");
  assert.match(soldCameraFile, /diary: \["\[\[日记&日程安排\/2099-01-02-Fri\]\]","\[\[日记&日程安排\/2099-01-03-Sat\]\]"\]/u);
  assert.match(soldCameraFile, /tags: \["ledger\/asset","物序\/retired"\]/u);
  life = await api.getLifeDashboard();
  assert.strictEqual(life.assets.summary.active, 0);
  assert.strictEqual(life.assets.summary.retired, 1);
  assert.strictEqual(life.assets.summary.recovered, 900);

  const gifted = await api.saveLedgerEntry({
    action: "asset-buy",
    name: "测试赠品",
    date: "2099-01-02",
    price: 500,
    category: "数码",
    purpose: "自用",
  });
  await api.saveLedgerEntry({
    action: "asset-gift",
    recordPath: gifted.path,
    name: "测试赠品",
    date: "2099-01-03",
    price: 500,
  });
  const giftedFile = await fsp.readFile(path.join(assetFolder, "测试赠品.md"), "utf8");
  assert.match(giftedFile, /status: "retired"/u);
  assert.match(giftedFile, /retired_reason: "gifted"/u);
  assert.match(giftedFile, /sold_price: 0/u);
  assert.match(giftedFile, /sold_date: ""/u);
  life = await api.getLifeDashboard();
  assert.strictEqual(life.assets.summary.retired, 2);
  assert.strictEqual(life.assets.summary.recovered, 900, "赠送退役不得计入回收金额");

  for (const [action, name, reason] of [
    ["asset-discard", "测试报废品", "discarded"],
    ["asset-lost", "测试遗失品", "lost"],
  ]) {
    const item = await api.saveLedgerEntry({
      action: "asset-buy",
      name,
      date: "2099-01-02",
      price: 300,
      category: "测试",
      purpose: "自用",
    });
    await api.saveLedgerEntry({
      action,
      recordPath: item.path,
      name,
      date: "2099-01-03",
      price: 300,
    });
    const retiredFile = await fsp.readFile(path.join(assetFolder, `${name}.md`), "utf8");
    assert.match(retiredFile, new RegExp(`retired_reason: "${reason}"`, "u"));
    assert.match(retiredFile, /sold_price: 0/u);
  }
  life = await api.getLifeDashboard();
  assert.strictEqual(life.assets.summary.retired, 4);
  assert.strictEqual(life.assets.summary.recovered, 900, "报废与丢失退役不得计入回收金额");

  const meal = await api.saveLedgerEntry({
    action: "meal-visited",
    name: "四人晚餐",
    date: "2099-01-04",
    price: 400,
    people: 4,
    category: "中餐",
    occasion: "家庭聚餐",
    placeId: "restaurant-family-001",
    rating: 4,
    wouldReturn: true,
    location: "上海",
  });
  assert.match(meal.path, /席间\/记录\/四人晚餐\.md$/u);
  life = await api.getLifeDashboard();
  const dinner = life.meals.records.find((item) => item.name === "四人晚餐");
  assert(dinner);
  assert.strictEqual(dinner.people, 4);
  assert.strictEqual(dinner.totalPrice, 400);
  assert.strictEqual(dinner.perCapita, 100);
  assert.strictEqual(dinner.placeId, "restaurant-family-001");
  assert.strictEqual(dinner.rating, 4);
  assert.strictEqual(dinner.wouldReturn, true);
  const mealDiary = await fsp.readFile(path.join(dailyFolder, "2099-01-04-Sun.md"), "utf8");
  assert.match(mealDiary, /就餐 \[\[TO DO LIST\/TO DO LIST\/TO GET\/席间\/记录\/四人晚餐\|四人晚餐\]\] · 4 人 · 总价 ¥400\.00 · 人均 ¥100\.00/u);
  const mealFile = await fsp.readFile(path.join(mealFolder, "四人晚餐.md"), "utf8");
  assert.match(mealFile, /per_capita: 100/u);
  assert.match(mealFile, /place_id: "restaurant-family-001"/u);
  assert.match(mealFile, /rating: 4/u);
  assert.match(mealFile, /would_return: true/u);
  assert.match(mealFile, /diary: "\[\[日记&日程安排\/2099-01-04-Sun\]\]"/u);
  await api.saveLedgerEntry({
    action: "meal-visited",
    name: "金额待补餐厅",
    date: "2099-01-05",
    price: 0,
    people: 2,
    category: "中餐",
    occasion: "同学聚餐",
  });
  life = await api.getLifeDashboard();
  assert.strictEqual(life.meals.summary.average, 100, "未填写金额的到访不应拉低平均人均");

  await api.saveLedgerEntry({
    action: "meal-wishlist",
    name: "以后想吃",
    date: "",
    category: "甜点",
    occasion: "约会",
  });
  life = await api.getLifeDashboard();
  assert.strictEqual(life.meals.summary.wishlist, 1);
  assert.strictEqual(life.meals.records.find((item) => item.name === "以后想吃").visitDate, "");
  assert(watcherId >= 4, "日记、物序、席间和打卡计划目录都应建立监听");

  const portableSetup = await api.updateSettings({
    dailyFolder: "Custom/Daily",
    diaryTemplate: "Custom/Templates/Diary.md",
    taskSection: "Tasks",
    noteSection: "Notes",
    clockInSection: "Habits",
    ledgerSection: "Ledger",
  });
  assert.strictEqual(portableSetup.valid, true);
  await api.addTask({ date: "2099-02-01", text: "可迁移路径测试" });
  await api.addNote({ date: "2099-02-01", text: "自定义标题测试" });
  const portableNote = await fsp.readFile(path.join(testVault, "Custom", "Daily", "2099-02-01-Sun.md"), "utf8");
  assert.match(portableNote, /^# Tasks[\s\S]*- \[ \] 可迁移路径测试/mu);
  assert.match(portableNote, /^# Notes[\s\S]*自定义标题测试/mu);

  await fsp.rm(testVault, { recursive: true, force: true });
  console.log("bridge integration test passed");
}

main().catch(async (error) => {
  await fsp.rm(testVault, { recursive: true, force: true });
  console.error(error);
  process.exitCode = 1;
});
