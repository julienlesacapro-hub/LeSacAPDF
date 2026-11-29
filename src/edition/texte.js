/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { Snips } from "../bibliotheque/textes.js";
import { $, toast } from "../core/outils.js";
import { renderItems } from "./annotations.js";
import { addItem, measure, newText, removeItem, snapshot } from "./annulation.js";
import { showProps } from "./barre.js";
import { NOTE_COLOR } from "./formes.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";

/* ------------------------------------------- saisie / modification de texte */
export let txtMode = null;   /* {kind:"new", page, x, y} | {kind:"edit", it} | {kind:"snip"} */
export function textSheet(mode, title, value, withName) {
  txtMode = mode;
  $("#txtTitle").textContent = title;
  $("#txtNameRow").hidden = !withName;
  $("#txtName").value = "";
  const ta = $("#txtArea");
  ta.value = value || "";
  openSheet("shText");
  /* focus dans le même geste : indispensable pour ouvrir le clavier sur iPhone */
  (withName ? $("#txtName") : ta).focus();
  if (!withName) { try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {} }
}
export function editTextSheet(it) { textSheet({ kind: "edit", it }, "Modifier le texte", it.text, false); }
export function noteSheet(it) { textSheet({ kind: "noteEdit", it }, "Note", it.text || "", false); }
export function commentSheet(it) { textSheet({ kind: "comment", it }, "Commentaire", it.comment || "", false); }

export function textOk() {
  const t = $("#txtArea").value.replace(/\r/g, "");
  const m = txtMode;
  if (!m) return closeSheet();
  if (m.kind === "snip") {
    if (!t.trim()) { toast("Le texte est vide."); return; }
    const l = Snips.all();
    l.push({ name: $("#txtName").value.trim() || t.split("\n")[0].slice(0, 28), text: t });
    Snips.save(l);
    closeSheet();
    toast("Texte enregistré.");
    return;
  }
  closeSheet();
  if (m.kind === "note") {
    if (!t.trim()) return;
    addItem({ type: "note", page: m.page, x: m.x - 11, y: m.y - 11, w: 22, h: 22, text: t, color: NOTE_COLOR, lockRatio: true });
    return;
  }
  if (m.kind === "noteEdit" || m.kind === "comment") {
    const it = m.it, key = m.kind === "comment" ? "comment" : "text";
    if (t === (it[key] || "")) return;
    snapshot(); it[key] = t; renderItems(); showProps(); return;
  }
  if (m.kind === "new") {
    if (!t.trim()) return;
    const it = newText(m.page, m.x, m.y, t);
    measure(it);
    addItem(it);
  } else if (m.kind === "edit") {
    const it = m.it;
    if (t === it.text) return;
    if (!t.trim()) { removeItem(it.id); return; }
    snapshot(); it.text = t; measure(it); renderItems(); showProps();
  }
}

