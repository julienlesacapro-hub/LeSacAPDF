/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, esc, icon, store, toast } from "../core/outils.js";
import { PREF, Prof } from "../core/profils.js";
import { NS } from "../edition/annotations.js";
import { measure } from "../edition/annulation.js";
import { setPending } from "../edition/interactions.js";
import { setTool } from "../edition/outils.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";
import { fmtDate } from "./entete.js";

/* ------------------------------------------------------------- tampons */
export const STAMPS = ["Lu et approuvé", "Bon pour accord", "Copie conforme à l'original", "Reçu le", "Payé", "Validé",
                "Refusé", "Annulé", "Vu", "Urgent", "Confidentiel", "Duplicata"];
export const STAMP_COLORS = ["#c0392b", "#1d4ed8", "#0a6b2f", "#111111"];

export function stampMetrics(it) {
  return { bw: Math.max(0.8, it.size * 0.13), tp: it.size * 0.45, pad: it.size * 0.7 };
}
export function measureStamp(it) {
  const c = measure._c || (measure._c = document.createElement("canvas").getContext("2d"));
  c.font = "bold " + it.size + "px Helvetica,Arial,sans-serif";
  let w = 0;
  for (const l of it.lines) w = Math.max(w, c.measureText(l).width);
  const m = stampMetrics(it);
  it.w = w + 2 * m.pad;
  it.h = it.lines.length * it.size * 1.2 + 2 * m.tp;
}
export function stampSvg(it) {
  const m = stampMetrics(it);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 " + it.w + " " + it.h);
  const r = document.createElementNS(NS, "rect");
  r.setAttribute("x", m.bw / 2); r.setAttribute("y", m.bw / 2);
  r.setAttribute("width", it.w - m.bw); r.setAttribute("height", it.h - m.bw);
  r.setAttribute("fill", "none"); r.setAttribute("stroke", it.color); r.setAttribute("stroke-width", m.bw);
  svg.appendChild(r);
  it.lines.forEach((line, i) => {
    const t = document.createElementNS(NS, "text");
    t.setAttribute("x", it.w / 2);
    t.setAttribute("y", m.tp + it.size * 0.86 + i * it.size * 1.2);
    t.setAttribute("text-anchor", "middle");
    t.setAttribute("font-family", "Helvetica,Arial,sans-serif");
    t.setAttribute("font-weight", "700");
    t.setAttribute("font-size", it.size);
    t.setAttribute("fill", it.color);
    t.textContent = line;
    svg.appendChild(t);
  });
  return svg;
}
export function stampLines(text, withDate) {
  text = text.trim();
  if (!withDate) return [text];
  const d = fmtDate(new Date());
  return /\ble$/i.test(text) ? [text + " " + d] : [text, "le " + d];
}

export const Stamps = {
  custom: () => store.get(Prof.key("stamps"), []),
  render() {
    const host = $("#stampList"); host.innerHTML = "";
    const color = PREF.stampColor || "#c0392b";
    const all = STAMPS.map(t => ({ t, own: false })).concat(Stamps.custom().map((t, i) => ({ t, own: true, i })));
    for (const s of all) {
      const b = document.createElement("div");
      b.className = "stampbtn"; b.setAttribute("role", "button");
      b.innerHTML = '<span style="color:' + color + '">' + esc(s.t) + "</span>" +
        (s.own ? '<button class="x" aria-label="Supprimer">' + icon("trash") + "</button>" : "");
      b.onclick = () => {
        closeSheet();
        const lines = stampLines(s.t, $("#stampDate").checked);
        setPending({ kind: "stamp", lines }, "Touchez l'endroit où apposer « " + lines.join(" ") + " »");
      };
      if (s.own) b.querySelector(".x").onclick = ev => {
        ev.stopPropagation();
        const l = Stamps.custom(); l.splice(s.i, 1); store.set(Prof.key("stamps"), l); Stamps.render();
      };
      host.appendChild(b);
    }
    const sw = $("#stampColors"); sw.innerHTML = "";
    for (const c of STAMP_COLORS) {
      const b = document.createElement("button");
      b.setAttribute("aria-label", "Couleur");
      b.innerHTML = '<span class="dot' + (c === color ? " on" : "") + '" style="background:' + c + '"></span>';
      b.onclick = () => { PREF.stampColor = c; Prof.savePref(); Stamps.render(); };
      sw.appendChild(b);
    }
    $("#stampDate").checked = PREF.stampDate !== false;
  },
  open() {
    if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; }
    setTool("select");
    Stamps.render();
    openSheet("shStamps");
  }
};

