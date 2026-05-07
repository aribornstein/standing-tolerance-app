const $ = (id) => document.getElementById(id);

const DEFAULTS = {
  baselineMin: 5,
  goalMin: 60,
  speed: "compressed21",
  sound: true,
  keepAwake: true,
  currentDay: 1,
  createdAt: new Date().toISOString()
};

const MAX_PLAN_DAYS = 21;

let sessions = load("standSessions", []);
const storedSettings = load("standSettings", {});
let settings = { ...DEFAULTS, ...storedSettings };
if (!Object.prototype.hasOwnProperty.call(storedSettings, "currentDay")) {
  settings.currentDay = nextPlanDayFromHistory();
}
settings.currentDay = clampPlanDay(settings.currentDay);
let selectedTags = new Set();

let timer = {
  running: false,
  startTs: null,
  elapsedMs: 0,
  interval: null
};

let wakeLock = {
  sentinel: null,
  supported: "wakeLock" in navigator,
  lastError: ""
};

function load(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : structuredClone(fallback);
  } catch {
    return structuredClone(fallback);
  }
}
function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}
function pad(n) { return String(n).padStart(2, "0"); }
function formatMs(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${pad(m)}:${pad(s)}`;
}
function formatMin(min) {
  return `${pad(Math.floor(min))}:${pad(Math.round((min % 1) * 60))}`;
}
function todayKey(d = new Date()) {
  return d.toISOString().slice(0, 10);
}
function minutesFromMs(ms) {
  return Math.round((ms / 60000) * 10) / 10;
}
function clampPlanDay(day) {
  return Math.min(MAX_PLAN_DAYS, Math.max(1, Number(day) || 1));
}

function completedTarget(session) {
  return session.outcome === "completed" || Number(session.durationMin) >= Number(session.targetMin);
}

function nextPlanDayFromHistory() {
  const completed = sessions.filter(completedTarget);
  const completedWithPlanDay = completed.filter(session => Number(session.planDay));
  if (completedWithPlanDay.length) {
    const latestCompletedDay = Math.max(...completedWithPlanDay.map(session => Number(session.planDay)));
    return clampPlanDay(latestCompletedDay + 1);
  }

  const completedDates = new Set(completed.map(session => session.dateKey));
  return clampPlanDay(completedDates.size + 1);
}

const COMPRESSED_21_DAY_PLAN = [
  { day: 1, targetMin: 5, easy: false },
  { day: 2, targetMin: 7, easy: false },
  { day: 3, targetMin: 9, easy: false },
  { day: 4, targetMin: 6, easy: true },
  { day: 5, targetMin: 12, easy: false },
  { day: 6, targetMin: 15, easy: false },
  { day: 7, targetMin: 18, easy: false },
  { day: 8, targetMin: 12, easy: true },
  { day: 9, targetMin: 22, easy: false },
  { day: 10, targetMin: 25, easy: false },
  { day: 11, targetMin: 28, easy: false },
  { day: 12, targetMin: 20, easy: true },
  { day: 13, targetMin: 32, easy: false },
  { day: 14, targetMin: 35, easy: false },
  { day: 15, targetMin: 40, easy: false },
  { day: 16, targetMin: 28, easy: true },
  { day: 17, targetMin: 45, easy: false },
  { day: 18, targetMin: 50, easy: false },
  { day: 19, targetMin: 35, easy: true },
  { day: 20, targetMin: 55, easy: false },
  { day: 21, targetMin: 60, easy: false }
];

function buildPlan(days = 21) {
  const goal = Number(settings.goalMin) || 60;
  const baseline = Number(settings.baselineMin) || 5;

  if (settings.speed === "compressed21" && baseline === 5 && goal === 60) {
    return COMPRESSED_21_DAY_PLAN.slice(0, days);
  }

  // Fallback adaptive plan for custom baselines/goals.
  const plan = [];
  const ratio = Math.pow(goal / baseline, 1 / 16);
  let current = baseline;
  for (let i = 1; i <= days; i++) {
    const isEasyDay = [4, 8, 12, 16, 19].includes(i);
    const target = isEasyDay ? Math.max(baseline, current * 0.7) : current;
    plan.push({
      day: i,
      targetMin: Math.min(goal, Math.round(target)),
      easy: isEasyDay
    });
    if (!isEasyDay) current = Math.min(goal, current * ratio + 0.75);
  }
  return plan;
}


function currentPlanDay() {
  return clampPlanDay(settings.currentDay);
}

function targetForToday() {
  const plan = buildPlan();
  const day = currentPlanDay();
  return plan[day - 1]?.targetMin || settings.baselineMin;
}

function daysBetween(dateKeyA, dateKeyB) {
  const a = new Date(`${dateKeyA}T00:00:00`);
  const b = new Date(`${dateKeyB}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

function lastCompletedSession() {
  return sessions.find(completedTarget) || null;
}

function missedDayRecommendation() {
  const last = lastCompletedSession();
  if (!last) {
    return {
      show: false,
      adjustedTarget: targetForToday(),
      message: ""
    };
  }

  const gap = Math.max(0, daysBetween(last.dateKey, todayKey()) - 1);
  const lastTarget = Number(last.targetMin) || Number(settings.baselineMin) || 5;
  const lastDuration = Number(last.durationMin) || lastTarget;
  const base = Math.max(1, Math.min(lastTarget, lastDuration));
  let adjustedTarget = targetForToday();
  let title = "";
  let detail = "";

  if (gap <= 0) {
    return { show: false, adjustedTarget, message: "" };
  }

  if (gap === 1) {
    title = "1 day missed";
    detail = "Continue with the next planned training session. No need to make up the missed day.";
    adjustedTarget = targetForToday();
  } else if (gap === 2) {
    title = "2 days missed";
    detail = "Repeat your last completed target before moving forward.";
    adjustedTarget = Math.round(lastTarget);
  } else if (gap <= 5) {
    title = `${gap} days missed`;
    detail = "Restart at about 70–80% of your last completed session, then rebuild.";
    adjustedTarget = Math.max(1, Math.round(base * 0.75));
  } else {
    title = `${gap} days missed`;
    detail = "Restart at about 50–60% of your best recent session, then rebuild.";
    const recentBest = sessions.slice(0, 8).reduce((m, s) => Math.max(m, Number(s.durationMin) || 0), base);
    adjustedTarget = Math.max(1, Math.round(recentBest * 0.55));
  }

  return {
    show: true,
    adjustedTarget,
    message: `<strong>${title}</strong>${detail} Suggested target today: ${formatMin(adjustedTarget)}.`
  };
}

function activeTargetForToday() {
  return missedDayRecommendation().adjustedTarget;
}

function updateUI() {
  const target = activeTargetForToday();
  $("targetText").textContent = formatMin(target);
  $("sessionText").textContent = `Session ${currentPlanDay()} of ${MAX_PLAN_DAYS}`;
  const advice = missedDayRecommendation();
  const adviceBox = $("missedDayAdvice");
  if (adviceBox) {
    adviceBox.hidden = !advice.show;
    adviceBox.innerHTML = advice.message;
  }
  $("timerDisplay").textContent = formatMs(currentElapsed());
  $("timerStatus").textContent = timer.running ? "Standing" : timer.elapsedMs ? "Paused" : "Ready";
  updateWakeLockStatus();
  $("startPauseBtn").textContent = timer.running ? "Pause" : (timer.elapsedMs ? "Resume" : "Start");
  $("finishBtn").disabled = !timer.running && !timer.elapsedMs;
  $("needSitBtn").disabled = !timer.elapsedMs && !timer.running;

  const progress = Math.min(1, currentElapsed() / (target * 60000));
  $("ring").style.setProperty("--progress", `${progress * 360}deg`);

  renderPlan();
  renderStats();
  renderHistory();
}

function currentElapsed() {
  if (!timer.running) return timer.elapsedMs;
  return timer.elapsedMs + (Date.now() - timer.startTs);
}

function startPause() {
  if (timer.running) {
    timer.elapsedMs = currentElapsed();
    timer.running = false;
    clearInterval(timer.interval);
    releaseWakeLock();
  } else {
    timer.running = true;
    timer.startTs = Date.now();
    timer.interval = setInterval(tick, 250);
    requestWakeLock();
    cue();
  }
  updateUI();
}

function tick() {
  const targetMs = activeTargetForToday() * 60000;
  const elapsed = currentElapsed();
  $("timerDisplay").textContent = formatMs(elapsed);
  $("ring").style.setProperty("--progress", `${Math.min(1, elapsed / targetMs) * 360}deg`);
  if (elapsed >= targetMs && timer.running) {
    timer.elapsedMs = elapsed;
    timer.running = false;
    clearInterval(timer.interval);
    releaseWakeLock();
    $("timerStatus").textContent = "Target reached";
    cue(true);
    openFinish("completed");
  }
}

function cue(long = false) {
  if (!settings.sound) return;
  try {
    if (navigator.vibrate) navigator.vibrate(long ? [150, 80, 150] : 60);
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    gain.gain.value = 0.04;
    osc.frequency.value = long ? 660 : 440;
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, long ? 220 : 110);
  } catch {}
}

