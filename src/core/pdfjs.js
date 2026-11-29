/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { loadScript } from "./outils.js";

/* ------------------------------------------------------------- pdf.js
   Version 6.5 (à jour des correctifs de sécurité), chargée à la première
   ouverture d'un document. Repli automatique sur la version 3.11 pour les
   navigateurs trop anciens pour la version 6 (Safari < 18, Chrome < 125).  */
export let pdfjsLib = null, pdfjsOld = false, pdfjsP = null;
export let docPassword = null;     /* PDF chiffré ouvert en lecture seule (modification interdite par l'auteur) */
export function setDocPassword(v) { docPassword = v; }
export const absUrl = p => new URL(p, document.baseURI).href;
export function loadPdfjs(old) {
  if (!old) return import(absUrl("vendor/pdfjs/pdf.min.js")).then(m => {
    m.GlobalWorkerOptions.workerSrc = absUrl("vendor/pdfjs/pdf.worker.min.js"); return m; });
  return loadScript("vendor/pdfjs-3/pdf.min.js").then(() => {
    const m = window.pdfjsLib; m.GlobalWorkerOptions.workerSrc = "vendor/pdfjs-3/pdf.worker.min.js"; return m; });
}
/* copie des octets : pdf.js 6 transfère les données au worker (l'original deviendrait vide) */
export const pdfjsParams = (bytes, old) => {
  const data = new Uint8Array(bytes instanceof ArrayBuffer ? bytes.slice(0) : bytes);
  const p = old ? { data, isEvalSupported: false } : { data, isEvalSupported: false, wasmUrl: absUrl("vendor/pdfjs/wasm/") };
  if (docPassword != null) p.password = docPassword;
  return p;
};
export async function openPdf(bytes) {
  if (!pdfjsP) pdfjsP = loadPdfjs(false).catch(e => {
    console.warn("pdf.js 6 indisponible, repli sur la version 3.11 :", e && e.message);
    pdfjsOld = true; return loadPdfjs(true); });
  pdfjsLib = await pdfjsP;
  try { return await pdfjsLib.getDocument(pdfjsParams(bytes, pdfjsOld)).promise; }
  catch (e) {
    /* PDF protégé ou invalide : l'erreur concerne le fichier, pas le navigateur */
    if (pdfjsOld || /Password|InvalidPDF|MissingPDF/.test(e && e.name)) throw e;
    let old; try { old = await loadPdfjs(true); } catch (e2) { throw e; }
    const doc = await old.getDocument(pdfjsParams(bytes, true)).promise;
    console.warn("pdf.js 6 en échec sur ce navigateur, repli sur la version 3.11 :", e && e.message);
    pdfjsOld = true; pdfjsLib = old; pdfjsP = Promise.resolve(old);
    return doc;
  }
}

