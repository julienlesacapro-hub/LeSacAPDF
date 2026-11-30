/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, CSS_FONT, busy, uid } from "../core/outils.js";
import { PREF } from "../core/profils.js";
import { renderFields } from "../doc/champs.js";
import { Docs } from "../doc/documents.js";
import { openBytes } from "../doc/ouverture.js";
import { render, repaintAll } from "../doc/rendu.js";
import { renderItems } from "./annotations.js";
import { showProps } from "./barre.js";
import { updatePill } from "../init/demarrage.js";

/* ==================================================== annulation (version 4.6)
   Chaque étape mémorise les annotations et les valeurs des champs ; les
   opérations sur les pages (organiser, pivoter, reconnaître le texte)
   mémorisent aussi le document et la rotation des pages.                    */
export const UNDO_MAX = 60, UNDO_DOCS = 8;
export function undoState(withDoc) {
  const st = { items: JSON.stringify(S.items), values: JSON.stringify(S.values) };
  if (withDoc) st.doc = { bytes: S.bytes, name: S.name, rots: S.pages.map(p => p.rot), wm: S.wm ? JSON.stringify(S.wm) : null };
  return st;
}
export function snapshot(withDoc) {
  S.undo.push(undoState(withDoc));
  /* limites : 60 étapes, dont 8 avec une copie du document (mémoire du téléphone) */
  while (S.undo.length > UNDO_MAX || S.undo.filter(x => x.doc).length > UNDO_DOCS) S.undo.shift();
  S.redo.length = 0;
  updateUndo();
  Docs.touch();
}
export function updateUndo() {
  $("#btnUndo").disabled = !S.undo.length;
  $("#btnRedo").disabled = !S.redo.length;
}
export let undoBusy = false;
export async function restoreState(st) {
  if (st.doc) {
    if (st.doc.bytes !== S.bytes) {
      if (!(await openBytes(st.doc.bytes, st.doc.name, { force: true, noRecent: true, keepUndo: true }))) return false;
    }
    S.wm = st.doc.wm ? JSON.parse(st.doc.wm) : null;
    let turned = false;
    st.doc.rots.forEach((r, i) => {
      const p = S.pages[i]; if (!p || p.rot === r) return;
      p.rot = r; const vp = p.page.getViewport({ scale: 1, rotation: r }); p.dw = vp.width; p.dh = vp.height; turned = true;
    });
    if (turned) repaintAll();
  }
  S.items = JSON.parse(st.items);
  S.values = JSON.parse(st.values);
  S.sel = null; renderFields(); renderItems(); showProps();
  if (st.doc) { render(); updatePill(); }
  return true;
}
export async function stepHistory(from, to, label) {
  if (!from.length || undoBusy) return;
  undoBusy = true;
  try {
    const st = from.pop();
    to.push(undoState(!!st.doc));
    if (st.doc) busy(true, label);
    if (!(await restoreState(st))) { to.pop(); from.push(st); }
    else Docs.touch();
  } finally { undoBusy = false; busy(false); updateUndo(); }
}
export function undo() { return stepHistory(S.undo, S.redo, "Annulation…"); }
export function redo() { return stepHistory(S.redo, S.undo, "Rétablissement…"); }

export function measure(it) {
  const c = measure._c || (measure._c = document.createElement("canvas").getContext("2d"));
  c.font = (it.italic ? "italic " : "") + (it.bold ? "bold " : "") +
           it.size + "px " + CSS_FONT[it.font];
  let w = 0;
  for (const l of String(it.text).split("\n")) w = Math.max(w, c.measureText(l || " ").width);
  it.w = Math.max(w + 2, 8);
  it.h = String(it.text).split("\n").length * it.size * 1.2;
}

export function newText(page, x, y, text) {
  return { type: "text", page, x, y: y - PREF.size * 0.55, text,
    size: PREF.size, font: PREF.font, color: PREF.color,
    bold: !!PREF.bold, italic: !!PREF.italic };
}

export function addItem(it) {
  snapshot();
  it.id = uid();
  S.items.push(it);
  renderItems();
  select(it.id);
  return it;
}
export function removeItem(id) {
  snapshot();
  S.items = S.items.filter(i => i.id !== id);
  if (S.sel === id) S.sel = null;
  renderItems(); showProps();
}
export function getSel() { return S.items.find(i => i.id === S.sel); }
export function select(id) {
  S.sel = id;
  $$(".item").forEach(e => e.classList.toggle("sel", e.dataset.id === id));
  showProps();
}

