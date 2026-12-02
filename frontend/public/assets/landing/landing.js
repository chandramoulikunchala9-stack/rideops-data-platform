// Lens landing page behaviour: the hero run, the fleet ribbons, the query console and the reveals.
// Every element is readable without this script; it only animates what is already there.

// ?motion=off shows every finished state at once (for screenshots and printing)
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  || new URLSearchParams(window.location.search).get("motion") === "off";
if (reduceMotion) document.documentElement.classList.add("still");
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const icon = (id) => `<svg class="ic" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const PREFILL_KEY = "lens:connect-url";

/* ------------------------------------------------------------------ nav */
const nav = $("[data-nav]");
const toggle = $("[data-nav-toggle]");
const onScroll = () => nav.classList.toggle("is-scrolled", window.scrollY > 8);
onScroll();
window.addEventListener("scroll", onScroll, { passive: true });
toggle.addEventListener("click", () => {
  const open = nav.classList.toggle("is-open");
  toggle.setAttribute("aria-expanded", String(open));
});
$$(".nav__links a").forEach((a) => a.addEventListener("click", () => {
  nav.classList.remove("is-open");
  toggle.setAttribute("aria-expanded", "false");
}));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && nav.classList.contains("is-open")) {
    nav.classList.remove("is-open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.focus();
  }
});

// The nav marks the section in view, so the active place is always shown.
const navLinks = new Map($$(".nav__links a[href^='#']").map((a) => [a.getAttribute("href").slice(1), a]));
const spy = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    const link = navLinks.get(entry.target.id);
    if (!link) return;
    if (entry.isIntersecting) {
      navLinks.forEach((l) => l.classList.remove("is-here"));
      link.classList.add("is-here");
    } else {
      link.classList.remove("is-here");
    }
  });
}, { rootMargin: "-45% 0px -50% 0px" });
navLinks.forEach((_, id) => { const el = document.getElementById(id); if (el) spy.observe(el); });

/* ------------------------------------------------------------ connect forms */
const SCHEME = /^(postgres|postgresql|mysql|mariadb|mssql|sqlserver|mongodb|mongodb\+srv|sqlite)(\+[a-z0-9]+)?:\/\//i;
$$("[data-connect]").forEach((form) => {
  const input = $("input", form);
  const error = $("[data-error]", form);
  const clear = () => { error.textContent = ""; form.classList.remove("has-error"); input.removeAttribute("aria-invalid"); };
  input.addEventListener("input", clear);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const value = input.value.trim();
    if (value && !SCHEME.test(value)) {
      form.classList.add("has-error");
      input.setAttribute("aria-invalid", "true");
      error.textContent = "That does not look like a connection URL. Start it with postgresql://, mysql://, sqlserver://, mongodb:// or mongodb+srv://, or leave it empty to fill in a form.";
      input.focus();
      return;
    }
    // The URL stays in this tab only; the add-connection page reads it once and forgets it.
    try {
      if (value) sessionStorage.setItem(PREFILL_KEY, value);
      else sessionStorage.removeItem(PREFILL_KEY);
    } catch { /* storage blocked: Lens still opens, with an empty form */ }
    window.location.href = form.getAttribute("action");
  });
});

/* ------------------------------------------------------------- hero run */
const STAGE_NAMES = ["DNS", "Network policy", "TCP", "TLS", "Sign-in", "Schema sync", "Insights"];
const RUNS = {
  postgres: {
    url: ["postgresql://lens_ro@shop-prod.internal:5432/", "shop"],
    stages: [["pass", "4 ms"], ["pass", "allowed"], ["pass", "12 ms"], ["pass", "1.3"], ["pass", "read-only role"], ["pass", "41 tables"], ["pass", "3 found"]],
    status: { tone: "good", label: "Healthy", note: "Score 94, checked just now" },
    lat: { value: "12", unit: "ms", series: [14, 13, 15, 12, 14, 13, 16, 12, 13, 12, 14, 12, 13, 12] },
    tables: { k: "Tables", value: "41", unit: "in 2 schemas", split: [["public", 38, "var(--s1)"], ["ops", 3, "var(--s2)"]] },
    size: { value: "3.8", unit: "GB", note: "Grew 80 MB in 7 days", largest: "largest: booking_events" },
    says: "3 insights: an unindexed foreign key, a table without a primary key, and a table that stopped updating.",
  },
  mysql: {
    url: ["mysql://lens_ro@orders-legacy.internal:3306/", "orders"],
    stages: [["pass", "6 ms"], ["pass", "allowed"], ["fail", "timed out, 10 s"], ["skip", "not run"], ["skip", "not run"], ["skip", "not run"], ["skip", "not run"]],
    status: { tone: "bad", label: "Unreachable", note: "Down since 10:42, alert sent at 10:44" },
    lat: { value: "none", unit: "no answer", series: [18, 17, 19, 18, 21, 18, 17, 19, 18, 20, null, null, null, null] },
    tables: { k: "Tables", value: "38", unit: "at the last sync", split: [["orders", 38, "var(--s1)"]] },
    size: { value: "1.2", unit: "GB", note: "At the last sync, 10:30", largest: "largest: order_lines" },
    says: "DNS and the network policy pass, so the path stops at the database host. An alert fires after 2 failed checks and the runbook opens with it.",
  },
  mssql: {
    url: ["sqlserver://lens_ro@billing-mssql.internal:1433/", "billing"],
    stages: [["pass", "5 ms"], ["pass", "allowed"], ["pass", "21 ms"], ["pass", "1.2"], ["warn", "role can write"], ["pass", "62 tables"], ["pass", "5 found"]],
    status: { tone: "good", label: "Healthy", note: "Score 81, one warning" },
    lat: { value: "38", unit: "ms", series: [36, 41, 38, 35, 44, 39, 37, 40, 38, 42, 37, 39, 36, 38] },
    tables: { k: "Tables", value: "62", unit: "in 4 schemas", split: [["dbo", 41, "var(--s1)"], ["billing", 14, "var(--s2)"], ["audit", 5, "var(--s3)"], ["etl", 2, "var(--neutral)"]] },
    size: { value: "12.4", unit: "GB", note: "Grew 74 MB in 7 days", largest: "largest: invoice_lines" },
    says: "The role can write. Lens shows the SQL for a read-only role; it never changes permissions itself.",
  },
  mongodb: {
    url: ["mongodb+srv://lens_ro@catalog-atlas.example.net/", "catalog"],
    stages: [["pass", "SRV, 9 ms"], ["pass", "allowed"], ["pass", "27 ms"], ["pass", "1.3"], ["pass", "read role"], ["pass", "14 collections"], ["pass", "2 found"]],
    status: { tone: "good", label: "Healthy", note: "Score 97, replica set in sync" },
    lat: { value: "27", unit: "ms", series: [29, 26, 28, 27, 31, 26, 25, 28, 27, 26, 29, 27, 26, 27] },
    tables: { k: "Collections", value: "14", unit: "in 1 database", split: [["catalog", 14, "var(--s1)"]] },
    size: { value: "860", unit: "MB", note: "Grew 39 MB in 7 days", largest: "largest: products" },
    says: "Queries run as find and aggregate only, through the same read-only guard as SQL.",
  },
  sqlite: {
    url: ["sqlite:///uploads/", "events.sqlite"],
    stages: [["skip", "not needed"], ["skip", "not needed"], ["skip", "not needed"], ["skip", "not needed"], ["pass", "opened read-only"], ["pass", "9 tables"], ["pass", "1 found"]],
    status: { tone: "good", label: "Healthy", note: "Score 92, file checked just now" },
    lat: { value: "1", unit: "ms", series: [1, 1, 2, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1] },
    tables: { k: "Tables", value: "9", unit: "in 1 file", split: [["main", 9, "var(--s1)"]] },
    size: { value: "24", unit: "MB", note: "Uploaded file", largest: "largest: events" },
    says: "Sessions, locks and replication are not available for SQLite, and Lens says so instead of showing zeros.",
  },
};
const ORDER = ["postgres", "mysql", "mssql", "mongodb", "sqlite"];
// every run is a new dated entry in the margin: the number and the clock only ever move forward
const entryEl = document.querySelector("[data-entry]");
let entryNo = 39;
let clock = 11 * 60 + 31;
function stampEntry(_key, next) {
  if (!entryEl) return;
  if (next) {
    entryNo += 1;
    clock += 4 + (entryNo % 2);
  }
  const hh = String(Math.floor(clock / 60) % 24).padStart(2, "0");
  const mm = String(clock % 60).padStart(2, "0");
  entryEl.textContent = `Entry ${String(entryNo).padStart(3, "0")} · 27 Nov 2026 · ${hh}:${mm}`;
}
// phones get a shorter sample so the highlighted database name stays in view
const SHORT_URL = {
  postgres: ["postgresql://shop-prod/", "shop"],
  mysql: ["mysql://orders-legacy/", "orders"],
  mssql: ["sqlserver://billing-mssql/", "billing"],
  mongodb: ["mongodb+srv://catalog-atlas/", "catalog"],
  sqlite: ["sqlite:///uploads/", "events.sqlite"],
};
const narrow = window.matchMedia("(max-width: 599px)");
const sampleUrl = (key) => (narrow.matches ? SHORT_URL[key] : RUNS[key].url);
const PLACEHOLDERS = {
  postgres: "postgresql://user@host:5432/database",
  mysql: "mysql://user@host:3306/database",
  mssql: "sqlserver://user@host:1433/database",
  mongodb: "mongodb+srv://user@cluster.example.net/database",
  sqlite: "Upload a .sqlite file in Lens, or sqlite:///path/file.sqlite",
};
const STATE_ICON = { queued: "clock", run: "spin", pass: "check", warn: "warn", fail: "x", skip: "dash" };
const TONE_ICON = { good: "check", warn: "warn", bad: "x" };

const hero = $("[data-hero]");
const heroForm = $("[data-hero-form]");
const heroInput = $("#hero-url");
const ghost = $("[data-ghost]");
const stageEls = $$("[data-stages] .stage");
const cells = $$("[data-report] [data-cell]");
const says = $("[data-says]");
const slot = (name) => $(`[data-slot="${name}"]`, hero);
const demoToggle = $("[data-demo-toggle]");
const engineBtns = $$(".engine");

function setStage(el, [state, detail]) {
  el.dataset.state = state;
  $("use", el).setAttribute("href", `#i-${STATE_ICON[state]}`);
  $(".stage__d", el).textContent = state === "queued" ? "" : detail;
}

