/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, busy, esc } from "../core/outils.js";
import { Prof } from "../core/profils.js";
import { select } from "../edition/annulation.js";
import { SHAPES } from "../edition/formes.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";
import { goPage } from "./signets.js";

/* =====================================================================
   VERSION 4.8 — liste des commentaires : ceux du document (lus par pdf.js)
   et ceux ajoutés dans l'application.
   ===================================================================== */
export const Comments = {
  async open() {
    if (!S.doc) return;
    busy(true, "Lecture des commentaires…");
    const rows = [];
    const KIND = { Text: "Note", FreeText: "Texte", Highlight: "Surlignage", Underline: "Soulignement", StrikeOut: "Barré", Square: "Rectangle",
      Circle: "Cercle", Line: "Ligne", Ink: "Dessin", Polygon: "Polygone", PolyLine: "Ligne brisée", Stamp: "Tampon", Caret: "Insertion", FileAttachment: "Pièce jointe" };
    try {
      for (let i = 0; i < S.pages.length; i++) {
        const an = await S.pages[i].page.getAnnotations();
        for (const a of an) {
          const txt = a.contentsObj && a.contentsObj.str, who = a.titleObj && a.titleObj.str;
          if (a.subtype === "Popup" || a.subtype === "Widget" || a.subtype === "Link" || (!txt && !KIND[a.subtype])) continue;
          if (!txt && a.subtype !== "Text") continue;
          rows.push({ page: i, kind: KIND[a.subtype] || a.subtype, txt: txt || "", who: who || "", own: false });
        }
      }
    } catch (e) { console.warn(e); } finally { busy(false); }
    for (const it of S.items) {
      const txt = it.type === "note" ? it.text : it.comment;
      if (SHAPES.includes(it.type) && (txt || it.type === "note"))
        rows.push({ page: it.page, kind: { note: "Note", rect: "Rectangle", line: "Ligne", arrow: "Flèche" }[it.type], txt: txt || "", who: Prof.name(), own: true, id: it.id });
    }
    rows.sort((a, b) => a.page - b.page);
    $("#cmtList").innerHTML = rows.map((r, k) => '<li data-k="' + k + '"><small>p. ' + (r.page + 1) + " · " + esc(r.kind) +
      (r.who ? " · " + esc(r.who) : "") + (r.own ? " · <i>non enregistré</i>" : "") + "</small>" + (r.txt ? "<p>" + esc(r.txt) + "</p>" : "") + "</li>").join("") ||
      "<li><p>Aucun commentaire dans ce document.</p></li>";
    $("#cmtCount").textContent = rows.length ? rows.length + " commentaire" + (rows.length > 1 ? "s" : "") : "";
    $$("#cmtList li[data-k]").forEach(li => li.onclick = () => {
      const r = rows[+li.dataset.k]; closeSheet(); goPage(r.page);
      if (r.own) setTimeout(() => select(r.id), 350);
    });
    openSheet("shComments");
  }
};