async function requestWakeLock() {
  if (!settings.keepAwake || !wakeLock.supported || document.visibilityState !== "visible") {
    updateWakeLockStatus();
    return;
  }

  try {
    wakeLock.sentinel = await navigator.wakeLock.request("screen");
    wakeLock.lastError = "";
    wakeLock.sentinel.addEventListener("release", () => {
      wakeLock.sentinel = null;
      updateWakeLockStatus();
    });
  } catch (error) {
    wakeLock.sentinel = null;
    wakeLock.lastError = error?.name || "unavailable";
  }
  updateWakeLockStatus();
}

function releaseWakeLock() {
  if (!wakeLock.sentinel) {
    updateWakeLockStatus();
    return;
  }

  wakeLock.sentinel.release().catch(() => {}).finally(() => {
    wakeLock.sentinel = null;
    updateWakeLockStatus();
  });
}

function updateWakeLockStatus() {
  const status = $("wakeLockStatus");
  if (!status) return;

  const text = status.querySelector(".wake-text");
  const setStatus = (label, state, shortText) => {
    status.className = `wake-status ${state}`;
    status.setAttribute("aria-label", label);
    status.title = label;
    if (text) text.textContent = shortText;
  };

  if (!settings.keepAwake) {
    setStatus("Screen awake is off", "muted", "Off");
  } else if (timer.running && wakeLock.sentinel) {
    setStatus("Screen awake is on", "active", "Awake");
  } else if (timer.running && wakeLock.supported) {
    setStatus("Requesting screen wake lock", "pending", "Awake");
  } else if (timer.running) {
    setStatus("Screen wake lock is not supported here", "warning", "No lock");
  } else {
    setStatus("Screen awake during sessions", "muted", "Awake");
  }
}

