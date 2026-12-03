/* จิบน้ำ – Water reminder PWA (vanilla JS, data stored in localStorage) */
(() => {
  "use strict";

  // ---------- constants ----------
  const DRINKS = [
    { id: "water",  name: "น้ำเปล่า", icon: "💧", factor: 1 },
    { id: "tea",    name: "ชา",      icon: "🍵", factor: 0.9 },
    { id: "coffee", name: "กาแฟ",    icon: "☕", factor: 0.8 },
    { id: "milk",   name: "นม",      icon: "🥛", factor: 0.9 },
    { id: "juice",  name: "น้ำผลไม้", icon: "🧃", factor: 0.85 },
    { id: "soda",   name: "น้ำอัดลม", icon: "🥤", factor: 0.7 },
  ];
  const CUP_ICONS = ["🥃", "🥛", "🥤", "🍶"];
  const BOOSTS = { exercise: 500, hot: 300, sick: 300 };
  const BADGES = [
    { id: "first",   icon: "💧", name: "แก้วแรก" },
    { id: "goal",    icon: "🎯", name: "ถึงเป้าครั้งแรก" },
    { id: "streak3", icon: "🔥", name: "ต่อเนื่อง 3 วัน" },
    { id: "streak7", icon: "🏆", name: "ต่อเนื่อง 7 วัน" },
    { id: "early",   icon: "🌅", name: "จิบก่อน 7 โมง" },
    { id: "big",     icon: "🐳", name: "3 ลิตรในวันเดียว" },
    { id: "total10", icon: "🌊", name: "รวม 10 ลิตร" },
    { id: "total50", icon: "💎", name: "รวม 50 ลิตร" },
  ];
  const DEFAULTS = {
    name: "", weight: 60, autoGoal: true, goal: 2000,
    notify: false, interval: 60, wake: "07:00", sleep: "22:00",
    sound: true, vibrate: true, theme: "auto", cups: [150, 250, 350, 500],
    measureCap: 600, measureShape: "straight",
  };
  const CAP_PRESETS = [250, 350, 500, 600, 750, 1000, 1500];

  // ---------- storage ----------
  const KEY = "jibnam:v1";
  const fresh = () => ({ settings: { ...DEFAULTS }, logs: {}, goals: {}, boosts: {}, badges: [], lastReminder: 0, onboarded: false });
  let db;
  try {
    db = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY) || "{}"));
    db.settings = { ...DEFAULTS, ...db.settings };
  } catch { db = fresh(); }
  const save = () => localStorage.setItem(KEY, JSON.stringify(db));
  const S = () => db.settings;

  // ---------- helpers ----------
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const fmt = (n) => Math.round(n).toLocaleString("th-TH");
  const pad = (n) => String(n).padStart(2, "0");
  const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const keyToDate = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const timeToday = (t, base = new Date()) => { const [h, m] = t.split(":").map(Number); const d = new Date(base); d.setHours(h, m, 0, 0); return d; };
  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const autoGoalFor = (w) => Math.round((w * 33) / 50) * 50;
  const baseGoal = () => (S().autoGoal ? autoGoalFor(S().weight) : S().goal);
  const boostsFor = (k) => db.boosts[k] || [];
  const goalToday = () => baseGoal() + boostsFor(dayKey()).reduce((a, b) => a + (BOOSTS[b] || 0), 0);
  const goalFor = (k) => (k === dayKey() ? goalToday() : db.goals[k] || baseGoal());
  const entries = (k = dayKey()) => db.logs[k] || [];
  const totalFor = (k) => entries(k).reduce((a, e) => a + e.eff, 0);
  const hitDay = (k) => totalFor(k) >= goalFor(k);

  let currentDrink = "water";
  let currentDay = dayKey();

  // ---------- audio / haptics ----------
  let audioCtx;
  const unlockAudio = () => { if (!audioCtx) { try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch {} } };
  function playDrop(times = 1) {
    if (!S().sound || !audioCtx) return;
    for (let i = 0; i < times; i++) {
      const t = audioCtx.currentTime + i * 0.18;
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(900, t);
      o.frequency.exponentialRampToValueAtTime(300, t + 0.15);
      g.gain.setValueAtTime(0.25, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      o.connect(g).connect(audioCtx.destination);
      o.start(t); o.stop(t + 0.22);
    }
  }
  const buzz = (p) => { if (S().vibrate && navigator.vibrate) navigator.vibrate(p); };

  // ---------- toast / fx ----------
  let toastTimer;
  function toast(msg, ms = 2400) {
    const el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms);
  }
  function floatMl(text, x, y) {
    const el = document.createElement("div");
    el.className = "float-ml";
    el.textContent = text;
    el.style.left = `${x - 20}px`;
    el.style.top = `${y - 20}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }
  function confetti() {
    const box = $("#confetti");
    const colors = ["#38bdf8", "#22d3ee", "#fbbf24", "#f472b6", "#34d399", "#a78bfa"];
    for (let i = 0; i < 90; i++) {
      const c = document.createElement("i");
      c.style.left = Math.random() * 100 + "vw";
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = 1.8 + Math.random() * 1.8 + "s";
      c.style.animationDelay = Math.random() * 0.5 + "s";
      c.style.transform = `rotate(${Math.random() * 360}deg)`;
      box.appendChild(c);
      setTimeout(() => c.remove(), 4200);
    }
  }

  // ---------- core actions ----------
  function addDrink(ml, type = currentDrink, ev) {
    ml = Math.round(Number(ml));
    if (!ml || ml < 10 || ml > 3000) { toast("ใส่ปริมาณระหว่าง 10 – 3000 ml"); return; }
    const k = dayKey();
    const before = totalFor(k);
    const drink = DRINKS.find((d) => d.id === type) || DRINKS[0];
    (db.logs[k] ||= []).push({ t: Date.now(), ml, type: drink.id, eff: Math.round(ml * drink.factor) });
    db.goals[k] = goalToday();
    save();

    const goal = goalToday();
    const after = totalFor(k);
    playDrop();
    buzz(30);
    $("#orb").classList.remove("pulse"); void $("#orb").offsetWidth; $("#orb").classList.add("pulse");
    if (ev && ev.clientX) floatMl(`+${ml}`, ev.clientX, ev.clientY);
    if (before < goal && after >= goal) {
      confetti(); playDrop(3); buzz([60, 40, 60]);
      toast("🎉 เยี่ยมมาก! ดื่มน้ำครบเป้าวันนี้แล้ว", 3500);
    } else {
      toast(`${drink.icon} เพิ่ม ${fmt(ml)} ml แล้ว`);
    }
    checkBadges();
    renderAll();
  }

  function removeEntry(t) {
    const k = dayKey();
    db.logs[k] = entries(k).filter((e) => e.t !== t);
    save();
    renderAll();
  }

  // ---------- streaks / badges ----------
  function streakNow() {
    let n = 0;
    const d = new Date();
    if (!hitDay(dayKey(d))) d.setDate(d.getDate() - 1); // today still in progress
    while (hitDay(dayKey(d))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function bestStreak() {
    const keys = Object.keys(db.logs).filter((k) => entries(k).length).sort();
    let best = 0, run = 0, prev = null;
    for (const k of keys) {
      if (!hitDay(k)) { run = 0; prev = k; continue; }
      const consecutive = prev && (keyToDate(k) - keyToDate(prev)) / 864e5 === 1 && hitDay(prev);
      run = consecutive ? run + 1 : 1;
      best = Math.max(best, run);
      prev = k;
    }
    return best;
  }
  const totalAll = () => Object.keys(db.logs).reduce((a, k) => a + totalFor(k), 0);

  function checkBadges() {
    const has = new Set(db.badges);
    const earn = [];
    const k = dayKey();
    const today = entries(k);
    const total = totalAll();
    const best = Math.max(bestStreak(), streakNow());
    const cond = {
      first: total > 0,
      goal: Object.keys(db.logs).some(hitDay),
      streak3: best >= 3,
      streak7: best >= 7,
      early: today.some((e) => new Date(e.t).getHours() < 7),
      big: Object.keys(db.logs).some((d) => totalFor(d) >= 3000),
      total10: total >= 10000,
      total50: total >= 50000,
    };
    for (const b of BADGES) if (cond[b.id] && !has.has(b.id)) { db.badges.push(b.id); earn.push(b); }
    if (earn.length) {
      save();
      setTimeout(() => toast(`🏅 ได้เหรียญใหม่: ${earn.map((b) => b.icon + " " + b.name).join(", ")}`, 3500), 1200);
    }
  }

  // ---------- render: today ----------
  function moodFor(p) {
    if (p <= 0) return ["😴", "เริ่มวันใหม่ด้วยน้ำสักแก้วกันเถอะ"];
    if (p < 0.25) return ["🥵", "ร่างกายยังต้องการน้ำอีกเยอะเลย"];
    if (p < 0.5) return ["🙂", "ดีแล้ว จิบต่อไปเรื่อย ๆ นะ"];
    if (p < 0.75) return ["😊", "เกินครึ่งทางแล้ว เก่งมาก!"];
    if (p < 1) return ["😄", "อีกนิดเดียวก็ถึงเป้าแล้ว!"];
    return ["🤩", "สุดยอด! ร่างกายสดชื่นเต็มที่"];
  }
  function greet() {
    const h = new Date().getHours();
    const g = h < 5 ? "ราตรีสวัสดิ์" : h < 12 ? "อรุณสวัสดิ์" : h < 17 ? "สวัสดีตอนบ่าย" : h < 21 ? "สวัสดีตอนเย็น" : "ราตรีสวัสดิ์";
    return S().name ? `${g}, ${S().name} 👋` : `${g} 👋`;
  }

  function renderToday() {
    const k = dayKey();
    const goal = goalToday();
    const total = totalFor(k);
    const p = goal ? total / goal : 0;

    $("#greet").textContent = greet();
    $("#todayDate").textContent = new Date().toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long" });
    $("#streakNum").textContent = streakNow();
    $("#drunk").textContent = fmt(total);
    $("#goalText").textContent = fmt(goal);
    $("#percent").textContent = `${Math.round(p * 100)}%`;
    const [emoji, msg] = moodFor(p);
    $("#mood").textContent = emoji;
    $("#moodMsg").textContent = p >= 1 && total > goal * 1.6 ? "ดื่มเยอะมากแล้ว พักบ้างก็ได้นะ 😉" : msg;
    $("#waterGroup").style.transform = `translateY(${188 - Math.min(p, 1) * 196}px)`;
    $("#orb").classList.toggle("high", p > 0.55);

    // drink types
    $("#drinkTypes").innerHTML = DRINKS.map((d) =>
      `<button class="dtype ${d.id === currentDrink ? "active" : ""}" data-type="${d.id}">${d.icon} ${d.name}</button>`).join("");
    const cd = DRINKS.find((d) => d.id === currentDrink);
    $("#drinkHint").textContent = `${cd.name} นับ ${Math.round(cd.factor * 100)}%`;

    // cups
    $("#cups").innerHTML = S().cups.map((ml, i) =>
      `<button class="cup" data-ml="${ml}"><span>${CUP_ICONS[i] || "💧"}</span><b>${fmt(ml)}</b><small>ml</small></button>`).join("");

    // boosts
    const bs = boostsFor(k);
    $$(".boost").forEach((b) => b.classList.toggle("active", bs.includes(b.dataset.boost)));

    // log list
    const list = entries(k).slice().reverse();
    $("#undoBtn").disabled = !list.length;
    $("#logList").innerHTML = list.length
      ? list.map((e) => {
          const d = DRINKS.find((x) => x.id === e.type) || DRINKS[0];
          const extra = e.eff !== e.ml ? ` · นับ ${fmt(e.eff)} ml` : "";
          return `<li><div class="log-icon">${d.icon}</div>
            <div class="log-main"><b>${d.name} ${fmt(e.ml)} ml</b><small>${hhmm(new Date(e.t))} น.${extra}</small></div>
            <button class="log-del" data-t="${e.t}" aria-label="ลบ">✕</button></li>`;
        }).join("")
      : `<li class="empty">ยังไม่มีบันทึก แตะแก้วด้านบนเพื่อเริ่มดื่ม 💦</li>`;

    renderNextReminder();
  }

  // ---------- reminders ----------
  function activeWindow(now = new Date()) {
    const start = timeToday(S().wake, now);
    let end = timeToday(S().sleep, now);
    if (end <= start) end = new Date(end.getTime() + 864e5); // sleep after midnight
    return { start, end };
  }
  function nextReminderAt(now = new Date()) {
    const { start, end } = activeWindow(now);
    const iv = S().interval * 60000;
    const lastDrink = entries().length ? entries().at(-1).t : 0;
    const anchor = Math.max(lastDrink, db.lastReminder, start.getTime());
    let next = new Date(anchor + iv);
    if (now < start) next = start;
    if (next > end) {
      const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1);
      return { at: timeToday(S().wake, tomorrow), tomorrow: true };
    }
    return { at: next, tomorrow: false };
  }
  function renderNextReminder() {
    const box = $("#nextReminder");
    const txt = $("#nextReminderText");
    const perm = "Notification" in window ? Notification.permission : "unsupported";
    box.classList.remove("on");
    if (!S().notify) { txt.textContent = "ยังไม่ได้เปิดการแจ้งเตือน · แตะเพื่อตั้งค่า"; return; }
    if (perm !== "granted") { txt.textContent = "ยังไม่ได้รับสิทธิ์แจ้งเตือน · แตะเพื่อตั้งค่า"; return; }
    if (totalFor(dayKey()) >= goalToday()) { txt.textContent = "ครบเป้าแล้ว วันนี้พักการเตือนได้ 🎉"; return; }
    const { at, tomorrow } = nextReminderAt();
    const mins = Math.max(0, Math.round((at - Date.now()) / 60000));
    box.classList.add("on");
    txt.textContent = tomorrow
      ? `เตือนครั้งถัดไปพรุ่งนี้ ${hhmm(at)} น.`
      : `เตือนครั้งถัดไป ${hhmm(at)} น. (อีก ${mins} นาที)`;
  }

  const REMIND_MSGS = [
    "ได้เวลาจิบน้ำแล้ว 💧", "ร่างกายต้องการน้ำนะ ดื่มสักแก้วกัน 🥤",
    "พักสายตา แล้วไปดื่มน้ำกันเถอะ 👀💦", "น้ำหนึ่งแก้ว = สมองสดชื่น 🧠✨", "อย่าลืมดื่มน้ำนะ! 🐳",
  ];
  async function showReminder(test = false) {
    const left = Math.max(0, goalToday() - totalFor(dayKey()));
    const title = REMIND_MSGS[Math.floor(Math.random() * REMIND_MSGS.length)];
    const body = test ? "นี่คือการแจ้งเตือนทดสอบ ✅" : `อีก ${fmt(left)} ml จะถึงเป้าวันนี้`;
    const cup = S().cups[1] || 250;
    const opts = {
      body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "jibnam-reminder", renotify: true,
      vibrate: S().vibrate ? [200, 100, 200] : undefined,
      data: { ml: cup },
      actions: [{ action: "drink", title: `ดื่มแล้ว ${cup} ml` }, { action: "snooze", title: "อีก 10 นาที" }],
    };
    playDrop(2);
    buzz([200, 100, 200]);
    try {
      const reg = "serviceWorker" in navigator && (await navigator.serviceWorker.getRegistration());
      if (reg) await reg.showNotification(title, opts);
      else new Notification(title, { body, icon: opts.icon });
    } catch {
      toast(`${title} – ${body}`, 4000);
    }
    if (document.visibilityState === "visible") toast(`${title}`, 3500);
  }

  function tick() {
    if (dayKey() !== currentDay) { currentDay = dayKey(); renderAll(); }
    renderNextReminder();
    if (!S().notify || !("Notification" in window) || Notification.permission !== "granted") return;
    if (totalFor(dayKey()) >= goalToday()) return;
    const now = new Date();
    const { start, end } = activeWindow(now);
    if (now < start || now > end) return;
    const { at, tomorrow } = nextReminderAt(now);
    if (!tomorrow && now >= at) {
      db.lastReminder = Date.now();
      save();
      showReminder();
    }
  }

  async function enableNotify(on) {
    if (!on) { S().notify = false; save(); renderSettings(); renderNextReminder(); return; }
    if (!("Notification" in window)) {
      toast(isIOS() ? "บน iPhone ต้องเพิ่มแอพลงหน้าจอโฮมก่อน จึงจะแจ้งเตือนได้" : "เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน", 4000);
      $("#setNotify").checked = false;
      return;
    }
    const perm = await Notification.requestPermission();
    S().notify = perm === "granted";
    if (perm === "granted") { db.lastReminder = Date.now(); toast("เปิดการแจ้งเตือนแล้ว 🔔"); }
    else toast("ไม่ได้รับอนุญาต ลองเปิดสิทธิ์แจ้งเตือนในการตั้งค่าเบราว์เซอร์", 4000);
    save(); renderSettings(); renderNextReminder();
  }

  // Calendar export: recurring daily events with alarms (works even when the app is closed)
  function exportIcs() {
    const { start, end } = activeWindow();
    const iv = S().interval;
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Jibnam//Water Reminder//TH", "CALSCALE:GREGORIAN", "X-WR-CALNAME:จิบน้ำ"];
    let i = 0;
    for (let t = new Date(start); t < end; t = new Date(t.getTime() + iv * 60000), i++) {
      const dt = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}T${pad(t.getHours())}${pad(t.getMinutes())}00`;
      lines.push(
        "BEGIN:VEVENT", `UID:jibnam-${stamp}-${i}@jibnam.app`, `DTSTAMP:${stamp}`,
        `DTSTART:${dt}`, "DURATION:PT5M", "RRULE:FREQ=DAILY", "SUMMARY:💧 ได้เวลาดื่มน้ำ",
        "DESCRIPTION:จิบน้ำสักแก้ว แล้วกดบันทึกในแอพจิบน้ำ", "TRANSP:TRANSPARENT",
        "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:ได้เวลาดื่มน้ำ", "TRIGGER:PT0M", "END:VALARM", "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    download(new Blob([lines.join("\r\n")], { type: "text/calendar" }), "jibnam-reminders.ics");
    toast(`ส่งออก ${i} การเตือนต่อวันแล้ว เปิดไฟล์เพื่อเพิ่มลงปฏิทิน`, 4000);
  }

  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------- render: stats ----------
  function renderStats() {
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return d; });
    const data = days.map((d) => { const k = dayKey(d); return { d, k, v: totalFor(k), g: goalFor(k) }; });
    const max = Math.max(...data.map((x) => Math.max(x.v, x.g)), 1) * 1.1;
    const today = dayKey();

    const goalPct = (goalToday() / max) * 100;
    $("#chart").innerHTML =
      `<div class="plot"><div class="goal-line" style="bottom:${goalPct}%"><span>เป้า ${fmt(goalToday())}</span></div>` +
      data.map((x) => `<div class="bar-wrap">
          <span class="bar-val">${x.v ? (x.v / 1000).toFixed(1) + "L" : ""}</span>
          <div class="bar ${x.v >= x.g ? "hit" : ""} ${x.k === today ? "today" : ""}" style="height:0" data-h="${(x.v / max) * 100}"></div>
        </div>`).join("") +
      `</div><div class="bar-labels">${data.map((x) => `<span>${x.d.toLocaleDateString("th-TH", { weekday: "short" })}</span>`).join("")}</div>`;
    requestAnimationFrame(() => requestAnimationFrame(() =>
      $$("#chart .bar").forEach((b) => { b.style.height = `${b.dataset.h}%`; })));

    const logged = data.filter((x) => x.v > 0);
    $("#statAvg").textContent = fmt(logged.length ? logged.reduce((a, x) => a + x.v, 0) / logged.length : 0);
    $("#statHit").textContent = `${data.filter((x) => x.v > 0 && x.v >= x.g).length}/7`;
    $("#statBest").textContent = Math.max(bestStreak(), streakNow());
    $("#statTotal").textContent = (totalAll() / 1000).toLocaleString("th-TH", { maximumFractionDigits: 1 });

    const hrs = Array(24).fill(0);
    entries().forEach((e) => { hrs[new Date(e.t).getHours()] += e.eff; });
    const hmax = Math.max(...hrs, 1);
    $("#hours").innerHTML = hrs.map((v, h) =>
      `<div class="${v ? "has" : ""}" style="height:${v ? Math.max(12, (v / hmax) * 100) : 6}%" title="${pad(h)}:00 · ${fmt(v)} ml"></div>`).join("");

    const got = new Set(db.badges);
    $("#badgeCount").textContent = `${got.size}/${BADGES.length}`;
    $("#badges").innerHTML = BADGES.map((b) =>
      `<div class="badge ${got.has(b.id) ? "got" : ""}"><div class="b-icon">${b.icon}</div>${b.name}</div>`).join("");
  }

  // ---------- render: settings ----------
  function renderSettings() {
    const s = S();
    $("#setName").value = s.name;
    $("#setWeight").value = s.weight;
    $("#setAutoGoal").checked = s.autoGoal;
    $("#setGoal").value = baseGoal();
    $("#setGoal").disabled = s.autoGoal;
    $("#setNotify").checked = s.notify && "Notification" in window && Notification.permission === "granted";
    $("#setInterval").value = String(s.interval);
    $("#setWake").value = s.wake;
    $("#setSleep").value = s.sleep;
    $("#setSound").checked = s.sound;
    $("#setVibrate").checked = s.vibrate;
    $$("#themeSeg button").forEach((b) => b.classList.toggle("active", b.dataset.theme === s.theme));
    $("#cupEdit").innerHTML = s.cups.map((ml, i) =>
      `<input type="number" inputmode="numeric" min="10" max="3000" value="${ml}" data-i="${i}" aria-label="แก้วที่ ${i + 1}" />`).join("");

    let status = "ต้องอนุญาตการแจ้งเตือนในเบราว์เซอร์";
    if (!("Notification" in window)) status = isIOS() ? "iPhone: เพิ่มลงหน้าจอโฮมก่อน (iOS 16.4+)" : "เบราว์เซอร์นี้ไม่รองรับ";
    else if (Notification.permission === "denied") status = "ถูกบล็อกอยู่ เปิดได้ในการตั้งค่าเบราว์เซอร์";
    else if (Notification.permission === "granted") status = "อนุญาตแล้ว";
    $("#notifyStatus").textContent = status;
  }

  function applyTheme() {
    const t = S().theme;
    const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.querySelector('meta[name="theme-color"]').content = dark ? "#061226" : "#0ea5e9";
  }

  function renderAll() { renderToday(); if ($("#page-stats").classList.contains("active")) renderStats(); }

  // ---------- navigation ----------
  function showPage(name) {
    $$(".page").forEach((p) => p.classList.toggle("active", p.id === `page-${name}`));
    $$(".tab").forEach((t) => t.classList.toggle("active", t.dataset.page === name));
    if (name === "stats") renderStats();
    if (name === "settings") renderSettings();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;

  // ---------- events ----------
  document.addEventListener("pointerdown", unlockAudio, { once: true });

  $(".tabbar").addEventListener("click", (e) => { const t = e.target.closest(".tab"); if (t) showPage(t.dataset.page); });
  $("#cups").addEventListener("click", (e) => { const c = e.target.closest(".cup"); if (c) addDrink(c.dataset.ml, currentDrink, e); });
  $("#drinkTypes").addEventListener("click", (e) => {
    const b = e.target.closest(".dtype");
    if (b) { currentDrink = b.dataset.type; renderToday(); }
  });
  $("#addCustom").addEventListener("click", (e) => { addDrink($("#customMl").value, currentDrink, e); $("#customMl").value = ""; });
  $("#customMl").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#addCustom").click(); });
  $("#logList").addEventListener("click", (e) => { const b = e.target.closest(".log-del"); if (b) removeEntry(Number(b.dataset.t)); });
  $("#undoBtn").addEventListener("click", () => {
    const list = entries();
    if (list.length) { removeEntry(list.at(-1).t); toast("ย้อนกลับรายการล่าสุดแล้ว"); }
  });
  $$(".boost").forEach((b) => b.addEventListener("click", () => {
    const k = dayKey();
    const list = new Set(boostsFor(k));
    list.has(b.dataset.boost) ? list.delete(b.dataset.boost) : list.add(b.dataset.boost);
    db.boosts[k] = [...list];
    db.goals[k] = goalToday();
    save(); renderToday();
    toast(`เป้าวันนี้: ${fmt(goalToday())} ml`);
  }));
  $("#nextReminder").addEventListener("click", () => showPage("settings"));

  // settings inputs
  const bind = (sel, ev, fn) => $(sel).addEventListener(ev, (e) => { fn(e.target); save(); renderToday(); });
  bind("#setName", "input", (el) => { S().name = el.value.trim(); });
  bind("#setWeight", "change", (el) => {
    const w = Number(el.value);
    if (w >= 20 && w <= 250) S().weight = w; else el.value = S().weight;
    $("#setGoal").value = baseGoal();
  });
  bind("#setAutoGoal", "change", (el) => {
    if (!el.checked) S().goal = baseGoal();
    S().autoGoal = el.checked;
    renderSettings();
  });
  bind("#setGoal", "change", (el) => {
    const g = Number(el.value);
    if (g >= 500 && g <= 6000) S().goal = Math.round(g); else el.value = S().goal;
  });
  bind("#setInterval", "change", (el) => { S().interval = Number(el.value); });
  bind("#setWake", "change", (el) => { if (el.value) S().wake = el.value; });
  bind("#setSleep", "change", (el) => { if (el.value) S().sleep = el.value; });
  bind("#setSound", "change", (el) => { S().sound = el.checked; if (el.checked) { unlockAudio(); playDrop(); } });
  bind("#setVibrate", "change", (el) => { S().vibrate = el.checked; buzz(80); });
  $("#setNotify").addEventListener("change", (e) => enableNotify(e.target.checked));
  $("#cupEdit").addEventListener("change", (e) => {
    const i = Number(e.target.dataset.i);
    const v = Math.round(Number(e.target.value));
    if (v >= 10 && v <= 3000) { S().cups[i] = v; save(); renderToday(); } else e.target.value = S().cups[i];
  });
  $("#themeSeg").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    S().theme = b.dataset.theme; save(); applyTheme(); renderSettings();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);

  $("#testNotify").addEventListener("click", async () => {
    unlockAudio();
    if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
    if ("Notification" in window && Notification.permission === "granted") showReminder(true);
    else { playDrop(2); buzz([200, 100, 200]); toast("💧 ได้เวลาจิบน้ำแล้ว (แจ้งเตือนในแอพ เพราะยังไม่ได้รับสิทธิ์)", 3500); }
  });
  $("#exportIcs").addEventListener("click", exportIcs);

  $("#exportData").addEventListener("click", () => {
    download(new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }), `jibnam-backup-${dayKey()}.json`);
  });
  $("#importData").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (typeof data !== "object" || !data.settings || typeof data.logs !== "object") throw new Error("bad");
      db = Object.assign(fresh(), data);
      db.settings = { ...DEFAULTS, ...data.settings };
      save(); applyTheme(); renderSettings(); renderAll();
      toast("นำเข้าข้อมูลเรียบร้อย ✅");
    } catch { toast("ไฟล์ไม่ถูกต้อง"); }
    e.target.value = "";
  });
  $("#resetData").addEventListener("click", () => {
    if (!confirm("ลบข้อมูลทั้งหมด รวมถึงประวัติและเหรียญรางวัล?")) return;
    db = fresh(); db.onboarded = true; save();
    applyTheme(); renderSettings(); renderAll();
    toast("ลบข้อมูลแล้ว");
  });

  // ---------- measure water from a photo ----------
  // Line positions are % of the image height. Volume = capacity × filled fraction.
  const M = { top: 15, water: 50, bottom: 88, manual: null, url: null, drag: null };
  const MIN_GAP = 3;

  // Fraction of full volume at relative height h (0 = bottom, 1 = full line).
  // "flared" models a cup whose rim is 1.35× wider than its base (cone frustum).
  function fillFraction(h, shape) {
    h = Math.min(1, Math.max(0, h));
    if (shape !== "flared") return h;
    const r0 = 1, r1 = 1.35, r = r0 + (r1 - r0) * h;
    return (h * (r0 * r0 + r0 * r + r * r)) / (r0 * r0 + r0 * r1 + r1 * r1);
  }
  const measuredFraction = () => fillFraction((M.bottom - M.water) / (M.bottom - M.top), S().measureShape);
  const measuredMl = () => (M.manual ?? Math.round((S().measureCap * measuredFraction()) / 5) * 5);

  function renderMeasure() {
    $$("#mStage .m-line").forEach((el) => { el.style.top = `${M[el.dataset.line]}%`; });
    $("#mFill").style.top = `${M.water}%`;
    $("#mFill").style.height = `${M.bottom - M.water}%`;
    $("#mCaps").innerHTML = CAP_PRESETS.map((c) =>
      `<button data-cap="${c}" class="${c === S().measureCap ? "active" : ""}">${fmt(c)}</button>`).join("");
    $("#mCap").value = CAP_PRESETS.includes(S().measureCap) ? "" : S().measureCap;
    $$("#mShape button").forEach((b) => b.classList.toggle("active", b.dataset.shape === S().measureShape));
    const ml = measuredMl();
    $("#mMl").textContent = fmt(ml);
    $("#mPct").textContent = M.manual != null ? "ปรับเองแล้ว" : `${Math.round(measuredFraction() * 100)}% ของภาชนะ`;
    $("#mSave").disabled = ml < 10;
  }

  function openMeasure(file) {
    if (!file || !file.type.startsWith("image/")) { toast("กรุณาเลือกไฟล์รูปภาพ"); return; }
    if (M.url) URL.revokeObjectURL(M.url);
    M.url = URL.createObjectURL(file);
    Object.assign(M, { top: 15, water: 50, bottom: 88, manual: null });
    $("#mImg").src = M.url;
    $("#measure").hidden = false;
    document.body.style.overflow = "hidden";
    renderMeasure();
  }
  function closeMeasure() {
    $("#measure").hidden = true;
    document.body.style.overflow = "";
    $("#mImg").removeAttribute("src");
    if (M.url) { URL.revokeObjectURL(M.url); M.url = null; }
  }

  const stageY = (e) => {
    const r = $("#mStage").getBoundingClientRect();
    return Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
  };
  function moveLine(line, y) {
    if (line === "top") M.top = Math.min(y, M.bottom - MIN_GAP);
    if (line === "bottom") M.bottom = Math.max(y, M.top + MIN_GAP);
    M.water = Math.min(Math.max(line === "water" ? y : M.water, M.top), M.bottom);
    M.manual = null;
    renderMeasure();
  }
  $("#mStage").addEventListener("pointerdown", (e) => {
    const y = stageY(e);
    // grab the closest line to where the finger touched
    M.drag = ["top", "water", "bottom"].reduce((a, b) => (Math.abs(M[b] - y) < Math.abs(M[a] - y) ? b : a));
    $(`.m-line[data-line="${M.drag}"]`).classList.add("active");
    $("#mStage").setPointerCapture(e.pointerId);
    moveLine(M.drag, y);
    e.preventDefault();
  });
  $("#mStage").addEventListener("pointermove", (e) => { if (M.drag) moveLine(M.drag, stageY(e)); });
  const endDrag = () => { if (M.drag) $(`.m-line[data-line="${M.drag}"]`).classList.remove("active"); M.drag = null; };
  $("#mStage").addEventListener("pointerup", endDrag);
  $("#mStage").addEventListener("pointercancel", endDrag);

  ["#photoCam", "#photoPick"].forEach((sel) => $(sel).addEventListener("change", (e) => {
    openMeasure(e.target.files[0]);
    e.target.value = "";
  }));
  $("#mClose").addEventListener("click", closeMeasure);
  $("#measure").addEventListener("click", (e) => { if (e.target.id === "measure") closeMeasure(); });
  $("#mCaps").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    S().measureCap = Number(b.dataset.cap); M.manual = null; save(); renderMeasure();
  });
  $("#mCap").addEventListener("change", (e) => {
    const v = Math.round(Number(e.target.value));
    if (v >= 50 && v <= 5000) { S().measureCap = v; M.manual = null; save(); }
    else if (e.target.value) toast("ความจุต้องอยู่ระหว่าง 50 – 5000 ml");
    renderMeasure();
  });
  $("#mShape").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    S().measureShape = b.dataset.shape; M.manual = null; save(); renderMeasure();
  });
  $("#mMinus").addEventListener("click", () => { M.manual = Math.max(0, measuredMl() - 10); renderMeasure(); });
  $("#mPlus").addEventListener("click", () => { M.manual = Math.min(3000, measuredMl() + 10); renderMeasure(); });
  $("#mSave").addEventListener("click", (e) => {
    const ml = measuredMl();
    closeMeasure();
    addDrink(ml, currentDrink, e);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#measure").hidden) closeMeasure(); });

  // install
  let deferredPrompt;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; $("#installBtn").hidden = false; });
  if (isIOS() && !isStandalone()) { $("#installBtn").hidden = false; }
  $("#installBtn").addEventListener("click", async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice;
      deferredPrompt = null; $("#installBtn").hidden = true;
    } else if (isIOS()) {
      toast("กดปุ่ม แชร์ ⬆️ ใน Safari แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”", 5000);
    }
  });

  // onboarding
  function onboarding() {
    if (db.onboarded) return;
    $("#onboard").hidden = false;
    const upd = () => {
      const w = Number($("#obWeight").value);
      $("#obGoal").textContent = `เป้าหมาย: ${fmt(w >= 20 && w <= 250 ? autoGoalFor(w) : 2000)} ml/วัน`;
    };
    $("#obWeight").addEventListener("input", upd);
    $("#obStart").addEventListener("click", () => {
      const w = Number($("#obWeight").value);
      S().name = $("#obName").value.trim();
      if (w >= 20 && w <= 250) S().weight = w;
      db.onboarded = true; save();
      $("#onboard").hidden = true;
      renderAll();
      toast("พร้อมแล้ว! ไปเปิดการแจ้งเตือนในหน้าตั้งค่าได้เลย 🔔", 3500);
    });
  }

  // service worker + messages from notification actions
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.type === "drink") addDrink(e.data.ml, "water");
      if (e.data?.type === "snooze") { db.lastReminder = Date.now() - (S().interval - 10) * 60000; save(); renderNextReminder(); }
    });
  }
  // opened from a notification action while the app was closed
  const params = new URLSearchParams(location.search);
  if (params.has("drink")) { addDrink(Number(params.get("drink")) || 250, "water"); history.replaceState(null, "", location.pathname); }
  if (params.has("snooze")) { db.lastReminder = Date.now() - (S().interval - 10) * 60000; save(); history.replaceState(null, "", location.pathname); }

  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") tick(); });

  // ---------- boot ----------
  applyTheme();
  renderAll();
  onboarding();
  setInterval(tick, 20000);
  tick();
})();
