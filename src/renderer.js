const api = window.obsidianWidget;
const palette = ["#2dd4bf", "#38bdf8", "#fb7185", "#facc15", "#4ade80", "#c084fc"];
const weekdayNames = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const REFRESH_TIMEOUT_MS = 20_000;
const WRITE_TIMEOUT_MS = 20_000;
const state = {
  month: monthKey(new Date()),
  selectedDate: localDateKey(new Date()),
  data: null,
  life: null,
  view: "schedule",
  loading: false,
  refreshQueued: false,
  refreshPromise: null,
};

const elements = Object.fromEntries([
  "flipClock", "fullDate", "calendarTitle", "calendarGrid", "timeline", "todaySummary",
  "projectList", "projectCount", "openTodayButton", "addTaskButton", "addNoteButton", "clockInToday",
  "previousMonth", "nextMonth", "todayMonth", "modalBackdrop", "modalClose", "entryForm",
  "entryType", "entryDate", "startTime", "endTime", "timeFields", "entryText", "entryTextLabel",
  "entryDateField", "inboxTypeField", "inboxType",
  "modalTitle", "modalEyebrow", "cancelButton", "submitButton", "toast", "refreshButton", "settingsButton",
  "lockButton", "pinButton", "minimizeButton", "exitButton", "syncState",
  "hubMenuButton", "hubMenu", "hideToTrayButton", "inboxButton",
  "newContactButton", "contactModalBackdrop", "contactModalClose", "contactForm",
  "contactName", "contactBirthday", "contactBirthYear", "contactRelation", "contactRemindDays",
  "contactCancelButton", "contactSubmitButton",
  "scheduleClock", "scheduleView", "assetView", "mealView", "quickRecordButton",
  "assetMetrics", "mealMetrics", "assetList", "mealList", "assetAnalysis", "mealAnalysis",
  "assetStatusFilter", "mealStatusFilter", "openAssetDashboard", "openMealDashboard",
  "ledgerModalBackdrop", "ledgerModalClose", "ledgerModalTitle", "ledgerForm", "ledgerAction",
  "recordPickerField", "ledgerRecordPicker", "ledgerNameField", "ledgerNameLabel", "ledgerName",
  "ledgerDateField", "ledgerDateLabel", "ledgerDate", "ledgerPriceField", "ledgerPriceLabel",
  "ledgerPrice", "assetExtraFields", "mealExtraFields", "ledgerCategory", "ledgerPurpose",
  "assetLifecycleFields", "assetCondition", "assetVendor", "assetWarrantyEnd", "assetNextMaintenance",
  "ledgerCuisine", "ledgerOccasion", "peopleField", "ledgerPeople", "perCapitaPreview",
  "mealPlaceId", "mealRating", "mealWouldReturn", "mealLocation",
  "clockPlanFields", "clockPlanDuration", "clockPlanEndDate", "clockPlanHint",
  "ledgerCancelButton", "ledgerSubmitButton",
  "settingsModalBackdrop", "settingsModalClose", "settingsForm", "settingsVaultPath", "chooseVaultButton",
  "settingsStatus", "settingsCancelButton", "settingsSubmitButton", "settingsDailyFolder",
  "settingsDiaryTemplate", "settingsTaskSection", "settingsNoteSection", "settingsClockInSection",
  "settingsLedgerSection", "settingsInboxFile", "settingsClockInPlanFile", "settingsContactFolder",
  "settingsContactTemplate", "settingsAssetModuleFolder", "settingsMealModuleFolder", "settingsHomeHub",
  "settingsRelationshipsHub", "settingsTravelHub", "settingsWeeklyReviewFolder", "settingsMonthlyReviewFolder",
].map((id) => [id, document.getElementById(id)]));

const settingsFields = {
  dailyFolder: "settingsDailyFolder",
  diaryTemplate: "settingsDiaryTemplate",
  taskSection: "settingsTaskSection",
  noteSection: "settingsNoteSection",
  clockInSection: "settingsClockInSection",
  ledgerSection: "settingsLedgerSection",
  inboxFile: "settingsInboxFile",
  clockInPlanFile: "settingsClockInPlanFile",
  contactFolder: "settingsContactFolder",
  contactTemplate: "settingsContactTemplate",
  assetModuleFolder: "settingsAssetModuleFolder",
  mealModuleFolder: "settingsMealModuleFolder",
  homeHub: "settingsHomeHub",
  relationshipsHub: "settingsRelationshipsHub",
  travelHub: "settingsTravelHub",
  weeklyReviewFolder: "settingsWeeklyReviewFolder",
  monthlyReviewFolder: "settingsMonthlyReviewFolder",
};

function localDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthKey(date) {
  return localDateKey(date).slice(0, 7);
}

function parseDateKey(key) {
  const [year, month, day] = String(key).split("-").map(Number);
  return new Date(year, month - 1, day || 1);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;",
  })[char]);
}

function showToast(message, error = false) {
  elements.toast.textContent = message;
  elements.toast.classList.toggle("error", error);
  elements.toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => elements.toast.classList.remove("show"), 2200);
}

function clockMarkup(value) {
  const parts = value.split(":");
  return parts.map((part, groupIndex) => {
    const digits = [...part].map((digit, digitIndex) => `
      <span class="flip-digit" data-key="${groupIndex}-${digitIndex}" data-digit="${digit}">
        <span class="flip-half flip-static-top"><span>${digit}</span></span>
        <span class="flip-half flip-static-bottom"><span>${digit}</span></span>
        <span class="flip-half flip-fold-top"><span>${digit}</span></span>
        <span class="flip-half flip-fold-bottom"><span>${digit}</span></span>
      </span>`).join("");
    return `<span class="flip-group">${digits}</span>${groupIndex < parts.length - 1 ? '<span class="clock-colon">:</span>' : ""}`;
  }).join("");
}

function setFlipHalf(element, selector, value) {
  element.querySelector(`${selector} > span`).textContent = value;
}

