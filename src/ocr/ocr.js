/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { A4, attr, blobUrl, canvasesToPdf, imgType, kids, renderHtmlPages, sanitizeHtml, unzip, xmlDoc } from "../conversion/convertir.js";
import { sheetsToPdf, xlsModel, xlsxModel } from "../conversion/excel.js";
import { docToHtml, pptToCanvases } from "../conversion/office97.js";
import { S } from "../core/etat.js";
import { $, busy, clamp, loadScript, pdfLib, toast } from "../core/outils.js";
import { absUrl, openPdf } from "../core/pdfjs.js";
import { PREF, Prof } from "../core/profils.js";
import { renderFields } from "../doc/champs.js";
import { openBytes } from "../doc/ouverture.js";
import { render } from "../doc/rendu.js";
import { snapshot, updateUndo } from "../edition/annulation.js";
import { yieldUI } from "../export/allege.js";
import { xe } from "../export/formats.js";
import { updatePill } from "../init/demarrage.js";
import { closeSheet, curSheet } from "../ui/feuilles.js";
import { Recents } from "../v31/recents.js";

/* =====================================================================
   VERSION 4.5 — texte sélectionnable et reconnaissance de texte (OCR).
   Une couche de texte invisible (mode de rendu 3, police Liberation Sans)
   est posée exactement sur les mots de l'image : le texte peut être
   sélectionné, copié, cherché, lu à voix haute et exporté.
   Sources des mots : la mise en page HTML (conversions Word, ODT,
   PowerPoint, Excel, HTML, texte) ou Tesseract.js (OCR, sur l'appareil).
   ===================================================================== */
/* mots d'un document HTML affiché : position de chaque mot (pixels CSS) */
export function domWords(d) {
  const out = [], rng = d.createRange(), tw = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = tw.nextNode())) {
    const s = n.nodeValue;
    if (!s || !s.trim()) continue;
    const re = /\S+/g; let m;
    while ((m = re.exec(s))) {
      rng.setStart(n, m.index); rng.setEnd(n, m.index + m[0].length);
      const rs = Array.from(rng.getClientRects()).filter(r => r.width > 0 && r.height > 0);
      if (!rs.length) continue;
      if (rs.length === 1) { const r = rs[0]; out.push({ t: m[0], x0: r.left, x1: r.right, y0: r.top, y1: r.bottom }); continue; }
      /* mot coupé en fin de ligne : un morceau par ligne */
      let i0 = 0;
      for (let i = 1; i <= m[0].length; i++) {
        if (i < m[0].length) {
          rng.setStart(n, m.index + i0); rng.setEnd(n, m.index + i + 1);
          if (rng.getClientRects().length < 2) continue;
        }
        rng.setStart(n, m.index + i0); rng.setEnd(n, m.index + i);
        const r = rng.getBoundingClientRect();
        if (r.width > 0) out.push({ t: m[0].slice(i0, i), x0: r.left, x1: r.right, y0: r.top, y1: r.bottom });
        i0 = i;
      }
    }
  }
  return out;
}
export const scaleWord = (w, k, dy) => ({ t: w.t, x0: w.x0 * k, x1: w.x1 * k, y0: w.y0 * k - dy, y1: w.y1 * k - dy });
/* regroupe des mots (ordre de lecture) en lignes : même hauteur, de gauche à droite, sans grand écart */
export function groupLines(words) {
  const lines = [];
  let L0 = null;
  for (const w of words) {
    const h = w.y1 - w.y0, c = (w.y0 + w.y1) / 2;
    if (L0) {
      const p = L0.words[L0.words.length - 1];
      if (c > L0.y0 && c < L0.y1 && w.x0 >= p.x1 - h * 0.2 && w.x0 - p.x1 < h * 1.2) {
        L0.words.push(w); L0.y0 = Math.min(L0.y0, w.y0); L0.y1 = Math.max(L0.y1, w.y1); continue;
      }
    }
    L0 = { y0: w.y0, y1: w.y1, words: [w] }; lines.push(L0);
  }
  return lines;
}

