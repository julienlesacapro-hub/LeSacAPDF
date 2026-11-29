/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, busy, esc, icon, toast } from "../core/outils.js";
import { openPdf } from "../core/pdfjs.js";
import { buildVector } from "../export/vectoriel.js";
import { closeSheet, curSheet, openPanel } from "../ui/feuilles.js";

/* ==================================================== comparer deux PDF */
/* Comparaison (version 4.7) : mots positionnés de chaque ligne. La position d'un mot
   est estimée en répartissant la largeur du fragment de texte selon le nombre de
   caractères (approximation, exacte pour une police à chasse fixe).            */
export async function pageLines(doc) {
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
    const items = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const [a, b, c, d, e, f] = it.transform;
      const p0 = vp.convertToViewportPoint(e, f), h = Math.hypot(c, d) || 10;
      items.push({ s: it.str, x: p0[0], y: p0[1], h, w: it.width || 0 });
    }
    items.sort((p, q) => p.y - q.y || p.x - q.x);
    const lines = [];
    for (const it of items) {
      const L0 = lines[lines.length - 1];
      if (L0 && Math.abs(it.y - L0.y) < Math.max(it.h, L0.h) * 0.5) { L0.items.push(it); L0.h = Math.max(L0.h, it.h); }
      else lines.push({ y: it.y, h: it.h, items: [it] });
    }
    out.push({ w: vp.width, h: vp.height, lines: lines.map(L0 => {
      L0.items.sort((p, q) => p.x - q.x);
      const x0 = Math.min(...L0.items.map(t => t.x)), x1 = Math.max(...L0.items.map(t => t.x + t.w));
      const words = [];
      for (const t of L0.items) {
        const re = /\S+/g, n = t.s.length || 1; let m;
        while ((m = re.exec(t.s))) words.push({ s: m[0], x: t.x + t.w * m.index / n, w: Math.max(2, t.w * m[0].length / n) });
      }
      const txt = L0.items.map(t => t.s).join(" ");
      return { t: txt.replace(/\s+/g, " ").trim(), k: txt.replace(/\s+/g, ""), x: x0, y: L0.y - L0.h, w: Math.max(4, x1 - x0),
               h: L0.h * 1.25, words };
    }) });
    pg.cleanup();
  }
  return out;
}
/* plus longue sous-suite commune, avec débuts et fins communs retirés d'abord.
   Renvoie la suite d'opérations ["=", i, j] / ["-", i] / ["+", j], ou null si trop grand. */
export function lcsOps(A, B, maxCells) {
  const n = A.length, m = B.length;
  let pre = 0; while (pre < n && pre < m && A[pre] === B[pre]) pre++;
  let suf = 0; while (suf < n - pre && suf < m - pre && A[n - 1 - suf] === B[m - 1 - suf]) suf++;
  const a = A.slice(pre, n - suf), b = B.slice(pre, m - suf), N = a.length, M = b.length;
  if ((N + 1) * (M + 1) > (maxCells || 1.2e7)) return null;
  const ops = [];
  for (let i = 0; i < pre; i++) ops.push(["=", i, i]);
  const W = M + 1, dp = new Uint32Array((N + 1) * W);
  for (let i = N - 1; i >= 0; i--) for (let j = M - 1; j >= 0; j--)
    dp[i * W + j] = a[i] === b[j] ? dp[(i + 1) * W + j + 1] + 1 : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
  let i = 0, j = 0;
  while (i < N && j < M) {
    if (a[i] === b[j]) { ops.push(["=", pre + i, pre + j]); i++; j++; }
    else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) ops.push(["-", pre + i++]);
    else ops.push(["+", pre + j++]);
  }
  while (i < N) ops.push(["-", pre + i++]);
  while (j < M) ops.push(["+", pre + j++]);
  for (let k = 0; k < suf; k++) ops.push(["=", n - suf + k, m - suf + k]);
  return ops;
}
/* différences mot par mot : lignes d'abord (sur tout le document), puis mots
   à l'intérieur des blocs de lignes modifiés. Un simple changement de retour à
   la ligne (mêmes mots) n'est pas une différence.                            */
