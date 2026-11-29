/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { A4, canvasesToPdf, kids, renderHtmlPages, unzip, xmlDoc } from "./convertir.js";
import { cfbStream, u16, u32 } from "./office97.js";
import { xe } from "../export/formats.js";

/* =====================================================================
   VERSION 4.2 — Excel vers PDF : ancien format .xls (BIFF8, [MS-XLS])
   et format moderne .xlsx. Valeurs affichées comme dans Excel (dates,
   pourcentages, euros, décimales), cellules fusionnées, une ou plusieurs
   feuilles ; mise en forme (couleurs, bordures, polices) non reprise.
   ===================================================================== */
/* modèle commun : [{ name, cells: Map("r,c" -> {v, f}), merges: [[r1,c1,r2,c2]], maxR, maxC }] */
export const XlFmt = {
  builtinDate: new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]),
  isDate(id, code) {
    if (XlFmt.builtinDate.has(id)) return true;
    if (!code) return false;
    const c = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    return /[dmyhs]/i.test(c) && !/^general$/i.test(c);
  },
  /* valeur numérique -> texte affiché */
  show(v, id, code, d1904) {
    if (typeof v !== "number") return v;
    if (XlFmt.isDate(id, code)) {
      const ms = Math.round((v + (d1904 ? 1462 : 0)) * 864e5) + Date.UTC(1899, 11, 30);
      const d = new Date(ms), p2 = x => String(x).padStart(2, "0");
      const date = p2(d.getUTCDate()) + "/" + p2(d.getUTCMonth() + 1) + "/" + d.getUTCFullYear();
      const hasTime = /h|s/i.test((code || "").replace(/"[^"]*"/g, "")) || [18, 19, 20, 21, 22, 45, 46, 47].includes(id);
      const time = p2(d.getUTCHours()) + ":" + p2(d.getUTCMinutes());
      if (v < 1 && hasTime) return time;
      return hasTime ? date + " " + time : date;
    }
    const c = code || "";
    const pct = id === 9 || id === 10 || /%/.test(c.replace(/"[^"]*"/g, ""));
    const m = /0\.(0+)/.exec(c);
    let dec = m ? m[1].length : (id === 2 || id === 4 || id === 10 || id === 7 || id === 8 ? 2 : null);
    const x = pct ? v * 100 : v;
    let s;
    if (dec !== null) s = x.toLocaleString("fr-FR", { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: /#,##|[34]$/.test(c) || id === 3 || id === 4 });
    else s = parseFloat(x.toPrecision(12)).toLocaleString("fr-FR", { maximumFractionDigits: 10, useGrouping: false });
    if (pct) s += " %";
    if (/€/.test(c)) s += " €";
    return s;
  }
};

/* --- .xls (BIFF8) */
export function xlsModel(buf) {
  const cfb = window.CFB.read(new Uint8Array(buf), { type: "array" });
  const wb = cfbStream(cfb, "Workbook") || cfbStream(cfb, "Book");
  if (!wb) throw new Error("fichier Excel 97-2003 non reconnu");
  const rec = o => ({ type: u16(wb, o), len: u16(wb, o + 2), d: o + 4 });
  const utf16 = new TextDecoder("utf-16le"), latin = new TextDecoder("windows-1252");
  const f64 = (o) => new DataView(wb.buffer, wb.byteOffset + o, 8).getFloat64(0, true);
  const rk = x => {
    let v;
    if (x & 2) v = x >> 2;
    else { const b = new ArrayBuffer(8), dv = new DataView(b); dv.setUint32(4, x & 0xFFFFFFFC, true); v = dv.getFloat64(0, true); }
    return (x & 1) ? v / 100 : v;
  };
  /* chaîne XLUnicodeString (longueur sur 1 ou 2 octets) */
  const ustr = (o, wide) => {
    const cch = wide ? u16(wb, o) : wb[o], fl = wb[o + (wide ? 2 : 1)], s = o + (wide ? 3 : 2);
    return (fl & 1) ? utf16.decode(wb.subarray(s, s + cch * 2)) : latin.decode(wb.subarray(s, s + cch));
  };
  const sheets = [], xf = [], formats = {};
  let sst = [], d1904 = false, o = 0;
  /* globals : jusqu'au premier EOF */
  while (o + 4 <= wb.length) {
    const r = rec(o);
    if (r.type === 0x002F) throw new Error("classeur protégé par mot de passe");
    if (r.type === 0x0085) {
      const vis = wb[r.d + 4], kind = wb[r.d + 5];
      if (kind === 0) sheets.push({ pos: u32(wb, r.d), name: ustr(r.d + 6, false), hidden: vis !== 0 });
    } else if (r.type === 0x041E) formats[u16(wb, r.d)] = ustr(r.d + 2, true);
    else if (r.type === 0x00E0) xf.push(u16(wb, r.d + 2));
    else if (r.type === 0x0022) d1904 = u16(wb, r.d) === 1;
    else if (r.type === 0x00FC) {
      /* table des chaînes partagées, répartie sur des enregistrements CONTINUE */
      const segs = [[r.d + 8, r.d + r.len]];
      let q = r.d + r.len;
      while (q + 4 <= wb.length && u16(wb, q) === 0x003C) { const l = u16(wb, q + 2); segs.push([q + 4, q + 4 + l]); q += 4 + l; }
      const total = u32(wb, r.d + 4);
      let si = 0, pos = segs[0][0];
      const need = n => { if (pos + n > segs[si][1] && si + 1 < segs.length && pos >= segs[si][1]) { si++; pos = segs[si][0]; } };
      const byte = () => { if (pos >= segs[si][1]) { si++; pos = segs[si][0]; } return wb[pos++]; };
      const skip = n => { while (n > 0) { if (pos >= segs[si][1]) { si++; pos = segs[si][0]; } const k = Math.min(n, segs[si][1] - pos); pos += k; n -= k; } };
      for (let k = 0; k < total && si < segs.length; k++) {
        need(3);
        let cch = byte() | (byte() << 8), fl = byte(), runs = 0, ext = 0;
        if (fl & 8) runs = byte() | (byte() << 8);
        if (fl & 4) ext = byte() | (byte() << 8) | (byte() << 16) | (byte() << 24);
        let s = "", wide = fl & 1;
        while (cch > 0) {
          if (pos >= segs[si][1]) { si++; pos = segs[si][0]; wide = wb[pos++] & 1; }   /* reprise : nouvel octet d'options */
          const avail = Math.floor((segs[si][1] - pos) / (wide ? 2 : 1)), n = Math.min(cch, avail);
          s += wide ? utf16.decode(wb.subarray(pos, pos + n * 2)) : latin.decode(wb.subarray(pos, pos + n));
          pos += n * (wide ? 2 : 1); cch -= n;
        }
        skip(runs * 4 + ext);
        sst.push(s);
      }
      o = q; continue;
    } else if (r.type === 0x000A) break;
    o += 4 + r.len;
  }
  const out = [];
  for (const sh of sheets) {
    if (sh.hidden) continue;
    const cells = new Map(), merges = [];
    let maxR = -1, maxC = -1, p = sh.pos, pendingStr = null;
    const put = (r0, c0, v, xfi) => {
      const id = xf[xfi] || 0;
      const text = typeof v === "number" ? XlFmt.show(v, id, formats[id], d1904) : v;
      if (text === "" || text == null) return;
      cells.set(r0 + "," + c0, { v: text, num: typeof v === "number" });
      if (r0 > maxR) maxR = r0; if (c0 > maxC) maxC = c0;
    };
    while (p + 4 <= wb.length) {
      const r = rec(p), d = r.d;
      if (r.type === 0x000A) break;
      switch (r.type) {
        case 0x00FD: put(u16(wb, d), u16(wb, d + 2), sst[u32(wb, d + 6)], u16(wb, d + 4)); break;
        case 0x0204: case 0x00D6: put(u16(wb, d), u16(wb, d + 2), ustr(d + 6, true), u16(wb, d + 4)); break;
        case 0x0203: put(u16(wb, d), u16(wb, d + 2), f64(d + 6), u16(wb, d + 4)); break;
        case 0x027E: put(u16(wb, d), u16(wb, d + 2), rk(u32(wb, d + 6)), u16(wb, d + 4)); break;
        case 0x00BD: {
          const row = u16(wb, d), c1 = u16(wb, d + 2), n = (r.len - 6) / 6;
          for (let k = 0; k < n; k++) put(row, c1 + k, rk(u32(wb, d + 6 + k * 6)), u16(wb, d + 4 + k * 6));
          break;
        }
        case 0x0006: {
          const row = u16(wb, d), col = u16(wb, d + 2), x = u16(wb, d + 4);
          if (u16(wb, d + 12) === 0xFFFF) {
            const t = wb[d + 6];
            if (t === 0) pendingStr = { row, col, x };
            else if (t === 1) put(row, col, wb[d + 8] ? "VRAI" : "FAUX", x);
            else if (t === 2) put(row, col, "#ERREUR", x);
          } else put(row, col, f64(d + 6), x);
          break;
        }
        case 0x0207: if (pendingStr) { put(pendingStr.row, pendingStr.col, ustr(d, true), pendingStr.x); pendingStr = null; } break;
        case 0x0205: {
          const v = wb[d + 6], isErr = wb[d + 7];
          put(u16(wb, d), u16(wb, d + 2), isErr ? "#ERREUR" : (v ? "VRAI" : "FAUX"), u16(wb, d + 4));
          break;
        }
        case 0x00E5: {
          const n = u16(wb, d);
          for (let k = 0; k < n; k++) { const q = d + 2 + k * 8; merges.push([u16(wb, q), u16(wb, q + 4), u16(wb, q + 2), u16(wb, q + 6)]); }
          break;
        }
      }
      p += 4 + r.len;
    }
    out.push({ name: sh.name, cells, merges, maxR, maxC });
  }
  return out;
}

/* --- .xlsx */
export async function xlsxModel(buf) {
  const z = await unzip(buf);
  const wbx = xmlDoc(await z.text("xl/workbook.xml"));
  const d1904 = Array.from(wbx.getElementsByTagNameNS("*", "workbookPr")).some(e => /^(1|true)$/.test(e.getAttribute("date1904") || ""));
  const rels = {};
  const rx = await z.text("xl/_rels/workbook.xml.rels");
  if (rx) xmlDoc(rx).querySelectorAll("Relationship").forEach(e => { const t = e.getAttribute("Target"); rels[e.getAttribute("Id")] = t.startsWith("/") ? t.slice(1) : "xl/" + t; });
  const sst = [];
  const sx = await z.text("xl/sharedStrings.xml");
  if (sx) for (const si of xmlDoc(sx).getElementsByTagNameNS("*", "si")) sst.push(Array.from(si.getElementsByTagNameNS("*", "t")).filter(t => t.parentNode.localName !== "rPh").map(t => t.textContent).join(""));
  const numFmts = {}, xfs = [];
  const st = await z.text("xl/styles.xml");
  if (st) {
    const sd = xmlDoc(st);
    for (const n of sd.getElementsByTagNameNS("*", "numFmt")) numFmts[+n.getAttribute("numFmtId")] = n.getAttribute("formatCode");
    const cx = sd.getElementsByTagNameNS("*", "cellXfs")[0];
    if (cx) for (const x of kids(cx, "xf")) xfs.push(+(x.getAttribute("numFmtId") || 0));
  }
  const RNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const out = [];
  for (const s of wbx.getElementsByTagNameNS("*", "sheet")) {
    if (/hidden/i.test(s.getAttribute("state") || "")) continue;
    const path = rels[s.getAttributeNS(RNS, "id")]; if (!path) continue;
    const x = xmlDoc(await z.text(path));
    const cells = new Map(), merges = [];
    let maxR = -1, maxC = -1;
    const pos = ref => { const m = /^([A-Z]+)(\d+)$/.exec(ref || ""); if (!m) return null; let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [+m[2] - 1, c - 1]; };
    for (const c of x.getElementsByTagNameNS("*", "c")) {
      const p = pos(c.getAttribute("r")); if (!p) continue;
      const t = c.getAttribute("t"), vEl = kids(c, "v")[0], v = vEl ? vEl.textContent : null;
      let val = null, isNum = false;
      if (t === "s") val = v !== null ? sst[+v] : null;
      else if (t === "inlineStr") val = Array.from(c.getElementsByTagNameNS("*", "t")).map(e => e.textContent).join("");
      else if (t === "str") val = v;
      else if (t === "b") val = v === "1" ? "VRAI" : "FAUX";
      else if (t === "e") val = v;
      else if (v !== null && v !== "") {
        const id = xfs[+(c.getAttribute("s") || 0)] || 0;
        val = XlFmt.show(parseFloat(v), id, numFmts[id], d1904); isNum = true;
      }
      if (val === null || val === "") continue;
      cells.set(p[0] + "," + p[1], { v: val, num: isNum });
      if (p[0] > maxR) maxR = p[0]; if (p[1] > maxC) maxC = p[1];
    }
    for (const mc of x.getElementsByTagNameNS("*", "mergeCell")) {
      const [a, b] = (mc.getAttribute("ref") || "").split(":"), pa = pos(a), pb = pos(b);
      if (pa && pb) merges.push([pa[0], pb[0], pa[1], pb[1]]);
    }
    out.push({ name: s.getAttribute("name"), cells, merges, maxR, maxC });
  }
  return out;
}

/* --- rendu : une section par feuille, paysage si le tableau est large */
export async function sheetsToPdf(doc, sheets, onSheet) {
  const MAXR = 3000;
  let any = false;
  for (let i = 0; i < sheets.length; i++) {
    const sh = sheets[i];
    if (onSheet) onSheet(i + 1, sheets.length);
    if (sh.maxR < 0) continue;
    any = true;
    const rows = Math.min(sh.maxR, MAXR - 1), cover = new Set(), span = {};
    for (const [r1, r2, c1, c2] of sh.merges) {
      span[r1 + "," + c1] = [r2 - r1 + 1, c2 - c1 + 1];
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) if (r !== r1 || c !== c1) cover.add(r + "," + c);
    }
    let html = "<h2>" + xe(sh.name) + "</h2><table class=\"xl\">";
    for (let r = 0; r <= rows; r++) {
      html += "<tr>";
      for (let c = 0; c <= sh.maxC; c++) {
        const k = r + "," + c; if (cover.has(k)) continue;
        const cell = sh.cells.get(k), sp = span[k];
        html += "<td" + (sp ? ' rowspan="' + sp[0] + '" colspan="' + sp[1] + '"' : "") + (cell && cell.num ? ' class="n"' : "") + ">" +
          (cell ? xe(String(cell.v)) : "") + "</td>";
      }
      html += "</tr>";
    }
    html += "</table>" + (sh.maxR >= MAXR ? "<p><i>Feuille tronquée aux " + MAXR + " premières lignes.</i></p>" : "");
    const land = sh.maxC > 5;
    const css = "<style>h2{font-size:13pt;margin:0 0 8px;color:#1B3558}table.xl{border-collapse:collapse;font-size:9pt}" +
      "table.xl td{border:1px solid #c5ccd6;padding:3px 6px;vertical-align:top;word-break:break-word}table.xl td.n{text-align:right}" +
      "body{padding:40px 36px !important}</style>";
    const canv = await renderHtmlPages(html, css, land ? { pxW: 1123, pxH: 794 } : {});
    await canvasesToPdf(doc, canv, land ? A4.h : A4.w, land ? A4.w : A4.h);
  }
  if (!any) throw new Error("classeur vide");
}

