/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { toast } from "../core/outils.js";
import { PREF } from "../core/profils.js";
import { NS } from "./annotations.js";
import { addItem } from "./annulation.js";
import { setStroke, stroke } from "./interactions.js";
import { setTool } from "./outils.js";

/* =====================================================================
   VERSION 4.8 — commentaires et formes : note (bulle), rectangle, ligne,
   flèche. Enregistrés comme de vraies annotations PDF (Text, Square, Line),
   avec apparence, auteur, date et commentaire : lisibles et modifiables
   dans Acrobat et les autres lecteurs.
   Champs de formulaire créés (texte, case, signature) : tracés sur la page,
   écrits comme de vrais champs AcroForm à l'enregistrement.
   ===================================================================== */
export const SHAPES = ["note", "rect", "line", "arrow"];
export const DRAG_TOOLS = ["rect", "line", "arrow", "ff-text", "ff-check", "ff-sig"];
export const FF_LABEL = { text: "Texte", check: "Case", sig: "Signature" };
export const NOTE_COLOR = "#f5c518";
export function lineEnds(it) {
  return [[it.x + it.a[0] * it.w, it.y + it.a[1] * it.h], [it.x + it.b[0] * it.w, it.y + it.b[1] * it.h]];
}
export function arrowHead(x1, y1, x2, y2, th) {
  const L0 = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / L0, uy = (y2 - y1) / L0, len = Math.max(7, th * 4.5), wd = len * 0.55;
  return [[x2 - ux * len - uy * wd, y2 - uy * len + ux * wd], [x2, y2], [x2 - ux * len + uy * wd, y2 - uy * len - ux * wd]];
}
export function shapeSvg(it) {
  const svg = document.createElementNS(NS, "svg"), w = Math.max(it.w, 1), h = Math.max(it.h, 1);
  svg.setAttribute("viewBox", "0 0 " + w + " " + h);
  svg.setAttribute("preserveAspectRatio", "none");
  svg.style.overflow = "visible";
  const mk = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); svg.appendChild(e); return e; };
  const th = it.thick || 2;
  if (it.type === "note") {
    svg.setAttribute("viewBox", "0 0 24 24");
    mk("path", { d: "M3 4.5A2 2 0 0 1 5 2.5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-8l-5 4.5v-4.5H5a2 2 0 0 1-2-2z",
      fill: it.color || NOTE_COLOR, stroke: "#5b4500", "stroke-width": 1.2, "stroke-linejoin": "round" });
    mk("path", { d: "M7 7.5h10M7 10.5h10M7 13.5h6", stroke: "#5b4500", "stroke-width": 1.3, "stroke-linecap": "round" });
  } else if (it.type === "rect") {
    mk("rect", { x: th / 2, y: th / 2, width: Math.max(0.5, w - th), height: Math.max(0.5, h - th), fill: "none",
      stroke: it.color, "stroke-width": th, "vector-effect": "non-scaling-stroke" });
  } else {
    const [[x1, y1], [x2, y2]] = [[it.a[0] * w, it.a[1] * h], [it.b[0] * w, it.b[1] * h]];
    mk("line", { x1, y1, x2, y2, stroke: it.color, "stroke-width": th, "stroke-linecap": "round" });
    if (it.type === "arrow") mk("polyline", { points: arrowHead(x1, y1, x2, y2, th).map(p => p.join(",")).join(" "),
      fill: "none", stroke: it.color, "stroke-width": th, "stroke-linecap": "round", "stroke-linejoin": "round" });
  }
  return svg;
}
/* tracé au doigt : rectangle, ligne, flèche, champ de formulaire */
export function dragShape(p, ev, x0, y0, kind) {
  const ghost = document.createElementNS(NS, "svg");
  ghost.setAttribute("class", "shapeghost");
  ghost.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:visible";
  p.layer.appendChild(ghost);
  const r = p.layer.getBoundingClientRect();
  let x1 = x0, y1 = y0;
  const col = kind.startsWith("ff-") ? "#2D6CDF" : (PREF.shapeColor || "#c0392b");
  const draw = () => {
    const s = S.scale;
    ghost.innerHTML = (kind === "line" || kind === "arrow")
      ? '<line x1="' + x0 * s + '" y1="' + y0 * s + '" x2="' + x1 * s + '" y2="' + y1 * s + '" stroke="' + col + '" stroke-width="2"/>'
      : '<rect x="' + Math.min(x0, x1) * s + '" y="' + Math.min(y0, y1) * s + '" width="' + Math.abs(x1 - x0) * s + '" height="' +
        Math.abs(y1 - y0) * s + '" fill="' + (kind.startsWith("ff-") ? "rgba(45,108,223,.12)" : "none") + '" stroke="' + col + '" stroke-width="2" stroke-dasharray="' + (kind.startsWith("ff-") ? "5 3" : "") + '"/>';
  };
  const move = e => { x1 = (e.clientX - r.left) / S.scale; y1 = (e.clientY - r.top) / S.scale; draw(); };
  const end = ok => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", upH);
    window.removeEventListener("pointercancel", cancelH);
    ghost.remove(); setStroke(null);
    if (!ok) return;
    S.dragEnd = Date.now();                              /* le « clic » qui suit le tracé est ignoré */
    const pg = p.num - 1, w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), small = w < 6 && h < 6;
    if (!kind.startsWith("ff-") && (kind === "rect" ? small : Math.hypot(x1 - x0, y1 - y0) < 8)) return;
    setTool("select");                                   /* avant addItem : la barre d'options s'affiche */
    if (kind.startsWith("ff-")) {
      const k = kind.slice(3), def = { text: [170, 20], check: [14, 14], sig: [170, 52] }[k];
      const W = small ? def[0] : Math.max(8, w), H = small ? def[1] : Math.max(8, h);
      const X = small ? x0 - W / 2 : Math.min(x0, x1), Y = small ? y0 - H / 2 : Math.min(y0, y1);
      addItem({ type: "ffield", kind: k, page: pg, x: X, y: Y, w: W, h: H, name: ffName(k), lockRatio: k === "check" });
      toast("Champ « " + S.items[S.items.length - 1].name + " » créé : il sera remplissable une fois enregistré.", 3500);
    } else if (kind === "rect") {
      addItem({ type: "rect", page: pg, x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.max(4, w), h: Math.max(4, h),
        color: PREF.shapeColor || "#c0392b", thick: PREF.shapeThick || 2 });
    } else {
      const X = Math.min(x0, x1), Y = Math.min(y0, y1), W = Math.max(1, w), H = Math.max(1, h);
      addItem({ type: kind, page: pg, x: X, y: Y, w: W, h: H, a: [(x0 - X) / W, (y0 - Y) / H], b: [(x1 - X) / W, (y1 - Y) / H],
        color: PREF.shapeColor || "#c0392b", thick: PREF.shapeThick || 2 });
    }
  };
  const upH = () => end(true), cancelH = () => end(false);
  setStroke({ cancel: cancelH });
  draw();
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", upH);
  window.addEventListener("pointercancel", cancelH);
}
export function ffName(k) {
  const base = { text: "Texte", check: "Case", sig: "Signature" }[k];
  const used = new Set(S.items.filter(i => i.type === "ffield").map(i => i.name).concat(S.fields.map(f => f.name)));
  let n = 1; while (used.has(base + n)) n++;
  return base + n;
}

export function strokeSvg(it) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 " + Math.max(it.w, 1) + " " + Math.max(it.h, 1));
  const pl = document.createElementNS(NS, "polyline");
  pl.setAttribute("points", it.pts.map(p => (p[0] - it.x) + "," + (p[1] - it.y)).join(" "));
  pl.setAttribute("fill", "none");
  pl.setAttribute("stroke", it.color);
  pl.setAttribute("stroke-width", it.thick);
  pl.setAttribute("stroke-linecap", "round");
  pl.setAttribute("stroke-linejoin", "round");
  if (it.type === "marker") { pl.setAttribute("opacity", "0.4"); }
  svg.appendChild(pl);
  return svg;
}

