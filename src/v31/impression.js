/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, busy, isIOS, toast } from "../core/outils.js";
import { openPdf } from "../core/pdfjs.js";
import { buildVector } from "../export/vectoriel.js";
import { closeSheet, curSheet } from "../ui/feuilles.js";

/* --------------------------------------------------------------- impression
   Les pages (annotations comprises) sont converties en images et imprimées
   via la boîte d'impression du téléphone : fonctionne sur iPhone et Android. */
export let printUrls = [];
export function clearPrint() {
  printUrls.forEach(u => URL.revokeObjectURL(u)); printUrls = [];
  $("#printArea").innerHTML = "";
}
window.addEventListener("afterprint", () => setTimeout(clearPrint, 500));
export async function printDoc() {
  if (!S.doc) return;
  if (curSheet) closeSheet();
  busy(true, "Préparation de l'impression…");
  let doc = null;
  try {
    clearPrint();
    const bytes = await buildVector();
    doc = await openPdf(bytes);
    const area = $("#printArea"), cv = document.createElement("canvas"), cx = cv.getContext("2d", { alpha: false });
    const dpi = isIOS ? 130 : 150;
    for (let i = 1; i <= doc.numPages; i++) {
      busy(true, "Préparation de l'impression — page " + i + " sur " + doc.numPages + "…");
      const pg = await doc.getPage(i);
      const vp = pg.getViewport({ scale: dpi / 72 });
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: cx, viewport: vp, intent: "print" }).promise;
      const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.92));
      const url = URL.createObjectURL(blob); printUrls.push(url);
      const img = new Image(); img.src = url; img.alt = "";
      area.appendChild(img);
      try { await img.decode(); } catch (e) {}
      pg.cleanup();
    }
    cv.width = cv.height = 1;
    busy(false);
    await new Promise(r => setTimeout(r, 60));
    window.print();
  } catch (e) {
    console.error(e);
    busy(false);
    toast("Impression impossible : " + e.message, 5000);
  } finally {
    if (doc) { try { doc.destroy(); } catch (e) {} }
  }
}