function renderReport(run) {
  const statusCell = cells[0];
  statusCell.dataset.tone = run.status.tone;
  $("use", slot("status-ic")).setAttribute("href", `#i-${TONE_ICON[run.status.tone]}`);
  slot("status").textContent = run.status.label;
  slot("status-note").textContent = run.status.note;

  slot("lat").textContent = run.lat.value === "none" ? "No answer" : run.lat.value;
  slot("lat-unit").textContent = run.lat.value === "none" ? "" : run.lat.unit;
  const max = Math.max(...run.lat.series.filter((v) => v !== null)) * 1.25;
  slot("lat-bars").innerHTML = run.lat.series
    .map((v) => (v === null ? `<i class="is-miss"></i>` : `<i style="--h:${(v / max).toFixed(3)}"></i>`))
    .join("");

  slot("tables-k").textContent = run.tables.k;
  slot("tables").textContent = run.tables.value;
  slot("tables-unit").textContent = run.tables.unit;
  const total = run.tables.split.reduce((n, [, v]) => n + v, 0);
  slot("tables-split").innerHTML = run.tables.split
    .map(([, v, c]) => `<i style="--w:${((v / total) * 100).toFixed(2)}%;--c:${c}"></i>`).join("");
  slot("tables-legend").innerHTML = run.tables.split
    .map(([name, v, c]) => `<span><i style="--c:${c}"></i>${name} ${v}</span>`).join("");

  slot("size").textContent = run.size.value;
  slot("size-unit").textContent = run.size.unit;
  slot("size-note").textContent = run.size.note;
  slot("size-largest").textContent = run.size.largest;
  slot("says").textContent = run.says;
}

