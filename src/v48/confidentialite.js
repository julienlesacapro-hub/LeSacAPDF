/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, busy, esc, pdfLib } from "../core/outils.js";
import { Prof } from "../core/profils.js";
import { SHAPES } from "../edition/formes.js";
import { Crypt } from "../securite/chiffrement.js";
import { openSheet } from "../ui/feuilles.js";

/* =====================================================================
   VERSION 4.8 — confidentialité : inspection et effacement des données
   cachées (auteur, logiciel, dates, métadonnées XMP, historique des
   modifications, objets inutilisés, scripts, pièces jointes, auteurs des
   commentaires, vignettes). Appliqué au PDF enregistré.
   ===================================================================== */
export const Privacy = {
  async inspect(bytes) {
    const L = (await pdfLib()), N = n => L.PDFName.of(n), found = [];
    const doc = await L.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    const ctx = doc.context, str = v => { try { return v.decodeText ? v.decodeText() : v.asString ? v.asString() : String(v); } catch (e) { return String(v); } };
    const info = ctx.lookup(ctx.trailerInfo.Info);
    const LBL = { Title: "Titre", Author: "Auteur", Subject: "Sujet", Keywords: "Mots-clés", Creator: "Logiciel de création", Producer: "Logiciel PDF",
      CreationDate: "Date de création", ModDate: "Date de modification" };
    if (info instanceof L.PDFDict) for (const [k, v] of info.entries()) {
      const key = k.asString().slice(1), val = str(v).slice(0, 80);
      if (val) found.push({ k: LBL[key] || "Information « " + key + " »", v: /Date$/.test(key) ? val.replace(/^D:(\d{4})(\d\d)(\d\d).*/, "$3/$2/$1") : val });
    }
    if (doc.catalog.get(N("Metadata"))) found.push({ k: "Métadonnées XMP", v: "présentes" });
    const eof = (new TextDecoder("latin1").decode(bytes).match(/%%EOF/g) || []).length;
    if (eof > 1) found.push({ k: "Historique des modifications", v: (eof - 1) + " version" + (eof > 2 ? "s" : "") + " antérieure" + (eof > 2 ? "s" : "") + " dans le fichier" });
    const names = doc.catalog.lookup(N("Names"));
    if (names instanceof L.PDFDict) {
      if (names.get(N("EmbeddedFiles"))) found.push({ k: "Pièces jointes", v: "présentes" });
      if (names.get(N("JavaScript"))) found.push({ k: "Scripts", v: "présents" });
    }
    if (doc.catalog.get(N("OpenAction")) || doc.catalog.get(N("AA"))) found.push({ k: "Action automatique à l'ouverture", v: "présente" });
    if (doc.catalog.get(N("PieceInfo"))) found.push({ k: "Données privées d'application", v: "présentes" });
    const authors = new Set(); let thumbs = 0;
    for (const pg of doc.getPages()) {
      if (pg.node.get(N("Thumb"))) thumbs++;
      const an = pg.node.lookup(N("Annots"));
      if (an instanceof L.PDFArray) for (let i = 0; i < an.size(); i++) { const a = an.lookup(i); const t = a instanceof L.PDFDict ? a.lookup(N("T")) : null; if (t && !(a.lookup(N("Subtype")) === N("Widget"))) authors.add(str(t)); }
    }
    if (authors.size) found.push({ k: "Auteurs des commentaires", v: [...authors].slice(0, 4).join(", ") });
    if (thumbs) found.push({ k: "Vignettes enregistrées", v: thumbs + " page" + (thumbs > 1 ? "s" : "") });
    const orphan = ctx.enumerateIndirectObjects().length - Privacy.reachable(doc).size;
    if (orphan > 0) found.push({ k: "Objets inutilisés (contenu supprimé, versions précédentes)", v: String(orphan) });
    if (Prof.name() && S.items.some(i => SHAPES.includes(i.type))) found.push({ k: "Vos commentaires", v: "auteur « " + Prof.name() + " » (nom du profil)" });
    return found;
  },
  reachable(doc) {
    const L = window.PDFLib, ctx = doc.context, seen = new Set(), stack = [];
    const push = o => {
      if (o instanceof L.PDFRef) { const k = o.toString(); if (!seen.has(k)) { seen.add(k); stack.push(ctx.lookup(o)); } }
      else if (o instanceof L.PDFDict) { for (const [, v] of o.entries()) push(v); }
      else if (o instanceof L.PDFArray) { for (let i = 0; i < o.size(); i++) push(o.get(i)); }
      else if (o && o.dict instanceof L.PDFDict) push(o.dict);
    };
    for (const k of ["Root", "Info", "Encrypt"]) if (ctx.trailerInfo[k]) push(ctx.trailerInfo[k]);
    while (stack.length) push(stack.pop());
    return seen;
  },
  /* effacement sur un PDF enregistré */
  async clean(bytes) {
    const L = (await pdfLib()), N = n => L.PDFName.of(n);
    const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
    const ctx = doc.context, cat = doc.catalog;
    if (ctx.trailerInfo.Info) { ctx.trailerInfo.Info = undefined; }
    ["Metadata", "PieceInfo", "OpenAction", "AA", "SpiderInfo", "Threads", "Collection"].forEach(k => cat.delete(N(k)));
    const names = cat.lookup(N("Names"));
    if (names instanceof L.PDFDict) ["JavaScript", "EmbeddedFiles"].forEach(k => names.delete(N(k)));
    for (const pg of doc.getPages()) {
      ["PieceInfo", "Metadata", "Thumb", "AA"].forEach(k => pg.node.delete(N(k)));
      const an = pg.node.lookup(N("Annots"));
      if (an instanceof L.PDFArray) for (let i = an.size() - 1; i >= 0; i--) {
        const a = an.lookup(i); if (!(a instanceof L.PDFDict)) continue;
        const st = a.lookup(N("Subtype"));
        if (st === N("FileAttachment")) { an.remove(i); continue; }
        if (st !== N("Widget")) { a.delete(N("T")); a.delete(N("M")); a.delete(N("CreationDate")); }
        a.delete(N("AA"));
        const act = a.lookup(N("A")); if (act instanceof L.PDFDict && act.lookup(N("S")) === N("JavaScript")) a.delete(N("A"));
      }
    }
    for (const [, o] of ctx.enumerateIndirectObjects()) if (o && o.dict instanceof L.PDFDict) { o.dict.delete(N("Metadata")); o.dict.delete(N("PieceInfo")); }
    /* objets inaccessibles : supprimés (contenus effacés, anciennes versions) */
    const keep = Privacy.reachable(doc);
    for (const [ref] of ctx.enumerateIndirectObjects()) if (!keep.has(ref.toString())) ctx.delete(ref);
    const id = L.PDFHexString.of(Crypt.hex(Crypt.rnd(16)));
    ctx.trailerInfo.ID = ctx.obj([id, id]);
    return doc.save({ useObjectStreams: true, addDefaultPage: false, updateFieldAppearances: false });
  },
  async open() {
    if (!S.doc) return;
    busy(true, "Inspection du document…");
    let list = [];
    /* le fichier tel qu'il a été ouvert (avec son historique éventuel) */
    try { list = await Privacy.inspect(S.bytes); } catch (e) { console.warn(e); } finally { busy(false); }
    $("#privList").innerHTML = list.map(o => "<li><b>" + esc(o.k) + "</b><span>" + esc(o.v) + "</span></li>").join("") ||
      "<li><b>Aucune donnée cachée trouvée</b><span>Le document ne contient ni auteur, ni logiciel, ni historique.</span></li>";
    $("#privOn").checked = !!S.clean;
    openSheet("shPrivacy");
  }
};

