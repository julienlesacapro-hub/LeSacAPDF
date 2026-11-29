/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, clamp } from "../core/outils.js";
import { stroke } from "./interactions.js";
import { setScale } from "./outils.js";

/* -------------------------------------------- pincer pour zoomer (2 doigts) */
export let pinch = null;
export function initPinch() {
  const v = $("#viewer"), host = $("#pages");
  const mid = (a, b) => [(a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2];
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  v.addEventListener("touchstart", e => {
    if (e.touches.length !== 2 || !S.doc) return;
    if (stroke) stroke.cancel();
    const r = v.getBoundingClientRect();
    const [mx, my] = mid(e.touches[0], e.touches[1]);
    pinch = { d0: dist(e.touches[0], e.touches[1]), mx: mx - r.left, my: my - r.top, x0: mx, y0: my,
              sl: v.scrollLeft, st: v.scrollTop, k: 1, dx: 0, dy: 0 };
    host.style.transformOrigin = (pinch.sl + pinch.mx) + "px " + (pinch.st + pinch.my) + "px";
    host.classList.add("pinch");
  }, { passive: true });
  v.addEventListener("touchmove", e => {
    if (!pinch || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const [mx, my] = mid(e.touches[0], e.touches[1]);
    pinch.k = clamp(dist(e.touches[0], e.touches[1]) / pinch.d0, 0.2 / S.scale, 5 / S.scale);
    pinch.dx = mx - pinch.x0; pinch.dy = my - pinch.y0;
    host.style.transform = "translate(" + pinch.dx + "px," + pinch.dy + "px) scale(" + pinch.k + ")";
  }, { passive: false });
  const end = e => {
    if (!pinch || e.touches.length >= 2) return;
    const pz = pinch; pinch = null;
    host.style.transform = ""; host.classList.remove("pinch");
    if (Math.abs(pz.k - 1) < 0.02 && Math.hypot(pz.dx, pz.dy) < 2) return;
    const s0 = S.scale;
    setScale(s0 * pz.k);
    const k = S.scale / s0;
    v.scrollLeft = (pz.sl + pz.mx) * k - pz.mx - pz.dx;
    v.scrollTop = (pz.st + pz.my) * k - pz.my - pz.dy;
  };
  v.addEventListener("touchend", end);
  v.addEventListener("touchcancel", end);
  /* Safari : empêche le zoom de toute l'interface */
  ["gesturestart", "gesturechange"].forEach(n => document.addEventListener(n, e => e.preventDefault()));
  /* ordinateur : Ctrl + molette */
  v.addEventListener("wheel", e => {
    if (!e.ctrlKey || !S.doc) return;
    e.preventDefault();
    setScale(S.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
  }, { passive: false });
}

