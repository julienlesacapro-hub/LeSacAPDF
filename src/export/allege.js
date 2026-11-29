/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { busy, isIOS, pdfLib } from "../core/outils.js";
import { openPdf } from "../core/pdfjs.js";
import { cancelTask } from "../doc/rendu.js";
import { buildVector, drawItems } from "./vectoriel.js";
import { WM } from "../v4/filigrane.js";

/* ---------------------------------------------- allègement du document
   Version 4.7 : seules les images du PDF sont recompressées (JPEG, taille
   réduite par paliers) ; le texte, les polices et les tracés restent
   intacts, donc nets et sélectionnables. En dernier recours seulement, si
   la taille demandée reste hors d'atteinte, chaque page est rendue en image
   (ancienne méthode, rasterSmall).                                          */
export const yieldChan = typeof MessageChannel === "function" ? new MessageChannel() : null;
export const yieldQ = [];
if (yieldChan) yieldChan.port1.onmessage = () => { const f = yieldQ.shift(); if (f) f(); };
export function yieldUI() {
  if (!yieldChan) return new Promise(r => setTimeout(r, 0));
  return new Promise(r => { yieldQ.push(r); yieldChan.port2.postMessage(0); });
}

export const Mo = 1024 * 1024;
export const fmtMo = b => b < Mo ? Math.round(b / 1024) + " Ko"
  : (b / Mo).toFixed(b < 10 * Mo ? 2 : 1).replace(".", ",") + " Mo";

export function toGray(cx, cv) {
  const d = cx.getImageData(0, 0, cv.width, cv.height), a = d.data;
  for (let i = 0; i < a.length; i += 4) {
    const v = (a[i] * 299 + a[i + 1] * 587 + a[i + 2] * 114) / 1000;
    a[i] = a[i + 1] = a[i + 2] = v;
  }
  cx.putImageData(d, 0, 0);
}

export async function fitPage(src, tmp, budget, hint) {
  const enc = (scale, q) => new Promise(res => {
    if (scale >= 0.999) { src.toBlob(res, "image/jpeg", q); return; }
    tmp.width = Math.max(120, Math.round(src.width * scale));
    tmp.height = Math.max(120, Math.round(src.height * scale));
    const c = tmp.getContext("2d");
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
    c.fillStyle = "#fff"; c.fillRect(0, 0, tmp.width, tmp.height);
    c.drawImage(src, 0, 0, tmp.width, tmp.height);
    tmp.toBlob(res, "image/jpeg", q);
  });
  let s = hint ? hint.s : 1, q = hint ? hint.q : 0.74, n = 0;
  let b = await enc(s, q);
  while (b.size > budget && n < 4) {
    const r = budget / b.size;
    if (q > 0.44 && r > 0.5) q = Math.max(0.42, q * (0.55 + 0.45 * r));
    else { s = Math.max(0.32, s * Math.sqrt(Math.min(0.95, r * 1.25)));
           q = Math.max(0.42, q * 0.95); }
    b = await enc(s, q); n++;
  }
  if (n === 0 && hint && b.size < budget * 0.45 && (q < 0.74 || s < 1)) {
    const s2 = Math.min(1, s * 1.25), q2 = Math.min(0.74, q * 1.1);
    const b2 = await enc(s2, q2);
    if (b2.size <= budget) { return { blob: b2, s: s2, q: q2 }; }
  }
  return { blob: b, s, q };
}

export async function buildSmall(targetBytes, gray) {
  const plein = await buildVector();
  if (!gray && plein.length <= targetBytes) return { bytes: plein, mode: "vector" };
  let img = null;
  try { img = await shrinkImages(plein, targetBytes, gray); }
  catch (e) { console.warn("recompression des images impossible :", e); }
  if (img && img.bytes.length <= targetBytes) return { bytes: img.bytes, mode: "images", info: img };
  /* dernier recours : pages en images */
  const ras = await rasterSmall(targetBytes, gray);
  /* si même ainsi la limite n'est pas atteinte, on garde le texte net */
  if (img && ras.bytes.length > targetBytes && img.bytes.length <= ras.bytes.length * 1.15) return { bytes: img.bytes, mode: "images", info: img };
  return ras;
}

