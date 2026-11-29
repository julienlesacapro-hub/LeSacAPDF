/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { $ } from "../core/outils.js";

/* =============================================================== feuilles
   Une seule feuille ouverte à la fois. Le bouton « retour » d'Android la
   ferme (entrée d'historique dédiée).                                     */
export let curSheet = null;
export function openSheet(id) {
  const el = $("#" + id);
  if (curSheet && curSheet !== el) curSheet.classList.remove("on");
  else if (!curSheet) ensureGuard();
  curSheet = el;
  el.classList.add("on");
  el.scrollTop = 0;
  $("#scrim").classList.add("on");
}
export function hideSheet() {
  if (!curSheet) return;
  const el = curSheet;
  curSheet = null;
  el.classList.remove("on");
  $("#scrim").classList.remove("on");
  if (el.id === "shNewSig") $("#sigPad").dataset.ready = "";
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  if (el._onclose) { const f = el._onclose; el._onclose = null; f(); }
}
/* Bouton « retour » d'Android : une entrée d'historique « garde » est ajoutée quand
   une fenêtre ou un panneau s'ouvre ; le retour du téléphone la retire et ferme la
   fenêtre du dessus. L'application ne déclenche jamais history.back() elle-même :
   ce retour différé pouvait fermer une fenêtre ouverte entre-temps (nouvelle demande
   de mot de passe, confirmation à la sortie du scanner) ou, compté de travers, faire
   quitter l'application. Fermer une fenêtre la masque immédiatement.               */
export function ensureGuard() {
  if (history.state && history.state.lsg) return;
  try { history.pushState({ lsg: 1 }, ""); } catch (e) {}
}
export function closeSheet() {
  if (!curSheet) return;
  hideSheet();
}
window.addEventListener("popstate", () => {
  if (curSheet) hideSheet(); else if (panels.length) hidePanel(); else return;
  if (curSheet || panels.length) ensureGuard();          /* encore quelque chose d'ouvert */
});

/* panneaux plein écran (organiser, aperçu, scanner), empilables */
export const panels = [];
export function openPanel(id) {
  const el = $("#" + id);
  if (panels.includes(el)) return;
  ensureGuard();
  panels.push(el);
  el.classList.add("on");
}
export function hidePanel() {
  const el = panels.pop();
  if (!el) return;
  el.classList.remove("on");
  if (el._onclose) { const f = el._onclose; el._onclose = null; f(); }
}
export function closePanel() {
  if (!panels.length) return;
  hidePanel();
}

/* glisser la feuille vers le bas pour la fermer */
export function bindSheetDrag(sh) {
  let y0 = null, dy = 0;
  sh.addEventListener("touchstart", e => {
    if (sh.scrollTop > 0 || e.touches.length > 1) { y0 = null; return; }
    const t = e.target;
    if (t.closest("canvas,input,textarea,.chips,.thumbs,.tools")) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0;
  }, { passive: true });
  sh.addEventListener("touchmove", e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0) { sh.style.transition = "none"; sh.style.transform = "translateY(" + dy + "px)"; }
  }, { passive: true });
  sh.addEventListener("touchend", () => {
    if (y0 == null) return;
    sh.style.transition = ""; sh.style.transform = "";
    if (dy > 90) closeSheet();
    y0 = null;
  });
}

