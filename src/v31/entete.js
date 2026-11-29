/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
/* =====================================================================
   VERSION 3.1 — tampons, recherche, documents récents, impression,
   organiser / scinder / fusionner, scanner.
   ===================================================================== */
export const fmtDate = d => String(d.getDate()).padStart(2, "0") + "/" +
  String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
export const fmtTime = d => String(d.getHours()).padStart(2, "0") + "h" + String(d.getMinutes()).padStart(2, "0");

