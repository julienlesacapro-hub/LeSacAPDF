/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { APP_VERSION } from "../core/entete.js";
import { Docs } from "../doc/documents.js";
import { $, esc } from "../core/outils.js";
import { ask } from "../ui/dialogue.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";

/* ================================================ versions et mises à jour
   Nouveautés affichées une fois après chaque mise à jour ; pendant
   l'utilisation, un bandeau propose de passer à la version téléchargée.     */
export const NEWS = {
  "5.0.1": ["Formulaires : tout ce qui est rempli est enregistré et imprimé tel qu'affiché — cases à cocher d'un même groupe, boutons radio, cases sans apparence, champs limités en nombre de caractères",
            "Champ limité (date ou numéro en cases) : la saisie est ajustée à l'écran (« 01/02/2024 » devient « 01022024 » dans 8 cases)",
            "Les zones de signature électronique ne proposent plus de texte qui disparaissait à l'enregistrement ; un formulaire qui en contient est désormais entièrement figé"],
  "5.0.0": ["Plusieurs PDF ouverts en même temps : chaque document a sa vignette dans le volet de gauche, qui s'élargit au survol de la souris ou d'un appui pour afficher les titres",
            "Chaque document garde ses annotations, ses champs remplis et son historique d'annulation ; une pastille signale les modifications non enregistrées",
            "Plusieurs PDF peuvent être choisis ou déposés d'un coup ; « Fermer ce document » dans le menu"],
  "4.9.0": ["Démarrage plus rapide : le code est découpé en modules et minifié, les fonctions lourdes (conversion, OCR, comparaison, exports) ne sont chargées que lorsqu'elles servent",
            "Compatibilité rétablie avec les iPhone sous iOS 16.3 ou antérieur"],
  "4.8.0": ["Commentaires et formes : notes, flèches, rectangles, lignes, lisibles dans Acrobat ; liste des commentaires",
            "En-têtes, pieds de page et numérotation des pages",
            "Signets et sommaire : lecture, création, détection automatique des titres",
            "Données cachées : auteur, logiciel, historique… effacés à l'enregistrement",
            "Lecture à voix haute, phrase par phrase",
            "Organiser : page blanche, recadrage, tout au format A4",
            "Création de champs de formulaire : texte, case à cocher, zone de signature"],
  "4.7.0": ["Fichier allégé : seules les images sont recompressées, le texte reste net et sélectionnable",
            "Diaporama : défilement automatique (3 s à 1 min par page), lecture en boucle, pointeur laser au doigt, chronomètre",
            "Comparaison mot par mot, avec la liste des différences « ancien → nouveau »"],
  "4.6.0": ["Ouverture des PDF protégés par un mot de passe (déchiffrés sur le téléphone)",
            "« Annuler » couvre aussi les champs de formulaire, la rotation et l'organisation des pages, et la reconnaissance du texte",
            "Numéro de version affiché sous le titre et en bas de l'accueil ; avis de mise à jour"],
  "4.5.0": ["Texte sélectionnable et cherchable dans les PDF convertis (Word, ODT, PowerPoint, Excel, HTML)",
            "Reconnaissance du texte (OCR) des scans et des images, sur le téléphone"],
  "4.4.0": ["Sécurité renforcée : pdf.js à jour, politique de sécurité du contenu",
            "Signatures conservées sans limite de place"]
};
/* réglages présents avant ce lancement (lu avant que le démarrage n'en crée) */
export const HAD_DATA = (() => { try { return localStorage.getItem("pdfed.profiles") !== null; } catch (e) { return false; } })();
export const verNum = v => String(v || "0").split(".").map(Number).reduce((a, x) => a * 1000 + (x || 0), 0);
export function showNews() {
  let last = null;
  try { last = localStorage.getItem("pdfed.lastVersion"); } catch (e) {}
  try { localStorage.setItem("pdfed.lastVersion", APP_VERSION); } catch (e) {}
  if (last === APP_VERSION) return;
  /* première installation : rien à annoncer ; version antérieure à 4.6 : aucune trace, mais des réglages existent */
  if (!last && !HAD_DATA) return;
  const vers = Object.keys(NEWS).filter(v => verNum(v) > verNum(last || "4.5.0") && verNum(v) <= verNum(APP_VERSION))
    .sort((a, b) => verNum(b) - verNum(a));
  $("#newsTitle").textContent = "LeSacAPDF a été mis à jour";
  $("#newsSub").textContent = (last ? "Version " + last + " → " : "Nouvelle version : ") + "version " + APP_VERSION + ".";
  $("#newsList").innerHTML = vers.map(v => "<h3>Version " + esc(v) + "</h3><ul>" + NEWS[v].map(x => "<li>" + esc(x) + "</li>").join("") + "</ul>").join("");
  $("#newsOk").onclick = () => closeSheet();
  setTimeout(() => openSheet("shNews"), 400);
}
export function watchUpdates(reg) {
  /* page déjà servie par une version précédente : sinon c'est la première installation */
  const hadController = !!navigator.serviceWorker.controller;
  const check = () => { try { reg.update().catch(() => {}); } catch (e) {} };
  setInterval(check, 60 * 60 * 1000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
  const offer = () => {
    if (!hadController || watchUpdates.shown) return;
    watchUpdates.shown = true;
    $("#updBar").hidden = false;
  };
  reg.addEventListener("updatefound", () => {
    const w = reg.installing; if (!w) return;
    w.addEventListener("statechange", () => { if (w.state === "installed" || w.state === "activated") offer(); });
  });
  $("#updLater").onclick = () => { $("#updBar").hidden = true; };
  $("#updGo").onclick = async () => {
    if (Docs.anyDirty() && !(await ask("Mettre à jour maintenant ?",
        "L'application va redémarrer : les modifications non enregistrées des documents ouverts seront perdues.", null))) return;
    location.reload();
  };
}

