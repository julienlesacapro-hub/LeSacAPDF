/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { clamp } from "../core/outils.js";
import { place } from "./annotations.js";
import { measure, select, snapshot } from "./annulation.js";
import { showProps } from "./barre.js";
import { editTextSheet, noteSheet } from "./texte.js";
import { measureStamp } from "../v31/tampons.js";

/* ------------------------------------- annotations : glisser / redimensionner */
export function bindItem(el, it, hd) {
  el.addEventListener("pointerdown", ev => {
    if (ev.target === hd || !ev.isPrimary) return;
    ev.stopPropagation();
    const wasSel = S.sel === it.id;
    select(it.id);
    const p = S.pages[it.page];
    const start = { x: ev.clientX, y: ev.clientY, ix: it.x, iy: it.y, moved: false };
    try { el.setPointerCapture(ev.pointerId); } catch (e) {}
    const move = e => {
      const dx = (e.clientX - start.x) / S.scale, dy = (e.clientY - start.y) / S.scale;
      if (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      if (!start.moved) { snapshot(); start.moved = true; }
      it.x = clamp(start.ix + dx, -it.w + 8, p.dw - 8);
      it.y = clamp(start.iy + dy, -it.h + 8, p.dh - 8);
      place(el, it);
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      /* second appui sur un texte déjà sélectionné : modification */
      if (!start.moved && wasSel && it.type === "text") editTextSheet(it);
      if (!start.moved && wasSel && it.type === "note") noteSheet(it);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  });
  el.addEventListener("click", ev => ev.stopPropagation());
  if (it.type === "text") el.addEventListener("dblclick", () => editTextSheet(it));

  if (hd) hd.addEventListener("pointerdown", ev => {
    ev.stopPropagation(); ev.preventDefault();
    select(it.id); snapshot();
    const start = { x: ev.clientX, y: ev.clientY, w: it.w, h: it.h, s: it.size };
    try { hd.setPointerCapture(ev.pointerId); } catch (e) {}
    const move = e => {
      const dx = (e.clientX - start.x) / S.scale, dy = (e.clientY - start.y) / S.scale;
      if (it.type === "text" || it.type === "stamp") {
        it.size = clamp(Math.round((start.s * (1 + dx / Math.max(start.w, 40))) * 10) / 10, 4, 96);
        it.type === "stamp" ? measureStamp(it) : measure(it);
      } else {
        const r = start.w / start.h;
        it.w = Math.max(6, start.w + dx);
        it.h = it.lockRatio ? it.w / r : Math.max(6, start.h + dy);
      }
      place(el, it);
    };
    const up = () => {
      hd.removeEventListener("pointermove", move);
      hd.removeEventListener("pointerup", up);
      hd.removeEventListener("pointercancel", up);
      showProps();
    };
    hd.addEventListener("pointermove", move);
    hd.addEventListener("pointerup", up);
    hd.addEventListener("pointercancel", up);
  });
}

