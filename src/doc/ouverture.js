/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { APP_VERSION } from "../core/entete.js";
import { S } from "../core/etat.js";
import { $, busy, toast, idle, lazy, pdfLib } from "../core/outils.js";
import { docPassword, openPdf, setDocPassword } from "../core/pdfjs.js";
import { readFormFields } from "./champs.js";
import { render } from "./rendu.js";
import { updateUndo } from "../edition/annulation.js";
import { fitWidth, setTool } from "../edition/outils.js";
import { updatePill } from "../init/demarrage.js";
import { ask, unlockFlow } from "../ui/dialogue.js";
import { Recents } from "../v31/recents.js";
import { Search } from "../v31/recherche.js";
import { Outline } from "../v48/signets.js";
import { Speak } from "../v48/voix.js";

/* ============================================================== ouverture */
export async function openFile(file) {
  if (!file) return false;
  if (!/\.pdf$/i.test(file.name || "") && file.type !== "application/pdf") {
    toast("Ce fichier n'est pas un PDF."); return false;
  }
  return openBytes(new Uint8Array(await file.arrayBuffer()), file.name || "document.pdf");
}

/* ouvre un PDF à partir de ses octets (fichier, document récent, scan, fusion…) */
/* le fichier contient-il « /Encrypt » ? (dictionnaire de chiffrement du PDF) */
function mayBeEncrypted(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), k = [47, 69, 110, 99, 114, 121, 112, 116];
  for (let i = b.indexOf(47); i >= 0 && i < b.length - 8; i = b.indexOf(47, i + 1)) {
    let j = 1; while (j < 8 && b[i + j] === k[j]) j++;
    if (j === 8) return true;
  }
  return false;
}
export async function openBytes(bytes, name, opt) {
  opt = opt || {};
  if (!opt.force && S.items.length && !(await ask("Ouvrir un autre document ?",
      "Les annotations non enregistrées du document actuel seront perdues.", null))) return false;
  /* PDF protégé : mot de passe, puis déchiffrement sur l'appareil */
  let lock = null;
  if (!opt.keepUndo) {
    let E = null;
    /* recherche rapide de « /Encrypt » : le module de déverrouillage (et pdf-lib) ne sont chargés que si besoin */
    try { if (mayBeEncrypted(bytes)) E = await (await lazy.deverrouillage()).Unlock.info(bytes); }
    catch (e) { if (/certificat/.test(e && e.message)) { toast("Ce PDF est protégé par certificat : " + e.message + ".", 6000); return false; } }
    if (E) {
      lock = await unlockFlow(bytes, E, name || "document.pdf");
      if (!lock) return false;
      bytes = lock.bytes;
    }
  }
  busy(true, "Lecture du PDF…");
  try {
    const prevPwd = docPassword;
    setDocPassword(lock && lock.readOnly ? lock.pwd : null);
    let doc;
    try { doc = await openPdf(bytes.slice(0)); } catch (e) { setDocPassword(prevPwd); throw e; }
    if (S.doc) { try { S.doc.destroy(); } catch (e) {} }
    S.doc = doc;
    S.readOnly = !!(lock && lock.readOnly); S.perm = lock ? lock.P : -1;
    if (!opt.keepUndo) S.wasLocked = !!lock;
    document.body.classList.toggle("readonly", S.readOnly);
    S.bytes = bytes.slice(0);                      // copie intacte pour l'export
    S.name = name || "document.pdf";
    S.srcSize = bytes.length;
    S.items = []; S.fields = []; S.values = {}; S.sel = null; S.cur = 0;
    if (!opt.keepUndo) { S.undo = []; S.redo = []; }
    S.pending = null; setTool("select");
    S.wm = null;
    Search.reset();
    $("#empty").hidden = true;
    document.body.classList.add("has-doc");
    await buildPages();
    await readFormFields();
    if (!opt.keepUndo) { S.hf = null; S.clean = false; Speak.stop(); }
    await Outline.load();
    fitWidth(true);
    render();
    $("#btnSave").disabled = false; $("#btnShare").disabled = false;
    $("#pagePill").hidden = false;
    $("#docTitle").textContent = S.name.replace(/\.pdf$/i, "");
    updateSub();
    updatePill();
    updateUndo();
    document.title = S.name + " — LeSacAPDF";
    $("#viewer").scrollTo(0, 0);
    if (!opt.noRecent && !S.readOnly) Recents.addCurrent();
    idle(() => pdfLib().catch(() => {}));            /* pdf-lib prêt pour l'enregistrement */
    if (lock && lock.readOnly) toast("Ouvert en lecture seule : l'auteur de ce PDF en interdit la modification.", 6000);
    else if (lock) toast("Document déverrouillé. Il sera enregistré sans mot de passe, sauf si vous cochez « Protéger par un mot de passe ».", 6500);
    return true;
  } catch (e) {
    console.error(e);
    const pw = e && e.name === "PasswordException";
    toast(pw ? "Mot de passe refusé : ce PDF n'a pas pu être ouvert."
             : "Impossible d'ouvrir ce PDF : " + (e && e.message ? e.message : e), 6000);
    return false;
  } finally { busy(false); }
}

export function updateSub() {
  if (!S.doc) return;
  const n = S.doc.numPages;
  /* version en tête : la place est comptée quand un document est ouvert */
  let t = "v" + APP_VERSION + " · " + n + " page" + (n > 1 ? "s" : "");
  if (S.fields.length) t += " · " + S.fields.length + " champ" + (S.fields.length > 1 ? "s" : "");
  $("#docSub").textContent = t;
}

export async function buildPages() {
  S.pages = [];
  for (let i = 1; i <= S.doc.numPages; i++) {
    const page = await S.doc.getPage(i);
    const view = page.view.slice();                    // [x1,y1,x2,y2]
    const rot = ((page.rotate % 360) + 360) % 360;
    const vp = page.getViewport({ scale: 1, rotation: rot });
    S.pages.push({
      num: i, page, view, rot,
      pw: view[2] - view[0], ph: view[3] - view[1],
      dw: vp.width, dh: vp.height,
      el: null, canvas: null, layer: null, task: null
    });
  }
}

