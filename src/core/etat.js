/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
/* ---------------------------------------------------------------- état */
export const S = {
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
  out: null           // dernier PDF fabriqué {bytes,name}
};

