/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, busy, toast, lazy } from "../core/outils.js";
import { closeSheet, openSheet } from "./feuilles.js";

/* ------------------------------------------- petite boîte de dialogue */
export function ask(title, sub, value, opts) {
  opts = opts || {};
  return new Promise(res => {
    const sh = $("#shAsk"), inp = $("#askInput");
    inp.type = opts.password ? "password" : "text";
    inp.placeholder = opts.placeholder || "";
    $("#askCancel").textContent = opts.cancel || "Annuler";
    $("#askTitle").textContent = title;
    $("#askSub").textContent = sub || "";
    $("#askSub").hidden = !sub;
    inp.hidden = value === null;
    inp.value = value || "";
    $("#askOk").textContent = value === null ? "Confirmer" : "Valider";
    let done = false;
    const finish = v => { if (done) return; done = true; res(v); };
    sh._onclose = () => finish(null);
    openSheet("shAsk");
    if (value !== null) { inp.focus(); try { inp.select(); } catch (e) {} }
    $("#askOk").onclick = () => { const v = value === null ? true : opts.password ? inp.value : inp.value.trim(); finish(v); closeSheet(); };
    $("#askCancel").onclick = () => closeSheet();
    inp.onkeydown = e => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); $("#askOk").click(); }
    };
  });
}

/* --- déverrouillage d'un PDF protégé : { bytes, readOnly, pwd, P } ou null (abandon) */
export async function unlockFlow(bytes, E, name) {
  if (!window.crypto || !crypto.subtle) { toast("Déverrouillage impossible : connexion non sécurisée (https requis).", 6000); return null; }
  const { Unlock } = await lazy.deverrouillage();
  let pw = "", k = await Unlock.key(E, ""), wrong = false;
  while (!k) {
    pw = await ask("Document protégé", (wrong ? "Mot de passe incorrect. " : "") + "Saisissez le mot de passe de « " + name +
      " ». Il reste sur ce téléphone.", "", { password: true, placeholder: "Mot de passe" });
    if (pw === null) return null;
    busy(true, "Vérification du mot de passe…");
    try { k = await Unlock.key(E, pw); } finally { busy(false); }
    wrong = !k;
  }
  /* l'auteur interdit la modification : mot de passe propriétaire, sinon lecture seule */
  if (!k.owner && !Unlock.canEdit(E)) {
    wrong = false;
    for (;;) {
      const po = await ask("Modification interdite par l'auteur", (wrong ? "Mot de passe propriétaire incorrect. " : "") +
        "Ce PDF peut être lu, mais son auteur en interdit la modification. Saisissez le mot de passe propriétaire pour le modifier.",
        "", { password: true, cancel: "Lire seulement", placeholder: "Mot de passe propriétaire" });
      if (po === null) return { bytes, readOnly: true, pwd: pw, P: E.P };
      busy(true, "Vérification du mot de passe…");
      let k2; try { k2 = await Unlock.key(E, po); } finally { busy(false); }
      if (k2 && k2.owner) { k = k2; break; }
      wrong = true;
    }
  }
  busy(true, "Déverrouillage du document…");
  try { return { bytes: new Uint8Array(await Unlock.decrypt(bytes, E, k.key)), readOnly: false, P: E.P }; }
  catch (e) { console.error(e); toast("Déverrouillage impossible : " + (e && e.message ? e.message : e), 6000); return null; }
  finally { busy(false); }
}
/* document en lecture seule : toute modification est refusée */
export function roBlock() {
  if (!S.readOnly) return false;
  toast("Lecture seule : l'auteur de ce PDF en interdit la modification (mot de passe propriétaire requis).", 4500);
  return true;
}

