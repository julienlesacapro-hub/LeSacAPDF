/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { toast, uid } from "../core/outils.js";
import { PREF } from "../core/profils.js";
import { NS, renderItems } from "./annotations.js";
import { addItem, measure, newText, select, snapshot } from "./annulation.js";
import { DRAG_TOOLS, dragShape } from "./formes.js";
import { setTool, showHint } from "./outils.js";
import { pinch } from "./pincer.js";
import { textSheet } from "./texte.js";
import { measureStamp } from "../v31/tampons.js";

/* ================================================= interactions sur la page */
export let stroke = null;      /* tracé en cours, annulable si un 2e doigt se pose */
export function setStroke(v) { stroke = v; }
export function layerPos(p, ev) {
  const r = p.layer.getBoundingClientRect();
  return [(ev.clientX - r.left) / S.scale, (ev.clientY - r.top) / S.scale];
}
export function bindLayer(p) {
  /* outils « glissés » : stylo, surligneur, masque */
  p.layer.addEventListener("pointerdown", ev => {
    if (!ev.isPrimary || pinch) return;
    if (ev.target.classList.contains("field") || ev.target.closest(".item")) return;
    S.cur = p.num - 1;
    if (S.pending) return;
    const [x, y] = layerPos(p, ev);
    if (S.tool === "mask" || S.tool === "redact") { ev.preventDefault(); dragRect(p, ev, x, y, S.tool); }
    else if (DRAG_TOOLS.includes(S.tool)) { ev.preventDefault(); dragShape(p, ev, x, y, S.tool); }
    else if (S.tool === "pen" || S.tool === "marker") { ev.preventDefault(); drawStroke(p, ev, x, y); }
  });
  /* outils « touchés » : un appui bref (pas de défilement) */
  p.layer.addEventListener("click", ev => {
    if (ev.target.classList.contains("field") || ev.target.closest(".item")) return;
    if (S.dragEnd && Date.now() - S.dragEnd < 250) return;
    const [x, y] = layerPos(p, ev);
    S.cur = p.num - 1;
    if (S.pending) { placePending(p, x, y); return; }
    switch (S.tool) {
      case "select":
        select(null); break;
      case "text":
        setTool("select");
        textSheet({ kind: "new", page: p.num - 1, x, y }, "Nouveau texte", "", false);
        break;
      case "note":
        setTool("select");
        textSheet({ kind: "note", page: p.num - 1, x, y }, "Nouvelle note", "", false);
        break;
      case "check": case "cross": {
        const s = 14;
        addItem({ type: S.tool, page: p.num - 1, x: x - s / 2, y: y - s / 2, w: s, h: s,
          color: S.tool === "check" ? PREF.markColor : PREF.crossColor, lockRatio: true });
        select(null);
        /* l'outil reste actif : pratique pour cocher plusieurs cases */
        break;
      }
      case "circle": {
        const w = 84, h = 26;
        addItem({ type: "circle", page: p.num - 1, x: x - w / 2, y: y - h / 2, w, h,
          color: PREF.circleColor, thick: PREF.circleThick });
        setTool("select");
        break;
      }
    }
  });
}

export function dragRect(p, ev, x0, y0, kind) {
  const ghost = document.createElement("div");
  ghost.style.cssText = "position:absolute;background:" + (kind === "redact" ? "#000" : "#fff") + ";outline:1.5px dashed #2D6CDF;";
  p.layer.appendChild(ghost);
  const r = p.layer.getBoundingClientRect();
  let x1 = x0, y1 = y0;
  const move = e => {
    x1 = (e.clientX - r.left) / S.scale; y1 = (e.clientY - r.top) / S.scale;
    ghost.style.left = (Math.min(x1, x0) * S.scale) + "px";
    ghost.style.top = (Math.min(y1, y0) * S.scale) + "px";
    ghost.style.width = (Math.abs(x1 - x0) * S.scale) + "px";
    ghost.style.height = (Math.abs(y1 - y0) * S.scale) + "px";
  };
  const end = ok => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", upH);
    window.removeEventListener("pointercancel", cancelH);
    ghost.remove();
    stroke = null;
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    if (ok && w > 4 && h > 4) {
      addItem({ type: kind === "redact" ? "redact" : "mask", page: p.num - 1, x: Math.min(x1, x0), y: Math.min(y1, y0), w, h,
        color: kind === "redact" ? "#000000" : "#ffffff" });
      setTool("select");
    }
  };
  const upH = () => end(true), cancelH = () => end(false);
  stroke = { cancel: cancelH };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", upH);
  window.addEventListener("pointercancel", cancelH);
}

