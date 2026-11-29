/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, isIOS } from "../core/outils.js";
import { renderFields } from "./champs.js";
import { renderItems } from "../edition/annotations.js";
import { bindLayer } from "../edition/interactions.js";
import { closeSheet } from "../ui/feuilles.js";
import { Search } from "../v31/recherche.js";
import { WM } from "../v4/filigrane.js";
import { HF } from "../v48/entetes.js";
import { goPage } from "../v48/signets.js";

/* ------------------------------------------------- rendu des pages (canvas) */
export function render() {
  const host = $("#pages");
  host.innerHTML = "";
  for (const p of S.pages) {
    const d = document.createElement("div");
    d.className = "page";
    d.style.width = (p.dw * S.scale) + "px";
    d.style.height = (p.dh * S.scale) + "px";
    d.dataset.page = p.num;
    const cv = document.createElement("canvas");
    const layer = document.createElement("div");
    layer.className = "layer";
    const lab = document.createElement("div");
    lab.className = "pagelabel";
    lab.textContent = p.num + " / " + S.pages.length;
    d.append(cv, layer, lab);
    host.appendChild(d);
    p.el = d; p.canvas = cv; p.layer = layer;
    p.painted = false; p.at = 0;
    bindLayer(p);
  }
  observePages();
  renderItems();
  renderFields();
  Search.render();
  WM.render();
}

/* Les pages ne sont dessinées que lorsqu'elles approchent de l'écran, et
   libérées quand elles s'en éloignent : indispensable sur téléphone. */
export let pageObs = null;
export function observePages() {
  if (pageObs) pageObs.disconnect();
  pageObs = new IntersectionObserver(list => {
    for (const e of list) {
      const p = S.pages[+e.target.dataset.page - 1];
      if (!p) continue;
      if (e.isIntersecting) paint(p); else unpaint(p);
    }
  }, { root: $("#viewer"), rootMargin: "900px 300px" });
  for (const p of S.pages) pageObs.observe(p.el);
}

export function cancelTask(p) {
  if (p.task) { try { p.task.cancel(); } catch (e) {} p.task = null; }
}

export function unpaint(p) {
  if (!p.painted && !p.task) return;
  cancelTask(p);
  p.canvas.width = 1; p.canvas.height = 1;      /* libère la mémoire image */
  p.painted = false;
  try { p.page.cleanup(); } catch (e) {}
}

/* Safari iOS refuse les canvas trop grands (≈16 Mpx) et limite la mémoire
   totale des canvas : on plafonne chaque page. */
export const MAX_PX = isIOS ? 5e6 : 9e6;
export function paint(p) {
  if (!p.el) return;
  if (p.painted && p.at === S.scale && p.atRot === p.rot) return;
  let k = S.scale * Math.min(window.devicePixelRatio || 1, 2.5);
  const area = p.dw * p.dh * k * k;
  if (area > MAX_PX) k *= Math.sqrt(MAX_PX / area);
  const vp = p.page.getViewport({ scale: k, rotation: p.rot });
  cancelTask(p);
  const cv = p.canvas;
  cv.width = Math.floor(vp.width);
  cv.height = Math.floor(vp.height);
  cv.style.width = (p.dw * S.scale) + "px";
  cv.style.height = (p.dh * S.scale) + "px";
  p.task = p.page.render({ canvasContext: cv.getContext("2d"), viewport: vp });
  const at = S.scale, rot = p.rot;
  p.task.promise.then(() => { p.painted = true; p.at = at; p.atRot = rot; p.task = null; },
                      () => { p.task = null; });
}

export function repaintAll() {
  for (const p of S.pages) {
    if (!p.el) continue;
    p.el.style.width = (p.dw * S.scale) + "px";
    p.el.style.height = (p.dh * S.scale) + "px";
    p.canvas.style.width = (p.dw * S.scale) + "px";
    p.canvas.style.height = (p.dh * S.scale) + "px";
    p.painted = false;
  }
  observePages();                               /* redessine ce qui est visible */
  renderItems(); renderFields(); Search.render(); WM.render(); HF.render();
}

export let thumbObs = null;
export function buildThumbs() {
  const host = $("#thumbs");
  host.innerHTML = "";
  if (thumbObs) thumbObs.disconnect();
  thumbObs = new IntersectionObserver(list => {
    for (const e of list) {
      if (!e.isIntersecting) continue;
      const p = S.pages[+e.target.dataset.page - 1];
      if (!p || e.target._done) continue;
      e.target._done = true;
      const cv = e.target.querySelector("canvas");
      const vp = p.page.getViewport({ scale: 180 / p.dw, rotation: p.rot });
      cv.width = vp.width; cv.height = vp.height;
      p.page.render({ canvasContext: cv.getContext("2d"), viewport: vp })
        .promise.catch(() => { e.target._done = false; });
    }
  }, { root: $("#shPages"), rootMargin: "300px 0px" });

  for (const p of S.pages) {
    const d = document.createElement("button");
    d.className = "thumb" + (p.num - 1 === S.cur ? " on" : "");
    d.dataset.page = p.num;
    const cv = document.createElement("canvas");
    const vp = p.page.getViewport({ scale: 1, rotation: p.rot });
    cv.width = 1; cv.height = 1;
    cv.style.aspectRatio = vp.width + " / " + vp.height;
    const tag = document.createElement("span"); tag.textContent = p.num;
    d.append(cv, tag);
    host.appendChild(d);
    d.onclick = () => { closeSheet(); goPage(p.num - 1); };
    thumbObs.observe(d);
  }
}

