/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { $, icon, isIOS, isStandalone, toast } from "../core/outils.js";
import { closeSheet, openSheet } from "./feuilles.js";

/* --------------------------------------------------- installation (PWA) */
export let installEvt = null;
export function initInstall() {
  const can = () => !isStandalone();
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); installEvt = e;
    $("#btnInstallHint").hidden = !can();
  });
  window.addEventListener("appinstalled", () => { installEvt = null; $("#btnInstallHint").hidden = true; toast("Application installée."); });
  if (isIOS && can()) $("#btnInstallHint").hidden = false;
  $("#menuInstall").hidden = !can();
  const run = async () => {
    if (installEvt) {
      closeSheet();
      installEvt.prompt();
      try { await installEvt.userChoice; } catch (e) {}
      installEvt = null;
      return;
    }
    $("#instBody").innerHTML = isIOS
      ? '<ol class="steps"><li>Ouvrez cette page dans <b>Safari</b>.</li>' +
        "<li>Touchez le bouton <b>Partager</b> " + icon("share") + " en bas de l'écran.</li>" +
        "<li>Choisissez <b>Sur l'écran d'accueil</b>, puis <b>Ajouter</b>.</li></ol>" +
        '<p class="sub" style="margin-top:12px">L\'icône de LeSacAPDF apparaîtra avec vos autres applications ; elle fonctionne même sans connexion.</p>'
      : '<ol class="steps"><li>Ouvrez le menu du navigateur <b>⋮</b> (Chrome, Edge, Samsung Internet…).</li>' +
        "<li>Choisissez <b>Installer l'application</b> ou <b>Ajouter à l'écran d'accueil</b>.</li></ol>" +
        '<p class="sub" style="margin-top:12px">Une fois installée, l\'application fonctionne sans connexion et apparaît dans « Ouvrir avec » / « Partager » pour vos PDF.</p>';
    openSheet("shInstall");
  };
  $("#btnInstallHint").onclick = run;
  return run;
}