function openFinish(defaultOutcome = "stopped") {
  if (timer.running) startPause();
  $("finishSummary").textContent = `Time: ${formatMs(currentElapsed())} / target ${formatMin(activeTargetForToday())}`;
  $("outcomeInput").value = defaultOutcome;
  $("finishDialog").showModal();
}

function saveSession() {
  const elapsed = currentElapsed();
  if (!elapsed) return;
  const now = new Date();
  const planDay = currentPlanDay();
  const targetMin = activeTargetForToday();
  const outcome = $("outcomeInput").value;
  const session = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    startedAt: now.toISOString(),
    dateKey: todayKey(now),
    planDay,
    durationMin: minutesFromMs(elapsed),
    targetMin,
    outcome,
    tags: Array.from(selectedTags),
    notes: $("notes").value.trim()
  };
  sessions.unshift(session);
  sessions = sessions.slice(0, 300);
  save("standSessions", sessions);
  if (completedTarget(session)) {
    settings.currentDay = clampPlanDay(planDay + 1);
  } else {
    settings.currentDay = planDay;
  }
  save("standSettings", settings);
  resetTimer();
  $("notes").value = "";
  selectedTags.clear();
  document.querySelectorAll("#tags button").forEach(b => b.classList.remove("active"));
  updateUI();
}

function resetTimer() {
  clearInterval(timer.interval);
  releaseWakeLock();
  timer = { running: false, startTs: null, elapsedMs: 0, interval: null };
}

function renderPlan() {
  const plan = buildPlan(21);
  const dayNow = currentPlanDay();
  $("planSummary").textContent = `Tap a session to set today’s target. Completed sessions advance; incomplete sessions repeat.`;

  $("planList").innerHTML = plan.map(p => `
    <button class="plan-day ${p.day === dayNow ? "selected" : ""}" type="button" data-day="${p.day}" aria-current="${p.day === dayNow ? "step" : "false"}" ${timer.running ? "disabled" : ""}>
      <small>${p.day}</small>
      <span>${p.easy ? "Easier consolidation" : "Standing practice"}</span>
      <strong>${formatMin(p.targetMin)}</strong>
    </button>
  `).join("");
}

