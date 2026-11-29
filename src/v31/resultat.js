/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $ } from "../core/outils.js";
import { fmtMo } from "../export/allege.js";
import { openSheet } from "../ui/feuilles.js";
import { setDoneMode } from "../ui/partage.js";
import { Recents } from "./recents.js";

/* ------------------------------------------- résultat d'une opération (PDF créé) */
export function showResult(bytes, name, info) {
  S.out = { bytes, name };
  if (!S.wasLocked) Recents.add(bytes, name);
  $("#doneName").textContent = name;
  $("#doneInfo").textContent = (info ? info + " · " : "") + fmtMo(bytes.length);
  $("#saveForm").hidden = true; $("#saveDone").hidden = false;
  $("#doneOpen").hidden = false;
  setDoneMode("share");
  openSheet("shSave");
}

