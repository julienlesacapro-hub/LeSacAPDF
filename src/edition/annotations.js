/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $$, CSS_FONT, esc } from "../core/outils.js";
import { FF_LABEL, SHAPES, shapeSvg, strokeSvg } from "./formes.js";
import { bindItem } from "./glisser.js";
import { stampSvg } from "../v31/tampons.js";

/* -------------------------------------------- annotations : rendu DOM */
export function renderItems() {
  $$(".item").forEach(e => e.remove());
  for (const it of S.items) {
    const p = S.pages[it.page]; if (!p || !p.layer) continue;
    const el = document.createElement("div");
    el.className = "item" + (it.type === "text" ? " txt" : "") + (S.sel === it.id ? " sel" : "");
    el.dataset.id = it.id;

    if (it.type === "text") {
      el.textContent = it.text;
      el.style.color = it.color;
      el.style.fontFamily = CSS_FONT[it.font];
      el.style.fontWeight = it.bold ? "700" : "400";
      el.style.fontStyle = it.italic ? "italic" : "normal";
    } else if (it.type === "image") {
      const img = document.createElement("img"); img.src = it.src; img.alt = ""; el.appendChild(img);
    } else if (it.type === "stamp") {
      el.classList.add("stamp");
      el.appendChild(stampSvg(it));
    } else if (it.type === "check" || it.type === "cross") {
      el.appendChild(markSvg(it));
    } else if (it.type === "circle") {
      el.appendChild(circleSvg(it));
    } else if (it.type === "pen" || it.type === "marker") {
      el.appendChild(strokeSvg(it));
      el.classList.add("stroke");
    } else if (it.type === "mask") {
      el.style.background = it.color || "#ffffff";
    } else if (it.type === "redact") {
      el.classList.add("redact");
    } else if (SHAPES.includes(it.type)) {
      el.classList.add("shape");
      el.appendChild(shapeSvg(it));
    } else if (it.type === "ffield") {
      el.classList.add("ffield", "ff-" + it.kind);
      el.innerHTML = '<span class="fflab">' + esc(FF_LABEL[it.kind] + " · " + it.name) + "</span>";
    }
    if (it.comment || (it.type === "note" && it.text)) el.title = it.type === "note" ? it.text : it.comment;

    let hd = null;
    if (it.type !== "pen" && it.type !== "marker") {
      hd = document.createElement("div"); hd.className = "hd";
      el.append(hd);
    }
    place(el, it);
    p.layer.appendChild(el);
    bindItem(el, it, hd);
  }
}

export function place(el, it) {
  const s = S.scale;
  el.style.left = (it.x * s) + "px";
  el.style.top = (it.y * s) + "px";
  if (it.type === "text") {
    el.style.fontSize = (it.size * s) + "px";
  } else {
    el.style.width = (it.w * s) + "px";
    el.style.height = (it.h * s) + "px";
  }
  if (it.type === "circle" || it.type === "stamp" || SHAPES.includes(it.type)) {   // le dessin suit la taille exacte
    const old = el.querySelector("svg");
    if (old) el.replaceChild(it.type === "circle" ? circleSvg(it) : it.type === "stamp" ? stampSvg(it) : shapeSvg(it), old);
  }
}

export const NS = "http://www.w3.org/2000/svg";
export function markSvg(it) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", it.type === "check" ? "M12 54 L40 82 L88 16" : "M15 15 L85 85 M85 15 L15 85");
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", it.color);
  path.setAttribute("stroke-width", "12");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

export function circleSvg(it) {
  const w = Math.max(it.w, 2), h = Math.max(it.h, 2), t = it.thick || 1.6;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 " + w + " " + h);
  svg.setAttribute("preserveAspectRatio", "none");
  const e = document.createElementNS(NS, "ellipse");
  e.setAttribute("cx", w / 2); e.setAttribute("cy", h / 2);
  e.setAttribute("rx", Math.max(0.5, w / 2 - t / 2));
  e.setAttribute("ry", Math.max(0.5, h / 2 - t / 2));
  e.setAttribute("fill", "none");
  e.setAttribute("stroke", it.color);
  e.setAttribute("stroke-width", t);
  svg.appendChild(e);
  return svg;
}

