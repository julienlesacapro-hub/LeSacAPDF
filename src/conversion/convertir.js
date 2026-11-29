/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { isIOS, loadScript } from "../core/outils.js";
import { Ink, domWords, groupLines, scaleWord } from "../ocr/ocr.js";

/* ================================================ conversion vers PDF
   Images : intégrées telles quelles (texte des images non reconnu).
   HTML, Word (.docx), OpenDocument (.odt), PowerPoint (.pptx) : mis en page
   puis convertis en images de pages (texte non sélectionnable).          */

/* --- lecture d'une archive ZIP (DOCX, ODT, PPTX) */
export async function unzip(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("archive illisible");
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder(), entries = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    entries[dec.decode(u8.subarray(p + 46, p + 46 + nl))] = { method, csize, lho };
    p += 46 + nl + xl + cl;
  }
  const get = async name => {
    const e = entries[name]; if (!e) return null;
    const start = e.lho + 30 + dv.getUint16(e.lho + 26, true) + dv.getUint16(e.lho + 28, true);
    const data = u8.subarray(start, start + e.csize);
    if (e.method === 0) return data.slice();
    if (e.method !== 8) throw new Error("compression non prise en charge");
    if (typeof DecompressionStream !== "function") throw new Error("navigateur trop ancien pour ce format");
    return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  };
  return { names: Object.keys(entries), get, text: async n => { const d = await get(n); return d ? dec.decode(d) : null; } };
}
export const xmlDoc = s => new DOMParser().parseFromString(s, "application/xml");
export const kids = (el, name) => Array.from(el ? el.children : []).filter(c => !name || c.localName === name);
export const attr = (el, name) => { if (!el) return null; for (const a of el.attributes) if (a.localName === name) return a.value; return null; };
export const blobUrl = (data, type) => URL.createObjectURL(new Blob([data], { type }));
export const imgType = n => /\.png$/i.test(n) ? "image/png" : /\.gif$/i.test(n) ? "image/gif" : /\.svg$/i.test(n) ? "image/svg+xml" : "image/jpeg";

/* --- nettoyage d'un HTML importé : ni script, ni contenu actif */
export function sanitizeHtml(html) {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,iframe,object,embed,link[rel=import],meta[http-equiv],base,form").forEach(e => e.remove());
  d.querySelectorAll("*").forEach(e => {
    for (const a of Array.from(e.attributes)) {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) e.removeAttribute(a.name);
    }
  });
  const css = Array.from(d.querySelectorAll("style")).map(s => s.outerHTML).join("");
  return { css, body: d.body ? d.body.innerHTML : "" };
}

/* --- rendu HTML -> images de pages A4 (html2canvas) */
export const A4 = { w: 595.28, h: 841.89 };
export async function renderHtmlPages(bodyHtml, css, opts) {
  await loadScript("vendor/html2canvas.min.js");
  opts = opts || {};
  const pxW = opts.pxW || 794, pxH = opts.pxH || 1123;
  const ifr = document.createElement("iframe");
  ifr.setAttribute("sandbox", "allow-same-origin");
  ifr.style.cssText = "position:fixed;left:-20000px;top:0;width:" + pxW + "px;height:" + pxH + "px;border:0;background:#fff";
  ifr.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><style>' +
    (opts.raw ? "html,body{margin:0;padding:0;background:#fff}" :
      "html{background:#fff}body{margin:0;padding:56px 60px;font:11pt/1.45 Calibri,Carlito,Arial,sans-serif;color:#111;background:#fff;word-wrap:break-word}" +
      "img{max-width:100%;height:auto}table{border-collapse:collapse;margin:8px 0}td,th{border:1px solid #9aa;padding:4px 6px;vertical-align:top}" +
      "h1{font-size:20pt}h2{font-size:16pt}h3{font-size:13pt}p{margin:0 0 8px}") + "</style>" + (css || "") + "</head><body>" + bodyHtml + "</body></html>";
  document.body.appendChild(ifr);
  try {
    await new Promise(r => { ifr.onload = r; setTimeout(r, 4000); });
    const d = ifr.contentDocument;
    await Promise.all(Array.from(d.images).map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 3000); })));
    if (d.fonts && d.fonts.ready) { try { await d.fonts.ready; } catch (e) {} }
    const fullH = opts.raw ? pxH : Math.max(pxH, d.documentElement.scrollHeight);
    ifr.style.height = fullH + "px";
    const scale = Math.min(2, Math.sqrt((isIOS ? 9e6 : 16e6) / (pxW * fullH)) || 1);
    const canvas = await window.html2canvas(d.documentElement, { scale: Math.max(0.5, scale), backgroundColor: "#ffffff",
      width: pxW, height: fullH, windowWidth: pxW, windowHeight: fullH, logging: false, useCORS: true });
    const words = domWords(d);                                   /* texte sélectionnable */
    if (opts.raw) { canvas.lines = groupLines(words.map(w => scaleWord(w, canvas.width / pxW, 0))); return [canvas]; }
    /* découpage en pages : on coupe de préférence sur une ligne blanche */
    const k = canvas.width / pxW, pageH = Math.round(pxH * k), out = [];
    const cx = canvas.getContext("2d");
    let y = 0;
    while (y < canvas.height - 2) {
      let cut = Math.min(canvas.height, y + pageH);
      if (cut < canvas.height) {
        const look = Math.round(160 * k), data = cx.getImageData(0, cut - look, canvas.width, look).data;
        for (let r = look - 1; r > 0; r--) {
          let white = true;
          for (let c = 0; c < canvas.width; c += 3) { const i = (r * canvas.width + c) * 4; if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) { white = false; break; } }
          if (white) { cut = cut - look + r; break; }
        }
      }
      const pc = document.createElement("canvas"); pc.width = canvas.width; pc.height = pageH;
      pc.lines = groupLines(words.filter(w => { const c = (w.y0 + w.y1) / 2 * k; return c >= y && c < cut; }).map(w => scaleWord(w, k, y)));
      const pcx = pc.getContext("2d"); pcx.fillStyle = "#fff"; pcx.fillRect(0, 0, pc.width, pc.height);
      pcx.drawImage(canvas, 0, y, canvas.width, cut - y, 0, 0, canvas.width, cut - y);
      out.push(pc);
      y = cut;
    }
    return out;
  } finally { ifr.remove(); }
}
export async function canvasesToPdf(doc, canvases, w, h) {
  for (const c of canvases) {
    const blob = await new Promise(r => c.toBlob(r, "image/jpeg", 0.9));
    const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
    const W = w || A4.w, H = h || A4.h, cw = c.width, ch = c.height;
    const page = doc.addPage([W, H]);
    page.drawImage(img, { x: 0, y: 0, width: W, height: H });
    if (c.lines && c.lines.length) await Ink.add(doc, page, c.lines, (x, y) => [x * W / cw, H - y * H / ch]);
    c.width = c.height = 1;
  }
}