function renderStats() {
  const best = sessions.reduce((m, s) => Math.max(m, s.durationMin || 0), 0);
  const last7Cutoff = Date.now() - 7 * 86400000;
  const last7 = sessions.filter(s => new Date(s.startedAt).getTime() >= last7Cutoff);
  const avg = last7.length ? last7.reduce((a, s) => a + s.durationMin, 0) / last7.length : 0;
  $("bestStat").textContent = formatMin(best);
  $("avgStat").textContent = formatMin(avg);
  $("sessionsStat").textContent = sessions.length;
  $("streakDays").textContent = streakCount();
}

function streakCount() {
  const days = new Set(sessions.map(s => s.dateKey));
  let streak = 0;
  let d = new Date();
  while (days.has(todayKey(d))) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

function renderHistory() {
  if (!sessions.length) {
    $("history").innerHTML = `<p class="safety">No sessions yet. Start with your current comfortable limit, even if that is only 5 minutes.</p>`;
    return;
  }
  $("history").innerHTML = sessions.slice(0, 12).map(s => `
    <div class="history-item">
      <strong>${s.planDay ? `Day ${s.planDay} · ` : ""}${formatMin(s.durationMin)} <small>/ ${formatMin(s.targetMin)}</small></strong>
      <span class="badge ${s.outcome}">${labelOutcome(s.outcome)}</span>
      <small>${new Date(s.startedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small>
      <small>${[...(s.tags || []), s.notes].filter(Boolean).join(" · ")}</small>
    </div>
  `).join("");
}

function labelOutcome(outcome) {
  return { completed: "completed", stopped: "stopped", sat: "sat/leaned" }[outcome] || outcome;
}

function recalcFromHistory() {
  const recent = sessions.slice(0, 5);
  if (!recent.length) return;
  const comfortable = recent
    .filter(s => !["dizzy", "pain"].some(t => (s.tags || []).includes(t)))
    .map(s => s.durationMin);
  if (comfortable.length) {
    const median = comfortable.sort((a,b)=>a-b)[Math.floor(comfortable.length / 2)];
    settings.baselineMin = Math.max(1, Math.round(median));
    save("standSettings", settings);
  }
  updateSettingsFields();
  updateUI();
}

function updateSettingsFields() {
  $("baselineInput").value = settings.baselineMin;
  $("goalInput").value = settings.goalMin;
  $("speedInput").value = settings.speed;
  $("soundInput").checked = settings.sound;
  $("keepAwakeInput").checked = settings.keepAwake !== false;
}

function setPlanDay(day) {
  if (timer.running) return;
  settings.currentDay = clampPlanDay(day);
  save("standSettings", settings);
  updateUI();
}

function exportData() {
  const data = {
    exportedAt: new Date().toISOString(),
    settings,
    sessions
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `standing-tracker-${todayKey()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

$("startPauseBtn").addEventListener("click", startPause);
$("finishBtn").addEventListener("click", () => openFinish(currentElapsed() >= activeTargetForToday() * 60000 ? "completed" : "stopped"));
$("needSitBtn").addEventListener("click", () => openFinish("sat"));
$("saveSessionBtn").addEventListener("click", saveSession);
$("settingsBtn").addEventListener("click", () => { updateSettingsFields(); $("settingsDialog").showModal(); });
$("saveSettingsBtn").addEventListener("click", () => {
  settings.baselineMin = Number($("baselineInput").value) || 5;
  settings.goalMin = Number($("goalInput").value) || 60;
  settings.speed = $("speedInput").value;
  settings.sound = $("soundInput").checked;
  settings.keepAwake = $("keepAwakeInput").checked;
  save("standSettings", settings);
  if (timer.running && settings.keepAwake) requestWakeLock();
  if (!settings.keepAwake) releaseWakeLock();
  updateUI();
});
$("recalcBtn").addEventListener("click", recalcFromHistory);
$("exportBtn").addEventListener("click", exportData);
$("planList").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-day]");
  if (!btn) return;
  setPlanDay(btn.dataset.day);
});
$("tags").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-tag]");
  if (!btn) return;
  const tag = btn.dataset.tag;
  if (selectedTags.has(tag)) {
    selectedTags.delete(tag);
    btn.classList.remove("active");
  } else {
    selectedTags.add(tag);
    btn.classList.add("active");
  }
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && timer.running) requestWakeLock();
});

updateUI();
