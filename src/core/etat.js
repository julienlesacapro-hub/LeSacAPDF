/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
/* ---------------------------------------------------------------- état */
/* état du document actif (un seul objet, partagé par tous les modules) ;
   depuis la 5.0, les autres documents ouverts sont mis de côté par doc/documents.js */
const DEFAULTS = () => ({
  doc: null,          // document pdf.js
  bytes: null,        // copie des octets d'origine (pour pdf-lib)
  name: "document.pdf",
  pages: [],          // {num,view,rot,pw,ph,dw,dh,el,canvas,layer,page,task}
  scale: 1,
  tool: "select",
  items: [],          // annotations
  fields: [],         // champs AcroForm détectés
  values: {},         // valeurs saisies dans les champs AcroForm
  sel: null,
  pending: null,      // élément en attente de placement (signature, image, texte)
  undo: [], redo: [],
  cur: 0,             // page courante (index)
  out: null,          // dernier PDF fabriqué {bytes,name}
  dirty: false        // modifications non enregistrées
});
export const S = DEFAULTS();
/* remise à zéro sans changer d'objet (les modules gardent leur référence à S) */
export function resetState() {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, DEFAULTS());
}

