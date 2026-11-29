/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, COLORS, MARK_COLORS, clamp, esc, toast } from "../core/outils.js";
import { PREF, Prof } from "../core/profils.js";
import { repaintAll } from "../doc/rendu.js";
import { showProps } from "./barre.js";
import { DRAG_TOOLS } from "./formes.js";
import { roBlock } from "../ui/dialogue.js";

/* ============================================================ outils / zoom */
export const HINTS = {
  text: "Touchez la page à l'endroit du texte",
  check: "Touchez chaque case à cocher",
  cross: "Touchez chaque case à marquer d'une croix",
  circle: "Touchez le mot ou la zone à entourer",
  pen: "Dessinez avec le doigt",
  marker: "Passez le doigt sur le texte à surligner",
  mask: "Tracez un rectangle sur la zone à cacher",
  note: "Touchez l'endroit de la note",
  rect: "Tracez le rectangle avec le doigt",
  line: "Tracez la ligne avec le doigt",
  arrow: "Tracez la flèche, de son départ vers sa pointe",
  "ff-text": "Tracez la zone du champ de texte (ou touchez la page)",
  "ff-check": "Touchez l'endroit de la case à cocher",
  "ff-sig": "Tracez la zone de signature (ou touchez la page)",
  redact: "Tracez un rectangle sur ce qui doit disparaître définitivement"
};
export function setTool(t, keepPending) {
  if (t !== "select" && roBlock()) t = "select";
  if (!keepPending) S.pending = null;
  S.tool = t;
  if (t !== "select") S.sel = null;
  $$(".tool[data-tool]").forEach(b => b.classList.toggle("on", b.dataset.tool === t && !S.pending));
  document.body.classList.toggle("drawing", t === "pen" || t === "marker" || t === "mask" || t === "redact" || DRAG_TOOLS.includes(t));
  if (t === "redact" && !S.redactInfo) {
    S.redactInfo = true;
    toast("Censure : les zones noires seront définitivement supprimées à l'enregistrement (la page concernée devient une image).", 6000);
  }
  document.body.classList.toggle("placing", t !== "select" || !!S.pending);
  if (t !== "select") $$(".item").forEach(e => e.classList.remove("sel"));
  if (t === "select" && !S.pending) hideHint();
  else if (t !== "select") showHint(HINTS[t], t);
  showProps();
}
export function showHint(msg, tool) {
  const bar = $("#hintBar");
  let extra = "";
  if (tool === "pen" || tool === "marker") {
    const list = tool === "pen" ? COLORS : MARK_COLORS;
    const cur = tool === "pen" ? PREF.penColor : PREF.hiColor;
    extra = list.map(c => '<button class="hc" data-c="' + c + '" style="background:transparent;padding:0 2px">' +
      '<span class="dot' + (c === cur ? " on" : "") + '" style="display:block;width:22px;height:22px;background:' + c + '"></span></button>').join("");
  }
  $("#hintTxt").innerHTML = esc(msg);
  $$("#hintBar .hc").forEach(e => e.remove());
  if (extra) $("#hintDone").insertAdjacentHTML("beforebegin", extra);
  $$("#hintBar .hc").forEach(btn => btn.onclick = () => {
    if (tool === "pen") PREF.penColor = btn.dataset.c; else PREF.hiColor = btn.dataset.c;
    Prof.savePref(); showHint(msg, tool);
  });
  $("#hintDone").textContent = S.pending ? "Annuler" : "Terminé";
  bar.hidden = false;
}
export function hideHint() { $("#hintBar").hidden = true; }

export function setScale(v) {
  S.scale = clamp(v, 0.2, 5);
  repaintAll();
}
export function fitWidth(silent) {
  if (!S.pages.length) return;
  const w = $("#viewer").clientWidth - 24;
  const maxW = Math.max.apply(null, S.pages.map(p => p.dw));
  const s = clamp(w / maxW, 0.2, 2.2);
  if (silent) S.scale = s; else setScale(s);
}

