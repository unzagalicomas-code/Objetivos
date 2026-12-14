(() => {
  "use strict";

  const STORE_KEY = "objetivos.v1";
  const NOW_WINDOW = 30;      // minutos que un objetivo cuenta como "ahora"
  const LONG_PRESS = 500;     // ms para "mantener pulsado"
  const MOVE_TOLERANCE = 10;  // px antes de considerar que es scroll

  // Días en orden lunes→domingo, con su número de getDay() (0 = domingo)
  const WEEK = [
    { d: 1, short: "L", ics: "MO" },
    { d: 2, short: "M", ics: "TU" },
    { d: 3, short: "X", ics: "WE" },
    { d: 4, short: "J", ics: "TH" },
    { d: 5, short: "V", ics: "FR" },
    { d: 6, short: "S", ics: "SA" },
    { d: 0, short: "D", ics: "SU" },
  ];
  const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

  const $ = (id) => document.getElementById(id);

  // ---------- Fechas ----------
  const pad = (n) => String(n).padStart(2, "0");
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const toMinutes = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };

  // ---------- Datos ----------
  let state = load();

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY));
      if (raw && Array.isArray(raw.goals)) {
        raw.goals.forEach((g) => {
          g.time = g.time || "";
          g.days = Array.isArray(g.days) && g.days.length ? g.days : ALL_DAYS.slice();
          g.done = Array.isArray(g.done) ? g.done : [];
          g.created = g.created || dateKey(new Date());
        });
        return { goals: raw.goals, icsSignature: raw.icsSignature || null };
      }
    } catch (e) { /* datos dañados: empezamos de cero */ }
    return { goals: [], icsSignature: null };
  }

  function save() {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  const isScheduled = (g, date) => g.days.includes(date.getDay());

  // Racha: días seguidos cumplidos, contando solo los días que tocaba.
  // Si hoy toca y aún no está hecho, no rompe la racha (el día no ha terminado).
  function streak(g) {
    const done = new Set(g.done);
    const created = parseKey(g.created);
    let d = new Date();
    d.setHours(0, 0, 0, 0);
    if (!done.has(dateKey(d))) d = addDays(d, -1);
    let count = 0;
    for (let i = 0; i < 3660 && d >= created; i++, d = addDays(d, -1)) {
      if (!isScheduled(g, d)) continue;
      if (done.has(dateKey(d))) count++;
      else break;
    }
    return count;
  }

  // ---------- Pantalla principal ----------
  let renderedDay = dateKey(new Date());

  function sortGoals(list) {
    return list.slice().sort((a, b) => {
      if (a.time && b.time) return a.time.localeCompare(b.time);
      if (a.time) return -1;
      if (b.time) return 1;
      return 0; // sin hora: en el orden en que se crearon
    });
  }

  function daysLabel(days) {
    if (days.length === 7) return "";
    const set = new Set(days);
    if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return "De lunes a viernes";
    if (days.length === 2 && set.has(0) && set.has(6)) return "Fines de semana";
    return WEEK.filter((w) => set.has(w.d)).map((w) => w.short).join(" ");
  }

  // ---------- Vistas: Hoy / Semana ----------
  const VIEW_KEY = "objetivos.view";
  let view = localStorage.getItem(VIEW_KEY) === "week" ? "week" : "today";
  let weekOffset = 0; // 0 = esta semana, -1 = la anterior, 1 = la siguiente

  const CHECK_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="color:var(--on-accent)"><path d="M3.5 8.5l3 3 6-7"/></svg>';

  // Crea la fila de un objetivo para un día concreto
  function goalRow(g, key, opts) {
    const isDone = g.done.includes(key);
    const li = document.createElement("li");
    li.className = "goal" + (isDone ? " done" : "") + (opts.extraClass || "");
    li.dataset.id = g.id;
    li.setAttribute("role", "checkbox");
    li.setAttribute("aria-checked", String(isDone));
    li.tabIndex = 0;

    const check = document.createElement("span");
    check.className = "check";
    check.innerHTML = CHECK_SVG;

    const when = document.createElement("span");
    when.className = "when";
    when.textContent = g.time || "";

    const body = document.createElement("div");
    body.className = "body";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = g.name;
    body.append(name);
    if (opts.meta) {
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = opts.meta;
      body.append(meta);
    }
    if (opts.tag) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = opts.tag;
      body.append(tag);
    }
    li.append(check, when, body);

    if (opts.showStreak) {
      const s = streak(g);
      const st = document.createElement("span");
      st.className = "streak";
      st.innerHTML = `<b>${s}</b>${s === 1 ? "día" : "días"}`;
      st.setAttribute("aria-label", `Racha: ${s} ${s === 1 ? "día" : "días"} seguidos`);
      li.append(st);
    }

    attachPress(li, g.id, opts.canToggle ? key : null);
    return li;
  }

  function render() {
    const now = new Date();
    renderedDay = dateKey(now);

    const isToday = view === "today";
    $("title").textContent = isToday ? "Hoy" : "Semana";
    $("tab-today").classList.toggle("on", isToday);
    $("tab-week").classList.toggle("on", !isToday);
    $("tab-today").setAttribute("aria-selected", String(isToday));
    $("tab-week").setAttribute("aria-selected", String(!isToday));
    $("view-today").hidden = !isToday;
    $("view-week").hidden = isToday;

    if (isToday) renderToday(now);
    else renderWeek(now);

    $("hint").hidden = state.goals.length === 0;
    renderBanner();
  }

  function renderToday(now) {
    const today = dateKey(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();

    $("date").textContent = now.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });

    const todays = sortGoals(state.goals.filter((g) => isScheduled(g, now)));
    const doneCount = todays.filter((g) => g.done.includes(today)).length;
    $("progress").textContent = todays.length ? `${doneCount} de ${todays.length} hechos` : "";

    // Qué objetivo destacar: el que toca ahora, o si no, el siguiente
    let highlight = null, highlightLabel = "";
    for (const g of todays) {
      if (!g.time || g.done.includes(today)) continue;
      const t = toMinutes(g.time);
      if (nowMin >= t && nowMin < t + NOW_WINDOW) { highlight = g; highlightLabel = "Ahora"; break; }
    }
    if (!highlight) {
      highlight = todays.find((g) => g.time && !g.done.includes(today) && toMinutes(g.time) > nowMin) || null;
      if (highlight) highlightLabel = "Siguiente";
    }

    const list = $("list");
    list.textContent = "";
    for (const g of todays) {
      const isDone = g.done.includes(today);
      const late = !isDone && g.time && nowMin >= toMinutes(g.time) + NOW_WINDOW;
      list.append(goalRow(g, today, {
        extraClass: (late ? " late" : "") + (g === highlight ? " now" : ""),
        meta: daysLabel(g.days),
        tag: g === highlight ? highlightLabel : late ? "Pendiente" : "",
        showStreak: true,
        canToggle: true,
      }));
    }

    const empty = $("empty");
    if (!state.goals.length) {
      empty.innerHTML = "Aún no tienes objetivos.<br>Pulsa «Añadir objetivo» para empezar.";
      empty.hidden = false;
    } else if (!todays.length) {
      empty.textContent = "Hoy no te toca ningún objetivo.";
      empty.hidden = false;
    } else {
      empty.hidden = true;
    }

    const others = state.goals.length - todays.length;
    $("others").hidden = !(others > 0 && todays.length);
    $("others").textContent = others === 1
      ? "Tienes 1 objetivo más que no toca hoy."
      : `Tienes ${others} objetivos más que no tocan hoy.`;
  }

  function renderWeek(now) {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const todayKey = dateKey(today);
    // Lunes de la semana mostrada
    const monday = addDays(today, -((today.getDay() + 6) % 7) + weekOffset * 7);
    const sunday = addDays(monday, 6);

    const fmt = (d, opts) => d.toLocaleDateString("es-ES", opts);
    $("date").textContent = monday.getMonth() === sunday.getMonth()
      ? `${monday.getDate()} – ${fmt(sunday, { day: "numeric", month: "long" })}`
      : `${fmt(monday, { day: "numeric", month: "short" })} – ${fmt(sunday, { day: "numeric", month: "short" })}`;
    $("week-label").textContent =
      weekOffset === 0 ? "Esta semana" :
      weekOffset === -1 ? "Semana pasada" :
      weekOffset === 1 ? "Próxima semana" : "Volver a esta semana";
    $("others").hidden = true;

    const box = $("week");
    box.textContent = "";
    let total = 0, done = 0;

    for (let i = 0; i < 7; i++) {
      const d = addDays(monday, i);
      const key = dateKey(d);
      const when = key < todayKey ? "past" : key === todayKey ? "today" : "future";
      // Solo los objetivos que tocan ese día (y que ya existían si el día ya pasó)
      const goals = sortGoals(state.goals.filter((g) => isScheduled(g, d) && (when === "future" || key >= g.created)));
      const dayDone = goals.filter((g) => g.done.includes(key)).length;
      if (when !== "future") { total += goals.length; done += dayDone; }

      const block = document.createElement("div");
      block.className = "day-block " + when;
      const head = document.createElement("div");
      head.className = "day-head";
      const label = fmt(d, { weekday: "long", day: "numeric" });
      head.textContent = when === "today" ? `Hoy, ${label}` : label.charAt(0).toUpperCase() + label.slice(1);
      if (goals.length) {
        const count = document.createElement("span");
        count.textContent = `${dayDone}/${goals.length}`;
        head.append(count);
      }
      block.append(head);

      if (!goals.length) {
        const p = document.createElement("p");
        p.className = "day-empty";
        p.textContent = "Nada previsto";
        block.append(p);
      } else {
        const ul = document.createElement("ul");
        ul.className = "list";
        ul.style.marginTop = "0";
        for (const g of goals) {
          ul.append(goalRow(g, key, {
            extraClass: " compact" + (when === "future" ? " locked" : ""),
            canToggle: when !== "future",
          }));
        }
        block.append(ul);
      }
      box.append(block);
    }

    $("progress").textContent = total ? `${done} de ${total} hechos${weekOffset === 0 ? " hasta hoy" : ""}` : "";
  }

  $("tab-today").onclick = () => { view = "today"; localStorage.setItem(VIEW_KEY, view); render(); scrollTo(0, 0); };
  $("tab-week").onclick = () => { view = "week"; weekOffset = 0; localStorage.setItem(VIEW_KEY, view); render(); scrollTo(0, 0); };
  $("week-prev").onclick = () => { weekOffset--; render(); };
  $("week-next").onclick = () => { weekOffset++; render(); };
  $("week-label").onclick = () => { weekOffset = 0; render(); };

  // Marca o desmarca un objetivo en un día (hoy o un día pasado)
  function toggle(id, key) {
    const g = state.goals.find((x) => x.id === id);
    if (!g || !key) return;
    const i = g.done.indexOf(key);
    if (i >= 0) g.done.splice(i, 1);
    else g.done.push(key);
    save();
    render();
  }

  // ---------- Toque y "mantener pulsado" ----------
  // key = día que marca un toque; null si no se puede marcar (días futuros)
  function attachPress(el, id, key) {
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
        openActions(id);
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
      if (!wasLong) toggle(id, key);
    });
    el.addEventListener("pointercancel", cancel);
    el.addEventListener("pointerleave", cancel);
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(id, key); }
    });
  }

  // ---------- Hojas (menús inferiores) ----------
  function openOverlay(id) { $(id).hidden = false; }
  function closeOverlay(id) { $(id).hidden = true; }
  document.querySelectorAll(".overlay").forEach((ov) => {
    ov.addEventListener("click", (e) => { if (e.target === ov) ov.hidden = true; });
  });

  let currentId = null;

  function openActions(id) {
    const g = state.goals.find((x) => x.id === id);
    if (!g) return;
    currentId = id;
    $("sheet-title").textContent = g.name;
    openOverlay("sheet");
  }
  $("sheet-cancel").onclick = () => closeOverlay("sheet");
  $("sheet-edit").onclick = () => { closeOverlay("sheet"); openEditor(currentId); };
  $("sheet-delete").onclick = () => {
    const g = state.goals.find((x) => x.id === currentId);
    if (!g) return;
    closeOverlay("sheet");
    $("confirm-title").textContent = `¿Borrar «${g.name}»?`;
    openOverlay("confirm");
  };
  $("confirm-no").onclick = () => closeOverlay("confirm");
  $("confirm-yes").onclick = () => {
    state.goals = state.goals.filter((x) => x.id !== currentId);
    save();
    closeOverlay("confirm");
    render();
  };

  // ---------- Crear / editar ----------
  let editingId = null;
  let editDays = new Set(ALL_DAYS);

  const daysBox = $("edit-days");
  WEEK.forEach((w) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "day";
    b.textContent = w.short;
    b.dataset.d = w.d;
    b.setAttribute("aria-pressed", "true");
    b.onclick = () => {
      if (editDays.has(w.d)) editDays.delete(w.d);
      else editDays.add(w.d);
      paintDays();
    };
    daysBox.append(b);
  });
  function paintDays() {
    daysBox.querySelectorAll(".day").forEach((b) => {
      const on = editDays.has(Number(b.dataset.d));
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
  }

  function openEditor(id) {
    editingId = id || null;
    const g = id ? state.goals.find((x) => x.id === id) : null;
    $("edit-title").textContent = g ? "Editar objetivo" : "Nuevo objetivo";
    $("edit-name").value = g ? g.name : "";
    $("edit-time").value = g ? g.time : "";
    editDays = new Set(g ? g.days : ALL_DAYS);
    paintDays();
    $("edit-error").hidden = true;
    openOverlay("edit");
    if (!g) setTimeout(() => $("edit-name").focus(), 60);
  }

  $("add-btn").onclick = () => openEditor(null);
  $("edit-cancel").onclick = () => closeOverlay("edit");
  $("edit-notime").onclick = () => { $("edit-time").value = ""; };

  $("edit-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("edit-name").value.trim().replace(/\s+/g, " ");
    const time = $("edit-time").value || "";
    const days = ALL_DAYS.filter((d) => editDays.has(d));
    const err = $("edit-error");
    if (!name) { err.textContent = "Escribe el nombre del objetivo."; err.hidden = false; return; }
    if (!days.length) { err.textContent = "Elige al menos un día."; err.hidden = false; return; }

    if (editingId) {
      const g = state.goals.find((x) => x.id === editingId);
      if (g) { g.name = name; g.time = time; g.days = days; }
    } else {
      state.goals.push({ id: uid(), name, time, days, done: [], created: dateKey(new Date()) });
    }
    save();
    $("edit-name").blur();
    closeOverlay("edit");
    render();
  });

  // ---------- Avisos (.ics) ----------
  const timedGoals = () => sortGoals(state.goals.filter((g) => g.time));

  // Lo que importa para los avisos: nombre, hora y días de los objetivos con hora
  function reminderSignature() {
    return JSON.stringify(timedGoals().map((g) => [g.id, g.name, g.time, g.days.slice().sort()]));
  }

  function renderBanner() {
    const banner = $("banner");
    const hasTimed = timedGoals().length > 0;
    if (state.icsSignature !== null && state.icsSignature !== reminderSignature()) {
      $("banner-text").textContent = "Has cambiado objetivos u horas. Vuelve a pulsar «Activar avisos» para que los recordatorios estén al día.";
      banner.hidden = false;
    } else {
      banner.hidden = true;
    }
    $("ics-btn").textContent = state.icsSignature !== null && hasTimed ? "Actualizar avisos" : "Activar avisos";
  }

  const icsEscape = (s) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

  // Las líneas de un .ics no deben pasar de 75 bytes
  function fold(line) {
    const bytes = new TextEncoder();
    if (bytes.encode(line).length <= 75) return line;
    const out = [];
    let cur = "";
    for (const ch of line) {
      const limit = out.length ? 74 : 75;
      if (bytes.encode(cur + ch).length > limit) { out.push(cur); cur = ""; }
      cur += ch;
    }
    out.push(cur);
    return out.join("\r\n ");
  }

  const icsDate = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const icsStamp = (d) =>
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;

  function buildIcs() {
    const now = new Date();
    const stamp = icsStamp(now);
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Objetivos//App de objetivos diarios//ES",
      "CALSCALE:GREGORIAN",
      "METHOD:PUBLISH",
      "X-WR-CALNAME:Objetivos",
      "X-APPLE-CALENDAR-COLOR:#0A7C5A",
    ];
    for (const g of timedGoals()) {
      // Primer día que toca, a partir de hoy
      let start = new Date(now);
      start.setHours(0, 0, 0, 0);
      for (let i = 0; i < 7 && !isScheduled(g, start); i++) start = addDays(start, 1);
      const [h, m] = g.time.split(":").map(Number);
      const startStr = `${icsDate(start)}T${pad(h)}${pad(m)}00`;
      const endMin = h * 60 + m + 15;
      const endStr = endMin < 24 * 60
        ? `${icsDate(start)}T${pad(Math.floor(endMin / 60))}${pad(endMin % 60)}00`
        : `${icsDate(start)}T235900`;
      const byday = WEEK.filter((w) => g.days.includes(w.d)).map((w) => w.ics).join(",");

      lines.push(
        "BEGIN:VEVENT",
        `UID:${g.id}@objetivos`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${startStr}`,
        `DTEND:${endStr}`,
        `RRULE:FREQ=WEEKLY;BYDAY=${byday}`,
        `SUMMARY:${icsEscape(g.name)}`,
        "DESCRIPTION:Objetivo diario",
        "TRANSP:TRANSPARENT",
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${icsEscape(g.name)}`,
        "TRIGGER:PT0M",
        "END:VALARM",
        "END:VEVENT"
      );
    }
    lines.push("END:VCALENDAR");
    return lines.map(fold).join("\r\n") + "\r\n";
  }

  $("ics-btn").onclick = () => {
    const steps = $("ics-steps");
    const n = timedGoals().length;
    if (!n) {
      steps.innerHTML = state.icsSignature !== null
        ? "<p>Ya no tienes objetivos con hora.</p><p>Para quitar los avisos antiguos: en la app Calendario, toca «Calendarios», pulsa la (i) junto a «Objetivos», baja y toca «Eliminar calendario».</p>"
        : "<p>Ninguno de tus objetivos tiene hora.</p><p class=\"muted\">Edita un objetivo (mantenlo pulsado) y ponle una hora para poder recibir avisos.</p>";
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
  function tick() {
    if (dateKey(new Date()) !== renderedDay || document.visibilityState === "visible") render();
  }
  function scheduleTick() {
    const now = new Date();
    setTimeout(() => { tick(); scheduleTick(); }, (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 50);
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") render(); });
  window.addEventListener("pageshow", render);
  window.addEventListener("focus", render);
  window.addEventListener("storage", (e) => { if (e.key === STORE_KEY) { state = load(); render(); } });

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