function flipDigit(element, nextDigit) {
  const previousDigit = element.dataset.digit;
  if (previousDigit === nextDigit) return;
  clearTimeout(element.flipTimer);
  element.classList.remove("is-flipping");
  setFlipHalf(element, ".flip-static-top", nextDigit);
  setFlipHalf(element, ".flip-static-bottom", previousDigit);
  setFlipHalf(element, ".flip-fold-top", previousDigit);
  setFlipHalf(element, ".flip-fold-bottom", nextDigit);
  element.dataset.digit = nextDigit;
  void element.offsetWidth;
  element.classList.add("is-flipping");
  element.flipTimer = setTimeout(() => {
    for (const selector of [".flip-static-top", ".flip-static-bottom", ".flip-fold-top", ".flip-fold-bottom"]) {
      setFlipHalf(element, selector, nextDigit);
    }
    element.classList.remove("is-flipping");
  }, 680);
}

function renderClock() {
  const now = new Date();
  const value = [now.getHours(), now.getMinutes(), now.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":");
  if (!elements.flipClock.children.length) {
    elements.flipClock.innerHTML = clockMarkup(value);
  } else {
    const newDigits = value.replaceAll(":", "");
    [...elements.flipClock.querySelectorAll(".flip-digit")].forEach((element, index) => {
      flipDigit(element, newDigits[index]);
    });
  }
  elements.fullDate.textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 ${weekdayNames[now.getDay()]}`;
}

function minutes(time) {
  if (!time) return Number.POSITIVE_INFINITY;
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function durationLabel(task) {
  if (!task.startTime || !task.endTime) return "";
  const total = minutes(task.endTime) - minutes(task.startTime);
  if (total <= 0) return "";
  const hours = Math.floor(total / 60);
  const mins = total % 60;
  return `${hours ? `${hours} 小时` : ""}${mins ? ` ${mins} 分钟` : ""}`.trim();
}

function taskColor(index) {
  return palette[index % palette.length];
}

function renderTimeline() {
  const tasks = [...(state.data?.todayTasks || [])].sort((a, b) => {
    if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
    return minutes(a.startTime) - minutes(b.startTime);
  });
  const open = tasks.filter((task) => !task.completed).length;
  const timed = tasks.filter((task) => task.startTime).length;
  elements.todaySummary.textContent = `${open} 项待办 · ${timed} 项已安排时间 · ${tasks.length - open} 项已完成`;
  if (!tasks.length) {
    elements.timeline.innerHTML = '<div class="empty-state">今天还没有任务。<br>用上方按钮写下第一件事。</div>';
    return;
  }
  elements.timeline.innerHTML = tasks.map((task, index) => {
    const duration = durationLabel(task);
    return `<article class="timeline-item ${task.completed ? "is-done" : ""}" style="--task-color:${taskColor(index)}">
      <span class="timeline-time">${escapeHtml(task.startTime || "待定")}</span>
      <span class="timeline-dot"></span>
      <div class="timeline-card">
        <button class="task-check ${task.completed ? "is-checked" : ""}" data-task-id="${escapeHtml(task.id)}" aria-label="切换任务状态">${task.completed ? "✓" : ""}</button>
        <span class="task-copy">${escapeHtml(task.text)}${duration ? `<span class="task-duration">${escapeHtml(task.endTime)} · ${escapeHtml(duration)}</span>` : ""}</span>
      </div>
    </article>`;
  }).join("");
}

function renderClockIns() {
  const clockIns = state.data?.todayClockIns || [];
  elements.clockInToday.hidden = !clockIns.length;
  if (!clockIns.length) {
    elements.clockInToday.innerHTML = "";
    return;
  }
  const done = clockIns.filter((task) => task.completed).length;
  elements.clockInToday.innerHTML = `
    <div class="clock-in-heading"><span>CLOCK IN PLAN</span><strong>${done} / ${clockIns.length}</strong></div>
    <div class="clock-in-items">${clockIns.map((task) => `
      <div class="clock-in-item ${task.completed ? "is-done" : ""}">
        <button class="task-check ${task.completed ? "is-checked" : ""}" data-task-id="${escapeHtml(task.id)}" aria-label="切换打卡状态">${task.completed ? "✓" : ""}</button>
        <span>${escapeHtml(task.text)}</span>
      </div>`).join("")}</div>`;
}

function calendarDates(month) {
  const first = parseDateKey(`${month}-01`);
  const start = new Date(first);
  const mondayOffset = (first.getDay() + 6) % 7;
  start.setDate(first.getDate() - mondayOffset);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const endOffset = 6 - ((last.getDay() + 6) % 7);
  const end = new Date(last);
  end.setDate(last.getDate() + endOffset);
  const dates = [];
  for (const cursor = new Date(start); cursor <= end; cursor.setDate(cursor.getDate() + 1)) dates.push(new Date(cursor));
  return dates;
}

function renderCalendar() {
  const monthDate = parseDateKey(`${state.month}-01`);
  elements.calendarTitle.textContent = `${monthDate.getFullYear()}年 ${monthDate.getMonth() + 1}月`;
  const dates = calendarDates(state.month);
  elements.calendarGrid.style.setProperty("--week-count", dates.length / 7);
  elements.calendarGrid.innerHTML = dates.map((date) => {
    const key = localDateKey(date);
    const record = state.data?.calendar?.[key];
    const tasks = record?.tasks || [];
    const clockIns = record?.clockIns || [];
    const visible = tasks.slice(0, clockIns.length ? 2 : 3);
    const classes = ["calendar-day"];
    if (!key.startsWith(state.month)) classes.push("is-outside");
    if (key === state.data?.today) classes.push("is-today");
    if (key === state.selectedDate) classes.push("is-selected");
    const taskMarkup = visible.map((task, index) => `<div class="day-task ${task.completed ? "is-done" : ""}" style="--task-color:${taskColor(index)}" title="${escapeHtml(task.text)}">${escapeHtml(task.text)}</div>`).join("");
    const checkInDone = clockIns.filter((task) => task.completed).length;
    const checkInMarkup = clockIns.length ? `<div class="day-check-in ${checkInDone === clockIns.length ? "is-done" : ""}">◆ ${checkInDone}/${clockIns.length} 打卡</div>` : "";
    const more = tasks.length > visible.length ? `<span class="day-more">+${tasks.length - visible.length} 项</span>` : "";
    return `<div class="${classes.join(" ")}" data-date="${key}" data-path="${escapeHtml(record?.path || "")}">
      <div class="day-head"><span>${date.getDate()}</span>${key === state.data?.today ? '<span class="today-mark">今天</span>' : ""}</div>
      <div class="day-tasks">${checkInMarkup}${taskMarkup}${more}</div>
    </div>`;
  }).join("");
}

function renderProjects() {
  const groups = state.data?.projects || [];
  const relationships = state.data?.relationships || {};
  const commitments = relationships.commitments || [];
  const birthdays = relationships.birthdays || [];
  const all = groups.flatMap((group) => group.tasks);
  const openCount = [...all, ...commitments].filter((task) => !task.completed).length;
  elements.projectCount.textContent = String(openCount);
  if (!all.length && !commitments.length && !birthdays.length) {
    elements.projectList.innerHTML = '<div class="empty-state">Project、承诺和近期生日会汇总到这里。</div>';
    return;
  }
  const projectMarkup = groups.map((group) => {
    const open = group.tasks.filter((task) => !task.completed).length;
    const items = group.tasks.map((task) => `<div class="project-task ${task.completed ? "is-done" : ""}">
      <button class="task-check ${task.completed ? "is-checked" : ""}" data-task-id="${escapeHtml(task.id)}" aria-label="切换任务状态">${task.completed ? "✓" : ""}</button>
      <span class="project-copy">${escapeHtml(task.text)}</span>
      <button class="project-date" data-open-path="${escapeHtml(task.path)}">${escapeHtml(task.date.slice(5))}</button>
    </div>`).join("");
    return `<section class="project-group"><div class="project-name"><span>${escapeHtml(group.name)}</span><span>${open} / ${group.tasks.length}</span></div>${items}</section>`;
  }).join("");
  const commitmentMarkup = commitments.length ? `<section class="project-group">
    <div class="project-name"><span>关系与承诺</span><span>${commitments.filter((task) => !task.completed).length} / ${commitments.length}</span></div>
    ${commitments.slice(0, 8).map((task) => `<div class="project-task ${task.completed ? "is-done" : ""}">
      <button class="task-check ${task.completed ? "is-checked" : ""}" data-task-id="${escapeHtml(task.id)}" aria-label="切换承诺状态">${task.completed ? "✓" : ""}</button>
      <span class="project-copy">${escapeHtml(task.text)}</span>
      <button class="project-date" data-open-path="${escapeHtml(task.path)}">${escapeHtml(task.dueDate ? task.dueDate.slice(5) : task.contactName)}</button>
    </div>`).join("")}
  </section>` : "";
  const birthdayMarkup = birthdays.length ? `<section class="project-group">
    <div class="project-name"><span>未来 14 天生日</span><span>${birthdays.length}</span></div>
    ${birthdays.map((contact) => `<div class="project-task">
      <span class="birthday-dot"></span>
      <span class="project-copy">${escapeHtml(contact.name)}</span>
      <button class="project-date" data-open-path="${escapeHtml(contact.path)}">${escapeHtml(contact.occurrence.slice(5))}</button>
    </div>`).join("")}
  </section>` : "";
  elements.projectList.innerHTML = projectMarkup + commitmentMarkup + birthdayMarkup;
}

function formatMoney(value) {
  return `¥${Number(value || 0).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function metricMarkup(items) {
  return items.map((item) => `<div class="metric-card">
    <span>${escapeHtml(item.label)}</span>
    <strong>${escapeHtml(item.value)}</strong>
    ${item.hint ? `<small>${escapeHtml(item.hint)}</small>` : ""}
  </div>`).join("");
}

function analysisBars(items, formatter = (value) => String(value)) {
  if (!items?.length) return '<div class="empty-state compact">暂无可分析的数据</div>';
  const max = Math.max(...items.map((item) => Number(item.value) || 0), 1);
  return `<div class="analysis-bars">${items.slice(0, 7).map((item) => `
    <div class="analysis-row">
      <div class="analysis-label"><span>${escapeHtml(item.name)}</span><strong>${escapeHtml(formatter(item.value))}</strong></div>
      <span class="analysis-track"><i style="width:${Math.max(3, (Number(item.value) || 0) / max * 100)}%"></i></span>
    </div>`).join("")}</div>`;
}

function assetStatusLabel(status) {
  return ({ active: "在役", retired: "退役", wishlist: "想买" })[status] || status || "未分类";
}

function mealStatusLabel(status) {
  return status === "wishlist" ? "想吃" : "已吃";
}

function groupMealRecords(records) {
  const groups = new Map();
  for (const item of records || []) {
    const fallback = String(item.name || "").normalize("NFKC").trim().toLocaleLowerCase("zh-CN").replace(/\s+/gu, " ");
    const key = item.placeId ? `place:${item.placeId}` : `name:${fallback}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()].map((items) => {
    const visits = items
      .filter((item) => item.status !== "wishlist")
      .sort((a, b) => (b.visitDate || "").localeCompare(a.visitDate || ""));
    const latest = visits[0] || items[0];
    const cuisines = [...new Set(items.map((item) => item.cuisine).filter(Boolean))];
    const pricedVisits = visits.filter((item) => item.perCapita > 0);
    const ratedVisits = visits.filter((item) => item.rating > 0);
    return {
      name: latest.name,
      path: latest.path,
      status: visits.length ? "visited" : "wishlist",
      cuisine: cuisines.join(" / ") || "未分类",
      visits,
      latestDate: visits[0]?.visitDate || "",
      spend: visits.reduce((sum, item) => sum + Number(item.totalPrice || 0), 0),
      average: pricedVisits.length
        ? pricedVisits.reduce((sum, item) => sum + Number(item.perCapita || 0), 0) / pricedVisits.length
        : 0,
      rating: ratedVisits.length
        ? ratedVisits.reduce((sum, item) => sum + Number(item.rating || 0), 0) / ratedVisits.length
        : 0,
    };
  }).sort((a, b) => (b.latestDate || "").localeCompare(a.latestDate || "") || a.name.localeCompare(b.name, "zh-CN"));
}

function renderAssets() {
  const model = state.life?.assets;
  if (!model) return;
  const summary = model.summary;
  elements.assetMetrics.innerHTML = metricMarkup([
    { label: "在用价值", value: formatMoney(summary.value), hint: `${summary.active} 件在用` },
    { label: "卖出回收", value: formatMoney(summary.recovered), hint: `${summary.retired} 件已退役` },
    { label: "想买", value: `${summary.wishlist} 件`, hint: "购买清单" },
  ]);
  const filter = elements.assetStatusFilter.value;
  const records = model.records.filter((item) => filter === "all" || item.status === filter);
  elements.assetList.innerHTML = records.length ? records.map((item) => {
    const primaryPrice = item.status === "retired" ? item.soldPrice : item.price;
    const date = item.status === "retired" ? item.soldDate : item.purchaseDate;
    return `<article class="ledger-row">
      <button class="ledger-row-main" data-open-path="${escapeHtml(item.path)}">
        <span class="ledger-name">${escapeHtml(item.name)}</span>
        <span class="ledger-meta">${escapeHtml(item.category)}${date ? ` · ${escapeHtml(date)}` : ""}</span>
      </button>
      <div class="ledger-values">
        <strong>${formatMoney(primaryPrice)}</strong>
        <small>${escapeHtml(assetStatusLabel(item.status))}</small>
      </div>
      <span class="status-pill status-${escapeHtml(item.status)}">${escapeHtml(assetStatusLabel(item.status))}</span>
      ${item.status === "active" ? `<button class="row-action" data-sell-path="${escapeHtml(item.path)}" title="卖出并退役">卖出</button>` : ""}
    </article>`;
  }).join("") : '<div class="empty-state">这个筛选条件下还没有物品。</div>';
  elements.assetAnalysis.innerHTML = `
    <section class="insight-block">
      <h3>分类概览</h3>
      ${analysisBars(model.categories, formatMoney)}
    </section>`;
}

function renderMeals() {
  const model = state.life?.meals;
  if (!model) return;
  const places = groupMealRecords(model.records);
  const visitedPlaces = places.filter((item) => item.status === "visited");
  const wishlistPlaces = places.filter((item) => item.status === "wishlist");
  const visitCount = visitedPlaces.reduce((sum, item) => sum + item.visits.length, 0);
  elements.mealMetrics.innerHTML = metricMarkup([
    { label: "去过", value: `${visitedPlaces.length} 家`, hint: "同名餐厅已合并" },
    { label: "到访", value: `${visitCount} 次`, hint: "保留每次历史记录" },
    { label: "想吃", value: `${wishlistPlaces.length} 家`, hint: "等待到访" },
  ]);
  const filter = elements.mealStatusFilter.value;
  const records = places.filter((item) => filter === "all" || item.status === filter);
  elements.mealList.innerHTML = records.length ? records.map((item) => {
    const visited = item.status !== "wishlist";
    const priceText = item.spend ? `已录 ${formatMoney(item.spend)}` : "金额未录";
    const detail = visited ? `${item.visits.length} 次到访${item.rating ? ` · ${item.rating.toFixed(1)} 分` : ""}` : "想吃";
    return `<article class="ledger-row">
      <button class="ledger-row-main" data-open-path="${escapeHtml(item.path)}">
        <span class="ledger-name">${escapeHtml(item.name)}</span>
        <span class="ledger-meta">${escapeHtml(item.cuisine)}${item.latestDate ? ` · 最近 ${escapeHtml(item.latestDate)}` : ""}</span>
      </button>
      <div class="ledger-values">
        <strong>${visited ? priceText : "想吃"}</strong>
        <small>${escapeHtml(detail)}</small>
      </div>
      <span class="status-pill status-${visited ? "visited" : "wishlist"}">${escapeHtml(mealStatusLabel(item.status))}</span>
    </article>`;
  }).join("") : '<div class="empty-state">这个筛选条件下还没有美食记录。</div>';
  const cuisineCounts = new Map();
  visitedPlaces.forEach((item) => cuisineCounts.set(item.cuisine, (cuisineCounts.get(item.cuisine) || 0) + 1));
  const cuisineItems = [...cuisineCounts.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
  elements.mealAnalysis.innerHTML = `
    <section class="insight-block">
      <h3>品类概览</h3>
      ${analysisBars(cuisineItems, (value) => `${value} 家`)}
    </section>`;
}

function renderLife() {
  renderAssets();
  renderMeals();
}

function switchView(view) {
  state.view = ["schedule", "asset", "meal"].includes(view) ? view : "schedule";
  document.querySelectorAll(".view-tab").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === state.view);
  });
  elements.scheduleClock.hidden = state.view !== "schedule";
  elements.scheduleView.hidden = state.view !== "schedule";
  elements.assetView.hidden = state.view !== "asset";
  elements.mealView.hidden = state.view !== "meal";
  document.body.dataset.view = state.view;
}

function findTask(taskId) {
  const today = state.data?.todayTasks || [];
  const clockIns = state.data?.todayClockIns || [];
  const projects = (state.data?.projects || []).flatMap((group) => group.tasks);
  const commitments = state.data?.relationships?.commitments || [];
  return [...today, ...clockIns, ...projects, ...commitments].find((task) => task.id === taskId);
}

function withTimeout(promise, timeoutMs, message, code = "OPERATION_TIMEOUT") {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(message);
      error.code = code;
      reject(error);
    }, timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function writeWithTimeout(promise) {
  return withTimeout(
    promise,
    WRITE_TIMEOUT_MS,
    "写入响应超时。请先在 Obsidian 中确认内容是否已写入；若仍无响应，请退出后重新打开日历桌面",
    "WRITE_TIMEOUT",
  );
}

async function refreshData(silent = false) {
  if (state.loading) {
    state.refreshQueued = true;
    return;
  }
  state.loading = true;
  state.refreshQueued = false;
  elements.syncState.textContent = "同步中";
  const request = withTimeout(
    Promise.all([api.getDashboard(state.month), api.getLifeDashboard()]),
    REFRESH_TIMEOUT_MS,
    "读取 Obsidian 超时，请点击刷新重试；若仍无响应，请退出后重新打开日历桌面",
    "REFRESH_TIMEOUT",
  );
  state.refreshPromise = request;
  let timedOut = false;
  try {
    [state.data, state.life] = await request;
    renderTimeline();
    renderClockIns();
    renderCalendar();
    renderProjects();
    renderLife();
    elements.syncState.textContent = "已连接";
    if (!silent) showToast("已与 Obsidian 同步");
  } catch (error) {
    timedOut = error.code === "REFRESH_TIMEOUT";
    elements.syncState.textContent = timedOut ? "连接超时 · 可重试" : "连接异常";
    showToast(error.message || "读取 Obsidian 失败", true);
  } finally {
    const shouldRefreshAgain = state.refreshQueued && !timedOut;
    state.loading = false;
    state.refreshQueued = false;
    state.refreshPromise = null;
    if (shouldRefreshAgain) setTimeout(() => refreshData(true), 200);
  }
}

function shiftMonth(amount) {
  const date = parseDateKey(`${state.month}-01`);
  date.setMonth(date.getMonth() + amount);
  state.month = monthKey(date);
  refreshData(true);
}

function openModal(type, date = state.selectedDate) {
  const isTask = type === "task";
  const isInbox = type === "inbox";
  elements.entryType.value = type;
  elements.entryDate.value = date || state.data?.today || localDateKey(new Date());
  elements.startTime.value = "";
  elements.endTime.value = "";
  elements.entryText.value = "";
  elements.entryDateField.hidden = isInbox;
  elements.entryDate.required = !isInbox;
  elements.inboxTypeField.hidden = !isInbox;
  elements.timeFields.hidden = !isTask;
  elements.modalEyebrow.textContent = isInbox ? "INBOX" : isTask ? "TASKS TODAY" : "FEELINGS & SUMMARY";
  elements.modalTitle.textContent = isInbox ? "快速捕获" : isTask ? "新增任务" : "记录此刻";
  elements.entryTextLabel.textContent = isInbox ? "先记下来" : isTask ? "任务内容" : "记录内容";
  elements.entryText.placeholder = isInbox ? "稍后再分类处理……" : isTask ? "例如：整理实习周报" : "把此刻的想法写进日记……";
  elements.submitButton.textContent = isInbox ? "保存到 Inbox" : isTask ? "写入任务" : "写入记录";
  elements.modalBackdrop.hidden = false;
  setTimeout(() => elements.entryText.focus(), 60);
}

function closeModal() {
  elements.modalBackdrop.hidden = true;
}

function openContactModal() {
  elements.contactForm.reset();
  elements.contactRemindDays.value = "7, 1, 0";
  elements.contactModalBackdrop.hidden = false;
  setTimeout(() => elements.contactName.focus(), 60);
}

function closeContactModal() {
  elements.contactModalBackdrop.hidden = true;
}

function fillSettingsForm(current) {
  elements.settingsVaultPath.value = current.vaultPath || "";
  for (const [key, id] of Object.entries(settingsFields)) {
    elements[id].value = current[key] || "";
  }
}

function showSettingsStatus(status) {
  elements.settingsStatus.classList.toggle("is-ok", Boolean(status.valid));
  elements.settingsStatus.classList.toggle("is-error", !status.valid);
  if (status.valid) {
    const optional = status.optional?.length ? `；未发现可选项：${status.optional.join("、")}` : "";
    elements.settingsStatus.textContent = `仓库可用${optional}`;
  } else {
    elements.settingsStatus.textContent = status.reason || "请完成设置";
  }
}

async function openSettings(required = false) {
  const status = await api.getSetupStatus();
  fillSettingsForm(status.settings);
  showSettingsStatus(status);
  elements.settingsModalBackdrop.dataset.required = required || !status.valid ? "true" : "false";
  elements.settingsModalClose.hidden = elements.settingsModalBackdrop.dataset.required === "true";
  elements.settingsCancelButton.hidden = elements.settingsModalBackdrop.dataset.required === "true";
  elements.settingsModalBackdrop.hidden = false;
}

function closeSettings() {
  if (elements.settingsModalBackdrop.dataset.required === "true") return;
  elements.settingsModalBackdrop.hidden = true;
}

function activeAssets() {
  return state.life?.assets?.records?.filter((item) => item.status === "active") || [];
}

function updatePerCapitaPreview() {
  const show = elements.ledgerAction.value === "meal-visited";
  const people = Math.max(1, Number(elements.ledgerPeople.value) || 1);
  const total = Math.max(0, Number(elements.ledgerPrice.value) || 0);
  elements.perCapitaPreview.hidden = !show;
  elements.perCapitaPreview.textContent = `人均 ${formatMoney(total / people)}`;
}

function rangeEndFromDuration(startKey, duration) {
  const start = parseDateKey(startKey);
  const days = Math.max(1, Math.floor(Number(duration) || 0));
  if (Number.isNaN(start.getTime()) || !days) return "";
  start.setDate(start.getDate() + days - 1);
  return localDateKey(start);
}

function rangeDuration(startKey, endKey) {
  const start = parseDateKey(startKey);
  const end = parseDateKey(endKey);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 0;
  return Math.floor((end - start) / 86400000) + 1;
}

function updateClockPlanRange(source = "duration") {
  if (elements.ledgerAction.value !== "clock-in-plan") return;
  const start = elements.ledgerDate.value;
  if (!start) return;
  if (source === "end" && elements.clockPlanEndDate.value) {
    const duration = rangeDuration(start, elements.clockPlanEndDate.value);
    if (duration > 0) elements.clockPlanDuration.value = String(duration);
  } else {
    elements.clockPlanEndDate.value = rangeEndFromDuration(start, elements.clockPlanDuration.value || 1);
  }
  const duration = rangeDuration(start, elements.clockPlanEndDate.value);
  elements.clockPlanHint.textContent = duration > 0
    ? `${start} 至 ${elements.clockPlanEndDate.value}，共 ${duration} 天（含首尾日期）`
    : "结束日期不能早于开始日期";
  elements.clockPlanHint.classList.toggle("error", duration < 1);
}

function configureLedgerForm() {
  const action = elements.ledgerAction.value;
  const isClockPlan = action === "clock-in-plan";
  const isAsset = action.startsWith("asset-");
  const isSell = action === "asset-sell";
  const isRetire = ["asset-sell", "asset-gift", "asset-discard", "asset-lost"].includes(action);
  const isWishlist = action.endsWith("wishlist");
  const isMealVisited = action === "meal-visited";
  elements.recordPickerField.hidden = !isRetire;
  elements.ledgerNameField.hidden = isRetire;
  elements.ledgerName.required = !isRetire;
  elements.ledgerRecordPicker.required = isRetire;
  elements.assetExtraFields.hidden = !isAsset || isRetire || isClockPlan;
  elements.assetLifecycleFields.hidden = !isAsset || isRetire || isClockPlan;
  elements.mealExtraFields.hidden = isAsset || isClockPlan;
  elements.peopleField.hidden = !isMealVisited;
  elements.ledgerPriceField.hidden = isClockPlan || (isRetire && !isSell);
  elements.clockPlanFields.hidden = !isClockPlan;
  elements.ledgerDate.required = isClockPlan || !isWishlist;
  elements.ledgerDateLabel.textContent = isClockPlan ? "开始日期" : isWishlist ? "日期（可选，有日期则联动日记）" : (isRetire ? "退役日期" : isAsset ? "购买日期" : "就餐日期");
  elements.ledgerPriceLabel.textContent = isSell ? "卖出价格" : isMealVisited ? "总价" : isWishlist ? "预计价格（可选）" : "购买价格";
  elements.ledgerNameLabel.textContent = isClockPlan ? "打卡项目名称" : isAsset ? "物品名称" : "餐厅 / 美食名称";
  elements.ledgerName.placeholder = isClockPlan ? "例如：每日雅思学习" : isAsset ? "例如：一件喜欢的衣服" : "例如：想去的餐厅";
  elements.ledgerModalTitle.textContent = isClockPlan ? "新建 Clock in Plan" : "记录物序 · 席间";
  elements.ledgerSubmitButton.textContent = isClockPlan ? "创建打卡计划" : "保存并联动日记";
  elements.ledgerRecordPicker.innerHTML = activeAssets().map((item) => (
    `<option value="${escapeHtml(item.path)}">${escapeHtml(item.name)} · ${formatMoney(item.price)}</option>`
  )).join("");
  updatePerCapitaPreview();
  if (isClockPlan) updateClockPlanRange("duration");
}

function openLedgerModal(action = "") {
  elements.ledgerForm.reset();
  elements.ledgerDate.value = state.selectedDate || state.data?.today || localDateKey(new Date());
  elements.ledgerPeople.value = "1";
  elements.assetCondition.value = "normal";
  elements.clockPlanDuration.value = "30";
  elements.clockPlanEndDate.value = "";
  elements.ledgerAction.value = action || (state.view === "meal" ? "meal-visited" : "asset-buy");
  if (elements.ledgerAction.value.endsWith("wishlist")) elements.ledgerDate.value = "";
  configureLedgerForm();
  elements.ledgerModalBackdrop.hidden = false;
  setTimeout(() => {
    (elements.recordPickerField.hidden ? elements.ledgerName : elements.ledgerRecordPicker).focus();
  }, 60);
}

function closeLedgerModal() {
  elements.ledgerModalBackdrop.hidden = true;
}

elements.addTaskButton.addEventListener("click", () => openModal("task", state.data?.today));
elements.addNoteButton.addEventListener("click", () => openModal("note", state.data?.today));
elements.inboxButton.addEventListener("click", () => openModal("inbox"));
elements.modalClose.addEventListener("click", closeModal);
elements.cancelButton.addEventListener("click", closeModal);
elements.modalBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.modalBackdrop) closeModal();
});
elements.quickRecordButton.addEventListener("click", () => openLedgerModal());
elements.hubMenuButton.addEventListener("click", (event) => {
  event.stopPropagation();
  elements.hubMenu.hidden = !elements.hubMenu.hidden;
});
elements.hubMenu.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-hub]");
  if (!button) return;
  elements.hubMenu.hidden = true;
  try {
    await api.openHub(button.dataset.hub, state.data?.today);
  } catch (error) {
    showToast(error.message || "打开页面失败", true);
  }
});
elements.newContactButton.addEventListener("click", () => {
  elements.hubMenu.hidden = true;
  openContactModal();
});
elements.contactModalClose.addEventListener("click", closeContactModal);
elements.contactCancelButton.addEventListener("click", closeContactModal);
elements.contactModalBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.contactModalBackdrop) closeContactModal();
});
elements.settingsButton.addEventListener("click", () => openSettings(false));
elements.settingsModalClose.addEventListener("click", closeSettings);
elements.settingsCancelButton.addEventListener("click", closeSettings);
elements.settingsModalBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.settingsModalBackdrop) closeSettings();
});
elements.chooseVaultButton.addEventListener("click", async () => {
  elements.chooseVaultButton.disabled = true;
  try {
    const status = await api.chooseVault();
    fillSettingsForm(status.settings);
    showSettingsStatus(status);
  } catch (error) {
    showSettingsStatus({ valid: false, reason: error.message || "选择仓库失败" });
  } finally {
    elements.chooseVaultButton.disabled = false;
  }
});
elements.settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!elements.settingsVaultPath.value) {
    showSettingsStatus({ valid: false, reason: "请先选择 Obsidian 仓库" });
    return;
  }
  const patch = { vaultPath: elements.settingsVaultPath.value };
  for (const [key, id] of Object.entries(settingsFields)) patch[key] = elements[id].value.trim();
  elements.settingsSubmitButton.disabled = true;
  try {
    const status = await api.updateSettings(patch);
    fillSettingsForm(status.settings);
    showSettingsStatus(status);
    if (status.valid) {
      elements.settingsModalBackdrop.dataset.required = "false";
      elements.settingsModalBackdrop.hidden = true;
      await refreshData(true);
      showToast("设置已保存，日历桌面已连接");
    }
  } catch (error) {
    showSettingsStatus({ valid: false, reason: error.message || "保存设置失败" });
  } finally {
    elements.settingsSubmitButton.disabled = false;
  }
});
elements.ledgerModalClose.addEventListener("click", closeLedgerModal);
elements.ledgerCancelButton.addEventListener("click", closeLedgerModal);
elements.ledgerModalBackdrop.addEventListener("click", (event) => {
  if (event.target === elements.ledgerModalBackdrop) closeLedgerModal();
});
elements.ledgerAction.addEventListener("change", () => {
  if (elements.ledgerAction.value.endsWith("wishlist")) {
    elements.ledgerDate.value = "";
  } else if (!elements.ledgerDate.value) {
    elements.ledgerDate.value = state.selectedDate || state.data?.today || localDateKey(new Date());
  }
  configureLedgerForm();
});
elements.ledgerPeople.addEventListener("input", updatePerCapitaPreview);
elements.ledgerPrice.addEventListener("input", updatePerCapitaPreview);
elements.clockPlanDuration.addEventListener("input", () => updateClockPlanRange("duration"));
elements.clockPlanEndDate.addEventListener("input", () => updateClockPlanRange("end"));
elements.ledgerDate.addEventListener("input", () => updateClockPlanRange("duration"));
document.querySelectorAll(".view-tab").forEach((button) => {
  button.addEventListener("click", () => switchView(button.dataset.view));
});
elements.assetStatusFilter.addEventListener("change", renderAssets);
elements.mealStatusFilter.addEventListener("change", renderMeals);
elements.openAssetDashboard.addEventListener("click", () => {
  if (state.life?.assets?.dashboardPath) api.openNote(state.life.assets.dashboardPath);
});
elements.openMealDashboard.addEventListener("click", () => {
  if (state.life?.meals?.dashboardPath) api.openNote(state.life.meals.dashboardPath);
});

elements.ledgerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const action = elements.ledgerAction.value;
  const sellRecord = activeAssets().find((item) => item.path === elements.ledgerRecordPicker.value);
  const isRetire = ["asset-sell", "asset-gift", "asset-discard", "asset-lost"].includes(action);
  const payload = {
    action,
    name: isRetire ? sellRecord?.name : elements.ledgerName.value.trim(),
    date: elements.ledgerDate.value,
    price: elements.ledgerPrice.value,
    category: action.startsWith("meal-") ? elements.ledgerCuisine.value.trim() : elements.ledgerCategory.value.trim(),
    purpose: elements.ledgerPurpose.value,
    occasion: elements.ledgerOccasion.value,
    people: elements.ledgerPeople.value,
    condition: elements.assetCondition.value,
    vendor: elements.assetVendor.value.trim(),
    warrantyEnd: elements.assetWarrantyEnd.value,
    nextMaintenance: elements.assetNextMaintenance.value,
    placeId: elements.mealPlaceId.value.trim(),
    rating: elements.mealRating.value,
    wouldReturn: elements.mealWouldReturn.value,
    location: elements.mealLocation.value.trim(),
    source: "日历桌面",
  };
  payload.recordPath = isRetire ? elements.ledgerRecordPicker.value : "";
  if (!payload.name) {
    showToast("请填写名称", true);
    return;
  }
  elements.ledgerSubmitButton.disabled = true;
  try {
    if (action === "clock-in-plan") {
      const result = await writeWithTimeout(api.saveClockInPlan({
        name: payload.name,
        startDate: payload.date,
        endDate: elements.clockPlanEndDate.value,
        duration: elements.clockPlanDuration.value,
      }));
      closeLedgerModal();
      state.month = payload.date.slice(0, 7);
      state.selectedDate = payload.date;
      await refreshData(true);
      switchView("schedule");
      showToast(result.duplicate ? "该打卡计划已存在，日记已重新同步" : `打卡计划已创建，已同步 ${result.syncedNotes} 篇现有日记`);
      return;
    }
    await writeWithTimeout(api.saveLedgerEntry(payload));
    closeLedgerModal();
    await refreshData(true);
    switchView(action.startsWith("asset-") ? "asset" : "meal");
    const labels = {
      "asset-buy": "买入已记录，并联动购买日记",
      "asset-sell": "卖出回收已记录，物品已退役",
      "asset-gift": "赠送已记录，物品已退役",
      "asset-discard": "报废已记录，物品已退役",
      "asset-lost": "丢失已记录，物品已退役",
      "asset-wishlist": "已加入想买清单",
      "meal-visited": "席间记录已保存，并联动当日日记",
      "meal-wishlist": "已加入想吃清单",
    };
    showToast(labels[action] || "记录已保存");
  } catch (error) {
    showToast(error.message || "保存记录失败", true);
  } finally {
    elements.ledgerSubmitButton.disabled = false;
  }
});

elements.entryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const type = elements.entryType.value;
  const payload = {
    date: elements.entryDate.value,
    text: elements.entryText.value.trim(),
    startTime: elements.startTime.value,
    endTime: elements.endTime.value,
  };
  if (!payload.text) return;
  elements.submitButton.disabled = true;
  try {
    if (type === "inbox") {
      await writeWithTimeout(api.captureInbox({
        text: payload.text,
        type: elements.inboxType.value,
        source: "desktop",
      }));
    } else if (type === "task") {
      await writeWithTimeout(api.addTask(payload));
    } else {
      await writeWithTimeout(api.addNote(payload));
    }
    closeModal();
    if (type !== "inbox") {
      state.month = payload.date.slice(0, 7);
      state.selectedDate = payload.date;
    }
    await refreshData(true);
    showToast(type === "inbox" ? "已捕获到 Inbox" : type === "task" ? "任务已写入 Tasks Today" : "记录已写入 Feelings & Summary");
  } catch (error) {
    showToast(error.message || "写入失败", true);
  } finally {
    elements.submitButton.disabled = false;
  }
});

elements.contactForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = elements.contactName.value.trim();
  if (!name) return;
  elements.contactSubmitButton.disabled = true;
  try {
    const result = await writeWithTimeout(api.createContact({
      name,
      birthday: elements.contactBirthday.value.trim(),
      birthYear: elements.contactBirthYear.value,
      relation: elements.contactRelation.value.trim(),
      remindDays: elements.contactRemindDays.value,
    }));
    closeContactModal();
    await refreshData(true);
    try {
      await api.openNote(result.path);
      showToast("联系人已创建，并已在 Obsidian 中打开");
    } catch {
      showToast("联系人已创建");
    }
  } catch (error) {
    showToast(error.message || "创建联系人失败", true);
  } finally {
    elements.contactSubmitButton.disabled = false;
  }
});

document.addEventListener("click", async (event) => {
  if (!event.target.closest(".hub-menu-wrap")) elements.hubMenu.hidden = true;
  const sellButton = event.target.closest("[data-sell-path]");
  if (sellButton) {
    openLedgerModal("asset-sell");
    elements.ledgerRecordPicker.value = sellButton.dataset.sellPath;
    return;
  }
  const check = event.target.closest("[data-task-id]");
  if (check) {
    const task = findTask(check.dataset.taskId);
    if (!task) return;
    check.disabled = true;
    try {
      await writeWithTimeout(api.toggleTask(task));
      await refreshData(true);
    } catch (error) {
      showToast(error.message || "更新任务失败", true);
    } finally {
      check.disabled = false;
    }
    return;
  }
  const openButton = event.target.closest("[data-open-path]");
  if (openButton?.dataset.openPath) api.openNote(openButton.dataset.openPath);
});

elements.calendarGrid.addEventListener("click", (event) => {
  const day = event.target.closest(".calendar-day");
  if (!day) return;
  state.selectedDate = day.dataset.date;
  renderCalendar();
});

elements.calendarGrid.addEventListener("dblclick", (event) => {
  const day = event.target.closest(".calendar-day");
  if (!day) return;
  if (day.dataset.path) api.openNote(day.dataset.path);
  else openModal("task", day.dataset.date);
});

elements.previousMonth.addEventListener("click", () => shiftMonth(-1));
elements.nextMonth.addEventListener("click", () => shiftMonth(1));
elements.todayMonth.addEventListener("click", () => {
  state.month = monthKey(new Date());
  state.selectedDate = localDateKey(new Date());
  refreshData(true);
});
elements.openTodayButton.addEventListener("click", () => api.openNote(state.data.todayPath));
elements.refreshButton.addEventListener("click", () => refreshData());
elements.minimizeButton.addEventListener("click", () => api.windowAction("minimize"));
elements.hideToTrayButton.addEventListener("click", () => {
  elements.hubMenu.hidden = true;
  api.windowAction("hide");
});
elements.exitButton.addEventListener("click", () => {
  // Keep a WebView-level escape hatch if the native request channel is the
  // component that stopped responding. exitProcessOnClose handles the rest.
  setTimeout(() => window.close(), 300);
  api.windowAction("exit").catch(() => window.close());
});
function applyPositionLock(locked) {
  elements.lockButton.classList.toggle("is-active", locked);
  elements.lockButton.title = locked ? "解除位置锁定" : "锁定位置";
  elements.lockButton.setAttribute("aria-label", elements.lockButton.title);
  document.body.classList.toggle("position-locked", locked);
}

elements.lockButton.addEventListener("click", async () => {
  const result = await api.windowAction("toggle-lock");
  applyPositionLock(result.positionLocked);
  showToast(result.positionLocked ? "位置已锁定" : "位置已解锁，可以拖动");
});
elements.pinButton.addEventListener("click", async () => {
  const result = await api.windowAction("toggle-pin");
  elements.pinButton.classList.toggle("is-active", result.alwaysOnTop);
  elements.pinButton.title = result.alwaysOnTop ? "取消置顶" : "置顶";
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeModal();
    closeLedgerModal();
    closeSettings();
    elements.hubMenu.hidden = true;
  }
  if (event.ctrlKey && event.key.toLowerCase() === "n") {
    event.preventDefault();
    openModal("note", state.data?.today);
  }
  if (event.ctrlKey && event.key.toLowerCase() === "t") {
    event.preventDefault();
    openModal("task", state.data?.today);
  }
  if (event.ctrlKey && event.key.toLowerCase() === "r") {
    event.preventDefault();
    openLedgerModal();
  }
  if (event.ctrlKey && event.key.toLowerCase() === "i") {
    event.preventDefault();
    openModal("inbox");
  }
});

renderClock();
switchView("schedule");
setInterval(renderClock, 500);
api.onVaultChanged(() => refreshData(true));

async function initialize() {
  const status = await api.getSetupStatus();
  elements.pinButton.classList.toggle("is-active", Boolean(status.settings.alwaysOnTop));
  applyPositionLock(Boolean(status.settings.positionLocked));
  if (!status.valid) {
    elements.syncState.textContent = "等待设置";
    await openSettings(true);
    return;
  }
  await refreshData(true);
}

initialize().catch((error) => {
  elements.syncState.textContent = "启动异常";
  showToast(error.message || "日历桌面启动失败", true);
});
setInterval(() => {
  if (state.data) refreshData(true);
}, 60_000);