let current = "postgres";
let token = 0;          // bumps on every new run, so an older run stops at its next await
let autoplay = !reduceMotion;
let userTookOver = false;
let heroVisible = true;
let loopTimer = null;

function pressEngine(key) {
  engineBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.engine === key)));
  heroInput.placeholder = PLACEHOLDERS[key];
}

function showFinished(key) {
  const run = RUNS[key];
  stageEls.forEach((el, i) => setStage(el, run.stages[i]));
  renderReport(run);
  cells.forEach((c) => c.classList.remove("is-pending"));
  says.classList.remove("is-pending");
  const [head, db] = sampleUrl(key);
  ghost.innerHTML = `${head}<span class="hl">${db}</span>`;
}

async function playRun(key) {
  const my = ++token;
  const alive = () => my === token;
  stampEntry(key, current !== key || my > 1);
  current = key;
  pressEngine(key);
  clearTimeout(loopTimer);
  const run = RUNS[key];

  if (reduceMotion) { showFinished(key); return; }

  // reset: stages queue, report dims
  stageEls.forEach((el, i) => setStage(el, ["queued", run.stages[i][1]]));
  cells.forEach((c) => c.classList.add("is-pending"));
  says.classList.add("is-pending");

  // type the URL into the ghost (only while the visitor has not typed their own)
  if (!userTookOver) {
    const [head, db] = sampleUrl(key);
    const full = head + db;
    ghost.textContent = "";
    for (let i = 1; i <= full.length; i++) {
      if (!alive()) return;
      const typed = full.slice(0, i);
      ghost.innerHTML = typed.length > head.length
        ? `${head}<span class="hl">${typed.slice(head.length)}</span>`
        : typed;
      await wait(i < head.length * 0.3 ? 34 : 18);
    }
    await wait(380);
  } else {
    await wait(200);
  }

  // stages tick on a steady beat; a failed stage stops the rest
  for (let i = 0; i < stageEls.length; i++) {
    if (!alive()) return;
    const [state] = run.stages[i];
    if (state === "skip") { setStage(stageEls[i], run.stages[i]); await wait(90); continue; }
    setStage(stageEls[i], ["run", ""]);
    await wait(state === "fail" ? 1300 : 430);
    if (!alive()) return;
    setStage(stageEls[i], run.stages[i]);
  }

  renderReport(run);
  for (const c of cells) {
    if (!alive()) return;
    c.classList.remove("is-pending");
    await wait(110);
  }
  says.classList.remove("is-pending");

  if (autoplay && alive()) {
    loopTimer = setTimeout(() => {
      if (!alive() || !autoplay) return;
      if (!heroVisible || document.hidden) { waitingForView = true; return; }
      playRun(ORDER[(ORDER.indexOf(key) + 1) % ORDER.length]);
    }, 5200);
  }
}
let waitingForView = false;

