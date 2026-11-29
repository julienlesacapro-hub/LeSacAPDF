/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { openPdf } from "../core/pdfjs.js";
import { xe, zipStore } from "./formats.js";

/* ============================================================ Excel (.xlsx)
   Une feuille par page ; chaque ligne de texte devient une ligne du tableur,
   découpée en colonnes selon l'alignement horizontal du texte. */
export async function extractCells(bytes) {
  const doc = await openPdf(bytes);
  const sheets = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
      const items = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const [a, b, c, d, e, f] = it.transform;
        const p0 = vp.convertToViewportPoint(e, f);
        items.push({ s: it.str, x: p0[0], y: p0[1], h: Math.hypot(c, d) || 10, w: it.width || 0 });
      }
      items.sort((p, q) => p.y - q.y || p.x - q.x);
      const lines = [];
      for (const it of items) {
        const L0 = lines[lines.length - 1];
        if (L0 && Math.abs(it.y - L0.y) < Math.max(it.h, L0.h) * 0.5) L0.items.push(it);
        else lines.push({ y: it.y, h: it.h, items: [it] });
      }
      /* cellules : un grand écart horizontal sépare deux cellules */
      const rows = lines.map(L0 => {
        L0.items.sort((p, q) => p.x - q.x);
        const cells = [];
        for (const it of L0.items) {
          const c = cells[cells.length - 1];
          if (c && it.x - c.end < it.h * 1.2) { c.s += (it.x - c.end > it.h * 0.18 && !/\s$/.test(c.s) ? " " : "") + it.s; c.end = it.x + it.w; }
          else cells.push({ s: it.s, x: it.x, end: it.x + it.w });
        }
        return cells.map(c => ({ s: c.s.replace(/\s+/g, " ").trim(), x: c.x }));
      });
      /* colonnes : positions de départ regroupées sur toute la page */
      const xs = rows.flat().map(c => c.x).sort((a, b) => a - b), cols = [];
      for (const x of xs) { if (!cols.length || x - cols[cols.length - 1] > 14) cols.push(x); }
      const colOf = x => { let best = 0; cols.forEach((c, k) => { if (Math.abs(c - x) < Math.abs(cols[best] - x)) best = k; }); return best; };
      sheets.push(rows.map(r => {
        const out = [];
        for (const c of r) { let k = colOf(c.x); while (out[k] !== undefined) k++; out[k] = c.s; }
        return out;
      }));
      pg.cleanup();
    }
  } finally { try { await doc.destroy(); } catch (e) {} }
  return sheets;
}
export function buildXlsx(sheets, title) {
  const hdr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const col = n => { let s = ""; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; };
  /* nombres au format français : « 1 234,56 », « 120,00 € », « 12 % » */
  /* renvoie { v, st } : st = 1 (euros) ou 2 (pourcentage) pour le format de cellule */
  const num = s => {
    const raw = s.replace(/[   ]/g, ""), eur = /€$/.test(raw), t = raw.replace(/€$/, "");
    if (!/^-?\d+(?:[.,]\d+)?%?$/.test(t)) return null;
    const v = parseFloat(t.replace(",", ".").replace("%", ""));
    if (!isFinite(v)) return null;
    return t.endsWith("%") ? { v: v / 100, st: 2 } : { v, st: eur ? 1 : 0 };
  };
  const files = [], wbSheets = [], wbRels = [], ctOver = [];
  const list = sheets.length ? sheets : [[]];
  list.forEach((rows, i) => {
    const n = i + 1;
    let maxC = 0;
    const widths = [];
    const xmlRows = rows.map((r, ri) => {
      maxC = Math.max(maxC, r.length);
      const cells = [];
      r.forEach((v, ci) => {
        if (v === undefined || v === "") return;
        widths[ci] = Math.max(widths[ci] || 8, Math.min(60, v.length + 2));
        const ref = col(ci) + (ri + 1), nv = num(v);
        cells.push(nv !== null ? '<c r="' + ref + '"' + (nv.st ? ' s="' + nv.st + '"' : "") + "><v>" + nv.v + "</v></c>"
          : '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xe(v) + "</t></is></c>");
      });
      return '<row r="' + (ri + 1) + '">' + cells.join("") + "</row>";
    }).join("");
    const colsXml = widths.length ? "<cols>" + widths.map((w, k) => w ? '<col min="' + (k + 1) + '" max="' + (k + 1) + '" width="' + w + '" customWidth="1"/>' : "").join("") + "</cols>" : "";
    files.push({ name: "xl/worksheets/sheet" + n + ".xml", data: hdr + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      colsXml + "<sheetData>" + xmlRows + "</sheetData></worksheet>" });
    wbSheets.push('<sheet name="Page ' + n + '" sheetId="' + n + '" r:id="rId' + n + '"/>');
    wbRels.push('<Relationship Id="rId' + n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + n + '.xml"/>');
    ctOver.push('<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
  });
  const S2 = list.length + 1;
  const styles = hdr + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="9" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return zipStore([
    { name: "[Content_Types].xml", data: hdr + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + ctOver.join("") + "</Types>" },
    { name: "_rels/.rels", data: hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: "xl/workbook.xml", data: hdr + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + wbSheets.join("") + "</sheets></workbook>" },
    { name: "xl/_rels/workbook.xml.rels", data: hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbRels.join("") +
      '<Relationship Id="rId' + S2 + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: "xl/styles.xml", data: styles }
  ].concat(files));
}