export const Ink = {
  ttf: null,
  /* police de la couche invisible : une par document pdf-lib */
  async font(doc) {
    if (doc.__ink) return doc.__ink;
    await loadScript("vendor/fontkit.umd.min.js");
    doc.registerFontkit(window.fontkit);
    if (!Ink.ttf) Ink.ttf = new Uint8Array(await (await fetch("vendor/fonts/LiberationSans-Regular.ttf")).arrayBuffer());
    const font = await doc.embedFont(Ink.ttf, { subset: true });
    /* métriques de Liberation Sans (FontDescriptor : Ascent 905, Descent -212 pour 1000) */
    doc.__ink = { font, charset: new Set(font.getCharacterSet()), h1: 1.117, desc: 0.212 };
    return doc.__ink;
  },
  /* lines : [{ y0, y1, words: [{ t, x0, x1 }] }] en pixels d'une image (origine en haut à gauche) ;
     toPdf(x, y) -> [X, Y] dans l'espace de la page PDF. Renvoie le nombre de mots posés. */
  async add(doc, page, lines, toPdf) {
    const L = (await pdfLib()), ctx = doc.context, N = n => L.PDFName.of(n);
    const { font, charset, h1, desc } = await Ink.font(doc);
    const fName = page.node.newFontDictionary("FInk", font.ref);
    const f = v => (+v).toFixed(3);
    let ops = "", count = 0;
    for (const ln of lines) {
      const ws = ln.words;
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i], last = i === ws.length - 1;
        let t = Array.from(w.t).map(ch => charset.has(ch.codePointAt(0)) ? ch : "?").join("");
        if (!t.trim()) continue;
        if (!last) t += " ";
        /* largeur visée : jusqu'au mot suivant (espace compris) */
        const x1 = last ? w.x1 : Math.max(w.x1, ws[i + 1].x0);
        /* hauteur : celle de la ligne, ou celle du mot si elle est connue (OCR : ligne de base) */
        const top = w.ty0 != null ? w.ty0 : ln.y0, bot = w.ty1 != null ? w.ty1 : ln.y1;
        const P0 = toPdf(w.x0, bot), P1 = toPdf(x1, bot), P2 = toPdf(w.x0, top);
        const ux = P1[0] - P0[0], uy = P1[1] - P0[1], vx = P2[0] - P0[0], vy = P2[1] - P0[1];
        const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
        if (lu < 0.1 || lv < 0.1) continue;
        const size = lv / h1, w1 = font.widthOfTextAtSize(t, size);
        const tz = clamp(lu / w1 * 100, 5, 2000);
        const bx = P0[0] + vx / lv * desc * size, by = P0[1] + vy / lv * desc * size;
        ops += f(ux / lu * size) + " " + f(uy / lu * size) + " " + f(vx / lv * size) + " " + f(vy / lv * size) + " " +
          f(bx) + " " + f(by) + " Tm " + tz.toFixed(2) + " Tz " + font.encodeText(t).toString() + " Tj\n";
        count++;
      }
    }
    if (!ops) return 0;
    /* contenu existant isolé entre q … Q, puis la couche de texte invisible */
    const enc = new TextEncoder();
    const qRef = ctx.register(ctx.stream(enc.encode("q\n")));
    const inkRef = ctx.register(ctx.flateStream(enc.encode("Q\nq BT 3 Tr " + fName + " 1 Tf\n" + ops + "ET Q\n")));
    const cur = page.node.get(N("Contents"));
    let arr = [];
    if (cur) { const o = ctx.lookup(cur); arr = o instanceof L.PDFArray ? o.asArray() : [cur]; }
    page.node.set(N("Contents"), ctx.obj([qRef, ...arr, inkRef]));
    return count;
  }
};

/* --- OCR : Tesseract.js 7 (moteur LSTM, français), entièrement sur l'appareil.
   Téléchargé à la première utilisation (~4,6 Mo), puis conservé hors ligne. */
