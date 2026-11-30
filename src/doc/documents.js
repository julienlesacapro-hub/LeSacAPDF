/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
/* =====================================================================
   VERSION 5.0 — plusieurs documents ouverts en même temps.
   Le document actif vit dans S. Les autres sont mis de côté avec leurs
   pages (éléments affichés), annotations, champs remplis, historique
   d'annulation et position de lecture, puis restaurés à l'identique.
   Volet à gauche : une vignette par document ; il s'élargit au survol
   de la souris ou au clic pour afficher les titres.
   ===================================================================== */
import { APP_VERSION } from "../core/entete.js";
import { S, resetState } from "../core/etat.js";
import { $, esc, icon, isIOS } from "../core/outils.js";
import { docPassword, setDocPassword } from "../core/pdfjs.js";
import { observePages, pageObs, unpaint } from "./rendu.js";
import { select, updateUndo } from "../edition/annulation.js";
import { fitWidth, setTool } from "../edition/outils.js";
import { updatePill } from "../init/demarrage.js";
import { ask } from "../ui/dialogue.js";
import { closeSheet } from "../ui/feuilles.js";
import { Recents } from "../v31/recents.js";
import { Search } from "../v31/recherche.js";
import { Speak } from "../v48/voix.js";
import { updateSub } from "./ouverture.js";

export const MAX_DOCS = 12;
const COLORS = ["#2D6CDF", "#E07A2E", "#1E8E55", "#9B51E0", "#D13438", "#0F9BB0", "#B08900", "#5B6B7F"];

