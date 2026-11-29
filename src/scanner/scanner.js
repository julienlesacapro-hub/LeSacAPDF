/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, busy, clamp, pdfLib, toast, lazy } from "../core/outils.js";
import { PREF, Prof } from "../core/profils.js";
import { openBytes } from "../doc/ouverture.js";
import { yieldUI } from "../export/allege.js";
import { ask } from "../ui/dialogue.js";
import { closePanel, closeSheet, openPanel } from "../ui/feuilles.js";
import { fmtDate, fmtTime } from "../v31/entete.js";

/* ================================================================ scanner */
export const Scan = {
  pages: [], cur: -1, step: "crop", scale: 1,

  pick(camera) { closeSheet(); $(camera ? "#fileScan" : "#fileScanGal").click(); },

  async addFiles(files) {
    if (!files || !files.length) return;
    busy(true, "Lecture de la photo…");
    const first = Scan.pages.length;
    for (const f of files) {
      try {
        const img = await new Promise((res, rej) => {
          const u = URL.createObjectURL(f), im = new Image();
          im.onload = () => { URL.revokeObjectURL(u); res(im); };
          im.onerror = () => { URL.revokeObjectURL(u); rej(new Error("image illisible")); };
          im.src = u;
        });
        const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement("canvas");
        c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const w = c.width, h = c.height, m = 0.04;
        const auto = detectPaper(c);
        Scan.pages.push({ src: c, q: auto || [[w * m, h * m], [w * (1 - m), h * m], [w * (1 - m), h * (1 - m)], [w * m, h * (1 - m)]],
                          fx: "auto", contrast: 30, bright: 5, warp: null, out: null, thumb: "" });
      } catch (e) { toast("Photo illisible : " + (f.name || ""), 4000); }
    }
    busy(false);
    if (Scan.pages.length === first) return;
    if (!$("#pnScan").classList.contains("on")) {
      openPanel("pnScan");
      $("#pnScan")._onclose = () => { Scan.pages = []; Scan.cur = -1; };
    }
    Scan.cur = first;
    $("#scOcr").checked = PREF.scanOcr !== false;
    Scan.showCrop();
  },

  page() { return Scan.pages[Scan.cur]; },

  fit(w, h) {
    const b = $("#scBody");
    const W = b.clientWidth - 28, H = b.clientHeight - 28;
    return Math.max(0.05, Math.min(W / w, H / h));
  },
  draw(c) {
    const cv = $("#scCanvas"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    const k = Scan.fit(c.width, c.height);
    Scan.scale = k;
    cv.width = Math.round(c.width * k * dpr); cv.height = Math.round(c.height * k * dpr);
    cv.style.width = (c.width * k) + "px"; cv.style.height = (c.height * k) + "px";
    const x = cv.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.drawImage(c, 0, 0, cv.width, cv.height);
  },
  header() {
    $("#scSub").textContent = "Page " + (Scan.cur + 1) + " sur " + Scan.pages.length +
      (Scan.step === "crop" ? " · ajustez les 4 coins" : " · réglez le rendu");
  },

  showCrop() {
    Scan.step = "crop";
    const p = Scan.page(); if (!p) return;
    $("#scCropTools").hidden = false; $("#scFxTools").hidden = true;
    $("#scQuad").style.display = "";
    requestAnimationFrame(() => {
      Scan.draw(p.src);
      Scan.handles();
      Scan.header();
    });
  },
  handles() {
    const p = Scan.page(), st = $("#scStage");
    $$(".schd", st).forEach(h => h.remove());
    p.q.forEach((pt, i) => {
      const h = document.createElement("div"); h.className = "schd";
      st.appendChild(h);
      h.addEventListener("pointerdown", ev => {
        ev.preventDefault();
        try { h.setPointerCapture(ev.pointerId); } catch (e) {}
        const r = $("#scCanvas").getBoundingClientRect();
        const move = e => {
          p.q[i] = [clamp((e.clientX - r.left) / Scan.scale, 0, p.src.width), clamp((e.clientY - r.top) / Scan.scale, 0, p.src.height)];
          p.warp = null;
          Scan.poly();
        };
        const up = () => { h.removeEventListener("pointermove", move); h.removeEventListener("pointerup", up); h.removeEventListener("pointercancel", up); };
        h.addEventListener("pointermove", move);
        h.addEventListener("pointerup", up);
        h.addEventListener("pointercancel", up);
      });
    });
    Scan.poly();
  },
  poly() {
    const p = Scan.page(), k = Scan.scale;
    $("#scPoly").setAttribute("points", p.q.map(q => (q[0] * k) + "," + (q[1] * k)).join(" "));
    $$(".schd").forEach((h, i) => { h.style.left = (p.q[i][0] * k) + "px"; h.style.top = (p.q[i][1] * k) + "px"; });
  },

  async showFx() {
    const p = Scan.page(); if (!p) return;
    Scan.step = "fx";
    $("#scCropTools").hidden = true; $("#scFxTools").hidden = false;
    $("#scQuad").style.display = "none"; $$(".schd").forEach(h => h.remove());
    $$("#scFx button").forEach(b => b.classList.toggle("on", b.dataset.fx === p.fx));
    $("#scContrast").value = p.contrast; $("#scBright").value = p.bright;
    await Scan.process(p);
    requestAnimationFrame(() => { Scan.draw(p.out); Scan.header(); Scan.strip(); });
  },

  async process(p) {
    if (!p.warp) { busy(true, "Redressement de la page…"); await yieldUI(); p.warp = warpQuad(p.src, p.q, 1800); busy(false); }
    p.out = applyFx(p.warp, p.fx, p.contrast, p.bright);
    const t = document.createElement("canvas"), k = 120 / Math.max(p.out.width, p.out.height);
    t.width = Math.round(p.out.width * k); t.height = Math.round(p.out.height * k);
    t.getContext("2d").drawImage(p.out, 0, 0, t.width, t.height);
    p.thumb = t.toDataURL("image/jpeg", 0.7);
  },

  strip() {
    const s = $("#scStrip"); s.innerHTML = "";
    Scan.pages.forEach((p, i) => {
      const b = document.createElement("button");
      b.className = i === Scan.cur ? "on" : "";
      b.innerHTML = p.thumb ? '<img alt="" src="' + p.thumb + '">' : '<span style="color:#667;font-size:12px">' + (i + 1) + "</span>";
      b.onclick = () => { Scan.cur = i; p.out ? Scan.showFx() : Scan.showCrop(); };
      s.appendChild(b);
    });
  },

  rotate() {
    const p = Scan.page(); if (!p) return;
    const c = document.createElement("canvas"), w = p.src.width, h = p.src.height;
    c.width = h; c.height = w;
    const x = c.getContext("2d");
    x.translate(h, 0); x.rotate(Math.PI / 2); x.drawImage(p.src, 0, 0);
    p.src = c;
    p.q = p.q.map(([qx, qy]) => [h - qy, qx]);
    p.q = [p.q[3], p.q[0], p.q[1], p.q[2]];      /* garde l'ordre haut-gauche, haut-droit… */
    p.warp = null; p.out = null;
    Scan.showCrop();
  },

  remove() {
    Scan.pages.splice(Scan.cur, 1);
    if (!Scan.pages.length) { closePanel(); return; }
    Scan.cur = Math.min(Scan.cur, Scan.pages.length - 1);
    Scan.page().out ? Scan.showFx() : Scan.showCrop();
  },

  async finish() {
    /* confirmation demandée tant que le scanner est ouvert (sinon sa fermeture la ferait disparaître) */
    if (S.items.length && !(await ask("Ouvrir le scan ?",
        "Les annotations non enregistrées du document actuel seront perdues.", null))) return;
    busy(true, "Création du PDF…");
    try {
      for (const p of Scan.pages) if (!p.out) await Scan.process(p);
      const L = (await pdfLib()), doc = await L.PDFDocument.create();
      const ocr = $("#scOcr").checked;
      PREF.scanOcr = ocr; Prof.savePref();
      let words = 0;
      const { Ink, OCR, ocrImage } = ocr ? await lazy.conversion() : {};
      for (let i = 0; i < Scan.pages.length; i++) {
        const p = Scan.pages[i];
        const blob = await new Promise(r => p.out.toBlob(r, "image/jpeg", 0.82));
        const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const W = 595.28, H = W * p.out.height / p.out.width, page = doc.addPage([W, H]);
        page.drawImage(img, { x: 0, y: 0, width: W, height: H });
        if (ocr) {
          OCR.progress("Reconnaissance du texte — page " + (i + 1) + " sur " + Scan.pages.length);
          const lines = await ocrImage(p.out), cw = p.out.width, ch = p.out.height;
          words += await Ink.add(doc, page, lines, (x, y) => [x * W / cw, H - y * H / ch]);
        }
      }
      if (ocr) { await OCR.done(); OCR.onLog = null; }
      doc.setTitle("Scan"); doc.setCreator("LeSacAPDF");
      const bytes = await doc.save();
      const d = new Date();
      const name = "Scan " + fmtDate(d).replace(/\//g, "-") + " " + fmtTime(d) + ".pdf";
      busy(false);
      closePanel();
      if (!(await openBytes(bytes, name, { force: true }))) return;
      if (ocr) toast(words ? "Texte reconnu : " + words + " mots, sélectionnables et cherchables." :
        "Aucun texte reconnu sur ce scan.", 4000);
    } catch (e) {
      console.error(e); lazy.conversion().then(m => { m.OCR.done(); m.OCR.onLog = null; }); busy(false); toast("Échec : " + e.message, 5000);
    }
  }
};

/* --- détection automatique de la feuille : zone claire principale (seuil
   d'Otsu sur une image réduite), puis ses 4 coins extrêmes. */
export function detectPaper(src) {
  const k = 220 / Math.max(src.width, src.height);
  const w = Math.max(8, Math.round(src.width * k)), h = Math.max(8, Math.round(src.height * k));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d"); x.drawImage(src, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h), hist = new Uint32Array(256);
  for (let i = 0; i < w * h; i++) {
    const v = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8;
    g[i] = v; hist[v]++;
  }
  /* seuil d'Otsu */
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = w * h - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  /* plus grande zone claire connexe */
  const lab = new Int32Array(w * h).fill(-1);
  let bestId = -1, bestN = 0, id = 0;
  const stack = [];
  for (let i = 0; i < w * h; i++) {
    if (lab[i] !== -1 || g[i] <= thr) continue;
    let n = 0; stack.push(i); lab[i] = id;
    while (stack.length) {
      const j = stack.pop(); n++;
      const jx = j % w, jy = (j / w) | 0;
      const nb = [jx > 0 ? j - 1 : -1, jx < w - 1 ? j + 1 : -1, jy > 0 ? j - w : -1, jy < h - 1 ? j + w : -1];
      for (const q of nb) if (q >= 0 && lab[q] === -1 && g[q] > thr) { lab[q] = id; stack.push(q); }
    }
    if (n > bestN) { bestN = n; bestId = id; }
    id++;
  }
  if (bestN < w * h * 0.12 || bestN > w * h * 0.96) return null;
  let tl = null, tr = null, br = null, bl = null;
  for (let i = 0; i < w * h; i++) {
    if (lab[i] !== bestId) continue;
    const px = i % w, py = (i / w) | 0;
    if (!tl || px + py < tl[0] + tl[1]) tl = [px, py];
    if (!br || px + py > br[0] + br[1]) br = [px, py];
    if (!tr || px - py > tr[0] - tr[1]) tr = [px, py];
    if (!bl || px - py < bl[0] - bl[1]) bl = [px, py];
  }
  const area = Math.abs((tr[0] - bl[0]) * (br[1] - tl[1]) - (br[0] - tl[0]) * (tr[1] - bl[1])) / 2;
  if (area < w * h * 0.1) return null;
  return [tl, tr, br, bl].map(([px, py]) => [(px + 0.5) / k, (py + 0.5) / k]);
}

/* --- redressement : homographie (rectangle de sortie -> quadrilatère source) */
export function homography(src, dst) {
  /* résout dst -> src : 8 inconnues */
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
  }
  for (let c = 0; c < 8; c++) {                       /* élimination de Gauss */
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    [A[c], A[piv]] = [A[piv], A[c]]; [B[c], B[piv]] = [B[piv], B[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      B[r] -= f * B[c];
    }
  }
  return B.map((b, i) => b / A[i][i]);
}
export function warpQuad(srcCanvas, q, maxSide) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(d(q[0], q[1]), d(q[3], q[2])), H = Math.max(d(q[0], q[3]), d(q[1], q[2]));
  const k = Math.min(1, maxSide / Math.max(W, H));
  W = Math.max(20, Math.round(W * k)); H = Math.max(20, Math.round(H * k));
  const h = homography(q, [[0, 0], [W, 0], [W, H], [0, H]]);
  const sw = srcCanvas.width, sh = srcCanvas.height;
  const sd = srcCanvas.getContext("2d").getImageData(0, 0, sw, sh).data;
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const oc = out.getContext("2d"), od = oc.createImageData(W, H), o = od.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const den = h[6] * x + h[7] * y + 1;
      let u = (h[0] * x + h[1] * y + h[2]) / den, v = (h[3] * x + h[4] * y + h[5]) / den;
      u = Math.min(sw - 1.001, Math.max(0, u)); v = Math.min(sh - 1.001, Math.max(0, v));
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
      const oi = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = sd[i00 + c] + (sd[i10 + c] - sd[i00 + c]) * fx;
        const bot = sd[i01 + c] + (sd[i11 + c] - sd[i01 + c]) * fx;
        o[oi + c] = top + (bot - top) * fy;
      }
      o[oi + 3] = 255;
    }
  }
  oc.putImageData(od, 0, 0);
  return out;
}
/* --- rendu « scanner » : fond blanchi (éclairage corrigé), contraste, filtres */
export function applyFx(src, fx, contrast, bright) {
  const W = src.width, H = src.height;
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const oc = out.getContext("2d");
  oc.drawImage(src, 0, 0);
  if (fx === "none") return out;
  const img = oc.getImageData(0, 0, W, H), a = img.data;
  let bg = null;
  if (fx !== "color") {
    /* estimation de l'éclairage du papier : réduction + maximum local + agrandissement */
    const sw = Math.max(8, Math.round(W / 24)), sh = Math.max(8, Math.round(H / 24));
    const s = document.createElement("canvas"); s.width = sw; s.height = sh;
    const sc = s.getContext("2d"); sc.imageSmoothingQuality = "high"; sc.drawImage(src, 0, 0, sw, sh);
    const sd = sc.getImageData(0, 0, sw, sh);
    for (let pass = 0; pass < 2; pass++) {
      const cp = new Uint8ClampedArray(sd.data);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
        const i = (y * sw + x) * 4;
        for (let c = 0; c < 3; c++) {
          let m = 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const xx = Math.min(sw - 1, Math.max(0, x + dx)), yy = Math.min(sh - 1, Math.max(0, y + dy));
            m = Math.max(m, cp[(yy * sw + xx) * 4 + c]);
          }
          sd.data[i + c] = m;
        }
      }
    }
    sc.putImageData(sd, 0, 0);
    const big = document.createElement("canvas"); big.width = W; big.height = H;
    const bc = big.getContext("2d"); bc.imageSmoothingQuality = "high"; bc.drawImage(s, 0, 0, W, H);
    bg = bc.getImageData(0, 0, W, H).data;
  }
  const c = clamp(+contrast, -100, 120), f = (259 * (c + 255)) / (255 * (259 - c)), br = (+bright) * 2;
  /* niveaux automatiques pour le mode couleur */
  let lo = 0, hi = 255;
  if (fx === "color") {
    const hist = new Uint32Array(256);
    for (let i = 0; i < a.length; i += 16) hist[(a[i] * 77 + a[i + 1] * 150 + a[i + 2] * 29) >> 8]++;
    const tot = a.length / 16; let acc = 0;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > tot * 0.01) { lo = i; break; } }
    acc = 0;
    for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > tot * 0.01) { hi = i; break; } }
    if (hi - lo < 40) { lo = 0; hi = 255; }
  }
  const span = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < a.length; i += 4) {
    let r = a[i], g = a[i + 1], b = a[i + 2];
    if (bg) {
      r = r * 255 / Math.max(30, bg[i]); g = g * 255 / Math.max(30, bg[i + 1]); b = b * 255 / Math.max(30, bg[i + 2]);
    } else { r = (r - lo) * span; g = (g - lo) * span; b = (b - lo) * span; }
    if (fx === "gray" || fx === "bw") { const l = 0.299 * r + 0.587 * g + 0.114 * b; r = g = b = l; }
    r = f * (r - 128) + 128 + br; g = f * (g - 128) + 128 + br; b = f * (b - 128) + 128 + br;
    if (fx === "bw") { const v = (r - 175) * 6 + 128; r = g = b = v; }
    a[i] = r; a[i + 1] = g; a[i + 2] = b;
  }
  oc.putImageData(img, 0, 0);
  return out;
}

