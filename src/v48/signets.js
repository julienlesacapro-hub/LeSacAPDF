/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, busy, esc, icon, toast } from "../core/outils.js";
import { Docs } from "../doc/documents.js";
import { updatePill } from "../init/demarrage.js";
import { ask } from "../ui/dialogue.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";

/* =====================================================================
   VERSION 4.8 — signets et sommaire : lecture (sommaire du PDF), ajout,
   renommage, suppression, détection automatique des titres ; écrits dans
   le PDF (/Outlines) à l'enregistrement.
   ===================================================================== */
export const Outline = {
  async load() {
    S.outline = []; S.outlineDirty = false;
    try {
      const raw = await S.doc.getOutline();
      if (!raw) return;
      const conv = async list => {
        const out = [];
        for (const o of list || []) {
          let page = null, top = null;
          try {
            let d = o.dest; if (typeof d === "string") d = await S.doc.getDestination(d);
            if (Array.isArray(d) && d[0]) {
              page = typeof d[0] === "number" ? d[0] : await S.doc.getPageIndex(d[0]);
              if (d[1] && d[1].name === "XYZ" && typeof d[3] === "number") top = d[3];
            }
          } catch (e) {}
          out.push({ t: o.title || "(sans titre)", page, top, kids: await conv(o.items) });
        }
        return out;
      };
      S.outline = await conv(raw);
    } catch (e) { console.warn("sommaire illisible :", e); }
  },
  count(list) { return (list || []).reduce((n, o) => n + 1 + Outline.count(o.kids), 0); },
  open() { if (!S.doc) return; Outline.render(); openSheet("shOutline"); },
  render() {
    const ul = $("#olList");
    const row = (o, depth, path) => '<li data-p="' + path + '" style="padding-left:' + (8 + depth * 18) + 'px"><button class="olgo">' +
      '<span class="t">' + esc(o.t) + "</span><small>" + (o.page != null ? "p. " + (o.page + 1) : "") + "</small></button>" +
      '<button class="ib olren" aria-label="Renommer">' + icon("edit") + '</button><button class="ib oldel" aria-label="Supprimer">' + icon("trash") + "</button></li>" +
      (o.kids || []).map((k, i) => row(k, depth + 1, path + "." + i)).join("");
    ul.innerHTML = S.outline.map((o, i) => row(o, 0, String(i))).join("") ||
      '<li class="olempty">Aucun signet. Ajoutez-en un pour la page affichée, ou détectez les titres du document.</li>';
    $("#olCount").textContent = Outline.count(S.outline) ? Outline.count(S.outline) + " signet" + (Outline.count(S.outline) > 1 ? "s" : "") : "";
    const at = path => { const ks = path.split(".").map(Number); let list = S.outline, o = null;
      for (let j = 0; j < ks.length; j++) { o = list[ks[j]]; if (j < ks.length - 1) list = o.kids; } return { o, list, k: ks[ks.length - 1] }; };
    ul.querySelectorAll("li[data-p]").forEach(li => {
      const { o, list, k } = at(li.dataset.p);
      li.querySelector(".olgo").onclick = () => { if (o.page == null) return; closeSheet(); goPage(o.page, o.top); };
      li.querySelector(".olren").onclick = async () => { const v = await ask("Renommer le signet", "", o.t); if (v) { o.t = v; S.outlineDirty = true; Docs.touch(); } openSheet("shOutline"); Outline.render(); };
      li.querySelector(".oldel").onclick = () => { list.splice(k, 1); S.outlineDirty = true; Docs.touch(); Outline.render(); };
    });
  },
  async add() {
    const i = S.cur, p = S.pages[i];
    let def = "Page " + (i + 1);
    try { const tc = await p.page.getTextContent(); const all = tc.items.map(t => t.str).join(" ").trim().split(/\s{2,}/)[0], m = all.match(/^.*?[.!?:](?=\s|$)/), first = m ? m[0] : all;   /* sans « lookbehind » (Safari < 16.4) */ if (first && first.length > 2) def = first.slice(0, 70); } catch (e) {}
    const v = await ask("Nouveau signet", "Signet vers la page " + (i + 1) + ".", def);
    if (v) {
      S.outline.push({ t: v, page: i, top: null, kids: [] });
      S.outline.sort((a, b) => (a.page ?? 1e9) - (b.page ?? 1e9));
      S.outlineDirty = true; Docs.touch(); toast("Signet ajouté.");
    }
    openSheet("shOutline"); Outline.render();
  },
  /* titres : lignes nettement plus grandes que le texte courant (2 niveaux) */
  async detect() {
    if (Outline.count(S.outline) && !(await ask("Remplacer le sommaire ?", "Les signets actuels seront remplacés par les titres détectés.", null))) { openSheet("shOutline"); return; }
    busy(true, "Recherche des titres…");
    const lines = [], hist = new Map();
    try {
      for (let i = 0; i < S.pages.length; i++) {
        const tc = await S.pages[i].page.getTextContent(), ph = S.pages[i].page.view[3];
        const rows = [];
        for (const it of tc.items) {
          const s = (it.str || "").trim(); if (!s) continue;
          const h = Math.round(Math.hypot(it.transform[2], it.transform[3]) * 2) / 2, y = it.transform[5];
          hist.set(h, (hist.get(h) || 0) + s.length);
          const r = rows.find(q => Math.abs(q.y - y) < h * 0.5);
          if (r) { r.t += " " + s; r.h = Math.max(r.h, h); } else rows.push({ t: s, y, h, page: i, ph });
        }
        lines.push(...rows);
      }
    } finally { busy(false); }
    const body = [...hist.entries()].sort((a, b) => b[1] - a[1])[0];
    if (!body) { toast("Pas de texte : utilisez d'abord « Reconnaître le texte »."); openSheet("shOutline"); return; }
    const heads = lines.filter(l => l.h >= body[0] * 1.2 && l.t.length >= 2 && l.t.length <= 90);
    const sizes = [...new Set(heads.map(l => l.h))].sort((a, b) => b - a).slice(0, 2);
    const out = [];
    for (const l of heads) {
      if (!sizes.includes(l.h)) continue;
      const o = { t: l.t.replace(/\s+/g, " ").slice(0, 120), page: l.page, top: l.y + l.h, kids: [] };
      if (l.h === sizes[0] || !out.length) out.push(o); else out[out.length - 1].kids.push(o);
    }
    if (!out.length) { toast("Aucun titre détecté (texte de taille uniforme)."); openSheet("shOutline"); return; }
    S.outline = out.slice(0, 300); S.outlineDirty = true; Docs.touch();
    toast(Outline.count(S.outline) + " titres détectés.");
    openSheet("shOutline"); Outline.render();
  }
};
export function goPage(i, top) {
  const p = S.pages[i]; if (!p || !p.el) return;
  let y = p.el.offsetTop - 10;
  if (top != null && p.rot === 0) y += Math.max(0, (p.page.view[3] - top) * S.scale - 30);
  $("#viewer").scrollTo({ top: y, behavior: "smooth" });
  S.cur = i; setTimeout(updatePill, 400);
}
/* écriture du sommaire (/Outlines) */
export function writeOutline(doc) {
  const L = window.PDFLib, ctx = doc.context, N = n => L.PDFName.of(n), pages = doc.getPages();
  doc.catalog.delete(N("Outlines"));
  if (!S.outline || !S.outline.length) return;
  const rootRef = ctx.nextRef();
  const build = (list, parentRef) => {
    const refs = list.map(() => ctx.nextRef());
    let total = 0;
    list.forEach((o, i) => {
      const d = ctx.obj({ Parent: parentRef });
      d.set(N("Title"), L.PDFHexString.fromText(o.t));
      if (o.page != null && pages[o.page]) d.set(N("Dest"), ctx.obj([pages[o.page].ref, N("XYZ"), null, o.top != null ? o.top : null, null]));
      if (i > 0) d.set(N("Prev"), refs[i - 1]);
      if (i < list.length - 1) d.set(N("Next"), refs[i + 1]);
      if (o.kids && o.kids.length) { const r = build(o.kids, refs[i]); d.set(N("First"), r.first); d.set(N("Last"), r.last); d.set(N("Count"), L.PDFNumber.of(-r.total)); total += r.total; }
      ctx.assign(refs[i], d); total++;
    });
    return { first: refs[0], last: refs[refs.length - 1], total };
  };
  const r = build(S.outline, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: "Outlines", First: r.first, Last: r.last, Count: r.total }));
  doc.catalog.set(N("Outlines"), rootRef);
  doc.catalog.set(N("PageMode"), N("UseOutlines"));
}