export const OCR = {
  w: null, onLog: null,
  async worker() {
    if (!OCR.w) {
      OCR.w = (async () => {
        await loadScript("vendor/tesseract/tesseract.min.js");
        return window.Tesseract.createWorker("fra", 1, {
          workerPath: absUrl("vendor/tesseract/worker.min.js"), corePath: absUrl("vendor/tesseract/core/"),
          langPath: absUrl("vendor/tesseract/lang"), gzip: true, cacheMethod: "none", workerBlobURL: false,
          logger: m => OCR.onLog && OCR.onLog(m),
          errorHandler: e => console.warn("OCR :", e) });
      })();
      OCR.w.catch(() => { OCR.w = null; });
    }
    return OCR.w;
  },
  async done() { const p = OCR.w; OCR.w = null; if (p) { try { await (await p).terminate(); } catch (e) {} } },
  /* lignes de mots reconnus dans une image (canvas), en pixels de l'image */
  async lines(canvas) {
    const w = await OCR.worker();
    const { data } = await w.recognize(canvas, {}, { blocks: true, text: false });
    const out = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      /* ligne de base (interpolée le long de la ligne) : le texte invisible est posé dessus ;
         taille du texte : hauteur de ligne mesurée par Tesseract (jambages compris, accents exclus) */
      const bl = l.baseline && l.baseline.has_baseline !== false && l.baseline.x1 > l.baseline.x0 ? l.baseline : null;
      const baseAt = x => bl ? bl.y0 + (bl.y1 - bl.y0) * (x - bl.x0) / (bl.x1 - bl.x0) : l.bbox.y1;
      const rh = l.rowAttributes && l.rowAttributes.rowHeight;
      const em = Math.max(4, rh > 0 ? rh * 1.05 : (l.bbox.y1 - l.bbox.y0) * 0.9);
      const words = (l.words || []).filter(x => x.text && x.text.trim() && x.confidence > 20).map(x => {
        const base = baseAt((x.bbox.x0 + x.bbox.x1) / 2);
        return { t: x.text.trim(), x0: x.bbox.x0, x1: x.bbox.x1, ty0: base - 0.905 * em, ty1: base + 0.212 * em };
      });
      if (words.length) out.push({ y0: l.bbox.y0, y1: l.bbox.y1, words });
    }
    return out;
  },
  /* message de progression pour busy() */
  progress(prefix) {
    OCR.onLog = m => {
      const st = { "loading tesseract core": "chargement du moteur", "initializing tesseract": "préparation",
        "loading language traineddata": "chargement du français", "initializing api": "préparation",
        "recognizing text": "lecture" }[m.status];
      if (st) busy(true, prefix + " — " + st + (m.progress > 0 && m.progress < 1 ? " " + Math.round(m.progress * 100) + " %" : "") + "…");
    };
  }
};
/* image prête pour l'OCR : taille suffisante (~300 ppp pour une page A4), sans dépasser 9 Mpx */
export function ocrCanvas(src) {
  const k = clamp(Math.min(2400 / Math.min(src.width, src.height), Math.sqrt(9e6 / (src.width * src.height))), 0.25, 3);
  if (Math.abs(k - 1) < 0.05) return { c: src, k: 1 };
  const c = document.createElement("canvas"); c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(src, 0, 0, c.width, c.height);
  return { c, k: c.width / src.width };
}
/* lignes OCR d'une image, ramenées aux pixels de l'image d'origine */
export async function ocrImage(src) {
  const { c, k } = ocrCanvas(src);
  const lines = await OCR.lines(c);
  if (k !== 1) for (const l of lines) { l.y0 /= k; l.y1 /= k; for (const w of l.words) { w.x0 /= k; w.x1 /= k; w.ty0 /= k; w.ty1 /= k; } }
  if (c !== src) c.width = c.height = 1;
  return lines;
}
/* menu « Reconnaître le texte » : document affiché, annotations et champs conservés */
export async function ocrCurrent() {
  if (!S.doc) return;
  const keep = { items: S.items, values: S.values, wm: S.wm, name: S.name, cur: S.cur };
  busy(true, "Reconnaissance du texte…");
  let r;
  try { r = await ocrPdf(S.bytes.slice(0)); }
  catch (e) { console.error(e); busy(false); toast("Reconnaissance impossible : " + (e && e.message ? e.message : e), 6000); return; }
  busy(false);
  if (!r.pages) { toast("Toutes les pages contiennent déjà du texte : rien à reconnaître.", 4000); return; }
  snapshot(true);
  if (!(await openBytes(r.bytes, keep.name, { force: true, noRecent: true, keepUndo: true }))) { S.undo.pop(); updateUndo(); return; }
  S.items = keep.items; S.values = keep.values; S.wm = keep.wm;
  renderFields(); render(); updatePill();
  Recents.addCurrent();
  toast(r.words + " mots reconnus sur " + r.pages + " page" + (r.pages > 1 ? "s" : "") +
    (r.already ? " (" + r.already + " page" + (r.already > 1 ? "s" : "") + " contenai" + (r.already > 1 ? "en" : "") + "t déjà du texte)" : "") +
    " : le texte est maintenant sélectionnable et cherchable.", 5000);
}
/* OCR d'un PDF : chaque page sans texte reçoit une couche de texte invisible */
export async function ocrPdf(bytes, label) {
  const L = (await pdfLib());
  const src = await openPdf(bytes);
  const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const pages = doc.getPages();
  let done = 0, words = 0, already = 0;
  try {
    for (let i = 0; i < src.numPages; i++) {
      const pg = await src.getPage(i + 1);
      const tc = await pg.getTextContent();
      if (tc.items.reduce((n, it) => n + (it.str ? it.str.trim().length : 0), 0) > 20) { already++; pg.cleanup(); continue; }
      OCR.progress((label || "Reconnaissance du texte") + " — page " + (i + 1) + " sur " + src.numPages);
      const v1 = pg.getViewport({ scale: 1 });
      const k = clamp(Math.min(2400 / Math.min(v1.width, v1.height), Math.sqrt(9e6 / (v1.width * v1.height))), 1, 5);
      const vp = pg.getViewport({ scale: k });
      const c = document.createElement("canvas"); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      const cx = c.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height);
      await pg.render({ canvasContext: cx, viewport: vp }).promise;
      pg.cleanup();
      const lines = await OCR.lines(c);
      c.width = c.height = 1;
      words += await Ink.add(doc, pages[i], lines, (x, y) => vp.convertToPdfPoint(x, y));
      done++;
    }
  } finally { try { await src.destroy(); } catch (e) {} await OCR.done(); OCR.onLog = null; }
  return { bytes: done ? await doc.save() : null, pages: done, already, words };
}