export const Docs = {
  list: [], active: null, seq: 0,

  /* état d'un document (actif : S ; sinon : son état mis de côté) */
  st: rec => (rec === Docs.active ? S : rec.state),
  anyDirty: () => Docs.list.some(r => Docs.st(r) && Docs.st(r).dirty),

  /* fichier déjà ouvert (même nom, même empreinte du contenu d'origine) — sauf en lecture seule : on peut
     le rouvrir pour saisir le mot de passe propriétaire, et le nouvel exemplaire le remplace */
  find(name, key) {
    return Docs.list.find(r => { const s = Docs.st(r); return s && s.name === name && s.srcKey === key && !s.readOnly; }) || null;
  },
  /* retrait d'un document caché, sans question (lecture seule remplacée) */
  drop(rec) {
    if (!rec || rec === Docs.active) return;
    try { rec.state.doc.destroy(); } catch (e) {}
    Docs.list.splice(Docs.list.indexOf(rec), 1);
    rec.state = null; rec.frag = null;
    Rail.render();
  },

  /* nouveau document : le document affiché est mis de côté, l'état repart de zéro */
  add(prevPwd, name) {
    if (Docs.active && S.doc) Docs.stash(Docs.active, prevPwd);
    resetState();
    if (name) S.name = name;                 /* titre affiché dans le volet dès l'ajout */
    const rec = { id: ++Docs.seq, color: COLORS[(Docs.seq - 1) % COLORS.length], thumb: null, state: null };
    Docs.list.push(rec);
    Docs.active = rec;
    Rail.render();                         /* le volet peut apparaître : largeur de lecture à jour avant l'ajustement */
    return rec;
  },

  /* mise de côté : état, pages affichées, position de lecture */
  stash(rec, pwd) {
    const v = $("#viewer"), host = $("#pages");
    rec.state = Object.assign({}, S);
    rec.pwd = pwd === undefined ? docPassword : pwd;
    rec.scroll = [v.scrollTop, v.scrollLeft];
    rec.frag = document.createDocumentFragment();
    while (host.firstChild) rec.frag.appendChild(host.firstChild);
    if (pageObs) pageObs.disconnect();
    /* mémoire du téléphone : les pages dessinées d'un document caché sont libérées (redessinées au retour)
       sur iPhone/iPad, dont Safari plafonne la mémoire totale des canvas, et partout au-delà de 3 documents */
    if (isIOS || Docs.list.length > 3) rec.state.pages.forEach(p => { try { unpaint(p); } catch (e) {} });
  },

  /* affiche un document ouvert */
  activate(rec) {
    if (!rec || rec === Docs.active) { Rail.close(); return; }
    if (Docs.active && S.doc) Docs.stash(Docs.active);
    Docs.restore(rec);
  },

  restore(rec) {
    resetState();
    Object.assign(S, rec.state);
    rec.state = null;
    setDocPassword(rec.pwd);
    const host = $("#pages");
    host.innerHTML = "";
    if (rec.frag) host.appendChild(rec.frag);
    rec.frag = null;
    Docs.active = rec;
    Docs.refreshUI();
    Rail.render();
    observePages();
    const v = $("#viewer");
    /* largeur d'écran changée entre-temps (rotation, volet) : on réajuste */
    if (S.pages.length && Math.max.apply(null, S.pages.map(p => p.dw)) * S.scale > v.clientWidth - 8) fitWidth();
    else v.scrollTo(rec.scroll ? rec.scroll[1] : 0, rec.scroll ? rec.scroll[0] : 0);
    setTimeout(updatePill, 60);
  },

  /* en-tête, barre d'outils et commandes du document actif */
  refreshUI() {
    closeSheet();
    Search.reset(); Speak.stop();
    S.tool = "select"; S.pending = null; setTool("select"); select(null);
    document.body.classList.add("has-doc");
    document.body.classList.toggle("readonly", !!S.readOnly);
    $("#empty").hidden = true;
    $("#btnSave").disabled = false; $("#btnShare").disabled = false;
    $("#pagePill").hidden = false;
    $("#docTitle").textContent = S.name.replace(/\.pdf$/i, "");
    document.title = S.name + " — LeSacAPDF";
    updateSub(); updateUndo(); updatePill();
  },

  /* fermeture d'un document */
  async close(rec) {
    const st = Docs.st(rec);
    if (st && st.dirty && !(await ask("Fermer « " + st.name.replace(/\.pdf$/i, "") + " » ?",
        "Les modifications non enregistrées de ce document seront perdues.", null, { cancel: "Garder ouvert" }))) return false;
    if (st && st.doc) { try { st.doc.destroy(); } catch (e) {} }
    const i = Docs.list.indexOf(rec);
    Docs.list.splice(i, 1);
    if (rec === Docs.active) {
      if (pageObs) pageObs.disconnect();
      $("#pages").innerHTML = "";
      Docs.active = null;
      const next = Docs.list[i] || Docs.list[i - 1];
      if (next) Docs.restore(next); else Docs.home();
    } else { rec.state = null; rec.frag = null; }
    Rail.render();
    return true;
  },

  /* plus aucun document : retour à l'accueil */
  home() {
    resetState();
    setDocPassword(null);
    if (pageObs) pageObs.disconnect();
    $("#pages").innerHTML = "";
    Search.reset(); Speak.stop(); setTool("select");
    document.body.classList.remove("has-doc", "readonly");
    $("#empty").hidden = false;
    $("#btnSave").disabled = true; $("#btnShare").disabled = true;
    $("#pagePill").hidden = true;
    $("#docTitle").textContent = "LeSacAPDF";
    $("#docSub").innerHTML = 'Tout faire · <span class="ver">version ' + esc(APP_VERSION) + "</span>";
    document.title = "LeSacAPDF";
    updateUndo();
    $("#viewer").scrollTo(0, 0);
    Recents.render();
  },

  /* vignette de la première page, pour le volet */
  async thumb(rec) {
    const doc = S.doc;
    try {
      const pg = await doc.getPage(1), v1 = pg.getViewport({ scale: 1, rotation: ((pg.rotate % 360) + 360) % 360 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2), k = Math.min(36 / v1.width, 48 / v1.height) * dpr;
      const vp = pg.getViewport({ scale: k, rotation: ((pg.rotate % 360) + 360) % 360 });
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
      await pg.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      rec.thumb = c;
      Rail.render();
    } catch (e) { /* lettre de couleur à défaut de vignette */ }
  },

  /* modification du document actif (pastille « modifié » dans le volet) */
  touch() {
    if (!S.dirty) { S.dirty = true; Rail.render(); }
  },
  saved() { S.dirty = false; Rail.render(); }
};

/* --------------------------------------------------------------- le volet */
export const Rail = {
  render() {
    const n = Docs.list.length, v = $("#viewer"), w0 = v.clientWidth;
    document.body.classList.toggle("docs-many", n > 1);
    $("#docRail").hidden = n === 0;
    /* le volet apparaît ou disparaît : un document ajusté à la largeur le reste */
    const w1 = v.clientWidth;
    if (w1 !== w0 && S.pages.length && S.pages[0].el) {
      const maxW = Math.max.apply(null, S.pages.map(p => p.dw));
      if (Math.abs(S.scale - (w0 - 24) / maxW) < 0.02 || S.scale * maxW > w1 - 8) fitWidth();
    }
    const list = $("#railList");
    list.innerHTML = "";
    Docs.list.forEach((rec, i) => {
      const st = Docs.st(rec) || {}, name = (st.name || "document.pdf").replace(/\.pdf$/i, "");
      const pages = st.pages ? st.pages.length : 0, on = rec === Docs.active;
      const sub = pages + " page" + (pages > 1 ? "s" : "") + (st.readOnly ? " · lecture seule" : st.dirty ? " · modifié" : "");
      const it = document.createElement("div");
      it.className = "ritem" + (on ? " on" : "") + (st.dirty ? " dirty" : "");
      it.setAttribute("role", "listitem");
      it.innerHTML = '<button class="rgo"' + (on ? ' aria-current="page"' : "") + ' aria-label="' + esc(name + ", " + sub) + '">' +
        '<span class="rthumb" style="--c:' + rec.color + '"><i>' + esc((name.trim()[0] || "?").toUpperCase()) + "</i></span>" +
        '<span class="rl"><b>' + esc(name) + "</b><small>" + esc(sub) + "</small></span></button>" +
        '<button class="ib rclose" aria-label="Fermer ' + esc(name) + '">' + icon("close") + "</button>";
      if (rec.thumb) { it.querySelector(".rthumb i").remove(); it.querySelector(".rthumb").appendChild(rec.thumb); }
      it.querySelector(".rgo").onclick = () => { Docs.activate(rec); Rail.close(); };
      it.querySelector(".rclose").onclick = e => { e.stopPropagation(); Docs.close(rec); };
      list.appendChild(it);
    });
    $("#railCount").textContent = n ? n + " document" + (n > 1 ? "s" : "") + " ouvert" + (n > 1 ? "s" : "") : "";
  },
  open() { $("#docRail").classList.add("open"); $("#railToggle").setAttribute("aria-expanded", "true"); },
  close() { $("#docRail").classList.remove("open"); $("#railToggle").setAttribute("aria-expanded", "false"); },
  toggle() { $("#docRail").classList.contains("open") ? Rail.close() : Rail.open(); },
  init(pick) {
    $("#railToggle").onclick = () => Rail.toggle();
    $("#railAdd").onclick = () => { Rail.close(); pick(); };
    /* toucher hors du volet ouvert : il se referme (sauf dans une fenêtre ouverte depuis le volet, ex. confirmation) */
    document.addEventListener("pointerdown", e => {
      if ($("#docRail").classList.contains("open") && !e.target.closest("#docRail, .sheet, #scrim")) Rail.close();
    }, true);
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && $("#docRail").classList.contains("open")) { Rail.close(); return; }
      /* Ctrl + Alt + flèche haut / bas : document précédent / suivant */
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.ctrlKey && e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && Docs.list.length > 1) {
        e.preventDefault();
        const i = Docs.list.indexOf(Docs.active), j = (i + (e.key === "ArrowDown" ? 1 : -1) + Docs.list.length) % Docs.list.length;
        Docs.activate(Docs.list[j]);
      }
    });
  }
};
