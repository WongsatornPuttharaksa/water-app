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
    measureCap: 600, measureShape: "straight", aiModel: "gemini-flash-lite-latest",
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

  // Compares what you've drunk with an even pace from wake-up to bedtime.
  function renderPace(total, goal) {
    const el = $("#pace");
    const now = new Date();
    const { start, end } = activeWindow(now);
    if (total >= goal || now < start || now > end) { el.hidden = true; return; }
    const expected = round5(goal * ((now - start) / (end - start)));
    const behind = expected - total;
    el.hidden = false;
    if (behind <= 100) {
      el.className = "pace ok";
      el.textContent = `📈 ดื่มได้ตามแผน (ตอนนี้ควรได้ประมาณ ${fmt(expected)} ml)`;
    } else {
      el.className = "pace behind";
      el.textContent = `⏳ ช้ากว่าแผน ${fmt(behind)} ml ตอนนี้ควรดื่มได้ประมาณ ${fmt(expected)} ml แล้ว`;
    }
  }
  const round5 = (n) => Math.round(n / 5) * 5;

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
    renderPace(total, goal);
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
    renderAiSettings();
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
    localStorage.removeItem("jibnam:aikey");
    applyTheme(); renderSettings(); renderAll();
    toast("ลบข้อมูลแล้ว");
  });

  // ---------- measure water from a photo (AI or manual lines) ----------
  // Line positions are % of the image height (0 = top of photo).
  // mode "before": amount in container. mode "after": photo of what is left, logs before − after.
  const M = {
    top: 15, water: 50, bottom: 88, cap: 600, shape: "straight", type: "water",
    ai: null, manual: null, mode: "before", beforeMl: 0, url: null, drag: null, req: 0, busy: false,
  };
  const MIN_GAP = 3;

  // Fraction of full volume at relative height h (0 = bottom, 1 = full line).
  // "flared" models a cup whose rim is 1.35× wider than its base (cone frustum).
  function fillFraction(h, shape) {
    h = Math.min(1, Math.max(0, h));
    if (shape !== "flared") return h;
    const r0 = 1, r1 = 1.35, r = r0 + (r1 - r0) * h;
    return (h * (r0 * r0 + r0 * r + r * r)) / (r0 * r0 + r0 * r1 + r1 * r1);
  }
  const lineFraction = () => fillFraction((M.bottom - M.water) / (M.bottom - M.top), M.shape);
  const containerMl = () => (M.ai != null ? M.ai : round5(M.cap * lineFraction()));
  const outputMl = () => (M.manual != null ? M.manual
    : M.mode === "after" ? Math.max(0, M.beforeMl - containerMl()) : containerMl());

  function renderMeasure() {
    $$("#mStage .m-line").forEach((el) => { el.style.top = `${M[el.dataset.line]}%`; });
    $("#mFill").style.top = `${M.water}%`;
    $("#mFill").style.height = `${M.bottom - M.water}%`;
    $("#mCaps").innerHTML = CAP_PRESETS.map((c) =>
      `<button data-cap="${c}" class="${c === M.cap ? "active" : ""}">${fmt(c)}</button>`).join("");
    $("#mCap").value = CAP_PRESETS.includes(M.cap) ? "" : M.cap;
    $$("#mShape button").forEach((b) => b.classList.toggle("active", b.dataset.shape === M.shape));
    $("#mDrinks").innerHTML = DRINKS.map((d) =>
      `<button data-type="${d.id}" class="${d.id === M.type ? "active" : ""}">${d.icon} ${d.name}</button>`).join("");

    const after = M.mode === "after";
    $("#beforeBox").hidden = !after;
    if (after) $("#beforeBox").innerHTML = `ก่อนดื่ม <b>${fmt(M.beforeMl)} ml</b> → เหลือ <b>${M.busy ? "…" : fmt(containerMl()) + " ml"}</b>`;
    $("#mLabel").textContent = after ? "ดื่มไป" : "ปริมาณในภาชนะ";
    $("#mAfterBtn").hidden = after;

    const ml = outputMl();
    $("#mMl").textContent = M.busy ? "…" : fmt(ml);
    $("#mPct").textContent = M.busy ? "AI กำลังวิเคราะห์"
      : M.manual != null ? "ปรับเองแล้ว"
      : M.ai != null ? "ประเมินโดย AI"
      : `${Math.round(lineFraction() * 100)}% ของภาชนะ`;
    $("#mSave").disabled = M.busy || ml < 10;
  }

  function setAiBox(html, kind = "") {
    const box = $("#aiBox");
    box.hidden = !html;
    box.className = `ai-box ${kind}`;
    box.innerHTML = html || "";
  }

  function openMeasure(file, mode = "before") {
    if (!file || !file.type.startsWith("image/")) { toast("กรุณาเลือกไฟล์รูปภาพ"); return; }
    if (M.url) URL.revokeObjectURL(M.url);
    M.url = URL.createObjectURL(file);
    const keepContainer = mode === "after";
    Object.assign(M, { top: 15, water: 50, bottom: 88, ai: null, manual: null, mode, drag: null });
    if (!keepContainer) Object.assign(M, { cap: S().measureCap, shape: S().measureShape, type: currentDrink, beforeMl: 0 });
    $("#mImg").src = M.url;
    $("#measure").hidden = false;
    $(".measure-box").scrollTop = 0;
    document.body.style.overflow = "hidden";

    if (aiKey()) runAi(file);
    else {
      M.busy = false;
      setAiBox(`🤖 อยากให้ AI วัดให้อัตโนมัติ? ใส่ Gemini API key ได้ที่ <button class="link" id="aiGoSettings">ตั้งค่า</button>`, "tip");
      $("#mHelp").hidden = false;
    }
    renderMeasure();
  }
  function closeMeasure() {
    M.req++; // ignore any AI answer still in flight
    M.busy = false;
    $("#measure").hidden = true;
    document.body.style.overflow = "";
    $("#mImg").removeAttribute("src");
    if (M.url) { URL.revokeObjectURL(M.url); M.url = null; }
  }

  async function runAi(file) {
    const req = ++M.req;
    M.busy = true;
    $("#mHelp").hidden = true;
    setAiBox(`<span class="spinner"></span> AI กำลังดูรูป…`, "loading");
    renderMeasure();
    try {
      const r = await analyzeWithAi(file, M.mode === "after" ? { cap: M.cap } : null);
      if (req !== M.req) return;
      M.busy = false;
      if (!r.is_container) {
        setAiBox(`🤔 AI ไม่เห็นแก้วหรือขวดในรูปนี้ ${r.note ? `<small>${escapeHtml(r.note)}</small>` : ""}ลองถ่ายใหม่ หรือลากเส้นเองด้านล่าง`, "warn");
        $("#mHelp").hidden = false;
        renderMeasure();
        return;
      }
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));
      const top = clamp(r.top_y, 0, 97), bottom = clamp(r.bottom_y, top + MIN_GAP, 100);
      Object.assign(M, { top, bottom, water: clamp(r.water_y, top, bottom) });
      if (M.mode !== "after" && r.capacity_ml >= 50 && r.capacity_ml <= 5000) M.cap = round5(r.capacity_ml);
      if (r.shape === "flared" || r.shape === "straight") M.shape = r.shape;
      if (M.mode !== "after" && DRINKS.some((d) => d.id === r.drink_type)) M.type = r.drink_type;
      M.ai = round5(clamp(r.water_ml, 0, 5000));
      const conf = { high: "มั่นใจสูง", medium: "มั่นใจปานกลาง", low: "ไม่ค่อยมั่นใจ" }[r.confidence] || "";
      const drink = DRINKS.find((d) => d.id === r.drink_type);
      setAiBox(
        `🤖 <b>${escapeHtml(r.container || "ภาชนะ")}</b>${drink ? ` · ${drink.icon} ${drink.name}` : ""}` +
        `<span class="conf ${r.confidence}">${conf}</span>` +
        (r.note ? `<small>${escapeHtml(r.note)}</small>` : "") +
        `<small class="muted">ไม่ตรง? ลากเส้นหรือกด −/+ ปรับได้</small>`,
        r.confidence === "low" ? "warn" : "ok");
      $("#mHelp").hidden = true;
      buzz(20);
    } catch (err) {
      if (req !== M.req) return;
      M.busy = false;
      setAiBox(`⚠️ ${escapeHtml(err.message)}<small>ลากเส้นเองด้านล่างแทนได้</small>`, "warn");
      $("#mHelp").hidden = false;
    }
    renderMeasure();
  }

  const stageY = (e) => {
    const r = $("#mStage").getBoundingClientRect();
    return Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100));
  };
  function moveLine(line, y) {
    if (line === "top") M.top = Math.min(y, M.bottom - MIN_GAP);
    if (line === "bottom") M.bottom = Math.max(y, M.top + MIN_GAP);
    M.water = Math.min(Math.max(line === "water" ? y : M.water, M.top), M.bottom);
    M.ai = null; M.manual = null; // the user is correcting: switch to line-based calculation
    renderMeasure();
  }
  $("#mStage").addEventListener("pointerdown", (e) => {
    if (M.busy) return;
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
    openMeasure(e.target.files[0], "before");
    e.target.value = "";
  }));
  $("#photoAfter").addEventListener("change", (e) => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    M.beforeMl = outputMl(); // what was in the container before drinking
    openMeasure(f, "after");
  });
  $("#mClose").addEventListener("click", closeMeasure);
  $("#measure").addEventListener("click", (e) => {
    if (e.target.id === "measure") closeMeasure();
    if (e.target.id === "aiGoSettings") { closeMeasure(); showPage("settings"); setTimeout(() => $("#aiKey").focus(), 300); }
  });
  $("#mCaps").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    M.cap = S().measureCap = Number(b.dataset.cap); M.ai = null; M.manual = null; save(); renderMeasure();
  });
  $("#mCap").addEventListener("change", (e) => {
    const v = Math.round(Number(e.target.value));
    if (v >= 50 && v <= 5000) { M.cap = S().measureCap = v; M.ai = null; M.manual = null; save(); }
    else if (e.target.value) toast("ความจุต้องอยู่ระหว่าง 50 – 5000 ml");
    renderMeasure();
  });
  $("#mShape").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    M.shape = S().measureShape = b.dataset.shape; M.ai = null; M.manual = null; save(); renderMeasure();
  });
  $("#mDrinks").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (b) { M.type = b.dataset.type; renderMeasure(); }
  });
  $("#mMinus").addEventListener("click", () => { if (!M.busy) { M.manual = Math.max(0, outputMl() - 10); renderMeasure(); } });
  $("#mPlus").addEventListener("click", () => { if (!M.busy) { M.manual = Math.min(3000, outputMl() + 10); renderMeasure(); } });
  $("#mSave").addEventListener("click", (e) => {
    const ml = outputMl();
    const type = M.type;
    closeMeasure();
    addDrink(ml, type, e);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#measure").hidden) closeMeasure(); });

  // ---------- Gemini API ----------
  // The key stays in this browser (separate localStorage entry, not part of backups).
  const AI_KEY = "jibnam:aikey";
  const GEMINI = "https://generativelanguage.googleapis.com/v1beta";
  const DEFAULT_MODELS = [
    { id: "gemini-flash-lite-latest", label: "Flash-Lite (เร็ว โควต้าฟรีเยอะ)" },
    { id: "gemini-flash-latest", label: "Flash (แม่นกว่า โควต้าฟรีน้อยกว่า)" },
  ];
  const aiKey = () => localStorage.getItem(AI_KEY) || "";

  function friendlyAiError(status, msg = "") {
    if (status === 400 && /api key/i.test(msg)) return "API key ไม่ถูกต้อง ตรวจสอบอีกครั้งในหน้าตั้งค่า";
    if (status === 401 || status === 403) return "API key ใช้ไม่ได้ หรือยังไม่ได้เปิดสิทธิ์ใช้ Gemini API";
    if (status === 404) return "ไม่พบโมเดลนี้ ลองกด “ทดสอบการเชื่อมต่อ” เพื่อโหลดรายชื่อโมเดลใหม่";
    if (status === 429) return "ใช้ครบโควต้าแล้ว ลองรอสักครู่ หรือเปลี่ยนเป็นโมเดล Flash-Lite";
    if (status >= 500) return "เซิร์ฟเวอร์ Gemini ขัดข้องชั่วคราว ลองใหม่อีกครั้ง";
    return `เรียก AI ไม่สำเร็จ (${status})`;
  }

  async function geminiFetch(path, body, timeoutMs = 30000) {
    if (!navigator.onLine) throw new Error("ไม่มีอินเทอร์เน็ต");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${GEMINI}/${path}`, {
        method: body ? "POST" : "GET",
        headers: { "Content-Type": "application/json", "x-goog-api-key": aiKey() },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(friendlyAiError(res.status, data?.error?.message));
      return data;
    } catch (err) {
      if (err.name === "AbortError") throw new Error("AI ตอบช้าเกินไป ลองใหม่อีกครั้ง");
      if (err instanceof TypeError) throw new Error("เชื่อมต่อ Gemini ไม่ได้ ตรวจสอบอินเทอร์เน็ต");
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  // Downscale to keep uploads small and fast (max 1024 px, JPEG).
  function imageToJpegBase64(file, max = 1024) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.85).split(",")[1]);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("เปิดรูปนี้ไม่ได้")); };
      img.src = url;
    });
  }

  const AI_SCHEMA = {
    type: "OBJECT",
    properties: {
      is_container: { type: "BOOLEAN" },
      container: { type: "STRING", description: "ชื่อภาชนะภาษาไทยสั้นๆ เช่น ขวดน้ำ 600 ml, แก้วใส" },
      capacity_ml: { type: "NUMBER", description: "ความจุเมื่อเต็ม (ml)" },
      water_ml: { type: "NUMBER", description: "ปริมาณของเหลวที่อยู่ในภาชนะตอนนี้ (ml)" },
      drink_type: { type: "STRING", enum: ["water", "tea", "coffee", "milk", "juice", "soda", "other"] },
      shape: { type: "STRING", enum: ["straight", "flared"] },
      top_y: { type: "NUMBER", description: "ระดับเต็มภาชนะ เป็น % ของความสูงรูปจากขอบบน" },
      water_y: { type: "NUMBER", description: "ผิวน้ำ เป็น % ของความสูงรูปจากขอบบน" },
      bottom_y: { type: "NUMBER", description: "ก้นด้านในของภาชนะ เป็น % ของความสูงรูปจากขอบบน" },
      confidence: { type: "STRING", enum: ["high", "medium", "low"] },
      note: { type: "STRING", description: "หมายเหตุสั้นๆ ภาษาไทย เช่น อ่านจากฉลาก" },
    },
    required: ["is_container", "container", "capacity_ml", "water_ml", "drink_type", "shape", "top_y", "water_y", "bottom_y", "confidence", "note"],
  };

  async function analyzeWithAi(file, sameContainer) {
    const data = await imageToJpegBase64(file);
    const prompt = [
      "You estimate how much liquid is in a cup, glass or bottle from a photo, for a hydration tracking app.",
      "Steps: identify the container; estimate its full capacity in ml (read the label or printed volume if visible,",
      "otherwise use typical sizes, e.g. Thai drinking water bottles are usually 350, 600, 750 or 1500 ml);",
      "find the inner bottom, the brim/full level, and the liquid surface; estimate the liquid volume, accounting for the container shape.",
      "Report the vertical positions as percentages of the full image height measured from the top edge (0 = top, 100 = bottom).",
      "If the container is empty, water_ml is 0. If there is no container, set is_container false and use 0 for numbers.",
      sameContainer ? `This is the same container as the previous photo, whose capacity is ${sameContainer.cap} ml. Use that capacity.` : "",
      "Write container and note in Thai.",
    ].join(" ");
    const res = await geminiFetch(`models/${encodeURIComponent(S().aiModel)}:generateContent`, {
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: "image/jpeg", data } }, { text: prompt }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: AI_SCHEMA, temperature: 0.2 },
    });
    const text = (res.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought && p.text).map((p) => p.text).join("");
    if (!text) throw new Error(res.promptFeedback?.blockReason ? "AI ปฏิเสธการวิเคราะห์รูปนี้" : "AI ไม่ได้ส่งคำตอบกลับมา");
    try { return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, "")); }
    catch { throw new Error("อ่านคำตอบจาก AI ไม่ได้ ลองใหม่อีกครั้ง"); }
  }

  function renderAiSettings(models) {
    const list = models || S().aiModels || DEFAULT_MODELS;
    if (!list.some((m) => m.id === S().aiModel)) list.unshift({ id: S().aiModel, label: S().aiModel });
    $("#aiModel").innerHTML = list.map((m) =>
      `<option value="${escapeHtml(m.id)}" ${m.id === S().aiModel ? "selected" : ""}>${escapeHtml(m.label)}</option>`).join("");
    const k = aiKey();
    $("#aiKey").value = k;
    if (!$("#aiStatus").dataset.locked) $("#aiStatus").textContent = k ? "✅ บันทึก key แล้ว" : "ยังไม่ได้ใส่ key (ใช้การลากเส้นวัดแทน)";
  }

  $("#aiKey").addEventListener("change", (e) => {
    const k = e.target.value.trim();
    if (k) localStorage.setItem(AI_KEY, k); else localStorage.removeItem(AI_KEY);
    delete $("#aiStatus").dataset.locked;
    renderAiSettings();
    if (k) $("#aiTest").click(); // check the key and load the current model list right away
  });
  $("#aiModel").addEventListener("change", (e) => { S().aiModel = e.target.value; save(); });
  $("#aiClear").addEventListener("click", () => {
    localStorage.removeItem(AI_KEY);
    delete $("#aiStatus").dataset.locked;
    renderAiSettings();
    toast("ลบ API key แล้ว");
  });
  $("#aiTest").addEventListener("click", async () => {
    const k = $("#aiKey").value.trim();
    if (!k) { toast("ใส่ API key ก่อน"); return; }
    localStorage.setItem(AI_KEY, k);
    const status = $("#aiStatus");
    status.dataset.locked = "1";
    status.textContent = "⏳ กำลังเชื่อมต่อ…";
    try {
      const res = await geminiFetch("models?pageSize=1000", null, 15000);
      const skip = /tts|image|audio|live|embed|native|robotics|computer|veo|imagen|gemma/i;
      const found = (res.models || [])
        .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
        .map((m) => ({ id: m.name.replace(/^models\//, ""), label: m.displayName || m.name }))
        .filter((m) => /flash/i.test(m.id) && !skip.test(m.id));
      const models = [...DEFAULT_MODELS.filter((d) => found.some((f) => f.id === d.id) || !found.length),
        ...found.filter((f) => !DEFAULT_MODELS.some((d) => d.id === f.id))];
      S().aiModels = models.length ? models : DEFAULT_MODELS;
      if (!S().aiModels.some((m) => m.id === S().aiModel)) S().aiModel = S().aiModels[0].id;
      save();
      status.textContent = `✅ เชื่อมต่อสำเร็จ พบ ${found.length} โมเดลที่ใช้ได้`;
      renderAiSettings();
    } catch (err) {
      status.textContent = `❌ ${err.message}`;
    }
  });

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
