// CAPA Copilot film. Every frame is a pure function of t (seconds): window.seek(t) sets the whole stage.
// Product footage is real captures of the production app on one-atlas-gyct (capture/shots/, 16 Dec 2026, DEMO DATA),
// taken at device resolution with the Chrome zoom tool and stitched (capture/stitch.py, capture/vmerge.py).
// Beats are timed from vo/durations.js and vo/words.js (estimate_vo.py until the ElevenLabs voice exists).
// window.TIMELINE and window.EVENTS (sound cues) drive audio.py and mix.py. Adapted from the Leapfrog film.
(function () {
  const $ = (id) => document.getElementById(id);
  const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
  const ease = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
  const out = (x) => 1 - Math.pow(1 - clamp(x), 3);
  const seg = (u, a, b) => ease((u - a) / (b - a));
  const segO = (u, a, b) => out((u - a) / (b - a));
  const lerp = (a, b, p) => a + (b - a) * p;
  const css = (el, o) => { for (const k in o) el.style[k] = o[k]; };
  const show = (el, p, dy = 18) => css(el, { opacity: p, transform: `translateY(${(1 - p) * dy}px)` });
  const mark = (id, t0, d = 0.7) => $(id).style.setProperty("--hl-w", `${100 * seg(T0, t0, t0 + d)}%`);
  let T0 = 0;  // the time being drawn (mark() reads it)

  // ---------- timeline ----------
  const W = window.WORDS, D = window.DUR;
  const ORDER = ["hook", "pain", "brand", "issue", "panel", "how", "eightd", "capa", "rovo", "agent", "forge", "tryit", "close"];
  const GAP = 0.6, LEAD = 0.35;
  const TAIL = { hook: 0.9, pain: 0.9, brand: 0.6, issue: 1.9, panel: 1.4, how: 1.2, eightd: 1.8, capa: 1.4, rovo: 1.8, agent: 1.2, forge: 1.2, tryit: 1.2, close: 3.8 };
  const T = {}; let acc = 0.3;
  for (const id of ORDER) { const len = D[id] + GAP + (TAIL[id] || 0); T[id] = { start: acc, voice: acc + LEAD, len }; acc += len; }
  const TOTAL = +acc.toFixed(3);
  const EVENTS = [];
  const ev = (t, type, o = {}) => EVENTS.push({ t: +t.toFixed(3), type, ...o });
  const w = (id, k, end = false) => { const ws = W[id]; const x = ws[k < 0 ? ws.length + k : k]; return T[id].voice + (end ? x[2] : x[1]); };
  // time of the n-th word (1-based) that starts with `word` (case-insensitive, punctuation ignored)
  const wf = (id, word, n = 1) => {
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9-]/g, "");
    let seen = 0;
    for (let k = 0; k < W[id].length; k++) if ((norm(W[id][k][0]).startsWith(word) || W[id][k][0].toLowerCase().includes("\u2014" + word)) && ++seen === n) return w(id, k);
    console.warn("word not found", id, word, n); return T[id].voice + D[id] * 0.5;  // Whisper spelled it differently: fall back to mid-line (srt/check stills catch it)
  };
  const END = (id) => T[id].start + T[id].len;

  window.TIMELINE = { order: ORDER, beats: ORDER, T, total: TOTAL, duck: [] };
  window.EVENTS = EVENTS; window.DIEGETIC = [];

  const FADE = 0.55, WIN = {};
  ORDER.forEach((id, i) => { WIN["s-" + id] = [i ? T[id].start : -1, i < ORDER.length - 1 ? T[ORDER[i + 1]].start + FADE + 0.05 : TOTAL + 2]; });
  for (const id in WIN) if (id !== "s-hook") ev(WIN[id][0] - 0.05, "whoosh", { v: 0.4 });

  // a real capture inside a viewport, scaled to width `dw`; highlight boxes are in the capture's own pixels
  function shot(vp, src, nw, dw, top = 0) {
    const s = dw / nw, box = document.createElement("div");
    box.className = "shot"; box.style.top = top + "px";
    box.innerHTML = `<img src="${src}" style="width:${dw}px">`;
    vp.appendChild(box);
    const hl = (x0, y0, x1, y1, cls = "") => {
      const h = document.createElement("div"); h.className = "hlbox " + cls;
      css(h, { left: x0 * s - 6 + "px", top: y0 * s - 6 + "px", width: (x1 - x0) * s + 12 + "px", height: (y1 - y0) * s + 12 + "px" });
      box.appendChild(h); return h;
    };
    const cover = (x0, y0, x1, y1) => {  // hides a result until the click that made it
      const c = document.createElement("div");
      css(c, { position: "absolute", background: "#fff", left: x0 * s + "px", top: y0 * s + "px", width: (x1 - x0) * s + "px", height: (y1 - y0) * s + "px" });
      box.appendChild(c); return c;
    };
    return { box, s, hl, cover, img: box.firstChild };
  }
  const glow = (h, p) => { h.style.opacity = p; };

  // the shared cursor: path of [t, x, y] keys in stage pixels, clicks at given times
  const cur = $("cur"), ring = $("ring");
  const CUR = [];  // {a, b, path:[[t,x,y]...], clicks:[t]}
  function cursorAt(t) {
    let vis = 0, x = 0, y = 0, rp = 0, rx = 0, ry = 0;
    for (const c of CUR) {
      if (t < c.a || t > c.b) continue;
      vis = Math.min(seg(t, c.a, c.a + 0.3), 1 - seg(t, c.b - 0.3, c.b));
      const P = c.path; let k = 0; while (k < P.length - 1 && t > P[k + 1][0]) k++;
      const [ta, xa, ya] = P[k], [tb, xb, yb] = P[Math.min(k + 1, P.length - 1)];
      const p = tb > ta ? seg(t, ta, tb) : 1; x = lerp(xa, xb, p); y = lerp(ya, yb, p);
      for (const ct of c.clicks) if (t >= ct && t < ct + 0.5) { rp = (t - ct) / 0.5; rx = x; ry = y; }
    }
    css(cur, { opacity: vis, left: x - 6 + "px", top: y - 4 + "px", transform: `scale(${rp > 0 && rp < 0.3 ? 0.88 : 1})` });
    css(ring, { opacity: rp ? (1 - rp) * 0.9 : 0, left: rx + "px", top: ry + "px", transform: `scale(${0.4 + rp * 0.9})` });
  }
  const click = (c, t) => { c.clicks.push(t); ev(t, "click"); };

  // 1 · hook: a new nonconformance in front of the closed history (real QUAL titles from the sample plant)
  const HIST = [["QUAL-3", "Burrs on mounting holes, housing H-220"], ["QUAL-11", "Paint peeling on cover C-305 after cross-hatch test"],
    ["QUAL-12", "Orange peel finish on cover C-300"], ["QUAL-13", "Dents on cover C-300 after packing"], ["QUAL-14", "Short shot on molded clip K-210"],
    ["QUAL-4", "Porosity leak on housing H-220, pressure test"], ["QUAL-15", "Flash on molded clip K-210 parting line"],
    ["QUAL-16", "Sink marks on molded knob K-250"], ["QUAL-17", "Gear G-500 tooth profile error"], ["QUAL-18", "Gear G-510 noise at end-of-line test"],
    ["QUAL-19", "Valve body V-610 leak at port thread"], ["QUAL-20", "Valve body V-610 bore scratches"], ["QUAL-21", "Flange F-720 flatness out of tolerance"],
    ["QUAL-28", "Housing H-220 thread damage on M8 holes"], ["QUAL-29", "Cover C-305 colour mismatch"]];
  const rowsHTML = HIST.map(([k, t]) => `<div class="trow" data-k="${k}"><b>${k}</b><span>${t}</span><em>Done</em></div>`).join("");
  $("hk-rows").innerHTML = rowsHTML + rowsHTML;
  const twin = $("hk-rows").querySelector('[data-k="QUAL-4"]');
  const HK = { twin: wf("hook", "near"), bury: wf("hook", "buried") };
  ev(T.hook.start + 0.5, "pop", { v: 0.6 }); ev(HK.twin, "chime", { v: 0.6 });
  function hook(t) {
    const u = t - T.hook.start;
    css($("hk-rows"), { transform: `translateY(${-90 * 5 + 40 - u * 26}px)` });
    $("hk-list").style.opacity = lerp(0.95, 0.5, seg(t, HK.bury, HK.bury + 1.2));
    const c = segO(u, 0.4, 1.1); css($("hk-card"), { opacity: c, transform: `translateY(${(1 - c) * 40}px) scale(${0.96 + 0.04 * c})` });
    twin.classList.toggle("glow", t > HK.twin && t < HK.bury + 0.4);
    show($("hk-pill"), seg(u, 1.2, 1.7), 10);
  }

  // 2 · pain: three cards, one per phrase
  const PN = [wf("pain", "search"), wf("pain", "containment"), wf("pain", "8d")];
  PN.forEach((x, i) => ev(x, "amber", { k: i }));
  function pain(t) {
    const u = t - T.pain.start;
    mark("pn-hl", wf("pain", "takes") - 0.3, 0.6);
    [...$("pn-c").children].forEach((c, i) => { show(c, seg(u, 0.2 + i * 0.12, 0.7 + i * 0.12), 24); c.classList.toggle("on", t >= PN[i]); });
  }

  // 3 · brand
  ev(T.brand.start + 0.15, "chime");
  function brand(t) {
    const u = t - T.brand.start;
    const m = segO(u, 0.1, 0.9); css($("br-wm"), { opacity: m, transform: `translateY(${(1 - m) * 30}px)` });
    const r = wf("brand", "root");
    show($("br-tag"), seg(t, r - 0.25, r + 0.35), 16);
    mark("br-hl", wf("brand", "inside"), 0.7);
    show($("br-small"), seg(t, wf("brand", "for") - 0.2, wf("brand", "for") + 0.4), 10);
  }

  // 4 · issue: the real QUAL-45 view; ends with a click on the app button that opens the panel
  const IS = shot($("is-vp"), "capture/shots/issue45.png", 1984, 1090, 8);
  const isLot = IS.hl(36, 626, 322, 674), isSev = IS.hl(36, 698, 282, 746), isTitle = IS.hl(30, 90, 1374, 154, "y");
  const ISK = { title: wf("issue", "qual"), lot: wf("issue", "supplier"), sev: wf("issue", "severity") };
  const isCur = { a: END("issue") - 1.7, b: END("issue") + 0.4, path: [], clicks: [] };
  const btn = [730 + 154 * IS.s, 200 + 50 + 8 + 206 * IS.s];
  isCur.path = [[isCur.a, 1500, 900], [isCur.a + 0.9, btn[0], btn[1]]]; click(isCur, isCur.a + 1.1); CUR.push(isCur);
  ev(ISK.lot, "check", { k: 0 }); ev(ISK.sev, "check", { k: 1 });
  function issue(t) {
    const u = t - T.issue.start;
    show($("is-txt"), seg(u, 0.1, 0.7), 18);
    mark("is-hl", ISK.lot, 0.7);
    show($("is-pill"), seg(u, 0.9, 1.4), 10);
    const f = segO(u, 0.2, 0.9); css($("is-fr"), { opacity: f, transform: `translateY(${(1 - f) * 30}px)` });
    glow(isTitle, seg(t, ISK.title, ISK.title + 0.4) * (1 - seg(t, ISK.lot - 0.4, ISK.lot)));
    glow(isLot, seg(t, ISK.lot, ISK.lot + 0.4));
    glow(isSev, seg(t, ISK.sev, ISK.sev + 0.4));
  }

  // 5 · panel: the real panel on QUAL-45; it paints top-down, then containment, then the ranked cases
  const PA = shot($("pa-vp"), "capture/shots/panel45.png", 1944, 1040, 4);
  const paBan = PA.hl(22, 66, 1922, 228), paCase = PA.hl(22, 314, 1922, 672), paBadge = PA.hl(188, 330, 340, 374, "y");
  const PK = { paint: T.panel.voice + 0.2, cont: wf("panel", "containment"), close: wf("panel", "closest"), top: wf("panel", "89") };
  ev(PK.cont, "alarm"); ev(PK.close, "pop", { v: 0.6 }); ev(PK.top, "check", { k: 2 });
  function panel(t) {
    const u = t - T.panel.start;
    show($("pa-txt"), seg(u, 0.1, 0.7), 18);
    mark("pa-hl", PK.close, 0.8);
    const f = segO(u, 0.0, 0.6); css($("pa-fr"), { opacity: f, transform: `translateY(${(1 - f) * 30}px)` });
    const r = seg(t, PK.paint, PK.paint + 1.1); PA.box.style.clipPath = `inset(0 0 ${100 - 100 * r}% 0)`;
    const L = [...$("pa-l").children], K = [PK.cont, PK.close, PK.top];
    L.forEach((li, i) => { show(li, seg(t, K[i] - 0.3, K[i] + 0.2), 16); li.classList.toggle("on", t >= K[i]); });
    glow(paBan, seg(t, PK.cont, PK.cont + 0.4) * (1 - seg(t, PK.close - 0.3, PK.close)));
    glow(paCase, seg(t, PK.close, PK.close + 0.4));
    glow(paBadge, seg(t, PK.top, PK.top + 0.3));
  }

  // 6 · how: weights (README), the real match-reason line and footer, the trigger
  $("hw-why").innerHTML = `<img src="capture/shots/panel45.png" style="position:absolute;width:${1944 * 0.586}px;left:${-30 * 0.586}px;top:${-608 * 0.586}px">`;
  $("hw-fresh").innerHTML = `<img src="capture/shots/fresh-analysis.png" style="width:624px;display:block">`;
  const HW = { why: wf("how", "same"), det: wf("how", "deterministic"), trig: wf("how", "trigger") };
  const WTS = [0.35, 0.35, 0.2, 0.1];
  ev(HW.det, "check", { k: 0 }); ev(HW.trig, "check", { k: 1 });
  function how(t) {
    const u = t - T.how.start;
    mark("hw-hl", wf("how", "explains"), 0.7);
    const bars = [...$("hw-wt").querySelectorAll(".bar i")];
    bars.forEach((b, i) => { b.style.width = `${100 * WTS[i] / 0.35 * seg(t, HW.why + i * 0.35, HW.why + i * 0.35 + 0.6)}%`; });
    show($("hw-wt"), seg(u, 0.2, 0.8), 18);
    show($("hw-why"), seg(t, HW.why + 1.2, HW.why + 1.7), 12); show($("hw-whyk"), seg(t, HW.why + 1.3, HW.why + 1.8), 12);
    show($("hw-c1"), seg(t, HW.det - 0.3, HW.det + 0.3), 24);
    show($("hw-c2"), seg(t, HW.trig - 0.3, HW.trig + 0.3), 24);
  }

  // 7 · 8D: click Draft 8D report (the real button), then the real Confluence page, D0 to D8
  const EB = shot($("ed-bvp"), "capture/shots/draft-done45.png", 1944, 1260, 10);
  const ebCover = EB.cover(0, 100, 1944, 372), ebBan = EB.hl(22, 112, 1924, 272);
  const ED = { click: wf("eightd", "draft") + 0.2, land: wf("eightd", "lands") };
  const edCur = { a: T.eightd.start + 0.2, b: ED.click + 0.7, path: [], clicks: [] };
  const eb = [330 + 146 * EB.s, 300 + 50 + 10 + 56 * EB.s];
  edCur.path = [[edCur.a, 1300, 820], [ED.click - 0.15, eb[0], eb[1]]]; click(edCur, ED.click); CUR.push(edCur);
  const PAGES = ["c8d-1", "c8d-2", "c8d-3", "c8d-4"].map((k, i) => shot($("ed-cvp"), `capture/shots/${k}.png`, 1578, 1180, 0));
  const PT = [ED.land, wf("eightd", "containment"), wf("eightd", "5w", 2), wf("eightd", "corrective")];
  const RAIL = [[0, 0], [0, 1], [wf("eightd", "5w"), 2], [PT[1], 3], [wf("eightd", "ranked"), 4], [PT[3], 5], [PT[3] + 0.5, 6], [PT[3] + 1.0, 7], [PT[3] + 1.5, 8]];
  PT.slice(1).forEach((x) => ev(x, "flip")); ev(ED.click + 0.25, "chime", { v: 0.7 });
  RAIL.forEach(([x], i) => i > 1 && ev(x, "count", { k: i }));
  function eightd(t) {
    const u = t - T.eightd.start;
    const a = 1 - seg(t, ED.land - 0.2, ED.land + 0.4);
    css($("ed-btn"), { opacity: segO(u, 0, 0.5) * a, transform: `translateY(${(1 - a) * -40}px) scale(${1 - 0.05 * (1 - a)})` });
    ebCover.style.opacity = 1 - seg(t, ED.click + 0.15, ED.click + 0.5);
    glow(ebBan, seg(t, ED.click + 0.4, ED.click + 0.8));
    const b = seg(t, ED.land - 0.1, ED.land + 0.6);
    show($("ed-left"), b, 30);
    css($("ed-cf"), { opacity: b, transform: `translateX(${(1 - b) * 80}px)` });
    PAGES.forEach((p, i) => {
      const on = seg(t, PT[i] - 0.25, PT[i] + 0.35), off = i < 3 ? seg(t, PT[i + 1] - 0.25, PT[i + 1] + 0.35) : 0;
      const hold = i < 3 ? PT[i + 1] : END("eightd");
      const drift = -lerp(0, Math.max(0, p.img.height - 870), seg(t, PT[i] + 0.3, hold - 0.3));
      css(p.box, { opacity: on * (1 - off), transform: `translateY(${(1 - on) * 60 - off * 60 + drift}px)` });
    });
    const li = [...$("ed-rail").children];
    RAIL.forEach(([x, i]) => li[i].classList.toggle("on", t >= Math.max(x, ED.land + 0.3 + 0.12 * Math.min(i, 1))));
  }

  // 8 · CAPA tasks: click Create CAPA tasks (the real button), then the issue's real sub-tasks
  const C1 = shot($("ca-v1"), "capture/shots/capa-done45.png", 1944, 980, 0);
  const c1Cover = C1.cover(0, 276, 1944, 640), c1Ban = C1.hl(22, 282, 1924, 632);
  const C2 = shot($("ca-v2"), "capture/shots/subtasks45.png", 1984, 980, 16);
  const ROWS = [[198, 290], [290, 380], [380, 470], [470, 550], [550, 640]].map(([a, b]) => C2.hl(44, a, 1952, b));
  const CA = { click: wf("capa", "create") + 0.15, sub: wf("capa", "sub") };
  const RK = [wf("capa", "containment"), wf("capa", "root"), wf("capa", "corrective"), wf("capa", "verification"), wf("capa", "prevention")];
  const caCur = { a: T.capa.start + 0.1, b: CA.click + 0.7, path: [], clicks: [] };
  const cb = [820 + (678 + 147) * C1.s, 70 + 42 * C1.s];
  caCur.path = [[caCur.a, 1500, 900], [CA.click - 0.15, cb[0], cb[1]]]; click(caCur, CA.click); CUR.push(caCur);
  RK.forEach((x, i) => ev(x, "check", { k: i }));
  function capa(t) {
    const u = t - T.capa.start;
    show($("ca-txt"), seg(u, 0.1, 0.7), 18);
    mark("ca-hl", CA.sub - 0.2, 0.8);
    show($("ca-pill"), seg(t, CA.sub, CA.sub + 0.5), 10);
    show($("ca-f1"), segO(u, 0, 0.5), 24);
    c1Cover.style.opacity = 1 - seg(t, CA.click + 0.15, CA.click + 0.5);
    glow(c1Ban, seg(t, CA.click + 0.4, CA.click + 0.8) * (1 - seg(t, RK[0] - 0.2, RK[0] + 0.2)));
    show($("ca-f2"), seg(t, CA.click + 0.6, CA.click + 1.2), 30);
    ROWS.forEach((h, i) => glow(h, seg(t, RK[i], RK[i] + 0.3) * (i < 4 ? 1 - seg(t, RK[i + 1], RK[i + 1] + 0.3) : 1)));
  }

  // 9 · Rovo: the agent card, the real similar-cases answer, then the L-0912 answer and its SCAR recommendation
  const RA = shot($("rv-agv"), "capture/shots/rovo-agent.png", 824, 620, 0);
  const R1 = shot($("rv-cv"), "capture/shots/rovo-similar.png", 840, 620, 0);
  const R2 = shot($("rv-cv"), "capture/shots/rovo-lot.png", 840, 620, 0);
  const r2Rec = R2.hl(52, 806, 800, 990);
  const RV = { ask: wf("rovo", "ask"), sim: wf("rovo", "finds"), lot: wf("rovo", "ask", 2), rec: wf("rovo", "recommends") };
  ev(RV.ask, "pop", { v: 0.5 }); ev(RV.lot, "send"); ev(RV.rec, "check", { k: 1 });
  function rovo(t) {
    const u = t - T.rovo.start;
    show($("rv-txt"), seg(u, 0.1, 0.7), 18);
    mark("rv-hl", wf("rovo", "follow") + 0.1, 0.8);
    show($("rv-ag"), seg(t, RV.ask - 0.3, RV.ask + 0.3), 24);
    const c = segO(u, 0.2, 0.9); css($("rv-ch"), { opacity: c, transform: `translateY(${(1 - c) * 30}px)` });
    const s1 = R1.img.height - 900, s2 = R2.img.height - 900;
    const x = seg(t, RV.lot - 0.2, RV.lot + 0.4);
    css(R1.box, { opacity: 1 - x, transform: `translateY(${-s1 * seg(t, RV.sim, RV.lot - 0.3)}px)` });
    css(R2.box, { opacity: x, transform: `translateY(${(1 - x) * 40 - Math.max(0, s2) * seg(t, RV.rec - 0.8, RV.rec)}px)` });
    glow(r2Rec, seg(t, RV.rec, RV.rec + 0.4));
  }

  // 10 · agent: rovo:agent -> 4 actions + reusable skill -> one core (manifest.yml)
  const box = (id) => { const e = $(id); return { x: e.offsetLeft, y: e.offsetTop, w: e.offsetWidth, h: e.offsetHeight }; };
  const wire = (a, b) => { const A = box(a), B = box(b), x0 = A.x + A.w, y0 = A.y + A.h / 2, x1 = B.x, y1 = B.y + B.h / 2, mx = (x0 + x1) / 2; return `M${x0} ${y0} C${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`; };
  const AGW = [["ag-n0", "ag-n1"], ...["ag-a0", "ag-a1", "ag-a2", "ag-a3", "ag-sk"].map((k) => ["ag-n1", k]), ...["ag-a0", "ag-a1", "ag-a2", "ag-a3", "ag-sk"].map((k) => [k, "ag-core"])];
  $("ag-w").innerHTML = AGW.map(([a, b]) => `<path d="${wire(a, b)}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1"/>`).join("");
  const AG = { n0: T.agent.voice, n1: wf("agent", "rovo"), act: wf("agent", "four"), sk: wf("agent", "reusable"), core: wf("agent", "facts") };
  const AGN = [["ag-n0", AG.n0], ["ag-n1", AG.n1], ["ag-a0", AG.act], ["ag-a1", AG.act + 0.15], ["ag-a2", AG.act + 0.3], ["ag-a3", AG.act + 0.45], ["ag-sk", AG.sk], ["ag-core", AG.core]];
  AGN.forEach(([, x], i) => ev(x, "node", { k: i % 5 }));
  function agent(t) {
    mark("ag-hl", AG.sk, 0.8);
    AGN.forEach(([id, x]) => { const p = seg(t, x - 0.2, x + 0.3); css($(id), { opacity: p, transform: `scale(${0.94 + 0.06 * p})` }); });
    const P = [...$("ag-w").children];
    const start = [AG.n1, AG.act, AG.act + 0.15, AG.act + 0.3, AG.act + 0.45, AG.sk, AG.core, AG.core + 0.1, AG.core + 0.2, AG.core + 0.3, AG.core + 0.4];
    P.forEach((p, i) => { const q = seg(t, start[i] - 0.3, start[i] + 0.2); p.style.strokeDashoffset = 1 - q; p.classList.toggle("on", t > start[i] + 0.2); });
  }

  // 11 · Forge: modules and the three trust facts
  const FG = [wf("forge", "issue"), wf("forge", "trigger"), wf("forge", "admin"), wf("forge", "storage"), wf("forge", "jira"), wf("forge", "confluence")];
  const FT = [wf("forge", "open"), wf("forge", "personal"), wf("forge", "personal") + 0.9];
  FG.forEach((x, i) => ev(x, "node", { k: i }));
  FT.forEach((x, i) => ev(x, "check", { k: i }));
  function forge(t) {
    mark("fg-hl", wf("forge", "signed") - 0.2, 0.8);
    FG.forEach((x, i) => { const m = $("fg-m" + i), p = seg(t, x - 0.25, x + 0.25); css(m, { opacity: p, transform: `translateY(${(1 - p) * 20}px)` }); m.classList.toggle("on", t >= x && t < x + 1.6); });
    FT.forEach((x, i) => show($("fg-t" + i), seg(t, x - 0.25, x + 0.3), 20));
  }

  // 12 · try it: the real admin page
  const TR = shot($("tr-vp"), "capture/shots/admin.png", 3268, 1680, 4);
  const trBtn = TR.hl(2878, 362, 3244, 434, "y");
  const TK = { btn: wf("tryit", "load"), demo: wf("tryit", "demo") };
  ev(TK.btn, "click"); ev(TK.demo, "pop", { v: 0.5 });
  function tryit(t) {
    const u = t - T.tryit.start;
    mark("tr-hl", wf("tryit", "label"), 0.8);
    const f = segO(u, 0.1, 0.7); css($("tr-fr"), { opacity: f, transform: `translateY(${(1 - f) * 30}px)` });
    glow(trBtn, seg(t, TK.btn, TK.btn + 0.4));
    [0, 1, 2].forEach((i) => show($("tr-f" + i), seg(t, TK.demo + i * 0.3 - 0.2, TK.demo + i * 0.3 + 0.3), 12));
  }

  // 13 · close
  ev(T.close.start + 0.15, "chime"); ev(wf("close", "inside"), "final");
  function close(t) {
    const u = t - T.close.start;
    const m = segO(u, 0.1, 0.9); css($("cl-wm"), { opacity: m, transform: `translateY(${(1 - m) * 30}px)` });
    const r = wf("close", "root");
    show($("cl-line"), seg(t, r - 0.3, r + 0.3), 16);
    mark("cl-hl", wf("close", "inside"), 0.9);
    show($("cl-small"), seg(t, wf("close", "inside") + 0.8, wf("close", "inside") + 1.4), 10);
    show($("cl-by"), seg(t, wf("close", "made") - 0.2, wf("close", "made") + 0.4), 10);
  }

  const RUN = { hook, pain, brand, issue, panel, how, eightd, capa, rovo, agent, forge, tryit, close };
  window.seek = function (t) {
    T0 = t;
    for (const id in WIN) {
      const [a, b] = WIN[id], el = $(id);
      const on = t > a - 0.01 && t < b + 0.01;
      el.style.visibility = on ? "visible" : "hidden";
      if (!on) { el.style.opacity = 0; continue; }
      el.style.opacity = id === "s-hook" ? 1 : seg(t, a, a + FADE);
      const u = t - a, s = 1.015 - 0.015 * segO(u, 0, 1.4) + 0.006 * clamp(u / 14);
      css(el, { transformOrigin: "960px 540px", transform: `scale(${s})` });
      RUN[id.slice(2)](t);
    }
    cursorAt(t);
  };
  EVENTS.sort((a, b) => a.t - b.t);
  window.READY = Promise.all([document.fonts.ready, ...[...document.images].map((i) => (i.complete ? 1 : new Promise((r) => (i.onload = i.onerror = r))))]).then(() => window.seek(0));
})();