export function wordDiff(LA, LB) {
  const flat = P => { const o = []; P.forEach((pg, pi) => pg.lines.forEach((l, li) => o.push({ pi, li, l }))); return o; };
  const FA = flat(LA), FB = flat(LB);
  let groups = [];
  const ops = lcsOps(FA.map(x => x.l.k), FB.map(x => x.l.k));
  if (ops) groups.push({ ops, FA, FB });
  else {                                          /* très long document : page par page */
    for (let i = 0; i < Math.max(LA.length, LB.length); i++) {
      const fa = FA.filter(x => x.pi === i), fb = FB.filter(x => x.pi === i);
      groups.push({ ops: lcsOps(fa.map(x => x.l.k), fb.map(x => x.l.k), 4e7) || [...fa.map((x, k) => ["-", k]), ...fb.map((x, k) => ["+", k])], FA: fa, FB: fb });
    }
  }
  const marks = { A: LA.map(() => []), B: LB.map(() => []) }, diffs = [];
  const box = (x, w, kind) => ({ x: w.x, y: x.l.y, w: w.w, h: x.l.h, kind });
  for (const g of groups) {
    let ha = [], hb = [];
    const flush = () => {
      if (!ha.length && !hb.length) return;
      const wa = [], wb = [];
      ha.forEach(x => x.l.words.forEach(w => wa.push({ x, w })));
      hb.forEach(x => x.l.words.forEach(w => wb.push({ x, w })));
      const wops = lcsOps(wa.map(o => o.w.s), wb.map(o => o.w.s), 6e6) || [...wa.map((o, k) => ["-", k]), ...wb.map((o, k) => ["+", k])];
      const del = new Set(), add = new Set();
      wops.forEach(o => { if (o[0] === "-") del.add(o[1]); else if (o[0] === "+") add.add(o[1]); });
      if (del.size || add.size) {
        /* lignes concernées : teinte légère ; mots changés : surlignage franc */
        const touchedA = new Set([...del].map(k => wa[k].x)), touchedB = new Set([...add].map(k => wb[k].x));
        touchedA.forEach(x => marks.A[x.pi].push({ x: x.l.x, y: x.l.y, w: x.l.w, h: x.l.h, kind: "line" }));
        touchedB.forEach(x => marks.B[x.pi].push({ x: x.l.x, y: x.l.y, w: x.l.w, h: x.l.h, kind: "line" }));
        del.forEach(k => marks.A[wa[k].x.pi].push(box(wa[k].x, wa[k].w, "del")));
        add.forEach(k => marks.B[wb[k].x.pi].push(box(wb[k].x, wb[k].w, "add")));
        /* une différence par groupe de mots changés contigus (séparés par au moins un mot identique) */
        let cl = { d: [], a: [] };
        const push = () => {
          if (!cl.d.length && !cl.a.length) return;
          const fa = cl.d.length ? wa[cl.d[0]].x : null, fb = cl.a.length ? wb[cl.a[0]].x : null;
          diffs.push({ old: cl.d.map(k => wa[k].w.s).join(" "), neu: cl.a.map(k => wb[k].w.s).join(" "),
            aPage: fa ? fa.pi : null, aY: fa ? fa.l.y : 0, bPage: fb ? fb.pi : null, bY: fb ? fb.l.y : 0 });
          cl = { d: [], a: [] };
        };
        for (const o of wops) { if (o[0] === "=") push(); else if (o[0] === "-") cl.d.push(o[1]); else cl.a.push(o[1]); }
        push();
      }
      ha = []; hb = [];
    };
    for (const o of g.ops) {
      if (o[0] === "=") flush();
      else if (o[0] === "-") ha.push(g.FA[o[1]]);
      else hb.push(g.FB[o[1]]);
    }
    flush();
  }
  return { marks, diffs };
}
export const Cmp = {
  a: null, b: null, rows: [], diffs: [], cur: -1, mode: "text",
  async start() {
    if (!S.doc) return;
    if (curSheet) closeSheet();
    busy(true, "Préparation de la comparaison…");
    try {
      const bytes = await buildVector();
      Cmp.cleanup();
      Cmp.a = { name: S.name, pdf: await openPdf(bytes) };
    } finally { busy(false); }
    $("#cmpTitle").textContent = "Comparer « " + S.name.replace(/\.pdf$/i, "") + " »";
    $("#cmpSub").textContent = "Choisissez le second PDF à comparer";
    $("#cmpBody").innerHTML = '<div class="cmp-empty"><p>Choisissez la version à comparer avec le document ouvert.</p>' +
      '<button class="primary" id="cmpPick2">' + icon("open") + " Choisir le 2e PDF</button></div>";
    $("#cmpPick2").onclick = () => $("#fileCmp").click();
    $("#cmpBar").hidden = true;
    $("#cmpList").hidden = true; $("#cmpList").innerHTML = ""; $("#cmpListBtn").setAttribute("aria-pressed", "false");
    openPanel("pnCmp");
    $("#pnCmp")._onclose = () => Cmp.cleanup();
  },
  cleanup() {
    for (const k of ["a", "b"]) if (Cmp[k]) { try { Cmp[k].pdf.destroy(); } catch (e) {} Cmp[k] = null; }
    Cmp.rows = []; Cmp.diffs = []; Cmp.cur = -1;
  },
  async load(file) {
    if (!file) return;
    busy(true, "Lecture du second document…");
    try {
      if (Cmp.b) { try { Cmp.b.pdf.destroy(); } catch (e) {} }
      Cmp.b = { name: file.name, pdf: await openPdf(new Uint8Array(await file.arrayBuffer())) };
      busy(true, "Analyse des différences…");
      const LA = await pageLines(Cmp.a.pdf), LB = await pageLines(Cmp.b.pdf);
      const n = Math.max(LA.length, LB.length);
      const wd = wordDiff(LA, LB);
      Cmp.rows = []; Cmp.diffs = wd.diffs;
      for (let i = 0; i < n; i++) Cmp.rows.push({ i, A: LA[i], B: LB[i], mA: wd.marks.A[i] || [], mB: wd.marks.B[i] || [] });
      Cmp.renderList();
      $("#cmpSub").textContent = "A : " + Cmp.a.name + " · B : " + Cmp.b.name;
      $("#cmpBar").hidden = false;
      await Cmp.render();
    } catch (e) { console.error(e); toast("Comparaison impossible : " + e.message, 6000); }
    finally { busy(false); }
  },
  async render() {
    const body = $("#cmpBody"); body.innerHTML = "";
    const colW = Math.floor((body.clientWidth - 30) / 2), dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const r of Cmp.rows) {
      busy(true, "Affichage — page " + (r.i + 1) + " sur " + Cmp.rows.length + "…");
      const row = document.createElement("div"); row.className = "cmp-row"; row.dataset.row = r.i;
      row.innerHTML = '<div class="cmp-num">Page ' + (r.i + 1) + "</div>";
      const cells = [];
      for (const side of ["A", "B"]) {
        const cell = document.createElement("div"); cell.className = "cmp-cell";
        const info = r[side];
        if (!info) { cell.innerHTML = '<div class="cmp-missing">Page absente de ' + side + "</div>"; row.appendChild(cell); cells.push(null); continue; }
        const k = colW / info.w;
        const pg = await Cmp[side.toLowerCase()].pdf.getPage(r.i + 1);
        const vp = pg.getViewport({ scale: k * dpr });
        const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        cv.style.width = colW + "px"; cv.style.height = (info.h * k) + "px";
        await pg.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
        cell.style.width = colW + "px"; cell.appendChild(cv);
        if (Cmp.mode === "text") {
          /* lignes modifiées teintées, mots changés surlignés */
          const ms = (side === "A" ? r.mA : r.mB).slice().sort((p, q) => (p.kind === "line" ? 0 : 1) - (q.kind === "line" ? 0 : 1));
          for (const mk of ms) {
            const d = document.createElement("div");
            d.className = "cmp-hl " + (mk.kind === "line" ? "line " + (side === "A" ? "del" : "add") : mk.kind);
            const pad = mk.kind === "line" ? 2 : 1;
            d.style.cssText = "left:" + (mk.x * k - pad) + "px;top:" + (mk.y * k - 1) + "px;width:" + (mk.w * k + 2 * pad) + "px;height:" + (mk.h * k + 2) + "px";
            cell.appendChild(d);
          }
        }
        row.appendChild(cell); cells.push({ cv, info, k });
        pg.cleanup();
      }
      if (Cmp.mode === "visual" && cells[0] && cells[1]) Cmp.pixelDiff(cells[0].cv, cells[1].cv);
      body.appendChild(row);
    }
    busy(false);
    Cmp.cur = -1;
    $("#cmpCount").textContent = Cmp.diffs.length ? Cmp.diffs.length + " différence" + (Cmp.diffs.length > 1 ? "s" : "") : "Aucune différence de texte";
  },
  /* différences de pixels : surlignées en rouge sur B */
  pixelDiff(ca, cb) {
    const w = Math.min(ca.width, cb.width), h = Math.min(ca.height, cb.height);
    const a = ca.getContext("2d").getImageData(0, 0, w, h).data, bx = cb.getContext("2d"), bd = bx.getImageData(0, 0, w, h);
    const b = bd.data; let n = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      if (d > 90) { b[i] = 230; b[i + 1] = 40; b[i + 2] = 40; n++; }
      else { b[i] = 255 - (255 - b[i]) * 0.35; b[i + 1] = 255 - (255 - b[i + 1]) * 0.35; b[i + 2] = 255 - (255 - b[i + 2]) * 0.35; }
    }
    bx.putImageData(bd, 0, 0);
    return n;
  },
  step(d, abs) {
    if (!Cmp.diffs.length) return;
    Cmp.cur = abs != null ? abs : (Cmp.cur + d + Cmp.diffs.length) % Cmp.diffs.length;
    const df = Cmp.diffs[Cmp.cur], pi = df.aPage != null ? df.aPage : df.bPage, y = df.aPage != null ? df.aY : df.bY;
    const row = $('.cmp-row[data-row="' + pi + '"]'), body = $("#cmpBody");
    if (!row) return;
    const cell = row.querySelector(".cmp-cell canvas"), r = Cmp.rows[pi], info = r.A || r.B;
    const k = cell ? parseFloat(cell.style.width) / info.w : 1;
    body.scrollTo({ top: row.offsetTop + y * k - body.clientHeight * 0.3, behavior: "smooth" });
    $("#cmpCount").textContent = "Différence " + (Cmp.cur + 1) + " sur " + Cmp.diffs.length;
    $$("#cmpList li").forEach((li, i) => li.classList.toggle("on", i === Cmp.cur));
  },
  /* liste des différences : ancien texte -> nouveau texte */
  renderList() {
    const ul = $("#cmpList"), cut = t => t.length > 160 ? t.slice(0, 157) + "…" : t;
    ul.innerHTML = Cmp.diffs.map((df, i) => {
      const pg = "p. " + ((df.aPage != null ? df.aPage : df.bPage) + 1);
      const body = df.old && df.neu ? '<del>' + esc(cut(df.old)) + "</del> → <ins>" + esc(cut(df.neu)) + "</ins>"
        : df.old ? 'supprimé : <del>' + esc(cut(df.old)) + "</del>" : 'ajouté : <ins>' + esc(cut(df.neu)) + "</ins>";
      return '<li data-i="' + i + '"><small>' + pg + "</small> " + body + "</li>";
    }).join("") || "<li>Aucune différence de texte.</li>";
    ul.querySelectorAll("li[data-i]").forEach(li => li.onclick = () => { Cmp.step(0, +li.dataset.i); });
  }
};