export function drawStroke(p, ev, x0, y0) {
  const marker = S.tool === "marker";
  const it = { id: uid(), type: S.tool, page: p.num - 1, pts: [[x0, y0]],
    color: marker ? (PREF.hiColor || "#ffe14d") : (PREF.penColor || "#15307a"), thick: marker ? 14 : 1.6,
    x: x0, y: y0, w: 1, h: 1 };
  const r = p.layer.getBoundingClientRect();
  const el = document.createElement("div");
  el.className = "item stroke"; el.dataset.id = it.id;
  el.style.left = "0px"; el.style.top = "0px";
  el.style.width = (p.dw * S.scale) + "px"; el.style.height = (p.dh * S.scale) + "px";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 " + p.dw + " " + p.dh);
  const pl = document.createElementNS(NS, "polyline");
  pl.setAttribute("fill", "none"); pl.setAttribute("stroke", it.color);
  pl.setAttribute("stroke-width", it.thick); pl.setAttribute("stroke-linecap", "round");
  pl.setAttribute("stroke-linejoin", "round");
  if (marker) pl.setAttribute("opacity", "0.4");
  svg.appendChild(pl); el.appendChild(svg); p.layer.appendChild(el);

  const move = e => {
    if (!e.isPrimary) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ce of (evs.length ? evs : [e])) {
      const x = (ce.clientX - r.left) / S.scale, y = (ce.clientY - r.top) / S.scale;
      const last = it.pts[it.pts.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) < 0.8) continue;
      it.pts.push([x, y]);
    }
    pl.setAttribute("points", it.pts.map(q => q[0] + "," + q[1]).join(" "));
  };
  const end = ok => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", upH);
    window.removeEventListener("pointercancel", cancelH);
    el.remove();
    stroke = null;
    if (!ok || it.pts.length < 2) return;
    const xs = it.pts.map(q => q[0]), ys = it.pts.map(q => q[1]);
    it.x = Math.min.apply(null, xs); it.y = Math.min.apply(null, ys);
    it.w = Math.max(1, Math.max.apply(null, xs) - it.x);
    it.h = Math.max(1, Math.max.apply(null, ys) - it.y);
    snapshot(); S.items.push(it); renderItems();
  };
  const upH = () => end(true), cancelH = () => end(false);
  stroke = { cancel: cancelH };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", upH);
  window.addEventListener("pointercancel", cancelH);
}

export function placePending(p, x, y) {
  const pd = S.pending;
  S.pending = null;
  if (pd.kind === "image") {
    const w = pd.w || 160, h = w * (pd.ratio || 0.4);
    addItem({ type: "image", page: p.num - 1, x: x - w / 2, y: y - h / 2, w, h,
      src: pd.src, lockRatio: true });
  } else if (pd.kind === "stamp") {
    const it = { type: "stamp", page: p.num - 1, x, y, lines: pd.lines, size: PREF.stampSize || 12,
                 color: PREF.stampColor || "#c0392b" };
    measureStamp(it);
    it.x = x - it.w / 2; it.y = y - it.h / 2;
    addItem(it);
  } else if (pd.kind === "text") {
    const it = newText(p.num - 1, x, y, pd.text);
    measure(it);
    addItem(it);
  }
  setTool("select");
}

export function setPending(pd, msg) {
  if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; }
  S.pending = pd;
  setTool("select", true);
  showHint(msg);
}

