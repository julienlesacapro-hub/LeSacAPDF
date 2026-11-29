/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, esc, icon, toast } from "../core/outils.js";
import { openBytes } from "../doc/ouverture.js";
import { Mo, fmtMo } from "../export/allege.js";
import { closeSheet, curSheet } from "../ui/feuilles.js";
import { fmtDate, fmtTime } from "./entete.js";

/* ------------------------------------------------- documents récents (IndexedDB) */
export const Recents = {
  MAX: 10,
  _p: null,
  db() {
    if (this._p) return this._p;
    this._p = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error("IndexedDB indisponible")); return; }
      const r = indexedDB.open("lesacapdf", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("recent", { keyPath: "id" });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return this._p;
  },
  async tx(mode, fn) {
    const db = await this.db();
    return new Promise((res, rej) => {
      const t = db.transaction("recent", mode);
      const req = fn(t.objectStore("recent"));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  },
  async list() { try { return (await this.tx("readonly", st => st.getAll())).sort((a, b) => b.date - a.date); } catch (e) { return []; } },
  get(id) { return this.tx("readonly", st => st.get(id)); },
  async remove(id) { try { await this.tx("readwrite", st => st.delete(id)); } catch (e) {} this.render(); },
  async add(bytes, name, thumb) {
    if (!bytes || bytes.length > 40 * Mo) return;
    try {
      const id = name + "|" + bytes.length;
      await this.tx("readwrite", st => st.put({ id, name, size: bytes.length, date: Date.now(),
        data: bytes.slice(0).buffer, thumb: thumb || "" }));
      const l = await this.list();
      for (const r of l.slice(this.MAX)) await this.tx("readwrite", st => st.delete(r.id));
    } catch (e) { console.warn("récents :", e); }
    this.render();
  },
  /* document courant : miniature de la 1re page */
  async addCurrent() {
    /* un document déverrouillé n'est pas conservé en clair dans les récents */
    if (S.wasLocked) return;
    let thumb = "";
    try {
      const p = S.pages[0];
      const vp = p.page.getViewport({ scale: 96 / p.dw, rotation: p.rot });
      const c = document.createElement("canvas");
      c.width = Math.round(vp.width); c.height = Math.round(vp.height);
      await p.page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      thumb = c.toDataURL("image/jpeg", 0.7);
    } catch (e) {}
    this.add(S.bytes, S.name, thumb);
  },
  async render() {
    const l = await this.list();
    const fill = (host, items) => {
      host.innerHTML = "";
      if (!items.length) { host.innerHTML = '<div class="empty-note">Aucun document récent.</div>'; return; }
      for (const r of items) {
        const d = document.createElement("div"); d.className = "chip"; d.setAttribute("role", "button");
        const when = new Date(r.date);
        d.innerHTML = (r.thumb ? '<img class="rthumb" alt="" src="' + r.thumb + '">' : icon("pages")) +
          '<span class="t"><b>' + esc(r.name.replace(/\.pdf$/i, "")) + "</b><small>" + fmtDate(when) + " à " +
          fmtTime(when) + " · " + fmtMo(r.size) + '</small></span><button class="x" aria-label="Retirer">' + icon("close") + "</button>";
        d.querySelector(".x").onclick = ev => { ev.stopPropagation(); Recents.remove(r.id); };
        d.onclick = () => Recents.open(r.id);
        host.appendChild(d);
      }
    };
    fill($("#recentList"), l.slice(0, 4));
    fill($("#recentList2"), l);
    $("#recentsHome").hidden = !l.length;
  },
  async open(id) {
    const r = await this.get(id).catch(() => null);
    if (!r) { toast("Document introuvable."); this.render(); return; }
    if (curSheet) closeSheet();
    openBytes(new Uint8Array(r.data), r.name, { noRecent: false });
  }
};