/* --- OpenDocument texte -> HTML */
export async function odtToHtml(zip) {
  const x = xmlDoc(await zip.text("content.xml"));
  const styles = {};
  x.querySelectorAll("*").forEach(el => {
    if (el.localName !== "style") return;
    const name = attr(el, "name"); if (!name) return;
    const tp = kids(el, "text-properties")[0], pp = kids(el, "paragraph-properties")[0];
    let css = "";
    if (tp) {
      if (attr(tp, "font-weight") === "bold") css += "font-weight:bold;";
      if (attr(tp, "font-style") === "italic") css += "font-style:italic;";
      if (attr(tp, "font-size")) css += "font-size:" + attr(tp, "font-size") + ";";
      if (attr(tp, "color")) css += "color:" + attr(tp, "color") + ";";
      if (attr(tp, "text-underline-style") && attr(tp, "text-underline-style") !== "none") css += "text-decoration:underline;";
    }
    if (pp && attr(pp, "text-align")) css += "text-align:" + attr(pp, "text-align").replace("start", "left").replace("end", "right") + ";";
    styles[name] = css;
  });
  const urls = {};
  const conv = async el => {
    let h = "";
    for (const n of Array.from(el.childNodes)) {
      if (n.nodeType === 3) { h += xe(n.nodeValue); continue; }
      if (n.nodeType !== 1) continue;
      const st = styles[attr(n, "style-name")] || "";
      switch (n.localName) {
        case "h": { const lv = clamp(+attr(n, "outline-level") || 1, 1, 6); h += "<h" + lv + ' style="' + st + '">' + await conv(n) + "</h" + lv + ">"; break; }
        case "p": h += '<p style="' + st + '">' + (await conv(n) || "&nbsp;") + "</p>"; break;
        case "span": h += '<span style="' + st + '">' + await conv(n) + "</span>"; break;
        case "a": h += "<u>" + await conv(n) + "</u>"; break;
        case "s": h += "&nbsp;".repeat(+attr(n, "c") || 1); break;
        case "tab": h += "&emsp;"; break;
        case "line-break": h += "<br>"; break;
        case "list": h += "<ul>" + await conv(n) + "</ul>"; break;
        case "list-item": h += "<li>" + await conv(n) + "</li>"; break;
        case "table": h += "<table>" + await conv(n) + "</table>"; break;
        case "table-row": h += "<tr>" + await conv(n) + "</tr>"; break;
        case "table-cell": h += '<td colspan="' + (+attr(n, "number-columns-spanned") || 1) + '">' + await conv(n) + "</td>"; break;
        case "frame": {
          const im = kids(n, "image")[0], href = attr(im, "href");
          if (href && !/^https?:/i.test(href)) {
            if (!urls[href]) { const d = await zip.get(href); if (d) urls[href] = blobUrl(d, imgType(href)); }
            const w = attr(n, "width");
            if (urls[href]) h += '<img src="' + urls[href] + '" style="' + (w ? "width:" + w + ";" : "") + 'max-width:100%">';
          } else h += await conv(n);
          break;
        }
        case "table-columns": case "table-column": case "sequence-decls": case "tracked-changes": case "annotation": break;
        default: h += await conv(n);
      }
    }
    return h;
  };
  const text = x.getElementsByTagNameNS("urn:oasis:names:tc:opendocument:xmlns:office:1.0", "text")[0];
  return { body: text ? await conv(text) : "", urls: Object.values(urls) };
}