/* images d'un PDF : décodage (JPEG, ou pixels compressés 8 bits RVB / gris) */
export async function pdfImageBitmap(L, ctx, st) {
  const d = st.dict, N = n => L.PDFName.of(n);
  if (d.lookup(N("ImageMask")) || d.lookup(N("Decode"))) return null;
  let f = d.lookup(N("Filter"));
  if (f instanceof L.PDFArray) { if (f.size() !== 1) return null; f = f.lookup(0); }
  const filter = f ? f.asString() : "";
  let cs = d.lookup(N("ColorSpace")), comps = 0;
  if (cs instanceof L.PDFName) comps = { "/DeviceRGB": 3, "/DeviceGray": 1, "/CalRGB": 3, "/CalGray": 1 }[cs.asString()] || 0;
  else if (cs instanceof L.PDFArray) {
    const fam = cs.lookup(0) && cs.lookup(0).asString();
    if (fam === "/ICCBased") { const icc = cs.lookup(1); const n = icc && icc.dict ? icc.dict.lookup(N("N")) : null; comps = n ? n.asNumber() : 0; }
    else if (fam === "/CalRGB") comps = 3; else if (fam === "/CalGray") comps = 1;
  }
  if (comps !== 1 && comps !== 3) return null;                          /* CMJN, palette… : inchangés */
  if (filter === "/DCTDecode") {
    return createImageBitmap(new Blob([st.contents], { type: "image/jpeg" }));
  }
  if (filter !== "/FlateDecode") return null;
  const bpc = d.lookup(N("BitsPerComponent")), w = d.lookup(N("Width")), h = d.lookup(N("Height"));
  if (!bpc || bpc.asNumber() !== 8 || !w || !h) return null;
  const W = w.asNumber(), H = h.asNumber();
  if (typeof DecompressionStream !== "function") return null;
  const raw = new Uint8Array(await new Response(new Blob([st.contents]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  let dp = d.lookup(N("DecodeParms")); if (dp instanceof L.PDFArray) dp = dp.lookup(0);
  const pred = dp instanceof L.PDFDict && dp.lookup(N("Predictor")) ? dp.lookup(N("Predictor")).asNumber() : 1;
  const row = W * comps;
  let px;
  if (pred >= 10) {                                                       /* prédicteurs PNG */
    px = new Uint8Array(row * H);
    for (let y = 0; y < H; y++) {
      const ft = raw[y * (row + 1)], s0 = y * (row + 1) + 1, o = y * row;
      for (let x = 0; x < row; x++) {
        const a = x >= comps ? px[o + x - comps] : 0, b = y ? px[o - row + x] : 0, c = (x >= comps && y) ? px[o - row + x - comps] : 0;
        let v = raw[s0 + x];
        if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
        else if (ft === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        px[o + x] = v & 255;
      }
    }
  } else if (pred === 1) px = raw; else return null;
  if (px.length < row * H) return null;
  const id = new ImageData(W, H), o = id.data;
  for (let i = 0, j = 0; i < W * H; i++, j += comps) {
    o[i * 4] = px[j]; o[i * 4 + 1] = px[j + (comps === 3 ? 1 : 0)]; o[i * 4 + 2] = px[j + (comps === 3 ? 2 : 0)]; o[i * 4 + 3] = 255;
  }
  return createImageBitmap(id);
}

/* recompression des images seules, par paliers, jusqu'à la taille visée */
export async function shrinkImages(bytes, targetBytes, gray) {
  const L = (await pdfLib()), N = n => L.PDFName.of(n);
  const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const ctx = doc.context, list = [], masks = new Set();
  for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
    if (!(obj instanceof L.PDFRawStream) || obj.dict.lookup(N("Subtype")) !== N("Image")) continue;
    const sm = obj.dict.get(N("SMask")); if (sm instanceof L.PDFRef) masks.add(sm.toString());
    list.push({ ref, obj });
  }
  /* images retenues : assez lourdes pour valoir la peine, hors masques de transparence */
  const imgs = list.filter(x => !masks.has(x.ref.toString()) && x.obj.contents.length > 12000).map(x => ({ ...x, orig: x.obj }));
  if (!imgs.length) return { bytes: await doc.save({ useObjectStreams: true }), count: 0, total: list.length };
  const levels = [[0.82, 2600], [0.72, 2000], [0.62, 1600], [0.52, 1300], [0.45, 1050], [0.38, 850], [0.32, 680], [0.28, 540]];
  const cv = document.createElement("canvas"), cx = cv.getContext("2d", { alpha: false });
  let best = null;
  for (let li = 0; li < levels.length; li++) {
    const [q, max] = levels[li];
    let changed = 0;
    for (let k = 0; k < imgs.length; k++) {
      const it = imgs[k];
      busy(true, "Allègement des images — " + (k + 1) + " sur " + imgs.length + " (palier " + (li + 1) + ")…");
      await yieldUI();
      let bmp = null;
      try { bmp = await pdfImageBitmap(L, ctx, it.orig); } catch (e) { bmp = null; }   /* toujours depuis l'original */
      if (!bmp) continue;
      const smk = it.orig.dict.lookup(N("SMask")), matte = smk && smk.dict && smk.dict.lookup(N("Matte"));
      const s = matte ? 1 : Math.min(1, max / Math.max(bmp.width, bmp.height));
      cv.width = Math.max(1, Math.round(bmp.width * s)); cv.height = Math.max(1, Math.round(bmp.height * s));
      cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = "high";
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      cx.drawImage(bmp, 0, 0, cv.width, cv.height);
      if (bmp.close) bmp.close();
      if (gray) toGray(cx, cv);
      const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", q));
      const data = new Uint8Array(await blob.arrayBuffer());
      /* on ne remplace que si l'image devient nettement plus légère */
      if (data.length >= it.orig.contents.length * 0.9 && !gray) continue;
      if (data.length >= it.obj.contents.length && it.obj !== it.orig) continue;
      const nd = it.orig.dict.clone(ctx);
      ["Filter", "DecodeParms", "Length", "BitsPerComponent", "ColorSpace", "Width", "Height", "Decode"].forEach(k2 => nd.delete(N(k2)));
      nd.set(N("Width"), L.PDFNumber.of(cv.width)); nd.set(N("Height"), L.PDFNumber.of(cv.height));
      nd.set(N("BitsPerComponent"), L.PDFNumber.of(8)); nd.set(N("ColorSpace"), N("DeviceRGB"));
      nd.set(N("Filter"), N("DCTDecode"));
      ctx.assign(it.ref, L.PDFRawStream.of(nd, data));
      it.obj = ctx.lookup(it.ref);
      changed++;
    }
    busy(true, "Allègement — vérification de la taille…");
    const out = await doc.save({ useObjectStreams: true });
    best = { bytes: out, count: imgs.length, total: list.length, level: li + 1, quality: q, maxSide: max };
    if (out.length <= targetBytes || (!changed && li > 0)) break;
  }
  cv.width = cv.height = 1;
  return best;
}

/* dernier recours : chaque page rendue en image (texte non sélectionnable) */
export async function rasterSmall(targetBytes, gray) {
  const L = (await pdfLib());
  let src = null;
  try {
    const base = await buildVector({ skipItems: true });
    src = await openPdf(base);
  } catch (e) { console.warn("base vectorielle indisponible, pages d'origine :", e); }

  const n = S.pages.length;
  const perPage = targetBytes / n;
  /* résolution plafonnée sur iPhone (mémoire des canvas limitée) */
  const dpi = Math.min(isIOS ? 160 : 200, perPage > 500000 ? 200 : perPage > 150000 ? 165 : 140);
  const out = await L.PDFDocument.create();
  const fonts = {};
  let reste = targetBytes * 0.93 - 1400 * n;
  if (reste < 30000) reste = targetBytes * 0.85;

  const cv = document.createElement("canvas");
  const cx = cv.getContext("2d", { alpha: false });
  const tmp = document.createElement("canvas");
  for (const p of S.pages) { cancelTask(p); }

  let hint = null;
  for (let i = 0; i < n; i++) {
    busy(true, "Allègement — page " + (i + 1) + " sur " + n + "…");
    await yieldUI();
    const p = S.pages[i];
    const page = src ? await src.getPage(i + 1) : p.page;
    const vp = src ? page.getViewport({ scale: dpi / 72 })
                   : page.getViewport({ scale: dpi / 72, rotation: p.rot });
    cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
    cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
    await page.render({ canvasContext: cx, viewport: vp, intent: "print" }).promise;
    if (gray) toGray(cx, cv);
    { const kk = cv.width / p.dw; cx.fillStyle = "#000";
      for (const it of S.items.filter(x => x.type === "redact" && x.page === i)) cx.fillRect(it.x * kk - 1, it.y * kk - 1, it.w * kk + 2, it.h * kk + 2); }
    const r = await fitPage(cv, tmp, Math.max(9000, reste / (n - i)), hint);
    hint = { s: r.s, q: r.q };
    const img = await out.embedJpg(new Uint8Array(await r.blob.arrayBuffer()));
    const pg = out.addPage([p.dw, p.dh]);
    pg.drawImage(img, { x: 0, y: 0, width: p.dw, height: p.dh });
    await drawItems(out, pg, S.items.filter(it => it.page === i && it.type !== "redact"),
      { x1: 0, y1: 0, pw: p.dw, ph: p.dh, rot: 0 }, fonts);
    if (S.wm) await WM.draw(out, pg, { x1: 0, y1: 0, pw: p.dw, ph: p.dh, rot: 0 }, i, fonts);
    reste -= r.blob.size;
    try { page.cleanup(); } catch (e) {}
    if (!src) { try { p.page.cleanup(); } catch (e) {} p.painted = false; }
  }
  cv.width = cv.height = tmp.width = tmp.height = 1;
  busy(true, "Finalisation du PDF…");
  await yieldUI();
  if (src) { try { await src.destroy(); } catch (e) {} }
  return { bytes: await out.save(), mode: "raster" };
}

