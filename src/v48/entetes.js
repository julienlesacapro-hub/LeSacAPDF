/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, clamp, pdfLib } from "../core/outils.js";
import { clean, getFont, hexRgb, mapPt } from "../export/vectoriel.js";
import { openSheet } from "../ui/feuilles.js";
import { fmtDate } from "../v31/entete.js";
import { WM } from "../v4/filigrane.js";

/* =====================================================================
   VERSION 4.8 — en-têtes, pieds de page et numérotation des pages.
   Variables : {page} {pages} {date} {fichier}. Dessinés à l'enregistrement,
   en texte réel (sélectionnable), comme le filigrane.
   ===================================================================== */
export const HF_NUM = { none: "", n: "{page}", page: "Page {page}", pageof: "Page {page} sur {pages}", slash: "{page} / {pages}" };
export const HF = {
  fill(t, i, n) {
    return String(t || "").replace(/\{page\}/g, String(i + (S.hf.start || 1))).replace(/\{pages\}/g, String(n + (S.hf.start || 1) - 1))
      .replace(/\{date\}/g, fmtDate(new Date())).replace(/\{fichier\}/g, S.name.replace(/\.pdf$/i, ""));
  },
  /* textes à poser sur la page i : [{ t, al, row: "head" | "foot" }] */
  parts(i) {
    const hf = S.hf, n = S.pages.length, out = [];
    if (!hf || (hf.skipFirst && i === 0)) return out;
    if (hf.head) out.push({ t: HF.fill(hf.head, i, n), al: hf.headAl || "center", row: "head" });
    if (hf.foot) out.push({ t: HF.fill(hf.foot, i, n), al: hf.footAl || "center", row: "foot" });
    if (hf.num && hf.num !== "none") {
      const t = HF.fill(HF_NUM[hf.num], i, n), same = out.find(o => o.row === "foot" && o.al === (hf.numAl || "right"));
      if (same) same.t += "   " + t; else out.push({ t, al: hf.numAl || "right", row: "foot" });
    }
    return out.filter(o => o.t.trim());
  },
  /* position (repère écran de la page, en points) : marge 36 pt, ligne de base à 24 pt du bord */
  pos(o, pw, ph, w, size) {
    const x = o.al === "left" ? 36 : o.al === "right" ? pw - 36 - w : (pw - w) / 2;
    return { x, y: o.row === "head" ? 24 + size * 0.75 : ph - 22 };
  },
  render() {
    $$(".hfk").forEach(e => e.remove());
    if (!S.hf) return;
    const size = S.hf.size || 9;
    S.pages.forEach((p, i) => {
      if (!p.layer) return;
      for (const o of HF.parts(i)) {
        const w = WM.measure(o.t, "Helvetica", false, size), q = HF.pos(o, p.dw, p.dh, w, size);
        const d = document.createElement("div"); d.className = "hfk"; d.textContent = o.t;
        d.style.cssText = "left:" + q.x * S.scale + "px;top:" + (q.y - size * 0.8) * S.scale + "px;font:" + size * S.scale + "px Helvetica,Arial,sans-serif;color:" + (S.hf.color || "#333333");
        p.layer.prepend(d);
      }
    });
  },
  async draw(doc, page, g, i, fonts) {
    const parts = HF.parts(i); if (!parts.length) return;
    const L = (await pdfLib()), size = S.hf.size || 9, f = await getFont(doc, fonts, { font: "Helvetica" });
    const pw = g.rot === 90 || g.rot === 270 ? g.ph : g.pw, ph = g.rot === 90 || g.rot === 270 ? g.pw : g.ph;
    for (const o of parts) {
      const t = clean(o.t), w = f.widthOfTextAtSize(t, size), q = HF.pos(o, pw, ph, w, size), a = mapPt(q.x, q.y, g);
      page.drawText(t, { x: a[0], y: a[1], size, font: f, color: hexRgb(S.hf.color || "#333333", L), rotate: L.degrees(g.rot) });
    }
  },
  open() {
    if (!S.doc) return;
    const hf = S.hf || { head: "", headAl: "center", foot: "", footAl: "center", num: "pageof", numAl: "right", start: 1, skipFirst: false, size: 9 };
    $("#hfHead").value = hf.head; $("#hfHeadAl").value = hf.headAl; $("#hfFoot").value = hf.foot; $("#hfFootAl").value = hf.footAl;
    $("#hfNum").value = hf.num; $("#hfNumAl").value = hf.numAl; $("#hfStart").value = hf.start; $("#hfSkip").checked = !!hf.skipFirst;
    $("#hfSize").value = hf.size;
    HF.before = S.hf ? JSON.stringify(S.hf) : null;
    openSheet("shHF");
    HF.read();
  },
  read() {
    S.hf = { head: $("#hfHead").value, headAl: $("#hfHeadAl").value, foot: $("#hfFoot").value, footAl: $("#hfFootAl").value,
      num: $("#hfNum").value, numAl: $("#hfNumAl").value, start: Math.max(0, parseInt($("#hfStart").value, 10) || 1),
      skipFirst: $("#hfSkip").checked, size: clamp(parseFloat($("#hfSize").value) || 9, 6, 20) };
    if (!S.hf.head && !S.hf.foot && S.hf.num === "none") S.hf = null;
    HF.render();
  }
};

