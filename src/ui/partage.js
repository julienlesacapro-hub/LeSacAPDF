/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, busy, icon, toast } from "../core/outils.js";
import { observePages } from "../doc/rendu.js";
import { buildSmall, fmtMo } from "../export/allege.js";
import { buildVector } from "../export/vectoriel.js";
import { openSheet } from "./feuilles.js";

/* ------------------------------------------------ partage / enregistrement */
export function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
/* doit être appelé directement depuis un appui (exigence de Safari) */
export async function shareOrSave(blob, name, type) {
  try {
    const file = new File([blob], name, { type: type || blob.type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
      return "shared";
    }
  } catch (e) {
    if (e && e.name === "AbortError") return "aborted";
    console.warn("partage impossible :", e);
  }
  download(blob, name);
  toast("Fichier téléchargé : " + name, 4000);
  return "downloaded";
}

export async function makePdf(mode, targetBytes, gray) {
  busy(true, "Fabrication du PDF…");
  await new Promise(r => setTimeout(r, 30));
  try {
    let bytes, note = "";
    if (mode === "small") {
      const r = await buildSmall(targetBytes, gray);
      bytes = r.bytes;
      note = r.mode === "vector" ? "Déjà sous la limite : qualité d'origine conservée."
        : r.mode === "images" ? (r.info && r.info.count ? "Images allégées, texte net et sélectionnable." : "Texte net conservé.")
        : "Pages converties en images pour atteindre cette taille : texte non sélectionnable.";
    } else {
      bytes = await buildVector();
    }
    const trop = mode === "small" && bytes.length > targetBytes;
    if (trop) note = "Limite non atteinte (" + fmtMo(bytes.length) + ") : essayez les niveaux de gris ou une limite plus haute.";
    return { bytes, note };
  } finally {
    busy(false);
    if (S.doc && mode === "small") observePages();
  }
}

/* intent : "share" (bouton Partager) ou "save" (bouton Enregistrer) */
export function openSave(intent) {
  if (!S.doc) return;
  S.intent = intent === "share" ? "share" : "save";
  const share = S.intent === "share";
  syncFmt();
  $("#saveClean").checked = !!S.clean;
  $("#saveForm").hidden = false; $("#saveDone").hidden = true;
  $("#saveName").value = S.name.replace(/\.pdf$/i, "") + " - rempli";
  $("#saveSrc").textContent = S.pages.length + " page" + (S.pages.length > 1 ? "s" : "") +
    (S.srcSize ? " · " + fmtMo(S.srcSize) + " à l'origine" : "");
  syncSmall();
  openSheet("shSave");
}
/* écran « PDF prêt » : l'action demandée passe en premier */
export function setDoneMode(intent) {
  const sh = $("#doneShare"), dl = $("#doneDl"), save = intent === "save";
  sh.className = (save ? "ghost" : "primary") + " wide";
  dl.className = (save ? "primary" : "ghost") + " wide";
  sh.innerHTML = icon("share") + (save ? "Partager" : "Partager ou enregistrer");
  dl.innerHTML = icon("save") + (save ? "Enregistrer le fichier" : "Télécharger");
  if (save) sh.before(dl); else dl.before(sh);
}
/* format choisi : PDF (par défaut), image, Word, ODT ou texte */
export function curFmt() { const b = $("#saveFmt .on"); return b ? b.dataset.f : "pdf"; }
export function syncFmt() {
  const f = curFmt(), share = S.intent === "share";
  const label = { pdf: "le PDF", pdfa: "en PDF/A", img: "en image", docx: "en Word", odt: "en ODT", pptx: "en PowerPoint",
                  xlsx: "en Excel", txt: "en texte" }[f];
  $("#saveTitle").textContent = (share ? "Partager " : "Enregistrer ") + label;
  $("#saveGo").textContent = share ? "Préparer le partage" : (f === "pdf" ? "Créer le PDF" : "Créer le fichier");
  $("#pdfOpts").hidden = f !== "pdf";
  $("#imgOpts").hidden = f !== "img";
  $("#txtOpts").hidden = !(f === "docx" || f === "odt" || f === "txt");
  $("#txtImgRow").hidden = f === "txt";
  $("#pdfaOpts").hidden = f !== "pdfa";
  $("#pptOpts").hidden = f !== "pptx";
  $("#xlsxOpts").hidden = f !== "xlsx";
  $("#encRow").hidden = f !== "pdf";
  $("#cleanRow").hidden = f !== "pdf";
  $("#encBox").hidden = f !== "pdf" || !$("#encOn").checked;
  /* le nom saisi perd une éventuelle extension : elle est ajoutée selon le format */
  $("#saveName").value = $("#saveName").value.replace(/\.(pdf|png|jpe?g|docx|odt|txt|zip|pptx|xlsx)$/i, "");
}
export function syncSmall() {
  const small = $$('input[name=smode]').find(r => r.checked).value === "small";
  $("#smallOpts").classList.toggle("off", !small);
}

