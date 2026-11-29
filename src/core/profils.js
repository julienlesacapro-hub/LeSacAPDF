/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { Sigs } from "../bibliotheque/signatures.js";
import { Snips } from "../bibliotheque/textes.js";
import { $, esc, icon, store, toast } from "./outils.js";
import { shareOrSave } from "../ui/partage.js";

/* -------------------------------------------------- profils utilisateurs
   Chaque utilisateur possède ses signatures, ses blocs de texte et ses
   préférences. Les données restent sur l'appareil.                        */
export const PREF_DEF = { font: "Helvetica", size: 11, color: "#111111", bold: false, italic: false,
                   penColor: "#15307a", markColor: "#0a6b2f", crossColor: "#111111",
                   hiColor: "#ffe14d", circleColor: "#c0392b", circleThick: 1.6, flatten: true };
export let PREF = Object.assign({}, PREF_DEF);

export const Prof = {
  id: null,
  list() { return store.get("profiles", []); },
  key(k) { return k + "." + Prof.id; },
  name() { const p = Prof.list().find(x => x.id === Prof.id); return p ? p.name : ""; },

  init() {
    let list = store.get("profiles", null);
    if (!list || !list.length) {
      list = [{ id: "p1", name: "Mon profil" }];
      store.set("profiles", list);
      const oldSigs = store.get("sigs", null), oldSnips = store.get("snips", null);
      if (oldSigs) store.set("sigs.p1", oldSigs);
      if (oldSnips) store.set("snips.p1", oldSnips);
    }
    const cur = store.get("current", null);
    Prof.use(list.some(p => p.id === cur) ? cur : list[0].id);
  },

  use(id) {
    Prof.id = id;
    store.set("current", id);
    PREF = Object.assign({}, PREF_DEF, store.get(Prof.key("pref"), {}));
    $("#chkFlatten").checked = PREF.flatten !== false;
    $("#menuProf").textContent = Prof.name();
    Prof.render();
    Sigs.render(); Snips.render();
  },

  savePref() { store.set(Prof.key("pref"), PREF); },

  add(name) {
    const list = Prof.list();
    const id = "p" + Date.now().toString(36);
    list.push({ id, name });
    store.set("profiles", list);
    store.set("sigs." + id, []); store.set("snips." + id, []);
    Prof.use(id);
  },

  rename(name) {
    const list = Prof.list();
    const p = list.find(x => x.id === Prof.id);
    if (!p) return;
    p.name = name;
    store.set("profiles", list);
    Prof.use(Prof.id);
  },

  remove() {
    let list = Prof.list();
    if (list.length < 2) { toast("Il faut conserver au moins un utilisateur."); return; }
    list = list.filter(x => x.id !== Prof.id);
    ["sigs.", "snips.", "pref.", "stamps."].forEach(p => store.remove(p + Prof.id));
    store.set("profiles", list);
    Prof.use(list[0].id);
  },

  render() {
    const host = $("#profList"); host.innerHTML = "";
    for (const p of Prof.list()) {
      const b = document.createElement("button");
      b.className = "chip" + (p.id === Prof.id ? " on" : "");
      const n = store.get("sigs." + p.id, []).length, t = store.get("snips." + p.id, []).length;
      b.innerHTML = icon("user") + '<span class="t"><b>' + esc(p.name) + "</b><small>" +
        n + " signature" + (n > 1 ? "s" : "") + " · " + t + " texte" + (t > 1 ? "s" : "") + "</small></span>";
      b.onclick = () => { Prof.use(p.id); toast("Utilisateur : " + p.name); };
      host.appendChild(b);
    }
  },

  exportAll() {
    const data = { app: "editeur-pdf", version: 1, profiles: Prof.list(), current: Prof.id, data: {} };
    for (const p of data.profiles) {
      data.data[p.id] = { sigs: store.get("sigs." + p.id, []), snips: store.get("snips." + p.id, []),
                          pref: store.get("pref." + p.id, {}) };
    }
    const name = "lesacapdf-sauvegarde-" + new Date().toISOString().slice(0, 10) + ".json";
    shareOrSave(new Blob([JSON.stringify(data)], { type: "application/json" }), name, "application/json");
  },

  importAll(json) {
    let d;
    try { d = JSON.parse(json); } catch (e) { toast("Fichier illisible."); return; }
    if (!d || d.app !== "editeur-pdf" || !Array.isArray(d.profiles)) {
      toast("Ce fichier n'est pas une sauvegarde de l'éditeur."); return;
    }
    const list = Prof.list();
    for (const p of d.profiles) {
      let id = p.id;
      if (list.some(x => x.id === id)) id = id + "b" + Date.now().toString(36).slice(-3);
      list.push({ id, name: p.name + (id === p.id ? "" : " (importé)") });
      const src = (d.data || {})[p.id] || {};
      store.set("sigs." + id, src.sigs || []);
      store.set("snips." + id, src.snips || []);
      store.set("pref." + id, src.pref || {});
    }
    store.set("profiles", list);
    Prof.use(list[list.length - 1].id);
    toast(d.profiles.length + " configuration(s) restaurée(s).");
  }
};

