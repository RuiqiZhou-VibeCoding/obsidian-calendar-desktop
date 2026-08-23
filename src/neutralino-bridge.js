(() => {
const TEST_VAULT_PATH = window.__WIDGET_TEST_VAULT__ || "";
const DEFAULT_SETTINGS = {
  schemaVersion: 1,
  vaultPath: TEST_VAULT_PATH,
  dailyFolder: "日记&日程安排",
  diaryTemplate: "Templates/Diary Template.md",
  taskSection: "Tasks Today",
  noteSection: "Feelings & Summary",
  clockInSection: "Clock in Plan",
  ledgerSection: "物序 · 席间",
  clockInPlanFile: "汇总/Clock in Plans.md",
  inboxFile: "Inbox/Inbox.md",
  contactFolder: "关系/通讯录",
  contactTemplate: "Templates/Contact.md",
  assetModuleFolder: "TO DO LIST/TO DO LIST/TO GET/物序",
  mealModuleFolder: "TO DO LIST/TO DO LIST/TO GET/席间",
  homeHub: "汇总/Home.md",
  relationshipsHub: "汇总/关系与承诺.md",
  travelHub: "汇总/旅行中枢.md",
  weeklyReviewFolder: "复盘/周复盘",
  monthlyReviewFolder: "复盘/月复盘",
  startAtLogin: false,
  alwaysOnTop: false,
  positionLocked: false,
  lockedPosition: null,
  opacity: 0.98,
};
const INBOX_TYPES = new Set(["task", "note", "idea", "link", "purchase", "meal", "trip", "contact"]);
const LEDGER_MODULES = {
  asset: { settingsKey: "assetModuleFolder", dashboard: "物序.md" },
  meal: { settingsKey: "mealModuleFolder", dashboard: "席间.md" },
};
const DATE_FILE_RE = /^(\d{4})-(\d{2})-(\d{2})(?:-[A-Za-z]{3})?\.md$/u;
const TASK_RE = /^(\s*[-*+]\s+\[)([^\]])(\]\s+)(.*)$/u;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SETTINGS_KEY = "calendar-desktop-settings";
const LEGACY_SETTINGS_KEY = "zrq-widget-settings";
const VAULT_REFRESH_DEBOUNCE_MS = 400;
const DESKTOP_GUARD_INTERVAL_MS = 5_000;

let writeQueue = Promise.resolve();
let watcherIds = new Set();
let watchedPaths = new Set();
let vaultRefreshTimer = null;
let dragRegionActive = false;
let manualWindowState = "";
let desktopGuardTimer = null;
let desktopGuardBusy = false;
let settings = { ...DEFAULT_SETTINGS };

function normalizeRelativePath(value, fallback = "") {
  const normalized = String(value ?? fallback).trim().replace(/\\/gu, "/").replace(/^\.\//u, "").replace(/\/{2,}/gu, "/");
  if (!normalized || normalized.startsWith("/") || normalized.includes(":") || normalized.split("/").includes("..")) {
    throw new Error(`仓库内路径无效：${value}`);
  }
  return normalized;
}

function nativePath(value) {
  return normalizeRelativePath(value).replace(/\//gu, "\\");
}

function vaultPath(value) {
  return `${settings.vaultPath}\\${nativePath(value)}`;
}

function sectionName(value, fallback) {
  const name = String(value ?? fallback).replace(/[\r\n#]/gu, "").trim();
  if (!name) throw new Error("Markdown 标题不能为空");
  return name;
}

function hubPaths() {
  return {
    home: normalizeRelativePath(settings.homeHub),
    relationships: normalizeRelativePath(settings.relationshipsHub),
    travel: normalizeRelativePath(settings.travelHub),
  };
}

function requireVault() {
  if (!settings.vaultPath) throw new Error("请先在设置中选择 Obsidian 仓库");
}

function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseDateKey(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/u);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) || localDateKey(date) !== value ? null : date;
}

function dailyFileName(dateKey) {
  const date = parseDateKey(dateKey);
  if (!date) throw new Error("日期格式无效");
  return `${dateKey}-${WEEKDAYS[date.getDay()]}.md`;
}

function dailyFolderPath() {
  return vaultPath(settings.dailyFolder);
}

function dailyPath(dateKey) {
  return `${dailyFolderPath()}\\${dailyFileName(dateKey)}`;
}

function relativeDailyPath(dateKey) {
  return `${normalizeRelativePath(settings.dailyFolder)}/${dailyFileName(dateKey)}`;
}

function templatePath() {
  return vaultPath(settings.diaryTemplate);
}

function clockInPlanPath() {
  return vaultPath(settings.clockInPlanFile);
}

function summaryFolderPath() {
  const parent = normalizeRelativePath(settings.clockInPlanFile).split("/").slice(0, -1).join("/");
  return vaultPath(parent || "汇总");
}

function inboxPath() {
  return vaultPath(settings.inboxFile);
}

function contactFolderPath() {
  return vaultPath(settings.contactFolder);
}

function contactTemplatePath() {
  return vaultPath(settings.contactTemplate);
}

function moduleFolderPath(kind) {
  const module = LEDGER_MODULES[kind];
  if (!module) throw new Error("记录类型无效");
  return vaultPath(settings[module.settingsKey]);
}

function recordFolderPath(kind) {
  return `${moduleFolderPath(kind)}\\记录`;
}

function relativeModulePath(kind, fileName = "") {
  const module = LEDGER_MODULES[kind];
  const base = normalizeRelativePath(settings[module.settingsKey]);
  return fileName ? `${base}/${fileName}` : base;
}

function relativeRecordPath(kind, fileName) {
  return `${relativeModulePath(kind)}/记录/${fileName}`;
}

function normalizeNewlines(text) {
  return String(text || "").replace(/\r\n/g, "\n");
}

function localDateTime(date = new Date()) {
  return `${localDateKey(date)} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function sectionRange(lines, headingName) {
  const escaped = headingName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingRe = new RegExp(`^(#{1,6})\\s+${escaped}\\s*$`, "iu");
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(headingRe);
    if (!match) continue;
    const level = match[1].length;
    let end = lines.length;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const next = lines[cursor].match(/^(#{1,6})\s+/u);
      if (next && next[1].length <= level) {
        end = cursor;
        break;
      }
    }
    return { heading: index, start: index + 1, end };
  }
  return null;
}

function insertIntoSection(content, headingName, newLines, headingLevel = null) {
  const lines = normalizeNewlines(content).split("\n");
  let range = sectionRange(lines, headingName);
  const desiredLevel = headingLevel == null
    ? null
    : Math.min(6, Math.max(1, Math.round(Number(headingLevel) || 1)));
  if (!range) {
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    if (lines.length) lines.push("");
    const level = desiredLevel || 1;
    lines.push(`${"#".repeat(level)} ${headingName}`, "");
    range = { heading: lines.length - 2, start: lines.length - 1, end: lines.length };
  } else if (desiredLevel) {
    lines[range.heading] = `${"#".repeat(desiredLevel)} ${headingName}`;
  }
  let insertAt = range.end;
  while (insertAt > range.start && !lines[insertAt - 1].trim()) insertAt -= 1;
  const before = insertAt > range.start && lines[insertAt - 1].trim() ? [""] : [];
  lines.splice(insertAt, 0, ...before, ...newLines);
  return lines.join("\n").replace(/\n*$/u, "\n");
}

function inclusiveDays(start, end) {
  const startDate = parseDateKey(start);
  const endDate = parseDateKey(end);
  if (!startDate || !endDate) return 0;
  return Math.floor((endDate - startDate) / 86400000) + 1;
}

function dateFromDuration(start, duration) {
  const date = parseDateKey(start);
  const days = Math.max(1, Math.floor(Number(duration) || 0));
  if (!date || !days) return "";
  date.setDate(date.getDate() + days - 1);
  return localDateKey(date);
}

function clockInPlanMarker(plan) {
  return `<!-- zrq-clock-in-plan:${encodeURIComponent(JSON.stringify(plan))} -->`;
}

function parseClockInPlans(content) {
  const plans = [];
  const markerRe = /<!--\s*zrq-clock-in-plan:([^>]+?)\s*-->/gu;
  for (const match of String(content || "").matchAll(markerRe)) {
    try {
      const plan = JSON.parse(decodeURIComponent(match[1].trim()));
      if (!plan?.id || !plan?.name || !parseDateKey(plan.start) || !parseDateKey(plan.end)) continue;
      plans.push({
        id: String(plan.id),
        name: String(plan.name),
        start: String(plan.start),
        end: String(plan.end),
        created: String(plan.created || ""),
      });
    } catch {
      // Ignore hand-edited or incomplete marker lines without hiding other plans.
    }
  }
  return plans.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name, "zh-CN"));
}

async function readClockInPlans() {
  try {
    return parseClockInPlans(await readText(clockInPlanPath()));
  } catch {
    return [];
  }
}

function activeClockInPlans(plans, date) {
  return plans.filter((plan) => plan.start <= date && date <= plan.end);
}

function injectClockInPlans(content, date, plans) {
  let next = normalizeNewlines(content);
  const activePlans = activeClockInPlans(plans, date);
  const clockInSection = sectionName(settings.clockInSection, DEFAULT_SETTINGS.clockInSection);
  if (!sectionRange(next.split("\n"), clockInSection)) {
    next = insertIntoSection(next, clockInSection, []);
  }
  const missing = activePlans
    .filter((plan) => !next.includes(`zrq-clock-in:${plan.id}`))
    .map((plan) => `- [ ] ${plan.name} <!-- zrq-clock-in:${plan.id} -->`);
  return missing.length ? insertIntoSection(next, clockInSection, missing) : next;
}

function simpleHash(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function addDays(dateKey, amount) {
  const date = parseDateKey(dateKey);
  if (!date) return "";
  date.setDate(date.getDate() + Number(amount || 0));
  return localDateKey(date);
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function birthdayOccurrence(monthDay, year) {
  const match = String(monthDay || "").match(/^(\d{2})-(\d{2})$/u);
  if (!match) return "";
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month === 2 && day === 29 && !isLeapYear(year)) return "";
  const key = `${year}-${match[1]}-${match[2]}`;
  return parseDateKey(key) ? key : "";
}

function nextBirthdayOccurrence(monthDay, fromDate) {
  const base = parseDateKey(fromDate);
  if (!base) return "";
  for (let year = base.getFullYear(); year <= base.getFullYear() + 8; year += 1) {
    const occurrence = birthdayOccurrence(monthDay, year);
    if (occurrence && occurrence >= fromDate) return occurrence;
  }
  return "";
}

function isoWeekKey(value = localDateKey()) {
  const local = parseDateKey(value) || new Date();
  const date = new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function parseTaskLine(line, context) {
  const match = line.match(TASK_RE);
  if (!match) return null;
  const rawText = match[4].trim();
  const range = rawText.match(/^(\d{1,2})[:：.](\d{2})\s*[-–—~～至到]\s*(\d{1,2})[:：.](\d{2})\s+(.*)$/u);
  const single = !range && rawText.match(/^(\d{1,2})[:：.](\d{2})\s+(.*)$/u);
  let startTime = "";
  let endTime = "";
  let displayText = rawText;
  if (range) {
    startTime = `${String(Number(range[1])).padStart(2, "0")}:${range[2]}`;
    endTime = `${String(Number(range[3])).padStart(2, "0")}:${range[4]}`;
    displayText = range[5];
  } else if (single) {
    startTime = `${String(Number(single[1])).padStart(2, "0")}:${single[2]}`;
    displayText = single[3];
  }
  displayText = displayText.replace(/\s*✅\s*\d{4}-\d{2}-\d{2}\s*$/u, "").trim();
  const clockInMarker = displayText.match(/<!--\s*zrq-clock-in:([^>\s]+)\s*-->/u);
  displayText = displayText.replace(/\s*<!--\s*zrq-clock-in:[^>]+-->\s*/u, "").trim();
  return {
    id: `${context.date}|${context.lineIndex}|${simpleHash(line)}`,
    date: context.date,
    lineIndex: context.lineIndex,
    path: context.relativePath,
    completed: match[2].toLowerCase() === "x",
    text: displayText,
    rawText,
    startTime,
    endTime,
    project: context.project || "",
    clockInPlanId: clockInMarker?.[1] || "",
  };
}

function tasksInSection(content, headingName, context) {
  const lines = normalizeNewlines(content).split("\n");
  const range = sectionRange(lines, headingName);
  if (!range) return [];
  const tasks = [];
  for (let index = range.start; index < range.end; index += 1) {
    const task = parseTaskLine(lines[index], { ...context, lineIndex: index });
    if (task) tasks.push(task);
  }
  return tasks;
}

function projectSections(content, context) {
  const lines = normalizeNewlines(content).split("\n");
  const projects = [];
  for (let index = 0; index < lines.length; index += 1) {
    const heading = lines[index].match(/^(#{1,6})\s+Project(?::|\s|$)\s*(.*)$/iu);
    if (!heading) continue;
    const level = heading[1].length;
    const project = heading[2].trim() || "Project";
    let end = lines.length;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const next = lines[cursor].match(/^(#{1,6})\s+/u);
      if (next && next[1].length <= level) {
        end = cursor;
        break;
      }
    }
    for (let cursor = index + 1; cursor < end; cursor += 1) {
      const task = parseTaskLine(lines[cursor], { ...context, lineIndex: cursor, project });
      if (task) projects.push(task);
    }
    index = end - 1;
  }
  return projects;
}

async function readText(path) {
  return Neutralino.filesystem.readFile(path);
}

async function fileExists(path) {
  try {
    await Neutralino.filesystem.getStats(path);
    return true;
  } catch {
    return false;
  }
}

async function ensureDailyNote(dateKey) {
  const filePath = dailyPath(dateKey);
  const exists = await fileExists(filePath);
  await ensureVaultDirectory(settings.dailyFolder);
  let content = "";
  if (exists) {
    content = await readText(filePath);
  } else {
    content = [
      `# ${sectionName(settings.taskSection, DEFAULT_SETTINGS.taskSection)}`,
      "",
      `# ${sectionName(settings.clockInSection, DEFAULT_SETTINGS.clockInSection)}`,
      "",
      `# ${sectionName(settings.noteSection, DEFAULT_SETTINGS.noteSection)}`,
      "",
      `# ${sectionName(settings.ledgerSection, DEFAULT_SETTINGS.ledgerSection)}`,
      "",
    ].join("\n");
    try {
      content = await readText(templatePath());
    } catch {
      // Built-in fallback keeps first launch independent from the template file.
    }
  }
  const next = injectClockInPlans(content, dateKey, await readClockInPlans()).trimEnd() + "\n";
  if (!exists || normalizeNewlines(content) !== next) {
    await Neutralino.filesystem.writeFile(filePath, next);
  }
  return filePath;
}

function queueWrite(operation) {
  const next = writeQueue.then(operation, operation);
  writeQueue = next.catch(() => {});
  return next;
}

function parseFrontmatterDocument(content) {
  const normalized = normalizeNewlines(content);
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/u);
  if (!match) return { data: {}, body: normalized };
  const data = {};
  const parseScalar = (raw) => {
    let value = String(raw || "").trim();
    if (/^\[.*\]$/u.test(value)) {
      try { return JSON.parse(value); } catch { return value.slice(1, -1).split(",").map((item) => item.trim()); }
    }
    if (/^".*"$/u.test(value)) {
      try { return JSON.parse(value); } catch { return value.slice(1, -1); }
    }
    if (/^(true|false)$/iu.test(value)) return value.toLowerCase() === "true";
    if (/^-?\d+(?:\.\d+)?$/u.test(value)) return Number(value);
    return value;
  };
  const lines = match[1].split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const field = line.match(/^([A-Za-z0-9_\u4e00-\u9fff-]+):\s*(.*)$/u);
    if (!field) continue;
    let value = parseScalar(field[2]);
    if (value === "") {
      const values = [];
      let cursor = index + 1;
      while (cursor < lines.length) {
        const item = lines[cursor].match(/^\s+-\s+(.*)$/u);
        if (!item) break;
        values.push(parseScalar(item[1]));
        cursor += 1;
      }
      if (values.length) {
        value = values;
        index = cursor - 1;
      }
    }
    data[field[1]] = value;
  }
  return { data, body: normalized.slice(match[0].length) };
}

function yamlValue(value) {
  if (Array.isArray(value)) return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value == null ? "" : String(value));
}

function serializeRecord(data, body = "") {
  const yaml = Object.entries(data).map(([key, value]) => `${key}: ${yamlValue(value)}`).join("\n");
  return `---\n${yaml}\n---\n${normalizeNewlines(body).replace(/^\n*/u, "")}`.replace(/\n*$/u, "\n");
}

function fieldValue(data, names, fallback = "") {
  for (const name of names) {
    if (data[name] !== undefined && data[name] !== null && data[name] !== "") return data[name];
  }
  return fallback;
}

function numericValue(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const parsed = Number(String(value || "").replace(/[,，￥¥\s]/gu, ""));
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanDate(value) {
  const source = Array.isArray(value) ? value.find((item) => /\d{4}-\d{2}-\d{2}/u.test(String(item))) : value;
  const match = String(source || "").match(/\d{4}-\d{2}-\d{2}/u);
  return match?.[0] || "";
}

function safeFileName(value) {
  const cleaned = String(value || "记录")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, "-")
    .replace(/[. ]+$/gu, "")
    .trim();
  return (cleaned || "记录").slice(0, 72);
}

async function ensureDirectory(path) {
  try { await Neutralino.filesystem.createDirectory(path); } catch { /* Existing folder. */ }
}

async function ensureVaultDirectory(path) {
  let cursor = settings.vaultPath;
  for (const part of normalizeRelativePath(path).split("/")) {
    cursor += `\\${part}`;
    await ensureDirectory(cursor);
  }
  return cursor;
}

async function ensureInboxFile() {
  const parent = normalizeRelativePath(settings.inboxFile).split("/").slice(0, -1).join("/");
  if (parent) await ensureVaultDirectory(parent);
  if (await fileExists(inboxPath())) return;
  await Neutralino.filesystem.writeFile(
    inboxPath(),
    "# Inbox\n\n> 由日历桌面捕获。处理后可按月归档，稳定 block ID 用于防止重复。\n",
  );
}

function cleanInlineValue(value) {
  return String(value || "")
    .replace(/[\r\n]+/gu, " ")
    .replace(/\[[^\]\n]*::/gu, "")
    .replace(/\s*\^[A-Za-z0-9-]+\s*$/u, "")
    .trim();
}

function normalizeReminderDays(value) {
  const values = Array.isArray(value) ? value : String(value ?? "").split(/[,，、;；\s]+/u);
  const normalized = values
    .map((item) => Number(item))
    .filter((item) => Number.isInteger(item) && item >= 0 && item <= 365);
  return [...new Set(normalized)].sort((left, right) => right - left).slice(0, 12);
}

function normalizeBirthday(value) {
  const birthday = String(value || "").trim();
  if (!birthday) return "";
  const match = birthday.match(/^(\d{2})-(\d{2})$/u);
  if (!match) throw new Error("生日请使用 MM-DD 格式");
  const month = Number(match[1]);
  const day = Number(match[2]);
  const date = new Date(2000, month - 1, day);
  if (month < 1 || month > 12 || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new Error("生日日期无效");
  }
  return birthday;
}

async function uniqueContactFile(name) {
  const base = safeFileName(name);
  let fileName = `${base}.md`;
  if (!(await fileExists(`${contactFolderPath()}\\${fileName}`))) return fileName;
  const suffix = simpleHash(`${name}|${Date.now()}`).slice(0, 6);
  fileName = `${base}-${suffix}.md`;
  return fileName;
}

async function createContact(payload) {
  const name = String(payload?.name || "").replace(/[\r\n]+/gu, " ").trim();
  if (!name) throw new Error("请填写联系人姓名");
  const birthday = normalizeBirthday(payload?.birthday);
  const rawBirthYear = String(payload?.birthYear ?? "").trim();
  const birthYear = rawBirthYear ? Number(rawBirthYear) : "";
  if (rawBirthYear && (!Number.isInteger(birthYear) || birthYear < 1900 || birthYear > new Date().getFullYear())) {
    throw new Error("出生年份无效");
  }
  const remindDays = normalizeReminderDays(payload?.remindDays);
  if (!remindDays.length) throw new Error("请填写至少一个生日提醒天数");
  const relation = String(payload?.relation || "").replace(/[\r\n]+/gu, " ").trim();

  return queueWrite(async () => {
    await ensureVaultDirectory(settings.contactFolder);
    const fileName = await uniqueContactFile(name);
    const path = `${normalizeRelativePath(settings.contactFolder)}/${fileName}`;
    const recordId = `contact-${simpleHash(`${path}|${Date.now()}`)}`;
    const today = localDateKey();
    let template = [
      "---",
      "type: contact",
      'contact_id: ""',
      "schema_version: 3",
      'name: ""',
      "aliases: []",
      'birthday: ""',
      "birth_year:",
      'relation: ""',
      "last_contact:",
      "next_contact:",
      "remind_days: [7, 1, 0]",
      'created: ""',
      'updated: ""',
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
    ].join("\n");
    try {
      template = await readText(contactTemplatePath());
    } catch {
      // The fallback keeps contact capture usable if the template was moved.
    }
    const document = parseFrontmatterDocument(template);
    document.data = {
      ...document.data,
      type: "contact",
      contact_id: recordId,
      record_id: recordId,
      schema_version: 3,
      name,
      birthday,
      birth_year: birthYear,
      relation,
      remind_days: remindDays,
      created: today,
      updated: today,
    };
    const body = document.body
      .replace(/\{\{title\}\}/gu, name)
      .replace(/\{\{date:YYYY-MM-DD\}\}/gu, today);
    await Neutralino.filesystem.writeFile(`${contactFolderPath()}\\${fileName}`, serializeRecord(document.data, body));
    return { ok: true, path, recordId };
  });
}

async function captureInbox(payload) {
  const type = String(payload.type || "note").toLowerCase();
  const text = cleanInlineValue(payload.text);
  const source = cleanInlineValue(payload.source || "desktop") || "desktop";
  const captured = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u.test(String(payload.captured || ""))
    ? String(payload.captured)
    : localDateTime();
  if (!INBOX_TYPES.has(type)) throw new Error("Inbox 类型无效");
  if (!text) throw new Error("Inbox 内容不能为空");
  const requestedId = String(payload.recordId || payload.id || "").replace(/[^A-Za-z0-9-]/gu, "");
  const id = requestedId || `inbox-${simpleHash(`${type}|${captured}|${source}|${text}`)}`;
  return queueWrite(async () => {
    await ensureInboxFile();
    const content = normalizeNewlines(await readText(inboxPath()));
    if (new RegExp(`\\^${id}(?:\\s|$)`, "mu").test(content)) {
      return { ok: true, duplicate: true, recordId: id, path: normalizeRelativePath(settings.inboxFile) };
    }
    const line = [
      `- [ ] ${text}`,
      `[type:: ${type}]`,
      `[captured:: ${captured}]`,
      `[source:: ${source}]`,
      `[record_id:: ${id}]`,
      "[schema_version:: 3]",
      `[created:: ${captured}]`,
      `[updated:: ${captured}]`,
      `^${id}`,
    ].join(" ");
    await Neutralino.filesystem.writeFile(inboxPath(), `${content.trimEnd()}\n\n${line}\n`);
    return { ok: true, duplicate: false, recordId: id, path: normalizeRelativePath(settings.inboxFile) };
  });
}

async function markdownFilesUnder(absoluteFolder, relativeFolder) {
  let entries = [];
  try { entries = await Neutralino.filesystem.readDirectory(absoluteFolder); } catch { return []; }
  const files = [];
  for (const entry of entries) {
    const name = entry.entry || entry.name;
    if (!name) continue;
    const absolutePath = `${absoluteFolder}\\${name}`;
    const relativePath = `${relativeFolder}/${name}`;
    if (entry.type === "DIRECTORY") {
      files.push(...await markdownFilesUnder(absolutePath, relativePath));
    } else if (name.toLowerCase().endsWith(".md")) {
      files.push({ absolutePath, relativePath });
    }
  }
  return files;
}

function reminderDays(value) {
  const values = Array.isArray(value)
    ? value
    : String(value ?? "0").replace(/[\[\]]/gu, "").split(",");
  return [...new Set(values
    .map((item) => Math.max(0, Math.floor(Number(item))))
    .filter(Number.isFinite))]
    .sort((a, b) => b - a);
}

async function readContacts() {
  const files = await markdownFilesUnder(contactFolderPath(), normalizeRelativePath(settings.contactFolder));
  const contacts = [];
  for (const file of files) {
    try {
      const content = await readText(file.absolutePath);
      const document = parseFrontmatterDocument(content);
      const name = String(fieldValue(document.data, ["name"], file.relativePath.split("/").at(-1).replace(/\.md$/iu, "")));
      const contactId = String(fieldValue(document.data, ["contact_id", "record_id"], `contact-${simpleHash(file.relativePath)}`));
      const birthday = String(fieldValue(document.data, ["birthday"], "")).replace(/^["']|["']$/gu, "");
      const commitments = [];
      const lines = normalizeNewlines(content).split("\n");
      const range = sectionRange(lines, "Commitments");
      if (range) {
        for (let index = range.start; index < range.end; index += 1) {
          const due = lines[index].match(/📅\s*(\d{4}-\d{2}-\d{2})/u)?.[1] || "";
          const task = parseTaskLine(lines[index], {
            date: due,
            lineIndex: index,
            relativePath: file.relativePath,
          });
          if (task) commitments.push({ ...task, kind: "commitment", contactId, contactName: name, dueDate: due });
        }
      }
      contacts.push({
        contactId,
        name,
        birthday: /^\d{2}-\d{2}$/u.test(birthday) ? birthday : "",
        birthYear: numericValue(fieldValue(document.data, ["birth_year"], 0)) || null,
        relation: String(fieldValue(document.data, ["relation"], "")),
        remindDays: reminderDays(fieldValue(document.data, ["remind_days"], [0])),
        path: file.relativePath,
        commitments,
      });
    } catch {
      // An incomplete contact remains editable without breaking the dashboard.
    }
  }
  return contacts;
}

function birthdayLabel(contact, occurrence, offset) {
  const age = contact.birthYear ? Number(occurrence.slice(0, 4)) - contact.birthYear : 0;
  const timing = offset === 0 ? "今天" : `${offset} 天后`;
  return `${timing}是 ${contact.name} 的生日${age > 0 ? `（${age} 岁）` : ""}`;
}

async function syncBirthdayReminders(reminderDate = localDateKey()) {
  if (!parseDateKey(reminderDate)) throw new Error("生日提醒日期无效");
  const contacts = await readContacts();
  const reminderYear = Number(reminderDate.slice(0, 4));
  const due = [];
  for (const contact of contacts) {
    if (!contact.birthday) continue;
    for (let year = reminderYear; year <= reminderYear + 8; year += 1) {
      const occurrence = birthdayOccurrence(contact.birthday, year);
      if (!occurrence) continue;
      for (const offset of contact.remindDays) {
        if (addDays(occurrence, -offset) !== reminderDate) continue;
        const marker = `zrq-birthday:${contact.contactId}:${occurrence}:${offset}`;
        due.push({
          marker,
          line: `- [ ] ${birthdayLabel(contact, occurrence, offset)} [[${contact.path.replace(/\.md$/iu, "")}|${contact.name}]] <!-- ${marker} -->`,
        });
      }
    }
  }
  if (!due.length) return { ok: true, inserted: 0, due: 0 };
  return queueWrite(async () => {
    const filePath = await ensureDailyNote(reminderDate);
    let content = await readText(filePath);
    let inserted = 0;
    for (const item of due) {
      if (content.includes(item.marker)) continue;
      content = insertIntoSection(content, sectionName(settings.taskSection, DEFAULT_SETTINGS.taskSection), [item.line]);
      inserted += 1;
    }
    if (inserted) await Neutralino.filesystem.writeFile(filePath, content);
    return { ok: true, inserted, due: due.length, path: relativeDailyPath(reminderDate) };
  });
}

function relationshipDashboard(contacts, fromDate = localDateKey(), days = 14) {
  const until = addDays(fromDate, days);
  const birthdays = contacts
    .filter((contact) => contact.birthday)
    .map((contact) => ({ ...contact, occurrence: nextBirthdayOccurrence(contact.birthday, fromDate) }))
    .filter((contact) => contact.occurrence && contact.occurrence <= until)
    .sort((a, b) => a.occurrence.localeCompare(b.occurrence));
  const commitments = contacts
    .flatMap((contact) => contact.commitments)
    .sort((a, b) => Number(a.completed) - Number(b.completed)
      || (a.dueDate || "9999-12-31").localeCompare(b.dueDate || "9999-12-31"));
  return { birthdays, commitments, dashboardPath: hubPaths().relationships };
}

async function ensureRecordDirectory(kind) {
  const module = LEDGER_MODULES[kind];
  if (!module) throw new Error("记录类型无效");
  await ensureVaultDirectory(settings[module.settingsKey]);
  await ensureDirectory(recordFolderPath(kind));
  await watchPath(recordFolderPath(kind));
}

async function watchPath(path) {
  if (watchedPaths.has(path)) return;
  try {
    watcherIds.add(await Neutralino.filesystem.createWatcher(path));
    watchedPaths.add(path);
  } catch {
    // The caller may retry after a sync client releases or creates the folder.
  }
}

function recordBody(kind, name) {
  const title = kind === "asset" ? "物品记录" : "餐饮记录";
  return `# ${name}\n\n> ${title}由日历桌面维护，可继续在这里补充照片、票据和感想。\n`;
}

function daysBetween(start, end = localDateKey()) {
  const a = cleanDate(start);
  const b = cleanDate(end);
  if (!a || !b) return 0;
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return Math.max(1, Math.floor((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000));
}

function normalizeRecord(kind, data, fileName) {
  const name = String(fieldValue(data, ["name", "名称", "title"], fileName.replace(/\.md$/iu, "")));
  const status = String(fieldValue(data, ["status", "状态"], kind === "asset" ? "active" : "visited"));
  const relativePath = relativeRecordPath(kind, fileName);
  if (kind === "asset") {
    const price = numericValue(fieldValue(data, ["price", "价格", "purchase_price"]));
    const purchaseDate = cleanDate(fieldValue(data, ["purchase_date", "购买日期", "date"]));
    const soldDate = cleanDate(fieldValue(data, ["sold_date", "售出日期"]));
    const days = purchaseDate ? daysBetween(purchaseDate, soldDate || localDateKey()) : 0;
    return {
      id: String(fieldValue(data, ["id", "record_id"], simpleHash(relativePath))), kind, name, status,
      category: String(fieldValue(data, ["category", "分类"], "未分类")),
      purpose: String(fieldValue(data, ["purpose", "用途"], "自用")),
      price, purchaseDate, soldDate,
      soldPrice: numericValue(fieldValue(data, ["sold_price", "售价"])),
      retiredReason: String(fieldValue(data, ["retired_reason", "退役原因"], "")),
      condition: String(fieldValue(data, ["condition"], "")),
      vendor: String(fieldValue(data, ["vendor"], "")),
      warrantyEnd: cleanDate(fieldValue(data, ["warranty_end"], "")),
      nextMaintenance: cleanDate(fieldValue(data, ["next_maintenance"], "")),
      diary: fieldValue(data, ["diary", "日记"], ""),
      source: String(fieldValue(data, ["source", "来源"], "")),
      days, dailyCost: days && status !== "wishlist" ? price / days : 0,
      path: relativePath,
    };
  }
  const people = Math.max(0, numericValue(fieldValue(data, ["people", "人数"]))) || 0;
  const totalPrice = numericValue(fieldValue(data, ["total_price", "price", "总价"]));
  return {
    id: String(fieldValue(data, ["id", "record_id"], simpleHash(relativePath))), kind, name, status,
    cuisine: String(fieldValue(data, ["cuisine", "category", "品类"], "未分类")),
    occasion: String(fieldValue(data, ["occasion", "场景"], "其他")),
    placeId: String(fieldValue(data, ["place_id"], "")),
    rating: Math.min(5, Math.max(0, numericValue(fieldValue(data, ["rating"], 0)))),
    wouldReturn: fieldValue(data, ["would_return"], "") === true
      || String(fieldValue(data, ["would_return"], "")).toLowerCase() === "true",
    location: String(fieldValue(data, ["location"], "")),
    visitDate: cleanDate(fieldValue(data, ["visit_date", "就餐日期", "date"])),
    people, totalPrice,
    perCapita: numericValue(fieldValue(data, ["per_capita", "per_person", "人均"])) || (people ? totalPrice / people : 0),
    diary: fieldValue(data, ["diary", "日记"], ""),
    source: String(fieldValue(data, ["source", "来源"], "")),
    path: relativePath,
  };
}

async function readLedgerRecords(kind) {
  let entries = [];
  try { entries = await Neutralino.filesystem.readDirectory(recordFolderPath(kind)); } catch { return []; }
  const records = [];
  for (const entry of entries) {
    const fileName = entry.entry || entry.name;
    if (!fileName?.toLowerCase().endsWith(".md") || entry.type === "DIRECTORY") continue;
    try {
      const content = await readText(`${recordFolderPath(kind)}\\${fileName}`);
      records.push(normalizeRecord(kind, parseFrontmatterDocument(content).data, fileName));
    } catch { /* A sync client may briefly lock a record. */ }
  }
  return records;
}

function distribution(records, key, valueKey) {
  const totals = new Map();
  for (const record of records) {
    const label = record[key] || "未分类";
    totals.set(label, (totals.get(label) || 0) + (valueKey ? numericValue(record[valueKey]) : 1));
  }
  return [...totals.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

async function getLifeDashboard() {
  requireVault();
  const [assets, meals] = await Promise.all([readLedgerRecords("asset"), readLedgerRecords("meal")]);
  assets.sort((a, b) => (b.purchaseDate || "").localeCompare(a.purchaseDate || "") || a.name.localeCompare(b.name, "zh-CN"));
  meals.sort((a, b) => (b.visitDate || "").localeCompare(a.visitDate || "") || a.name.localeCompare(b.name, "zh-CN"));
  const activeAssets = assets.filter((item) => item.status === "active");
  const visitedMeals = meals.filter((item) => item.status === "visited");
  const pricedMeals = visitedMeals.filter((item) => item.perCapita > 0);
  return {
    assets: {
      records: assets,
      summary: {
        count: assets.length,
        active: activeAssets.length,
        retired: assets.filter((item) => item.status === "retired").length,
        wishlist: assets.filter((item) => item.status === "wishlist").length,
        value: activeAssets.reduce((sum, item) => sum + item.price, 0),
        recovered: assets
          .filter((item) => item.status === "retired" && item.retiredReason === "sold")
          .reduce((sum, item) => sum + item.soldPrice, 0),
        dailyCost: activeAssets.reduce((sum, item) => sum + item.dailyCost, 0),
      },
      categories: distribution(activeAssets, "category", "price"),
      dashboardPath: `${relativeModulePath("asset")}/${LEDGER_MODULES.asset.dashboard}`,
    },
    meals: {
      records: meals,
      summary: {
        count: meals.length,
        visited: visitedMeals.length,
        wishlist: meals.filter((item) => item.status === "wishlist").length,
        spend: visitedMeals.reduce((sum, item) => sum + item.totalPrice, 0),
        average: pricedMeals.length ? pricedMeals.reduce((sum, item) => sum + item.perCapita, 0) / pricedMeals.length : 0,
      },
      cuisines: distribution(visitedMeals, "cuisine"),
      occasions: distribution(visitedMeals, "occasion"),
      dashboardPath: `${relativeModulePath("meal")}/${LEDGER_MODULES.meal.dashboard}`,
    },
  };
}

function diaryLink(date) {
  return `[[${relativeDailyPath(date).replace(/\.md$/iu, "")}]]`;
}

function appendDiaryValue(current, link) {
  const values = Array.isArray(current) ? current : (current ? [current] : []);
  if (!values.includes(link)) values.push(link);
  return values.length === 1 ? values[0] : values;
}

function money(value) {
  return `¥${numericValue(value).toFixed(2)}`;
}

async function appendLedgerEvent(date, marker, line) {
  if (!cleanDate(date)) return;
  const filePath = await ensureDailyNote(date);
  const content = await readText(filePath);
  if (content.includes(marker)) return;
  const eventLine = `- ${line} <!-- ${marker} -->`;
  await Neutralino.filesystem.writeFile(
    filePath,
    insertIntoSection(content, sectionName(settings.ledgerSection, DEFAULT_SETTINGS.ledgerSection), [eventLine], 2),
  );
}

function recordAbsolutePath(relativePath, kind) {
  const expected = `${relativeModulePath(kind)}/记录/`;
  const normalized = String(relativePath || "").replace(/\\/gu, "/");
  if (!normalized.startsWith(expected) || normalized.includes("..")) throw new Error("记录路径无效");
  return `${settings.vaultPath}\\${normalized.replace(/\//gu, "\\")}`;
}

async function uniqueRecordFile(kind, name, date) {
  const base = safeFileName(name);
  let fileName = `${base}.md`;
  if (!(await fileExists(`${recordFolderPath(kind)}\\${fileName}`))) return fileName;
  const suffix = simpleHash(`${name}|${date}|${Date.now()}`).slice(0, 6);
  fileName = `${base}-${suffix}.md`;
  return fileName;
}

async function saveLedgerEntry(payload) {
  const action = String(payload.action || "");
  const kind = action.startsWith("asset-") ? "asset" : action.startsWith("meal-") ? "meal" : "";
  const retirementReasons = {
    "asset-sell": "sold",
    "asset-gift": "gifted",
    "asset-discard": "discarded",
    "asset-lost": "lost",
  };
  const retiredReason = retirementReasons[action] || "";
  const name = String(payload.name || "").replace(/[\r\n]+/gu, " ").trim();
  const date = cleanDate(payload.date);
  if (!kind || !name) throw new Error("请选择记录类型并填写名称");
  if (["asset-buy", "asset-sell", "asset-gift", "asset-discard", "asset-lost", "meal-visited"].includes(action) && !date) {
    throw new Error("请选择日期");
  }
  return queueWrite(async () => {
    await ensureRecordDirectory(kind);
    if (retiredReason) {
      let path = payload.recordPath;
      if (!path) {
        const match = (await readLedgerRecords("asset")).find((item) => item.status === "active" && item.name === name);
        path = match?.path;
      }
      if (!path) throw new Error("没有找到可退役的在役物品");
      const absolutePath = recordAbsolutePath(path, "asset");
      const document = parseFrontmatterDocument(await readText(absolutePath));
      const id = String(document.data.id || document.data.record_id || simpleHash(path));
      document.data.status = "retired";
      document.data.retired_reason = retiredReason;
      document.data.sold_price = retiredReason === "sold" ? numericValue(payload.price) : 0;
      document.data.sold_date = retiredReason === "sold" ? date : "";
      document.data.retired_date = date;
      document.data.diary = appendDiaryValue(document.data.diary, diaryLink(date));
      document.data.updated = localDateKey();
      document.data.schema_version = 3;
      const currentTags = Array.isArray(document.data.tags) ? document.data.tags : [];
      document.data.tags = [...new Set([
        ...currentTags.filter((tag) => tag !== "物序/active" && tag !== "物序/wishlist"),
        "ledger/asset",
        "物序/retired",
      ])];
      await Neutralino.filesystem.writeFile(absolutePath, serializeRecord(document.data, document.body));
      const labels = {
        sold: `卖出并退役 [[${path.replace(/\.md$/iu, "")}|${name}]] · 回收 ${money(payload.price)}`,
        gifted: `赠送并退役 [[${path.replace(/\.md$/iu, "")}|${name}]]`,
        discarded: `报废并退役 [[${path.replace(/\.md$/iu, "")}|${name}]]`,
        lost: `丢失并退役 [[${path.replace(/\.md$/iu, "")}|${name}]]`,
      };
      const marker = retiredReason === "sold"
        ? `zrq-ledger:${id}:sell:${date}`
        : `zrq-ledger:${id}:retire:${retiredReason}:${date}`;
      await appendLedgerEvent(date, marker, labels[retiredReason]);
      return { ok: true, path };
    }

    const fileName = await uniqueRecordFile(kind, name, date);
    const path = relativeRecordPath(kind, fileName);
    const id = `${kind}-${simpleHash(path)}`;
    const common = {
      type: kind,
      record_id: id,
      name,
      source: String(payload.source || "桌面录入"),
      created: localDateKey(),
      updated: localDateKey(),
      schema_version: 3,
      currency: "CNY",
    };
    let data;
    let event = "";
    let eventName = "";
    if (kind === "asset") {
      const wishlist = action === "asset-wishlist";
      data = {
        ...common,
        status: wishlist ? "wishlist" : "active",
        category: String(payload.category || "未分类"),
        purpose: String(payload.purpose || "自用"),
        price: numericValue(payload.price),
        purchase_date: wishlist ? "" : date,
        condition: String(payload.condition || "normal"),
        vendor: String(payload.vendor || ""),
        warranty_end: cleanDate(payload.warrantyEnd),
        last_maintenance: cleanDate(payload.lastMaintenance),
        next_maintenance: cleanDate(payload.nextMaintenance),
        retired_reason: "",
        sold_price: 0,
        sold_date: "",
        diary: date ? diaryLink(date) : "",
        tags: ["ledger/asset", `物序/${wishlist ? "wishlist" : "active"}`],
      };
      eventName = wishlist ? "想买" : "买入";
      event = `${eventName} [[${path.replace(/\.md$/iu, "")}|${name}]]${numericValue(payload.price) ? ` · ${money(payload.price)}` : ""} · ${data.category} / ${data.purpose}`;
    } else {
      const wishlist = action === "meal-wishlist";
      const people = wishlist ? 0 : Math.max(1, Math.round(numericValue(payload.people) || 1));
      const totalPrice = wishlist ? 0 : numericValue(payload.price);
      data = {
        ...common,
        status: wishlist ? "wishlist" : "visited",
        cuisine: String(payload.category || "未分类"),
        occasion: String(payload.occasion || "其他"),
        place_id: String(payload.placeId || ""),
        rating: Math.min(5, Math.max(0, numericValue(payload.rating))),
        would_return: payload.wouldReturn === true || String(payload.wouldReturn).toLowerCase() === "true",
        dishes: String(payload.dishes || ""),
        location: String(payload.location || ""),
        visit_note: String(payload.visitNote || ""),
        trip: String(payload.trip || ""),
        visit_date: wishlist ? "" : date,
        people,
        total_price: totalPrice,
        per_capita: people ? Number((totalPrice / people).toFixed(2)) : 0,
        diary: date ? diaryLink(date) : "",
        tags: ["ledger/meal", `席间/${wishlist ? "wishlist" : "visited"}`],
      };
      eventName = wishlist ? "想吃" : "就餐";
      event = `${eventName} [[${path.replace(/\.md$/iu, "")}|${name}]]${wishlist ? ` · ${data.cuisine}` : ` · ${people} 人 · 总价 ${money(totalPrice)} · 人均 ${money(data.per_capita)} · ${data.occasion}`}`;
    }
    await Neutralino.filesystem.writeFile(`${recordFolderPath(kind)}\\${fileName}`, serializeRecord(data, recordBody(kind, name)));
    if (date) await appendLedgerEvent(date, `zrq-ledger:${id}:${action}:${date}`, event);
    return { ok: true, path };
  });
}

function planDisplayName(value) {
  return String(value || "")
    .replace(/[\r\n]+/gu, " ")
    .replace(/<!--|-->/gu, "")
    .trim();
}

async function ensureClockInPlanFile() {
  const parent = normalizeRelativePath(settings.clockInPlanFile).split("/").slice(0, -1).join("/");
  if (parent) await ensureVaultDirectory(parent);
  await watchPath(summaryFolderPath());
  if (await fileExists(clockInPlanPath())) return;
  const starter = [
    "# Clock in Plans",
    "",
    "> 由日历桌面管理。每条计划会自动出现在有效日期内的日记打卡区块。",
    "",
  ].join("\n");
  await Neutralino.filesystem.writeFile(clockInPlanPath(), starter);
}

async function syncClockInPlanToExistingNotes(plan) {
  let entries = [];
  try {
    entries = await Neutralino.filesystem.readDirectory(dailyFolderPath());
  } catch {
    return 0;
  }
  let updated = 0;
  for (const entry of entries) {
    const name = entry.entry || entry.name;
    const match = name?.match(DATE_FILE_RE);
    if (!match || entry.type === "DIRECTORY") continue;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    if (date < plan.start || date > plan.end) continue;
    const filePath = `${dailyFolderPath()}\\${name}`;
    try {
      const content = await readText(filePath);
      const next = injectClockInPlans(content, date, [plan]).trimEnd() + "\n";
      if (normalizeNewlines(content) !== next) {
        await Neutralino.filesystem.writeFile(filePath, next);
        updated += 1;
      }
    } catch {
      // A sync client may briefly lock one note; ensureDailyNote retries on next access.
    }
  }
  return updated;
}

async function saveClockInPlan(payload) {
  const name = planDisplayName(payload.name);
  const start = String(payload.startDate || payload.date || "").trim();
  const end = String(payload.endDate || dateFromDuration(start, payload.duration)).trim();
  if (!name) throw new Error("打卡项目名称不能为空");
  if (!parseDateKey(start) || !parseDateKey(end)) throw new Error("请选择有效的开始和结束日期");
  const duration = inclusiveDays(start, end);
  if (duration < 1) throw new Error("结束日期不能早于开始日期");
  return queueWrite(async () => {
    await ensureClockInPlanFile();
    const content = await readText(clockInPlanPath());
    const plans = parseClockInPlans(content);
    const duplicate = plans.find((plan) => plan.name === name && plan.start === start && plan.end === end);
    if (duplicate) {
      const syncedNotes = await syncClockInPlanToExistingNotes(duplicate);
      return { ok: true, duplicate: true, plan: duplicate, syncedNotes };
    }
    const plan = {
      id: `clock-${simpleHash(`${name}|${start}|${end}|${Date.now()}`)}`,
      name,
      start,
      end,
      created: localDateKey(),
    };
    const line = `- **${name}** · ${start} → ${end} · ${duration} 天 ${clockInPlanMarker(plan)}`;
    const next = `${normalizeNewlines(content).trimEnd()}\n\n${line}\n`;
    await Neutralino.filesystem.writeFile(clockInPlanPath(), next);
    const syncedNotes = await syncClockInPlanToExistingNotes(plan);
    return { ok: true, duplicate: false, plan, syncedNotes };
  });
}

async function readDailyNotes() {
  let entries = [];
  try {
    entries = await Neutralino.filesystem.readDirectory(dailyFolderPath());
  } catch {
    return [];
  }
  const notes = [];
  for (const entry of entries) {
    const name = entry.entry || entry.name;
    const match = name?.match(DATE_FILE_RE);
    if (!match || entry.type === "DIRECTORY") continue;
    const date = `${match[1]}-${match[2]}-${match[3]}`;
    const relativePath = `${normalizeRelativePath(settings.dailyFolder)}/${name}`;
    try {
      const content = await readText(`${dailyFolderPath()}\\${name}`);
      notes.push({
        date,
        path: relativePath,
        tasks: tasksInSection(content, sectionName(settings.taskSection, DEFAULT_SETTINGS.taskSection), { date, relativePath }),
        clockIns: tasksInSection(content, sectionName(settings.clockInSection, DEFAULT_SETTINGS.clockInSection), { date, relativePath }),
        projects: projectSections(content, { date, relativePath }),
      });
    } catch {
      // Sync tools can briefly lock a note; the watcher refreshes it again.
    }
  }
  return notes.sort((a, b) => a.date.localeCompare(b.date));
}

async function getDashboard(month) {
  requireVault();
  const today = localDateKey();
  await syncBirthdayReminders(today);
  const [notes, clockInPlans, contacts] = await Promise.all([readDailyNotes(), readClockInPlans(), readContacts()]);
  const targetMonth = /^\d{4}-\d{2}$/u.test(String(month || "")) ? month : today.slice(0, 7);
  const todayNote = notes.find((note) => note.date === today);
  const monthNotes = notes.filter((note) => note.date.startsWith(targetMonth));
  const allProjects = notes.flatMap((note) => note.projects)
    .sort((a, b) => Number(a.completed) - Number(b.completed) || b.date.localeCompare(a.date));
  const groups = allProjects.reduce((result, task) => {
    (result[task.project || "Project"] ||= []).push(task);
    return result;
  }, {});
  return {
    today,
    month: targetMonth,
    todayPath: todayNote?.path || relativeDailyPath(today),
    todayTasks: todayNote?.tasks || [],
    todayClockIns: todayNote?.clockIns || [],
    calendar: Object.fromEntries(monthNotes.map((note) => [note.date, { path: note.path, tasks: note.tasks, clockIns: note.clockIns }])),
    projects: Object.entries(groups).map(([name, tasks]) => ({ name, tasks })),
    relationships: relationshipDashboard(contacts, today, 14),
    clockInPlans,
    hubs: {
      ...hubPaths(),
      weeklyReview: `${normalizeRelativePath(settings.weeklyReviewFolder)}/${isoWeekKey(today)}.md`,
      monthlyReview: `${normalizeRelativePath(settings.monthlyReviewFolder)}/${today.slice(0, 7)}.md`,
      inbox: normalizeRelativePath(settings.inboxFile),
    },
    vaultPath: settings.vaultPath,
  };
}

async function addTask(payload) {
  const date = payload.date || localDateKey();
  const text = String(payload.text || "").replace(/[\r\n]+/g, " ").trim();
  if (!text) throw new Error("任务内容不能为空");
  const start = String(payload.startTime || "").trim();
  const end = String(payload.endTime || "").trim();
  const prefix = start ? `${start}${end ? ` - ${end}` : ""} ` : "";
  return queueWrite(async () => {
    const filePath = await ensureDailyNote(date);
    const content = await readText(filePath);
    await Neutralino.filesystem.writeFile(
      filePath,
      insertIntoSection(content, sectionName(settings.taskSection, DEFAULT_SETTINGS.taskSection), [`- [ ] ${prefix}${text}`]),
    );
    return { ok: true, path: relativeDailyPath(date) };
  });
}

async function addNote(payload) {
  const date = payload.date || localDateKey();
  const text = normalizeNewlines(payload.text).trim();
  if (!text) throw new Error("记录内容不能为空");
  return queueWrite(async () => {
    const filePath = await ensureDailyNote(date);
    const content = await readText(filePath);
    await Neutralino.filesystem.writeFile(
      filePath,
      insertIntoSection(content, sectionName(settings.noteSection, DEFAULT_SETTINGS.noteSection), text.split("\n")),
    );
    return { ok: true, path: relativeDailyPath(date) };
  });
}

async function toggleTask(payload) {
  if (!Number.isInteger(payload.lineIndex)) throw new Error("任务定位信息无效");
  return queueWrite(async () => {
    const isCommitment = payload.kind === "commitment";
    const relativePath = String(payload.path || "").replace(/\\/gu, "/");
    if (isCommitment && (!relativePath.startsWith(`${normalizeRelativePath(settings.contactFolder)}/`) || relativePath.includes(".."))) {
      throw new Error("承诺路径无效");
    }
    if (!isCommitment && !payload.date) throw new Error("任务日期无效");
    const filePath = isCommitment
      ? `${settings.vaultPath}\\${relativePath.replace(/\//gu, "\\")}`
      : dailyPath(payload.date);
    const lines = normalizeNewlines(await readText(filePath)).split("\n");
    const match = lines[payload.lineIndex]?.match(TASK_RE);
    if (!match) throw new Error("任务已发生变化，请刷新后再试");
    const completed = !payload.completed;
    let taskText = match[4].replace(/\s*✅\s*\d{4}-\d{2}-\d{2}\s*$/u, "").trimEnd();
    if (completed) taskText += ` ✅ ${localDateKey()}`;
    lines[payload.lineIndex] = `${match[1]}${completed ? "x" : " "}${match[3]}${taskText}`;
    await Neutralino.filesystem.writeFile(filePath, lines.join("\n"));
    return { ok: true, completed };
  });
}

function obsidianUri(relativePath) {
  const vaultName = settings.vaultPath.split(/[\\/]/u).filter(Boolean).at(-1);
  const file = relativePath.replace(/\\/g, "/").replace(/\.md$/iu, "");
  return `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(file)}`;
}

async function openNote(relativePath) {
  await Neutralino.os.open(obsidianUri(relativePath));
  return { ok: true };
}

async function openHub(name, date = localDateKey()) {
  const paths = {
    ...hubPaths(),
    weeklyReview: `${normalizeRelativePath(settings.weeklyReviewFolder)}/${isoWeekKey(date)}.md`,
    monthlyReview: `${normalizeRelativePath(settings.monthlyReviewFolder)}/${String(date).slice(0, 7)}.md`,
    inbox: normalizeRelativePath(settings.inboxFile),
  };
  if (!paths[name]) throw new Error("页面入口无效");
  await openNote(paths[name]);
  return { ok: true, path: paths[name] };
}

async function setDragEnabled(enabled) {
  const dragZone = document.querySelector(".drag-zone");
  if (enabled && !dragRegionActive) {
    await Neutralino.window.setDraggableRegion(dragZone, {
      exclude: [
        "hubMenuButton", "inboxButton", "quickRecordButton", "settingsButton", "refreshButton",
        "lockButton", "pinButton", "minimizeButton", "exitButton",
      ],
    });
    dragRegionActive = true;
  }
  if (!enabled && dragRegionActive) {
    await Neutralino.window.unsetDraggableRegion(dragZone);
    dragRegionActive = false;
  }
}

async function recoverFromShowDesktop() {
  if (desktopGuardBusy) return { recovered: false, reason: "busy" };
  if (manualWindowState === "hidden") return { recovered: false, reason: "hidden" };
  if (manualWindowState === "minimized") {
    try {
      if (await Neutralino.window.isMinimized()) return { recovered: false, reason: "minimized" };
      manualWindowState = "";
    } catch {
      return { recovered: false, reason: "unavailable" };
    }
  }
  desktopGuardBusy = true;
  try {
    const [minimized, visible] = await Promise.all([
      Neutralino.window.isMinimized(),
      Neutralino.window.isVisible(),
    ]);
    if (manualWindowState) return { recovered: false, reason: manualWindowState };
    // Only cross the native bridge when recovery is actually needed. The old
    // 750 ms unconditional unminimize/show loop could starve file operations.
    if (minimized) await Neutralino.window.unminimize();
    if (!visible) await Neutralino.window.show();
    if (minimized || !visible) return { recovered: true, reason: minimized ? "minimized" : "hidden" };
    return { recovered: false, reason: "visible" };
  } catch {
    // Window state can be unavailable briefly while Windows switches desktops.
    return { recovered: false, reason: "unavailable" };
  } finally {
    desktopGuardBusy = false;
  }
}

function startDesktopGuard() {
  if (desktopGuardTimer || window.__WIDGET_TEST_VAULT__) return;
  desktopGuardTimer = window.setInterval(() => {
    recoverFromShowDesktop();
  }, DESKTOP_GUARD_INTERVAL_MS);
}

async function windowAction(action) {
  if (action === "hide") {
    manualWindowState = "hidden";
    await Neutralino.window.hide();
  }
  if (action === "minimize") {
    manualWindowState = "minimized";
    await Neutralino.window.minimize();
  }
  if (action === "exit") return Neutralino.app.exit();
  if (action === "refresh") window.dispatchEvent(new Event("vault-changed"));
  if (action === "toggle-pin") {
    settings.alwaysOnTop = !settings.alwaysOnTop;
    await Neutralino.window.setAlwaysOnTop(settings.alwaysOnTop);
    await saveSettings();
    return { alwaysOnTop: settings.alwaysOnTop };
  }
  if (action === "toggle-lock") {
    settings.positionLocked = !settings.positionLocked;
    if (settings.positionLocked) {
      settings.lockedPosition = await Neutralino.window.getPosition();
    }
    await setDragEnabled(!settings.positionLocked);
    await saveSettings();
    return {
      positionLocked: settings.positionLocked,
      lockedPosition: settings.lockedPosition,
    };
  }
  return { ok: true };
}

async function loadSettings() {
  let saved = null;
  try {
    saved = JSON.parse(await Neutralino.storage.getData(SETTINGS_KEY));
  } catch {
    try {
      saved = JSON.parse(await Neutralino.storage.getData(LEGACY_SETTINGS_KEY));
    } catch {
      saved = null;
    }
  }
  settings = sanitizeSettings({ ...DEFAULT_SETTINGS, ...(saved || {}) });
  await saveSettings();
  return settings;
}

async function saveSettings() {
  await Neutralino.storage.setData(SETTINGS_KEY, JSON.stringify(settings));
}

function sanitizeSettings(candidate) {
  const next = { ...DEFAULT_SETTINGS, ...candidate, schemaVersion: DEFAULT_SETTINGS.schemaVersion };
  next.vaultPath = String(next.vaultPath || "").trim().replace(/[\\/]+$/u, "");
  for (const key of [
    "dailyFolder", "diaryTemplate", "clockInPlanFile", "inboxFile", "contactFolder", "contactTemplate",
    "assetModuleFolder", "mealModuleFolder", "homeHub", "relationshipsHub", "travelHub",
    "weeklyReviewFolder", "monthlyReviewFolder",
  ]) {
    next[key] = normalizeRelativePath(next[key], DEFAULT_SETTINGS[key]);
  }
  for (const key of ["taskSection", "noteSection", "clockInSection", "ledgerSection"]) {
    next[key] = sectionName(next[key], DEFAULT_SETTINGS[key]);
  }
  next.alwaysOnTop = Boolean(next.alwaysOnTop);
  next.positionLocked = Boolean(next.positionLocked);
  return next;
}

async function setupStatus() {
  if (!settings.vaultPath) return { configured: false, valid: false, reason: "尚未选择 Obsidian 仓库", settings: { ...settings } };
  const marker = `${settings.vaultPath}\\.obsidian`;
  if (!(await fileExists(marker)) && !TEST_VAULT_PATH) {
    return { configured: true, valid: false, reason: "所选文件夹不是 Obsidian 仓库（缺少 .obsidian）", settings: { ...settings } };
  }
  const optional = [];
  for (const [label, path] of [
    ["日记模板", templatePath()],
    ["联系人模板", contactTemplatePath()],
    ["物序模块", moduleFolderPath("asset")],
    ["席间模块", moduleFolderPath("meal")],
  ]) {
    if (!(await fileExists(path))) optional.push(label);
  }
  return { configured: true, valid: true, reason: "", optional, settings: { ...settings } };
}

async function chooseVault() {
  const selected = await Neutralino.os.showFolderDialog("选择 Obsidian 仓库", {
    defaultPath: settings.vaultPath || undefined,
  });
  if (!selected) return setupStatus();
  const nextPath = String(selected).replace(/[\\/]+$/u, "");
  if (!(await fileExists(`${nextPath}\\.obsidian`))) throw new Error("请选择包含 .obsidian 文件夹的仓库根目录");
  return updateSettings({ vaultPath: nextPath });
}

async function configureWatchers() {
  const previousWatcherIds = [...watcherIds];
  watcherIds = new Set();
  watchedPaths = new Set();
  await Promise.allSettled(previousWatcherIds.map((id) => Neutralino.filesystem.removeWatcher(id)));
  if (!settings.vaultPath) return;
  const inboxParent = normalizeRelativePath(settings.inboxFile).split("/").slice(0, -1).join("/");
  for (const path of [
    dailyFolderPath(),
    recordFolderPath("asset"),
    recordFolderPath("meal"),
    summaryFolderPath(),
    inboxParent ? vaultPath(inboxParent) : settings.vaultPath,
    contactFolderPath(),
  ]) {
    await watchPath(path);
  }
}

function scheduleVaultRefresh() {
  clearTimeout(vaultRefreshTimer);
  vaultRefreshTimer = setTimeout(() => {
    vaultRefreshTimer = null;
    window.dispatchEvent(new Event("vault-changed"));
  }, VAULT_REFRESH_DEBOUNCE_MS);
}

async function updateSettings(patch) {
  const next = sanitizeSettings({ ...settings, ...patch });
  if ("vaultPath" in patch && next.vaultPath && !(await fileExists(`${next.vaultPath}\\.obsidian`)) && !TEST_VAULT_PATH) {
    throw new Error("请选择包含 .obsidian 文件夹的仓库根目录");
  }
  settings = next;
  if ("alwaysOnTop" in patch) await Neutralino.window.setAlwaysOnTop(Boolean(settings.alwaysOnTop));
  await saveSettings();
  if (Object.keys(patch).some((key) => key !== "alwaysOnTop" && key !== "positionLocked" && key !== "lockedPosition")) {
    await configureWatchers();
    scheduleVaultRefresh();
  }
  return setupStatus();
}

async function setupNativeShell() {
  await loadSettings();
  await Neutralino.window.setAlwaysOnTop(Boolean(settings.alwaysOnTop));
  if (settings.positionLocked && settings.lockedPosition) {
    const { x, y } = settings.lockedPosition;
    if (Number.isFinite(x) && Number.isFinite(y)) await Neutralino.window.move(x, y);
  }
  await setDragEnabled(!settings.positionLocked);
  await Neutralino.os.setTray({
    icon: "/src/icons/trayIcon.png",
    menuItems: [
      { id: "show", text: "显示桌面部件" },
      { id: "today", text: "打开今日日记" },
      { id: "sep", text: "-" },
      { id: "exit", text: "退出" },
    ],
  });
  await Neutralino.events.on("trayMenuItemClicked", async (event) => {
    const id = event.detail.id;
    if (id === "show") {
      manualWindowState = "";
      await Neutralino.window.show();
      await Neutralino.window.focus();
    }
    if (id === "today") await openNote(relativeDailyPath(localDateKey()));
    if (id === "exit") await Neutralino.app.exit();
  });
  await Neutralino.events.on("watchFile", (event) => {
    if (watcherIds.has(event.detail.id)) scheduleVaultRefresh();
  });
  await configureWatchers();
  startDesktopGuard();
}

Neutralino.init();

const nativeReady = new Promise((resolve) => {
  Neutralino.events.on("ready", async () => {
    await setupNativeShell();
    resolve();
  });
});

window.obsidianWidget = {
  getDashboard: (month) => nativeReady.then(() => getDashboard(month)),
  getLifeDashboard: () => nativeReady.then(() => getLifeDashboard()),
  addTask: (payload) => nativeReady.then(() => addTask(payload)),
  addNote: (payload) => nativeReady.then(() => addNote(payload)),
  captureInbox: (payload) => nativeReady.then(() => captureInbox(payload)),
  createContact: (payload) => nativeReady.then(() => createContact(payload)),
  syncBirthdayReminders: (date) => nativeReady.then(() => syncBirthdayReminders(date)),
  saveLedgerEntry: (payload) => nativeReady.then(() => saveLedgerEntry(payload)),
  saveClockInPlan: (payload) => nativeReady.then(() => saveClockInPlan(payload)),
  toggleTask: (payload) => nativeReady.then(() => toggleTask(payload)),
  openNote: (relativePath) => nativeReady.then(() => openNote(relativePath)),
  openHub: (name, date) => nativeReady.then(() => openHub(name, date)),
  windowAction: (action) => nativeReady.then(() => windowAction(action)),
  recoverFromShowDesktop: () => nativeReady.then(() => recoverFromShowDesktop()),
  getSettings: () => nativeReady.then(() => ({ ...settings })),
  getSetupStatus: () => nativeReady.then(() => setupStatus()),
  chooseVault: () => nativeReady.then(() => chooseVault()),
  updateSettings: (patch) => nativeReady.then(() => updateSettings(patch)),
  onVaultChanged: (callback) => {
    window.addEventListener("vault-changed", callback);
    return () => window.removeEventListener("vault-changed", callback);
  },
};
})();
