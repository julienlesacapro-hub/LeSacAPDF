/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, busy, clamp, icon, toast } from "../core/outils.js";
import { openPdf } from "../core/pdfjs.js";
import { PREF, Prof } from "../core/profils.js";
import { MAX_PX } from "../doc/rendu.js";
import { buildVector } from "../export/vectoriel.js";
import { updatePill } from "../init/demarrage.js";
import { closePanel, closeSheet, curSheet, openPanel } from "../ui/feuilles.js";

/* =====================================================================
   VERSION 4.3 — lecture en diaporama : une page à la fois, plein écran.
   Toucher / cliquer : à droite page suivante, à gauche page précédente.
   Balayage horizontal, flèches, espace, Page suivante/précédente, Échap.
   Le document est présenté tel qu'il sera enregistré (annotations,
   filigrane, censure comprise).
   ===================================================================== */
export const Show = {
  pdf: null, i: 0, n: 0, cache: new Map(), token: 0, hideT: null,
  auto: false, autoT: null, laser: false, t0: 0, clockT: null,
  DELAYS: [3, 5, 8, 10, 15, 20, 30, 60],
  async start(from) {
    if (!S.doc) return;
    if (curSheet) closeSheet();
    busy(true, "Préparation du diaporama…");
    try {
      const bytes = await buildVector();
      Show.pdf = await openPdf(bytes);
    } catch (e) { busy(false); toast("Diaporama impossible : " + e.message, 5000); return; }
    busy(false);
    Show.n = Show.pdf.numPages; Show.i = clamp(from || 0, 0, Show.n - 1); Show.cache.clear();
    openPanel("pnShow");
    document.body.classList.add("showing");          /* pas de messages de l'éditeur par-dessus la présentation */
    $("#toast").classList.remove("on");
    $("#pnShow")._onclose = () => Show.stop();
    const el = document.documentElement;
    try { if (el.requestFullscreen && !document.fullscreenElement) await el.requestFullscreen({ navigationUI: "hide" }); } catch (e) {}
    try { if (navigator.wakeLock) Show.lock = await navigator.wakeLock.request("screen"); } catch (e) {}   /* écran toujours allumé */
    Show.t0 = Date.now(); Show.tick(); clearInterval(Show.clockT); Show.clockT = setInterval(Show.tick, 1000);
    Show.setAuto(false); Show.setLaser(false); $("#showBlack").hidden = true;
    $("#showDelay").textContent = Show.delay() + " s";
    $("#showLoop").setAttribute("aria-pressed", PREF.showLoop ? "true" : "false");
    Show.show();
    Show.chrome(true);
  },
  stop() {
    Show.token++;
    Show.setAuto(false); Show.setLaser(false); clearInterval(Show.clockT);
    document.body.classList.remove("showing");
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    if (Show.lock) { try { Show.lock.release(); } catch (e) {} Show.lock = null; }
    Show.cache.forEach(c => { c.width = c.height = 1; }); Show.cache.clear();
    if (Show.pdf) { try { Show.pdf.destroy(); } catch (e) {} Show.pdf = null; }
    $("#showStage").innerHTML = "";
    /* on revient dans l'éditeur sur la page regardée, une fois le plein écran
       quitté (le changement de taille annulerait un défilement immédiat) */
    const target = Show.i;
    const back = () => { const pg = S.pages[target]; if (pg && pg.el) { $("#viewer").scrollTop = pg.el.offsetTop - 10; updatePill(); } };
    setTimeout(back, 120); setTimeout(back, 500);
  },
  /* rendu d'une page à la taille de l'écran (mis en cache : précédente, courante, suivante) */
  async render(i) {
    const key = i + ":" + window.innerWidth + "x" + window.innerHeight;
    if (Show.cache.has(key)) return Show.cache.get(key);
    const pg = await Show.pdf.getPage(i + 1), base = pg.getViewport({ scale: 1 });
    const W = window.innerWidth, H = window.innerHeight, fit = Math.min(W / base.width, H / base.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    let k = fit * dpr;
    if (base.width * base.height * k * k > MAX_PX * 1.5) k = Math.sqrt(MAX_PX * 1.5 / (base.width * base.height));
    const vp = pg.getViewport({ scale: k }), c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    c.style.width = Math.round(base.width * fit) + "px"; c.style.height = Math.round(base.height * fit) + "px";
    await pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    pg.cleanup();
    Show.cache.set(key, c);
    /* mémoire : on ne garde que les pages voisines */
    for (const k2 of [...Show.cache.keys()]) {
      const j = +k2.split(":")[0];
      if (Math.abs(j - Show.i) > 1 || !k2.endsWith(":" + window.innerWidth + "x" + window.innerHeight)) {
        const old = Show.cache.get(k2); old.width = old.height = 1; Show.cache.delete(k2);
      }
    }
    return c;
  },
  async show(dir) {
    const tok = ++Show.token, i = Show.i;
    $("#showNum").textContent = (i + 1) + " / " + Show.n;
    $("#showBar").style.width = ((i + 1) / Show.n * 100) + "%";
    const c = await Show.render(i);
    if (tok !== Show.token) return;
    const st = $("#showStage");
    st.innerHTML = ""; st.appendChild(c);
    c.classList.remove("in-next", "in-prev");
    if (dir) { void c.offsetWidth; c.classList.add(dir > 0 ? "in-next" : "in-prev"); }
    Show.schedule();                                   /* défilement automatique : délai relancé à chaque page */
    /* préchargement des voisines */
    if (i + 1 < Show.n) Show.render(i + 1).catch(() => {});
    if (i > 0) Show.render(i - 1).catch(() => {});
  },
  go(d) {
    const j = Show.i + d;
    if (j < 0) { Show.flash("Première page"); return; }
    if (j >= Show.n) { Show.flash("Fin du document — touchez ✕ pour quitter"); return; }
    Show.i = j; Show.show(d);
  },
  /* --- défilement automatique */
  delay() { return Show.DELAYS.includes(PREF.showDelay) ? PREF.showDelay : 5; },
  setAuto(on) {
    Show.auto = !!on;
    const b = $("#showAuto");
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-label", on ? "Mettre en pause" : "Défilement automatique");
    b.innerHTML = icon(on ? "pause" : "run");
    if (on) Show.schedule(); else { clearTimeout(Show.autoT); Show.timerBar(0); }
  },
  timerBar(sec) {
    const t = $("#showTimer");
    t.style.transition = "none"; t.style.width = "0";
    if (!sec) return;
    void t.offsetWidth; t.style.transition = "width " + sec + "s linear"; t.style.width = "100%";
  },
  schedule() {
    clearTimeout(Show.autoT);
    if (!Show.auto || !$("#pnShow").classList.contains("on")) return;
    const sec = Show.delay();
    Show.timerBar(sec);
    Show.autoT = setTimeout(() => {
      if (Show.i < Show.n - 1) { Show.i++; Show.show(1); }
      else if (PREF.showLoop) { Show.i = 0; Show.show(1); }
      else { Show.setAuto(false); Show.flash("Fin du diaporama"); }
    }, sec * 1000);
  },
  nextDelay() {
    const d = Show.DELAYS, k = d.indexOf(Show.delay());
    PREF.showDelay = d[(k + 1) % d.length]; Prof.savePref();
    $("#showDelay").textContent = PREF.showDelay + " s";
    Show.flash("Défilement : " + PREF.showDelay + " s par page");
    if (Show.auto) Show.schedule();
  },
  toggleLoop() {
    PREF.showLoop = !PREF.showLoop; Prof.savePref();
    $("#showLoop").setAttribute("aria-pressed", PREF.showLoop ? "true" : "false");
    Show.flash(PREF.showLoop ? "Lecture en boucle" : "Arrêt à la dernière page");
  },
  /* --- chronomètre de la présentation */
  tick() {
    const s = Math.floor((Date.now() - Show.t0) / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    $("#showClock").textContent = (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s % 60).padStart(2, "0");
  },
  /* --- pointeur laser : point rouge qui suit le doigt (ou la souris), avec une traîne */
  setLaser(on) {
    Show.laser = !!on;
    $("#pnShow").classList.toggle("laser", Show.laser);
    $("#showLaser").setAttribute("aria-pressed", on ? "true" : "false");
    Show.trail = []; Show.holding = false; Show.drawLaser();
    if (on) Show.flash("Pointeur laser : glissez le doigt sur la page");
  },
  laserAt(x, y) {
    Show.trail.push({ x, y, t: performance.now() });
    if (!Show.laserRaf) Show.laserRaf = requestAnimationFrame(Show.drawLaser);
  },
  drawLaser() {
    Show.laserRaf = 0;
    const c = $("#showLaserCv"), dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(innerWidth * dpr) || c.height !== Math.round(innerHeight * dpr)) { c.width = Math.round(innerWidth * dpr); c.height = Math.round(innerHeight * dpr); }
    const x = c.getContext("2d"); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, innerWidth, innerHeight);
    const now = performance.now(), LIFE = 450;
    /* doigt posé (ou souris sur la page) : le point reste visible, seule la traîne s'efface */
    if (Show.holding && Show.trail && Show.trail.length) { const last = Show.trail[Show.trail.length - 1]; Show.trail.push({ x: last.x, y: last.y, t: now }); }
    Show.trail = (Show.trail || []).filter(p => now - p.t < LIFE).slice(-80);
    if (!Show.laser || !Show.trail.length) return;
    x.lineCap = "round"; x.lineJoin = "round";
    for (let i = 1; i < Show.trail.length; i++) {
      const a = Show.trail[i - 1], b = Show.trail[i], k = Math.max(0, 1 - (now - b.t) / LIFE);
      x.strokeStyle = "rgba(255, 40, 40, " + (0.55 * k).toFixed(3) + ")"; x.lineWidth = 3 + 6 * k;
      x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
    }
    const p = Show.trail[Show.trail.length - 1], k = Math.max(0, 1 - (now - p.t) / LIFE);
    if (k > 0) {
      const g = x.createRadialGradient(p.x, p.y, 0, p.x, p.y, 22);
      g.addColorStop(0, "rgba(255,255,255," + k + ")"); g.addColorStop(0.18, "rgba(255,40,40," + k + ")");
      g.addColorStop(0.45, "rgba(255,30,30," + (0.45 * k) + ")"); g.addColorStop(1, "rgba(255,0,0,0)");
      x.fillStyle = g; x.beginPath(); x.arc(p.x, p.y, 22, 0, 7); x.fill();
    }
    Show.laserRaf = requestAnimationFrame(Show.drawLaser);
  },
  flash(msg) { const f = $("#showMsg"); f.textContent = msg; f.classList.add("on"); clearTimeout(Show.msgT); Show.msgT = setTimeout(() => f.classList.remove("on"), 1600); },
  /* boutons et numéro visibles quelques secondes, puis masqués (toujours visibles avec le laser) */
  chrome(on) {
    $("#pnShow").classList.toggle("chrome", on || Show.laser);
    clearTimeout(Show.hideT);
    if (on && !Show.laser) Show.hideT = setTimeout(() => { if (!Show.laser) $("#pnShow").classList.remove("chrome"); }, 2800);
  }
};
export function initShow() {
  const st = $("#showStage"), pn = $("#pnShow");
  let x0 = null, y0 = 0, t0 = 0, swiped = false, laserDown = false;
  st.addEventListener("pointerdown", e => {
    if (Show.laser) { laserDown = true; Show.holding = true; try { st.setPointerCapture(e.pointerId); } catch (er) {} Show.laserAt(e.clientX, e.clientY); return; }
    x0 = e.clientX; y0 = e.clientY; t0 = Date.now(); swiped = false;
  });
  st.addEventListener("pointermove", e => {
    if (Show.laser && (laserDown || e.pointerType === "mouse")) { e.preventDefault(); if (e.pointerType === "mouse") Show.holding = true; Show.laserAt(e.clientX, e.clientY); }
  });
  st.addEventListener("pointerup", e => {
    if (Show.laser) { laserDown = false; if (e.pointerType !== "mouse") Show.holding = false; return; }
    if (x0 === null) return;
    const dx = e.clientX - x0, dy = e.clientY - y0;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - t0 < 800) { swiped = true; Show.go(dx < 0 ? 1 : -1); Show.chrome(false); }
    x0 = null;
  });
  /* clic : tiers gauche = précédente, tiers central = afficher les commandes, tiers droit = suivante */
  st.addEventListener("click", e => {
    if (swiped || Show.laser) return;
    const w = window.innerWidth;
    if (e.clientX < w / 3) Show.go(-1);
    else if (e.clientX > w * 2 / 3) Show.go(1);
    else { Show.chrome(!pn.classList.contains("chrome")); return; }
    Show.chrome(false);
  });
  $("#showPrev").onclick = e => { e.stopPropagation(); Show.go(-1); Show.chrome(true); };
  $("#showNext").onclick = e => { e.stopPropagation(); Show.go(1); Show.chrome(true); };
  $("#showClose").onclick = e => { e.stopPropagation(); closePanel(); };
  $("#showAuto").onclick = e => { e.stopPropagation(); Show.setAuto(!Show.auto); Show.chrome(true);
    if (Show.auto) Show.flash("Défilement automatique : " + Show.delay() + " s par page"); };
  $("#showDelay").onclick = e => { e.stopPropagation(); Show.nextDelay(); Show.chrome(true); };
  $("#showLoop").onclick = e => { e.stopPropagation(); Show.toggleLoop(); Show.chrome(true); };
  $("#showLaser").onclick = e => { e.stopPropagation(); Show.setLaser(!Show.laser); Show.chrome(true); };
  $("#showBlack").onclick = () => { $("#showBlack").hidden = true; };
  /* empêcher le défilement de la page pendant le pointage au doigt */
  st.addEventListener("touchmove", e => { if (Show.laser) e.preventDefault(); }, { passive: false });
  st.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") Show.holding = false; });
  st.addEventListener("pointercancel", () => { laserDown = false; Show.holding = false; });
  document.addEventListener("keydown", e => {
    if (!pn.classList.contains("on")) return;
    const k = e.key;
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n"].includes(k)) { e.preventDefault(); e.stopImmediatePropagation(); Show.go(1); }
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p"].includes(k)) { e.preventDefault(); e.stopImmediatePropagation(); Show.go(-1); }
    else if (k === "Home") { e.preventDefault(); Show.i = 0; Show.show(-1); }
    else if (k === "End") { e.preventDefault(); Show.i = Show.n - 1; Show.show(1); }
    else if (k === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closePanel(); }
    else if (k === "a" || k === "A") { e.preventDefault(); $("#showAuto").click(); }
    else if (k === "l" || k === "L") { e.preventDefault(); Show.setLaser(!Show.laser); Show.chrome(true); }
    else if (k === "b" || k === "B" || k === ".") { e.preventDefault(); $("#showBlack").hidden = !$("#showBlack").hidden; }
  }, true);
  /* rotation de l'écran ou sortie du plein écran : on redessine à la bonne taille */
  let rt = null;
  window.addEventListener("resize", () => { if (!pn.classList.contains("on")) return; clearTimeout(rt); rt = setTimeout(() => Show.show(), 150); });
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && pn.classList.contains("on") && Show.wasFull) closePanel();
    Show.wasFull = !!document.fullscreenElement;
  });
  $("#btnShow").onclick = () => Show.start(S.cur);
}

