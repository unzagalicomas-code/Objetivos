(() => {
  "use strict";

  const STORE_KEY = "objetivos.v1";
  const NOW_WINDOW = 30;      // minutos que un hábito cuenta como "ahora"
  const LONG_PRESS = 500;     // ms para "mantener pulsado"
  const MOVE_TOLERANCE = 10;  // px antes de considerar que es scroll
  const REPORT_WEEKS = 18;

  // Días en orden lunes→domingo, con su número de getDay() (0 = domingo)
  const WEEK = [
    { d: 1, short: "L", strip: "Lun", ics: "MO" },
    { d: 2, short: "M", strip: "Mar", ics: "TU" },
    { d: 3, short: "X", strip: "Mié", ics: "WE" },
    { d: 4, short: "J", strip: "Jue", ics: "TH" },
    { d: 5, short: "V", strip: "Vie", ics: "FR" },
    { d: 6, short: "S", strip: "Sáb", ics: "SA" },
    { d: 0, short: "D", strip: "Dom", ics: "SU" },
  ];
  const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

  const COLORS = ["#4f6bed", "#1f9d6b", "#e8833a", "#e05252", "#8b5cf6", "#e0569b", "#14a3b8", "#c99a1a"];

  const $ = (id) => document.getElementById(id);

  // ---------- Fechas ----------
  const pad = (n) => String(n).padStart(2, "0");
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const toMinutes = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const mondayOf = (d) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));
  const todayKey = () => dateKey(new Date());

  // ---------- Datos ----------
  // habit: { id, name, time, days, target, unit, color, log: { "AAAA-MM-DD": n }, created }
  // task:  { id, name, date, time, color, done }
  let state = load();

  function load() {
    const fresh = { habits: [], tasks: [], icsSignature: null };
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY));
      if (!raw) return fresh;
      // Versión anterior: "goals" con lista de días hechos
      const habits = Array.isArray(raw.habits) ? raw.habits : Array.isArray(raw.goals) ? raw.goals : [];
      habits.forEach((h, i) => {
        h.time = h.time || "";
        h.days = Array.isArray(h.days) && h.days.length ? h.days : ALL_DAYS.slice();
        h.target = Math.max(1, Number(h.target) || 1);
        h.unit = h.unit || "";
        h.color = h.color || COLORS[i % COLORS.length];
        h.created = h.created || todayKey();
        if (!h.log || typeof h.log !== "object") {
          h.log = {};
          (Array.isArray(h.done) ? h.done : []).forEach((k) => { h.log[k] = h.target; });
        }
        delete h.done;
      });
      const tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
      tasks.forEach((t) => {
        t.time = t.time || "";
        t.color = t.color || COLORS[0];
        t.done = !!t.done;
      });
      return { habits, tasks, icsSignature: raw.icsSignature || null };
    } catch (e) {
      return fresh;
    }
  }

  function save() {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const findHabit = (id) => state.habits.find((x) => x.id === id);
  const findTask = (id) => state.tasks.find((x) => x.id === id);

  const isScheduled = (h, date) => h.days.includes(date.getDay());
  const count = (h, key) => h.log[key] || 0;
  const isDone = (h, key) => count(h, key) >= h.target;

  // Racha actual: días seguidos cumplidos, contando solo los días que tocaba.
  // Si hoy toca y aún no está hecho, no rompe la racha (el día no ha terminado).
  function streak(h) {
    const created = parseKey(h.created);
    let d = startOfDay(new Date());
    if (!isDone(h, dateKey(d))) d = addDays(d, -1);
    let n = 0;
    for (let i = 0; i < 3660 && d >= created; i++, d = addDays(d, -1)) {
      if (!isScheduled(h, d)) continue;
      if (isDone(h, dateKey(d))) n++;
      else break;
    }
    return n;
  }

  function bestStreak(h) {
    const today = startOfDay(new Date());
    let d = parseKey(h.created), best = 0, cur = 0;
    for (let i = 0; i < 3660 && d <= today; i++, d = addDays(d, 1)) {
      if (!isScheduled(h, d)) continue;
      if (isDone(h, dateKey(d))) best = Math.max(best, ++cur);
      else if (dateKey(d) !== dateKey(today)) cur = 0;
    }
    return best;
  }

  function sortByTime(list) {
    return list.slice().sort((a, b) => {
      if (a.time && b.time) return a.time.localeCompare(b.time);
      if (a.time) return -1;
      if (b.time) return 1;
      return 0;
    });
  }

  function daysLabel(days) {
    if (days.length === 7) return "";
    const set = new Set(days);
    if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return "De lunes a viernes";
    if (days.length === 2 && set.has(0) && set.has(6)) return "Fines de semana";
    return WEEK.filter((w) => set.has(w.d)).map((w) => w.short).join(" ");
  }

  // Hábitos que tocan en un día (y que ya existían si el día ya pasó)
  function habitsFor(date) {
    const key = dateKey(date);
    const tk = todayKey();
    return sortByTime(state.habits.filter((h) => isScheduled(h, date) && (key > tk || key >= h.created)));
  }

  // Tareas de un día; hoy también muestra las atrasadas sin hacer
  function tasksFor(date) {
    const key = dateKey(date);
    const tk = todayKey();
    const list = state.tasks.filter((t) => t.date === key || (key === tk && t.date < tk && !t.done));
    const overdue = sortByTime(list.filter((t) => t.date < key));
    const onDay = sortByTime(list.filter((t) => t.date === key));
    return overdue.concat(onDay);
  }

  // ---------- Pantalla principal ----------
  let selected = startOfDay(new Date());
  let renderedDay = todayKey();

  const CHECK_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';

  function makeRow({ id, name, time, color, done, qty, meta, tag, cls, streakN, onTap, onLong, pct }) {
    const li = document.createElement("li");
    li.className = "goal" + (done ? " done" : "") + (qty ? " qty" : "") + (cls || "");
    li.style.setProperty("--c", color);
    if (pct !== undefined) li.style.setProperty("--p", pct + "%");
    li.dataset.id = id;
    li.setAttribute("role", "button");
    li.tabIndex = 0;

    const check = document.createElement("span");
    check.className = "check";
    check.innerHTML = CHECK_SVG + '<span class="plus">+</span>';

    const when = document.createElement("span");
    when.className = "when";
    when.textContent = time || "";

    const body = document.createElement("div");
    body.className = "body";
    const n = document.createElement("div");
    n.className = "name";
    n.textContent = name;
    body.append(n);
    if (meta) {
      const m = document.createElement("div");
      m.className = "meta";
      if (meta instanceof Node) m.append(meta); else m.textContent = meta;
      body.append(m);
    }
    if (tag) {
      const t = document.createElement("span");
      t.className = "tag";
      t.textContent = tag;
      body.append(t);
    }
    li.append(check, when, body);

    if (streakN !== undefined) {
      const st = document.createElement("span");
      st.className = "streak";
      st.innerHTML = `<b>${streakN}</b>${streakN === 1 ? "día" : "días"}`;
      st.setAttribute("aria-label", `Racha: ${streakN} ${streakN === 1 ? "día" : "días"} seguidos`);
      li.append(st);
    }

    attachPress(li, onTap, onLong);
    return li;
  }

  function render() {
    const now = new Date();
    const tk = dateKey(now);
    // A las 00:00: si estabas viendo "hoy", pasa al nuevo día
    if (tk !== renderedDay && dateKey(selected) === renderedDay) selected = startOfDay(now);
    renderedDay = tk;

    const selKey = dateKey(selected);
    const isToday = selKey === tk;
    const diff = Math.round((startOfDay(selected) - startOfDay(now)) / 86400000);
    const when = selKey < tk ? "past" : isToday ? "today" : "future";

    // Cabecera
    const wd = selected.toLocaleDateString("es-ES", { weekday: "long" });
    $("title").textContent = diff === 0 ? "Hoy" : diff === -1 ? "Ayer" : diff === 1 ? "Mañana" : wd.charAt(0).toUpperCase() + wd.slice(1);
    $("date").textContent = selected.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
    $("go-today").hidden = isToday;

    renderStrip(now);

    // Listas
    const habits = habitsFor(selected);
    const tasks = tasksFor(selected);
    const nowMin = now.getHours() * 60 + now.getMinutes();

    // Qué hábito destacar hoy: el que toca ahora, o si no, el siguiente
    let highlight = null, highlightLabel = "";
    if (isToday) {
      for (const h of habits) {
        if (!h.time || isDone(h, selKey)) continue;
        const t = toMinutes(h.time);
        if (nowMin >= t && nowMin < t + NOW_WINDOW) { highlight = h; highlightLabel = "Ahora"; break; }
      }
      if (!highlight) {
        highlight = habits.find((h) => h.time && !isDone(h, selKey) && toMinutes(h.time) > nowMin) || null;
        if (highlight) highlightLabel = "Siguiente";
      }
    }

    const hl = $("habits");
    hl.textContent = "";
    for (const h of habits) {
      const c = count(h, selKey);
      const done = c >= h.target;
      const late = isToday && !done && h.time && nowMin >= toMinutes(h.time) + NOW_WINDOW;
      const missed = when === "past" && !done;
      const qty = h.target > 1;
      let meta = daysLabel(h.days);
      if (qty) {
        const span = document.createElement("span");
        const b = document.createElement("b");
        b.textContent = `${c} / ${h.target}`;
        span.append(b, h.unit ? ` ${h.unit}` : "", meta ? ` · ${meta}` : "");
        meta = span;
      }
      hl.append(makeRow({
        id: h.id, name: h.name, time: h.time, color: h.color, done, qty,
        pct: qty ? Math.min(100, (c / h.target) * 100) : 0,
        meta,
        tag: h === highlight ? highlightLabel : late ? "Pendiente" : "",
        cls: (late || missed ? " late" : "") + (h === highlight ? " now" : "") + (when === "future" ? " locked" : ""),
        streakN: isToday ? streak(h) : undefined,
        onTap: when === "future" ? null : () => bumpHabit(h.id, selKey),
        onLong: () => openActions("habit", h.id),
      }));
    }

    const tl = $("tasks");
    tl.textContent = "";
    for (const t of tasks) {
      const overdue = t.date < selKey && !t.done;
      const lateToday = isToday && t.date === selKey && !t.done && t.time && nowMin > toMinutes(t.time);
      tl.append(makeRow({
        id: t.id, name: t.name, time: t.time, color: t.color, done: t.done,
        meta: overdue ? "Atrasada · " + parseKey(t.date).toLocaleDateString("es-ES", { day: "numeric", month: "short" }) : "",
        cls: overdue || lateToday || (when === "past" && !t.done) ? " late" : "",
        onTap: () => toggleTask(t.id),
        onLong: () => openActions("task", t.id),
      }));
    }

    $("sec-habits").hidden = habits.length === 0;
    $("sec-tasks").hidden = tasks.length === 0;
    const hDone = habits.filter((h) => isDone(h, selKey)).length;
    const tDone = tasks.filter((t) => t.done).length;
    $("habits-count").textContent = habits.length ? `${hDone}/${habits.length}` : "";
    $("tasks-count").textContent = tasks.length ? `${tDone}/${tasks.length}` : "";

    const total = habits.length + tasks.length;
    $("progress").textContent = total && when !== "future" ? `${hDone + tDone} de ${total} hechos` : "";

    const empty = $("empty");
    if (!state.habits.length && !state.tasks.length) {
      empty.innerHTML = "Aún no tienes nada.<br>Pulsa «Añadir» para crear tu primer hábito o tarea.";
      empty.hidden = false;
    } else if (!total) {
      empty.textContent = isToday ? "Hoy no tienes nada previsto." : "Nada previsto este día.";
      empty.hidden = false;
    } else {
      empty.hidden = true;
    }

    $("hint").hidden = !total;
    renderBanner();
  }

  function renderStrip(now) {
    const monday = mondayOf(selected);
    const tk = dateKey(now);
    const selKey = dateKey(selected);
    $("month").textContent = selected.toLocaleDateString("es-ES", { month: "long", year: "numeric" });

    const strip = $("strip");
    strip.textContent = "";
    WEEK.forEach((w, i) => {
      const d = addDays(monday, i);
      const key = dateKey(d);
      const b = document.createElement("button");
      b.className = "strip-day" + (key === selKey ? " on" : "") + (key === tk ? " today" : "");
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(key === selKey));
      b.setAttribute("aria-label", d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" }));
      // Punto si ese día se hizo todo
      if (key <= tk) {
        const hs = habitsFor(d);
        const ts = state.tasks.filter((t) => t.date === key);
        if (hs.length + ts.length > 0 && hs.every((h) => isDone(h, key)) && ts.every((t) => t.done)) b.classList.add("complete");
      }
      b.innerHTML = `<span class="wd">${w.strip}</span><span class="dn">${d.getDate()}</span><span class="dot"></span>`;
      b.onclick = () => { selected = d; render(); };
      strip.append(b);
    });
  }

  $("week-prev").onclick = () => { selected = addDays(selected, -7); render(); };
  $("week-next").onclick = () => { selected = addDays(selected, 7); render(); };
  $("go-today").onclick = () => { selected = startOfDay(new Date()); render(); };

  // Toque en un hábito: suma 1; si ya está completo, vuelve a 0
  function bumpHabit(id, key) {
    const h = findHabit(id);
    if (!h) return;
    const c = count(h, key);
    if (c >= h.target) delete h.log[key];
    else h.log[key] = c + 1;
    save();
    render();
  }

  function minusHabit(id, key) {
    const h = findHabit(id);
    if (!h) return;
    const c = count(h, key);
    if (c <= 1) delete h.log[key];
    else h.log[key] = c - 1;
    save();
    render();
  }

  function toggleTask(id) {
    const t = findTask(id);
    if (!t) return;
    t.done = !t.done;
    save();
    render();
  }

  // ---------- Toque y "mantener pulsado" ----------
  function attachPress(el, onTap, onLong) {
    let timer = null, startX = 0, startY = 0, fired = false, active = false;

    const cancel = () => {
      clearTimeout(timer);
      timer = null;
      active = false;
      el.classList.remove("pressing");
    };

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      active = true;
      fired = false;
      startX = e.clientX;
      startY = e.clientY;
      el.classList.add("pressing");
      timer = setTimeout(() => {
        fired = true;
        el.classList.remove("pressing");
        onLong();
      }, LONG_PRESS);
    });
    el.addEventListener("pointermove", (e) => {
      if (!active) return;
      if (Math.abs(e.clientX - startX) > MOVE_TOLERANCE || Math.abs(e.clientY - startY) > MOVE_TOLERANCE) cancel();
    });
    el.addEventListener("pointerup", () => {
      if (!active) return;
      const wasLong = fired;
      cancel();
      if (!wasLong && onTap) onTap();
    });
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("pointerleave", cancel);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => {
      if ((e.key === " " || e.key === "Enter") && onTap) { e.preventDefault(); onTap(); }
    });
  }

  // ---------- Hojas (menús inferiores) ----------
  const openOverlay = (id) => { $(id).hidden = false; };
  const closeOverlay = (id) => { $(id).hidden = true; };
  document.querySelectorAll(".overlay").forEach((ov) => {
    ov.addEventListener("click", (e) => { if (e.target === ov) ov.hidden = true; });
  });

  let current = { kind: null, id: null };

  function openActions(kind, id) {
    const item = kind === "habit" ? findHabit(id) : findTask(id);
    if (!item) return;
    current = { kind, id };
    $("sheet-title").textContent = item.name;
    const key = dateKey(selected);
    $("sheet-minus").hidden = !(kind === "habit" && item.target > 1 && count(item, key) > 0 && key <= todayKey());
    openOverlay("sheet");
  }
  $("sheet-cancel").onclick = () => closeOverlay("sheet");
  $("sheet-minus").onclick = () => { closeOverlay("sheet"); minusHabit(current.id, dateKey(selected)); };
  $("sheet-edit").onclick = () => { closeOverlay("sheet"); openEditor(current.kind, current.id); };
  $("sheet-delete").onclick = () => {
    const item = current.kind === "habit" ? findHabit(current.id) : findTask(current.id);
    if (!item) return;
    closeOverlay("sheet");
    $("confirm-title").textContent = `¿Borrar «${item.name}»?`;
    $("confirm-text").textContent = current.kind === "habit" ? "Se perderá también su racha y su historial." : "";
    openOverlay("confirm");
  };
  $("confirm-no").onclick = () => closeOverlay("confirm");
  $("confirm-yes").onclick = () => {
    if (current.kind === "habit") state.habits = state.habits.filter((x) => x.id !== current.id);
    else state.tasks = state.tasks.filter((x) => x.id !== current.id);
    save();
    closeOverlay("confirm");
    render();
  };

  // ---------- Crear / editar ----------
  let edit = { kind: "habit", id: null, days: new Set(ALL_DAYS), target: 1, color: COLORS[0] };

  const daysBox = $("edit-days");
  WEEK.forEach((w) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "day";
    b.textContent = w.short;
    b.dataset.d = w.d;
    b.onclick = () => {
      if (edit.days.has(w.d)) edit.days.delete(w.d); else edit.days.add(w.d);
      paintEditor();
    };
    daysBox.append(b);
  });

  const colorsBox = $("edit-colors");
  COLORS.forEach((c, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.style.setProperty("--c", c);
    b.dataset.c = c;
    b.setAttribute("aria-label", `Color ${i + 1}`);
    b.onclick = () => { edit.color = c; paintEditor(); };
    colorsBox.append(b);
  });

  document.querySelectorAll("#edit-kind .seg-btn").forEach((b) => {
    b.onclick = () => { edit.kind = b.dataset.kind; paintEditor(); };
  });

  $("qty-minus").onclick = () => { edit.target = Math.max(1, edit.target - 1); paintEditor(); };
  $("qty-plus").onclick = () => { edit.target = Math.min(99, edit.target + 1); paintEditor(); };

  function paintEditor() {
    const isHabit = edit.kind === "habit";
    document.querySelectorAll("#edit-kind .seg-btn").forEach((b) => b.classList.toggle("on", b.dataset.kind === edit.kind));
    document.querySelector("#edit-form .only-habit").hidden = !isHabit;
    document.querySelector("#edit-form .only-task").hidden = isHabit;
    $("kind-help").textContent = edit.id ? "" : isHabit ? "Se repite los días que elijas." : "Algo que hacer una sola vez.";
    $("edit-name").placeholder = isHabit ? "Ej.: Beber agua" : "Ej.: Pedir cita con el dentista";
    daysBox.querySelectorAll(".day").forEach((b) => {
      const on = edit.days.has(Number(b.dataset.d));
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    colorsBox.querySelectorAll(".swatch").forEach((b) => {
      const on = b.dataset.c === edit.color;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    $("qty-value").textContent = edit.target;
  }

  function openEditor(kind, id) {
    const item = id ? (kind === "habit" ? findHabit(id) : findTask(id)) : null;
    const usedColors = state.habits.length + state.tasks.length;
    edit = {
      kind: kind || "habit",
      id: item ? id : null,
      days: new Set(item && item.days ? item.days : ALL_DAYS),
      target: item && item.target ? item.target : 1,
      color: item ? item.color : COLORS[usedColors % COLORS.length],
    };
    $("edit-title").textContent = item ? (edit.kind === "habit" ? "Editar hábito" : "Editar tarea") : "Nuevo";
    $("edit-kind").hidden = !!item;
    $("edit-name").value = item ? item.name : "";
    $("edit-time").value = item ? item.time : "";
    $("edit-unit").value = item && item.unit ? item.unit : "";
    $("edit-date").value = item && item.date ? item.date : dateKey(selected < startOfDay(new Date()) ? new Date() : selected);
    $("edit-error").hidden = true;
    paintEditor();
    openOverlay("edit");
    if (!item) setTimeout(() => $("edit-name").focus(), 60);
  }

  $("add-btn").onclick = () => openEditor("habit", null);
  $("edit-cancel").onclick = () => closeOverlay("edit");
  $("edit-notime").onclick = () => { $("edit-time").value = ""; };

  $("edit-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("edit-name").value.trim().replace(/\s+/g, " ");
    const time = $("edit-time").value || "";
    const err = $("edit-error");
    const fail = (msg) => { err.textContent = msg; err.hidden = false; };
    if (!name) return fail("Escribe un nombre.");

    if (edit.kind === "habit") {
      const days = ALL_DAYS.filter((d) => edit.days.has(d));
      if (!days.length) return fail("Elige al menos un día.");
      const unit = $("edit-unit").value.trim();
      const h = edit.id ? findHabit(edit.id) : null;
      if (h) Object.assign(h, { name, time, days, target: edit.target, unit, color: edit.color });
      else state.habits.push({ id: uid(), name, time, days, target: edit.target, unit, color: edit.color, log: {}, created: todayKey() });
    } else {
      const date = $("edit-date").value;
      if (!date) return fail("Elige una fecha.");
      const t = edit.id ? findTask(edit.id) : null;
      if (t) Object.assign(t, { name, time, date, color: edit.color });
      else state.tasks.push({ id: uid(), name, time, date, color: edit.color, done: false });
      if (!edit.id) selected = parseKey(date);
    }
    save();
    $("edit-name").blur();
    closeOverlay("edit");
    render();
  });

  // ---------- Informes ----------
  function renderReports() {
    const body = $("reports-body");
    body.textContent = "";
    if (!state.habits.length) {
      const p = document.createElement("p");
      p.className = "report-empty";
      p.textContent = "Cuando tengas hábitos, aquí verás su historial.";
      body.append(p);
      return;
    }
    const today = startOfDay(new Date());
    const tk = dateKey(today);
    const start = addDays(mondayOf(today), -(REPORT_WEEKS - 1) * 7);

    for (const h of sortByTime(state.habits)) {
      const card = document.createElement("div");
      card.className = "report";
      card.style.setProperty("--c", h.color);

      const head = document.createElement("div");
      head.className = "report-head";
      const dot = document.createElement("i");
      const nm = document.createElement("strong");
      nm.textContent = h.name;
      head.append(dot, nm);

      // Últimos 30 días
      let due = 0, ok = 0;
      for (let i = 0; i < 30; i++) {
        const d = addDays(today, -i);
        const k = dateKey(d);
        if (k < h.created || !isScheduled(h, d)) continue;
        if (k === tk && !isDone(h, k)) continue; // hoy aún no cuenta si no está hecho
        due++;
        if (isDone(h, k)) ok++;
      }
      const stats = document.createElement("div");
      stats.className = "report-stats";
      stats.innerHTML =
        `<span><b>${streak(h)}</b>racha</span>` +
        `<span><b>${bestStreak(h)}</b>mejor racha</span>` +
        `<span><b>${due ? Math.round((ok / due) * 100) : 0}%</b>últimos 30 días</span>`;

      const grid = document.createElement("div");
      grid.className = "grid";
      grid.setAttribute("aria-hidden", "true");
      for (let i = 0; i < REPORT_WEEKS * 7; i++) {
        const d = addDays(start, i);
        const k = dateKey(d);
        const cell = document.createElement("i");
        if (k > tk) cell.className = "none";
        else if (k < h.created || !isScheduled(h, d)) cell.className = "off";
        else if (isDone(h, k)) cell.className = "ok";
        else if (count(h, k) > 0) cell.className = "part";
        if (k === tk) cell.classList.add("today");
        grid.append(cell);
      }

      card.append(head, stats, grid);
      body.append(card);
    }
  }
  $("open-reports").onclick = () => { renderReports(); openOverlay("reports"); };
  $("reports-close").onclick = () => closeOverlay("reports");

  // ---------- Avisos (.ics) ----------
  const timedHabits = () => sortByTime(state.habits.filter((h) => h.time));
  const timedTasks = () => sortByTime(state.tasks.filter((t) => t.time && !t.done && t.date >= todayKey()));

  // Lo que importa para los avisos: nombre, hora, días y fechas de lo que tiene hora
  function reminderSignature() {
    return JSON.stringify([
      timedHabits().map((h) => [h.id, h.name, h.time, h.days.slice().sort()]),
      state.tasks.filter((t) => t.time).map((t) => [t.id, t.name, t.time, t.date]),
    ]);
  }

  function renderBanner() {
    const changed = state.icsSignature !== null && state.icsSignature !== reminderSignature();
    $("banner-text").textContent = "Has cambiado hábitos, tareas u horas. Vuelve a pulsar «Actualizar avisos» para que los recordatorios estén al día.";
    $("banner").hidden = !changed;
    $("ics-btn").textContent = state.icsSignature !== null ? "Actualizar avisos" : "Activar avisos";
  }

  const icsEscape = (s) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

  // Las líneas de un .ics no deben pasar de 75 bytes
  function fold(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const out = [];
    let cur = "";
    for (const ch of line) {
      const limit = out.length ? 74 : 75;
      if (enc.encode(cur + ch).length > limit) { out.push(cur); cur = ""; }
      cur += ch;
    }
    out.push(cur);
    return out.join("\r\n ");
  }

  const icsDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const icsStamp = (d) =>
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

  function icsTimes(day, time) {
    const [h, m] = time.split(":").map(Number);
    const endMin = Math.min(h * 60 + m + 15, 23 * 60 + 59);
    return [
      `${icsDate(day)}T${pad(h)}${pad(m)}00`,
      `${icsDate(day)}T${pad(Math.floor(endMin / 60))}${pad(endMin % 60)}00`,
    ];
  }

  function icsEvent(lines, { id, name, start, end, rrule, kind }) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${id}@objetivos`,
      `DTSTAMP:${icsStamp(new Date())}`,
      `DTSTART:${start}`,
      `DTEND:${end}`
    );
    if (rrule) lines.push(`RRULE:${rrule}`);
    lines.push(
      `SUMMARY:${icsEscape(name)}`,
      `DESCRIPTION:${kind}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${icsEscape(name)}`,
      "TRIGGER:PT0M",
      "END:VALARM",
      "END:VEVENT"
    );
  }

  function buildIcs() {
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Objetivos//App de objetivos diarios//ES",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:Objetivos",
    ];
    for (const h of timedHabits()) {
      // Primer día que toca, a partir de hoy
      let day = startOfDay(new Date());
      for (let i = 0; i < 7 && !isScheduled(h, day); i++) day = addDays(day, 1);
      const [start, end] = icsTimes(day, h.time);
      const byday = WEEK.filter((w) => h.days.includes(w.d)).map((w) => w.ics).join(",");
      icsEvent(lines, { id: h.id, name: h.name, start, end, rrule: `FREQ=WEEKLY;BYDAY=${byday}`, kind: "Hábito" });
    }
    for (const t of timedTasks()) {
      const [start, end] = icsTimes(parseKey(t.date), t.time);
      icsEvent(lines, { id: t.id, name: t.name, start, end, kind: "Tarea" });
    }
    lines.push("END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
  }

  $("ics-btn").onclick = () => {
    const steps = $("ics-steps");
    const n = timedHabits().length + timedTasks().length;
    if (!n) {
      steps.innerHTML = state.icsSignature !== null
        ? "<p>Ya no tienes nada con hora.</p><p>Para quitar los avisos antiguos: en la app Calendario, toca «Calendarios», pulsa la (i) junto a «Objetivos», baja y toca «Eliminar calendario».</p>"
        : "<p>Nada tiene hora todavía.</p><p class=\"muted\">Mantén pulsado un hábito o tarea, toca «Editar» y ponle una hora para recibir avisos.</p>";
      if (state.icsSignature !== null) { state.icsSignature = null; save(); renderBanner(); }
      $("ics-go").hidden = true;
    } else {
      const again = state.icsSignature !== null;
      steps.innerHTML =
        (again
          ? "<p><b>Antes, borra los avisos antiguos</b> para que no se dupliquen: en la app Calendario, toca «Calendarios», pulsa la (i) junto a «Objetivos», baja y toca «Eliminar calendario». Después créalo de nuevo con el mismo nombre.</p>"
          : "<p><b>Solo la primera vez:</b> en la app Calendario, toca «Calendarios» → «Añadir calendario» y crea uno llamado <b>Objetivos</b>.</p>") +
        `<ol>
          <li>Pulsa «Abrir en Calendario» aquí abajo.</li>
          <li>Verás ${n === 1 ? "1 evento" : n + " eventos"}. Toca «Añadir todo».</li>
          <li>Elige el calendario <b>Objetivos</b> y toca «OK».</li>
        </ol>
        <p class="muted">Si no se abre, haz esto mismo desde Safari (no desde el icono de la pantalla de inicio).</p>`;
      $("ics-go").hidden = false;
    }
    openOverlay("ics");
  };
  $("ics-cancel").onclick = () => closeOverlay("ics");

  $("ics-go").onclick = () => {
    const blob = new Blob([buildIcs()], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank"; // en la app instalada se abre en una hoja de Safari
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    state.icsSignature = reminderSignature();
    save();
    closeOverlay("ics");
    render();
  };

  // ---------- Paso del tiempo ----------
  // Cada minuto: refresca "ahora/siguiente/pendiente" y, a las 00:00, el día nuevo.
  function scheduleTick() {
    const now = new Date();
    setTimeout(() => {
      if (todayKey() !== renderedDay || document.visibilityState === "visible") render();
      scheduleTick();
    }, (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50);
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") render(); });
  window.addEventListener("pageshow", render);
  window.addEventListener("focus", render);
  window.addEventListener("storage", (e) => { if (e.key === STORE_KEY) { state = load(); render(); } });

  save(); // guarda ya los datos convertidos desde la versión anterior
  localStorage.removeItem("objetivos.view");
  render();
  scheduleTick();

  // ---------- Sin conexión ----------
  if ("serviceWorker" in navigator) {
    // Si hay una versión nueva de la app, recarga una vez para usarla
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !reloaded) { reloaded = true; location.reload(); }
    });
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }
})();