/* --- PowerPoint (.pptx) -> une page par diapositive */
export async function pptxToCanvases(zip, onSlide) {
  const pres = xmlDoc(await zip.text("ppt/presentation.xml"));
  const sz = pres.getElementsByTagNameNS("*", "sldSz")[0];
  const SW = +attr(sz, "cx") || 9144000, SH = +attr(sz, "cy") || 6858000;
  const relsOf = async path => {
    const dir = path.replace(/[^/]+$/, ""), file = path.replace(/^.*\//, "");
    const r = await zip.text(dir + "_rels/" + file + ".rels"), m = {};
    if (r) xmlDoc(r).querySelectorAll("Relationship").forEach(e => {
      const t = e.getAttribute("Target");
      m[e.getAttribute("Id")] = t.startsWith("/") ? t.slice(1) : (dir + t).split("/").reduce((a, s) => (s === ".." ? a.pop() : s !== "." && a.push(s), a), []).join("/");
    });
    return m;
  };
  const presRels = await relsOf("ppt/presentation.xml");
  const RNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  /* sldId porte « id » (numéro) et « r:id » (relation) : on lit la relation */
  const ids = Array.from(pres.getElementsByTagNameNS("*", "sldId")).map(e => presRels[e.getAttributeNS(RNS, "id")]).filter(Boolean);
  const pxW = Math.round(SW / 12700 * 96 / 72), pxH = Math.round(SH / 12700 * 96 / 72);
  const toPx = v => (+v || 0) / 12700 * 96 / 72;
  const out = [], urls = [];
  for (let s = 0; s < ids.length; s++) {
    if (onSlide) onSlide(s + 1, ids.length);
    const path = ids[s], x = xmlDoc(await zip.text(path)), rels = await relsOf(path);
    let html = "";
    const shapes = Array.from(x.getElementsByTagNameNS("*", "sp")).concat(Array.from(x.getElementsByTagNameNS("*", "pic")));
    for (const sp of shapes) {
      const off = sp.getElementsByTagNameNS("*", "off")[0], ext = sp.getElementsByTagNameNS("*", "ext")[0];
      const ph = sp.getElementsByTagNameNS("*", "ph")[0], phType = attr(ph, "type") || "";
      let L, T, W, H;
      if (off && ext && attr(ext, "cx")) { L = toPx(attr(off, "x")); T = toPx(attr(off, "y")); W = toPx(attr(ext, "cx")); H = toPx(attr(ext, "cy")); }
      else if (/title/i.test(phType)) { L = pxW * 0.05; T = pxH * 0.05; W = pxW * 0.9; H = pxH * 0.17; }
      else { L = pxW * 0.06; T = pxH * 0.25; W = pxW * 0.88; H = pxH * 0.68; }
      const box = "position:absolute;left:" + L + "px;top:" + T + "px;width:" + W + "px;height:" + H + "px;";
      if (sp.localName === "pic") {
        const blip = sp.getElementsByTagNameNS("*", "blip")[0], target = blip ? rels[blip.getAttributeNS(RNS, "embed")] : null;
        if (target) { const d = await zip.get(target); if (d) { const u = blobUrl(d, imgType(target)); urls.push(u); html += '<img src="' + u + '" style="' + box + 'object-fit:fill">'; } }
        continue;
      }
      const fill = kids(sp.getElementsByTagNameNS("*", "spPr")[0], "solidFill")[0];
      const bg = fill ? attr(kids(fill, "srgbClr")[0], "val") : null;
      const paras = Array.from(sp.getElementsByTagNameNS("*", "p")).filter(p => p.namespaceURI && p.namespaceURI.includes("drawingml"));
      if (!paras.length && !bg) continue;
      const title = /title/i.test(phType);
      const body = paras.map(p => {
        const pPr = kids(p, "pPr")[0], algn = attr(pPr, "algn");
        const runs = kids(p).filter(r => r.localName === "r" || r.localName === "br" || r.localName === "fld").map(r => {
          if (r.localName === "br") return "<br>";
          const rp = kids(r, "rPr")[0], t = kids(r, "t")[0];
          const szv = attr(rp, "sz"), col = rp ? attr(rp.getElementsByTagNameNS("*", "srgbClr")[0], "val") : null;
          const st = (szv ? "font-size:" + (+szv / 100) + "pt;" : "") + (attr(rp, "b") === "1" ? "font-weight:bold;" : "") +
            (attr(rp, "i") === "1" ? "font-style:italic;" : "") + (col ? "color:#" + col + ";" : "");
          return '<span style="' + st + '">' + xe(t ? t.textContent : "") + "</span>";
        }).join("");
        const bullet = !title && phType !== "ctrTitle" && /body|^$/.test(phType) && ph && runs;
        return '<p style="margin:0 0 6px;' + (algn === "ctr" ? "text-align:center;" : algn === "r" ? "text-align:right;" : "") + '">' + (bullet ? "• " : "") + (runs || "&nbsp;") + "</p>";
      }).join("");
      html += '<div style="' + box + 'overflow:hidden;font:' + (title ? "bold 32pt" : "18pt") + "/1.2 Calibri,Carlito,Arial,sans-serif;" +
        (bg ? "background:#" + bg + ";" : "") + '">' + body + "</div>";
    }
    const [c] = await renderHtmlPages('<div style="position:relative;width:' + pxW + "px;height:" + pxH + 'px;overflow:hidden;background:#fff">' + html + "</div>", "", { raw: true, pxW, pxH });
    out.push(c);
  }
  urls.forEach(u => URL.revokeObjectURL(u));
  return { canvases: out, w: SW / 12700, h: SH / 12700 };
}

/* --- point d'entrée : liste de fichiers -> un seul PDF ouvert dans l'éditeur */
export const Conv = {
  async run(files) {
    if (!files.length) return;
    const L = (await pdfLib());
    const out = await L.PDFDocument.create();
    const fit = $("#convFit").value, ocr = $("#convOcr").checked;
    PREF.convOcr = ocr; Prof.savePref();
    Conv.words = 0;
    const skipped = [];
    busy(true, "Conversion…");
    try {
      for (let fi = 0; fi < files.length; fi++) {
        const f = files[fi], name = f.name || "", low = name.toLowerCase();
        busy(true, "Conversion de « " + name + " » (" + (fi + 1) + "/" + files.length + ")…");
        await yieldUI();
        if (/\.(rtf|pages|key|numbers)$/i.test(low)) { skipped.push(name + " (format non pris en charge)"); continue; }
        try {
          if (/^image\//.test(f.type) || /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif)$/i.test(low)) {
            if (ocr) OCR.progress("« " + name + " » : reconnaissance du texte");
            await Conv.image(out, f, fit, ocr);
          } else if (/\.pdf$/i.test(low) || f.type === "application/pdf") {
            const src = await L.PDFDocument.load(new Uint8Array(await f.arrayBuffer()), { ignoreEncryption: true });
            (await out.copyPages(src, src.getPageIndices())).forEach(p => out.addPage(p));
          } else if (/\.html?$/i.test(low) || f.type === "text/html") {
            const { css, body } = sanitizeHtml(await f.text());
            await canvasesToPdf(out, await renderHtmlPages(body, css));
          } else if (/\.txt$/i.test(low) || f.type === "text/plain") {
            await canvasesToPdf(out, await renderHtmlPages('<pre style="white-space:pre-wrap;font:10.5pt/1.4 Consolas,monospace">' + xe(await f.text()) + "</pre>"));
          } else if (/\.(xls|xlt)$/i.test(low)) {
            await loadScript("vendor/cfb.min.js");
            await sheetsToPdf(out, xlsModel(await f.arrayBuffer()), (i, n) => busy(true, "« " + name + " » : feuille " + i + " sur " + n + "…"));
          } else if (/\.(xlsx|xlsm)$/i.test(low)) {
            await sheetsToPdf(out, await xlsxModel(await f.arrayBuffer()), (i, n) => busy(true, "« " + name + " » : feuille " + i + " sur " + n + "…"));
          } else if (/\.(doc|dot)$/i.test(low)) {
            await loadScript("vendor/cfb.min.js");
            await canvasesToPdf(out, await renderHtmlPages(docToHtml(await f.arrayBuffer())));
          } else if (/\.(ppt|pps|pot)$/i.test(low)) {
            await loadScript("vendor/cfb.min.js");
            const r = await pptToCanvases(await f.arrayBuffer(), (i, n) => busy(true, "« " + name + " » : diapositive " + i + " sur " + n + "…"));
            await canvasesToPdf(out, r.canvases, r.w, r.h);
          } else if (/\.docx$/i.test(low)) {
            await loadScript("vendor/mammoth.browser.min.js");
            const r = await window.mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() });
            await canvasesToPdf(out, await renderHtmlPages(sanitizeHtml(r.value).body));
          } else if (/\.odt$/i.test(low)) {
            const z = await unzip(await f.arrayBuffer());
            const r = await odtToHtml(z);
            await canvasesToPdf(out, await renderHtmlPages(r.body));
            r.urls.forEach(u => URL.revokeObjectURL(u));
          } else if (/\.pptx$/i.test(low)) {
            const z = await unzip(await f.arrayBuffer());
            const r = await pptxToCanvases(z, (i, n) => busy(true, "« " + name + " » : diapositive " + i + " sur " + n + "…"));
            await canvasesToPdf(out, r.canvases, r.w, r.h);
          } else { skipped.push(name + " (format inconnu)"); }
        } catch (e) { console.warn("conversion impossible :", name, e); skipped.push(name + " (" + e.message + ")"); }
      }
      await OCR.done(); OCR.onLog = null;
      if (!out.getPageCount()) { busy(false); toast("Aucun fichier n'a pu être converti : " + skipped.join(", "), 7000); return; }
      const first = files[0].name.replace(/\.[^.]+$/, "") || "document";
      const bytes = await out.save();
      busy(false);
      if (curSheet) closeSheet();
      await openBytes(bytes, (files.length > 1 ? first + " et autres" : first) + ".pdf");
      if (skipped.length) toast("Non convertis : " + skipped.join(" · "), 9000);
      else if (files.some(x => /\.(doc|dot|ppt|pps|pot)$/i.test(x.name || "")))
        toast("Ancien format Office : texte et structure repris, sans les images ni la mise en forme d'origine.", 6000);
      else toast("Conversion terminée : " + out.getPageCount() + " page" + (out.getPageCount() > 1 ? "s" : "") + ".", 3000);
    } finally { busy(false); OCR.done(); OCR.onLog = null; }
  },
  async image(doc, f, fit, ocr) {
    const url = URL.createObjectURL(f);
    try {
      const im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("image illisible par ce navigateur")); i.src = url; });
      const c = document.createElement("canvas");
      const k = Math.min(1, 3000 / Math.max(im.naturalWidth, im.naturalHeight));
      c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
      const cx = c.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, c.width, c.height); cx.drawImage(im, 0, 0, c.width, c.height);
      const png = /png$/i.test(f.type) || /\.png$/i.test(f.name);
      const blob = await new Promise(r => c.toBlob(r, png ? "image/png" : "image/jpeg", 0.92));
      const data = new Uint8Array(await blob.arrayBuffer());
      const img = png ? await doc.embedPng(data) : await doc.embedJpg(data);
      let page, box;
      if (fit === "image") {
        const W = im.naturalWidth * 0.75, H = im.naturalHeight * 0.75;          /* 96 ppp -> points */
        box = { x: 0, y: 0, width: W, height: H };
        page = doc.addPage([W, H]);
      } else {
        const land = im.naturalWidth > im.naturalHeight;
        const W = land ? A4.h : A4.w, H = land ? A4.w : A4.h, m = 28;
        const s = Math.min((W - 2 * m) / im.naturalWidth, (H - 2 * m) / im.naturalHeight);
        const w = im.naturalWidth * s, h = im.naturalHeight * s;
        box = { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h };
        page = doc.addPage([W, H]);
      }
      page.drawImage(img, box);
      if (ocr) {
        const lines = await ocrImage(c), cw = c.width, ch = c.height;
        Conv.words += await Ink.add(doc, page, lines, (x, y) => [box.x + x * box.width / cw, box.y + box.height - y * box.height / ch]);
      }
      c.width = c.height = 1;
    } finally { URL.revokeObjectURL(url); }
  }
};