function resumeIfWaiting() {
  if (waitingForView && autoplay && heroVisible && !document.hidden) {
    waitingForView = false;
    playRun(ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]);
  }
}

function setAutoplay(on) {
  autoplay = on;
  demoToggle.setAttribute("aria-pressed", String(!on));
  $("use", demoToggle).setAttribute("href", on ? "#i-pause" : "#i-play");
  $("span", demoToggle).textContent = on ? "Pause" : "Play";
  if (!on) {
    // pause: finish the current run at once, so nothing is left half drawn
    token++;
    clearTimeout(loopTimer);
    showFinished(current);
  } else {
    playRun(ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]);
  }
}

if (hero) {
  requestAnimationFrame(() => hero.classList.add("is-in"));
  heroForm.classList.toggle("is-ghosting", true);
  showFinished("postgres");

  engineBtns.forEach((btn) => btn.addEventListener("click", () => {
    if (reduceMotion || !autoplay) { token++; current = btn.dataset.engine; pressEngine(current); showFinished(current); return; }
    playRun(btn.dataset.engine);
  }));

  demoToggle.addEventListener("click", () => setAutoplay(!autoplay));
  if (reduceMotion) { demoToggle.hidden = true; }

  // the visitor's own URL replaces the example
  const takeOver = () => {
    if (userTookOver) return;
    userTookOver = true;
    heroForm.classList.remove("is-ghosting");
  };
  heroInput.addEventListener("focus", takeOver);
  heroInput.addEventListener("input", takeOver);
  heroInput.addEventListener("blur", () => {
    if (!heroInput.value) { userTookOver = false; heroForm.classList.add("is-ghosting"); }
  });

  new IntersectionObserver(([entry]) => {
    heroVisible = entry.isIntersecting;
    resumeIfWaiting();
  }, { threshold: 0.15 }).observe(hero);
  document.addEventListener("visibilitychange", resumeIfWaiting);

  if (!reduceMotion) setTimeout(() => playRun("postgres"), 500);
}

