/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
/* ---------------------------------------------------------------- outils */
export const $  = (s, r) => (r || document).querySelector(s);
export const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
export const uid = () => Math.random().toString(36).slice(2, 10);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const icon = (id, cls) => '<svg' + (cls ? ' class="' + cls + '"' : "") + '><use href="#i-' + id + '"/></svg>';
export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) ||
              (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

export function toast(msg, ms) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("on"), ms || 2600);
}
export function busy(on, txt) {
  $("#spinTxt").textContent = txt || "Chargement…";
  $("#spin").classList.toggle("on", !!on);
}
/* Réglages : localStorage (petit, synchrone). Signatures (images, volumineuses) :
   IndexedDB, dont la capacité est bien supérieure aux ~5 Mo du localStorage.
   Lecture et écriture restent synchrones grâce au cache en mémoire ; les
   signatures d'une version précédente sont migrées au premier lancement.   */
export const memStore = {}, dirty = new Set();   /* dirty : modifié avant la fin du chargement */
export const isBig = k => /^sigs\./.test(k);
export const lsSet = (k, v) => {
  try { localStorage.setItem("pdfed." + k, JSON.stringify(v)); return true; } catch (e) {
    toast("Mémoire de l'application pleine : conservé jusqu'à la fermeture.", 5000); return false; } };
export const KV = {
  _p: null,
  db() {
    if (this._p) return this._p;
    this._p = new Promise((res, rej) => {
      if (!window.indexedDB) { rej(new Error("IndexedDB indisponible")); return; }
      const r = indexedDB.open("lesacapdf-data", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error("IndexedDB bloquée"));
    });
    return this._p;
  },
  async tx(mode, fn) {
    const db = await this.db();
    return new Promise((res, rej) => {
      const t = db.transaction("kv", mode), req = fn(t.objectStore("kv"));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  },
  put(k, v) { return this.tx("readwrite", st => st.put(v, k)); },
  del(k) { return this.tx("readwrite", st => st.delete(k)); },
  /* chargement au démarrage + migration depuis le localStorage */
  async load() {
    const keys = await this.tx("readonly", st => st.getAllKeys());
    const vals = await this.tx("readonly", st => st.getAll());
    keys.forEach((k, i) => { if (!dirty.has(k)) memStore[k] = vals[i]; });
    const legacy = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("pdfed.") && isBig(k.slice(6))) legacy.push(k.slice(6));
    }
    for (const k of legacy) {
      let v; try { v = JSON.parse(localStorage.getItem("pdfed." + k)); } catch (e) { continue; }
      if (v == null) continue;
      /* présent dans le localStorage : jamais migré, ou plus récent (IndexedDB en échec) */
      if (!dirty.has(k)) memStore[k] = v;
      await this.put(k, memStore[k]);
      localStorage.removeItem("pdfed." + k);
    }
    return legacy.length;
  }
};
export const store = {
  get(k, d) { if (k in memStore) return memStore[k];
    try { const v = JSON.parse(localStorage.getItem("pdfed." + k)); if (v != null) return v; } catch (e) {}
    return d; },
  set(k, v) { memStore[k] = v; dirty.add(k);
    if (!isBig(k)) { lsSet(k, v); return; }
    KV.put(k, v).then(() => { try { localStorage.removeItem("pdfed." + k); } catch (e) {} },
      () => lsSet(k, v));   /* IndexedDB indisponible : ancien fonctionnement */
  },
  remove(k) { delete memStore[k];
    try { localStorage.removeItem("pdfed." + k); } catch (e) {}
    if (isBig(k)) KV.del(k).catch(() => {}); }
};
export const CSS_FONT = { Helvetica: "Helvetica,Arial,sans-serif", Times: '"Times New Roman",Times,serif',
                   Courier: '"Courier New",Courier,monospace' };
export const COLORS = ["#111111", "#15307a", "#c0392b", "#0a6b2f"];
export const MARK_COLORS = ["#ffe14d", "#7be08a", "#ff9ecb", "#8fd3ff"];


/* ------------------------------------------------ chargements à la demande */
/* script tiers non modulaire (vendor/) : chargé une seule fois, appels simultanés compris */
const scriptP = {};
export const loadScript = src => scriptP[src] || (scriptP[src] = new Promise((res, rej) => {
  const s = document.createElement("script"); s.src = src; s.dataset.src = src;
  s.onload = res; s.onerror = () => { delete scriptP[src]; s.remove(); rej(new Error("module « " + src + " » indisponible")); };
  document.head.appendChild(s);
}));
/* pdf-lib (≈ 520 Ko) : chargé quand il sert, et en tâche de fond dès qu'un document est ouvert */
export async function pdfLib() {
  if (!window.PDFLib) await loadScript("vendor/pdf-lib.min.js");
  return window.PDFLib;
}
/* lots du code chargés à la demande (fonctions lourdes ou rares) */
export const lazy = {
  conversion: () => import("../ocr/ocr.js"),                      /* conversion vers PDF, OCR, texte sélectionnable */
  comparaison: () => import("../comparaison/comparer.js"),
  deverrouillage: () => import("../securite/deverrouillage.js"),
  confidentialite: () => import("../v48/confidentialite.js"),
  pdfa: () => import("../export/pdfa.js"),
  pptx: () => import("../export/pptx.js"),
  xlsx: () => import("../export/xlsx.js")
};
export const idle = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 4000 }) : setTimeout(f, 1500));