/* ------------------------------------------------------------ reveals */
const reveal = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (!entry.isIntersecting) return;
    entry.target.classList.add("is-in");
    entry.target.dispatchEvent(new CustomEvent("reveal"));
    reveal.unobserve(entry.target);
  });
}, { threshold: 0.25 });
$$("[data-reveal]").forEach((el) => reveal.observe(el));
// safety: anything still waiting after a while is revealed, so no content stays dimmed
setTimeout(() => $$("[data-reveal]:not(.is-in)").forEach((el) => {
  el.classList.add("is-in");
  el.dispatchEvent(new CustomEvent("reveal"));
  reveal.unobserve(el);
}), reduceMotion ? 0 : 15000);
$$(".checks li").forEach((li, i) => li.style.setProperty("--i", i));

/* ------------------------------------------------------------ fleet ribbons */
const NOW_MIN = 11 * 60 + 24; // the demo clock reads 11:24
const fmt = (m) => {
  const t = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};
function seeded(seed) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
const PATTERNS = {
  down:     { base: 18,  marks: [[40, 41, "warn"], [92, 95, "bad"]] },
  degraded: { base: 140, marks: [[58, 63, "warn"], [89, 95, "warn"]] },
  blip:     { base: 38,  marks: [[30, 31, "warn"]] },
  good:     { base: 12,  marks: [] },
  good2:    { base: 27,  marks: [[70, 70, "warn"]] },
  good3:    { base: 1,   marks: [] },
  paused:   { base: 9,   marks: [[86, 95, "paused"]] },
};
const LABEL = { good: "Healthy", warn: "Degraded", bad: "Unreachable", paused: "Paused" };
$$(".frow").forEach((row, r) => {
  const p = PATTERNS[row.dataset.ribbon];
  const rnd = seeded(97 + r * 31);
  const states = Array.from({ length: 96 }, () => "good");
  p.marks.forEach(([a, b, t]) => { for (let i = a; i <= b; i++) states[i] = t; });
  const ribbon = $(".ribbon", row);
  ribbon.innerHTML = states.map((t, i) => {
    const start = NOW_MIN - (96 - i) * 15 + 9; // bars start on the quarter hour
    const q = start - (start % 15);
    let detail = "";
    if (t === "good") detail = `${Math.max(1, Math.round(p.base * (0.85 + rnd() * 0.35)))} ms`;
    if (t === "warn") detail = `${Math.round(Math.max(260, p.base * 2.4) * (0.9 + rnd() * 0.3))} ms`;
    if (t === "bad") detail = "no answer";
    if (t === "paused") detail = "no checks";
    return `<i data-t="${t}" style="--i:${i}" data-tip="${fmt(q)} to ${fmt(q + 15)}|${LABEL[t]}|${detail}"></i>`;
  }).join("");
});

const fleet = $("[data-fleet]");
const tip = $("[data-tip]");
let hovered = null;
fleet.addEventListener("pointermove", (e) => {
  const bar = e.target.closest(".ribbon i");
  if (bar === hovered) return;
  hovered?.classList.remove("is-hover");
  hovered = bar;
  if (!bar) { tip.classList.remove("is-on"); return; }
  bar.classList.add("is-hover");
  const [when, state, detail] = bar.dataset.tip.split("|");
  const name = $(".frow__name b", bar.closest(".frow")).textContent;
  tip.innerHTML = `<b>${name}</b> ${when}<br>${state}, ${detail}`;
  const fr = fleet.getBoundingClientRect();
  const br = bar.getBoundingClientRect();
  const x = Math.min(Math.max(br.left + br.width / 2 - fr.left, 90), fr.width - 90);
  tip.style.left = `${x}px`;
  tip.style.top = `${br.top - fr.top - 58}px`;
  tip.classList.add("is-on");
});
fleet.addEventListener("pointerleave", () => {
  hovered?.classList.remove("is-hover");
  hovered = null;
  tip.classList.remove("is-on");
});

/* ------------------------------------------------------------ histogram */
const hist = $("[data-hist]");
if (hist) {
  // a right-skewed fare distribution, drawn from fixed numbers
  const H = [6, 18, 42, 71, 92, 100, 94, 81, 66, 52, 41, 33, 26, 20, 16, 12, 9, 7, 6, 4, 3, 3, 2, 2, 1, 1, 1, 1];
  hist.innerHTML = H.map((h, i) => `<i style="--h:${(h / 100).toFixed(2)};--i:${i}"></i>`).join("");
}

/* ------------------------------------------------------------ matrix */
$$("[data-matrix] tr").forEach((tr) => {
  [...tr.dataset.row].forEach((c) => {
    const td = document.createElement("td");
    if (c === "y") td.innerHTML = `<span class="mx mx--y">${icon("check")}<span>Yes</span></span>`;
    if (c === "p") td.innerHTML = `<span class="mx mx--p">${icon("check")}with extension</span>`;
    if (c === "n") td.innerHTML = `<span class="mx mx--n">${icon("dash")}Not available</span>`;
    tr.appendChild(td);
  });
});

/* ------------------------------------------------------------ console */
const consoleEl = $("[data-console]");
if (consoleEl && !reduceMotion) {
  const sql1 = $('[data-sql="1"]', consoleEl);
  const sql2 = $('[data-sql="2"]', consoleEl);
  const res1 = $('[data-result="1"]', consoleEl);
  const res2 = $('[data-result="2"]', consoleEl);
  const html1 = sql1.innerHTML;
  const html2 = sql2.innerHTML;
  [res1, sql2, res2].forEach((el) => el.classList.add("is-hidden"));
  sql1.innerHTML = "";

  // types the text of a highlighted block, then restores its markup
  async function type(el, html) {
    const tmp = document.createElement("div");
    tmp.innerHTML = html;
    const text = tmp.textContent;
    el.classList.add("is-typing");
    for (let i = 1; i <= text.length; i++) {
      el.textContent = text.slice(0, i);
      await wait(text[i - 1] === "\n" ? 140 : 26);
    }
    el.innerHTML = html;
    el.classList.remove("is-typing");
  }

  consoleEl.addEventListener("reveal", async () => {
    await wait(300);
    await type(sql1, html1);
    await wait(350);
    res1.classList.remove("is-hidden");
    await wait(1400);
    sql2.innerHTML = "";
    sql2.classList.remove("is-hidden");
    await type(sql2, html2);
    await wait(450);
    res2.classList.remove("is-hidden");
  }, { once: true });
}

/* ------------------------------------------------------------ gates */
const gates = $("[data-gates]");
function sizeLanes() {
  $$(".lane", gates).forEach((lane) => {
    const pkt = $(".pkt", lane);
    const end = $(".lane__end", lane);
    const travel = lane.clientWidth - pkt.offsetWidth - end.offsetWidth - 24;
    lane.style.setProperty("--travel", `${Math.max(0, travel)}px`);
  });
}
if (gates) {
  sizeLanes();
  window.addEventListener("resize", sizeLanes, { passive: true });
}
