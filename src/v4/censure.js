/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { busy, isIOS, pdfLib } from "../core/outils.js";
import { openPdf } from "../core/pdfjs.js";
import { yieldUI } from "../export/allege.js";
import { pruneDangling } from "../export/vectoriel.js";

/* ======================================================== censure définitive
   Les pages qui portent une zone censurée sont remplacées par une image où
   les zones sont noircies : le texte et les images d'origine disparaissent
   réellement (vérifiable : le texte n'est plus extractible). */
export const hasRedactions = () => S.items.some(it => it.type === "redact");
export async function burnRedactions(bytes) {
  const pagesIdx = [...new Set(S.items.filter(it => it.type === "redact").map(it => it.page))].sort((a, b) => a - b);
  if (!pagesIdx.length) return bytes;
  const L = (await pdfLib());
  const src = await openPdf(bytes.slice(0));
  const doc = await L.PDFDocument.load(bytes, { updateMetadata: false });
  const cv = document.createElement("canvas"), cx = cv.getContext("2d", { alpha: false });
  try {
    for (const i of pagesIdx) {
      busy(true, "Censure définitive — page " + (i + 1) + "…");
      await yieldUI();
      const pg = await src.getPage(i + 1);
      const base = pg.getViewport({ scale: 1 });
      let k = 200 / 72;
      const cap = isIOS ? 9e6 : 16e6;
      if (base.width * base.height * k * k > cap) k = Math.sqrt(cap / (base.width * base.height));
      const vp = pg.getViewport({ scale: k });
      cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
      await pg.render({ canvasContext: cx, viewport: vp, intent: "print" }).promise;
      /* sécurité : les zones sont repeintes en noir sur l'image, quoi qu'il arrive au rendu */
      cx.fillStyle = "#000";
      for (const it of S.items.filter(x => x.type === "redact" && x.page === i))
        cx.fillRect(it.x * k - 1, it.y * k - 1, it.w * k + 2, it.h * k + 2);
      const blob = await new Promise(r => cv.toBlob(r, "image/jpeg", 0.92));
      const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      doc.removePage(i);
      const np = doc.insertPage(i, [base.width, base.height]);
      np.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
      pg.cleanup();
    }
    await doc.flush();            /* les images sont réellement écrites avant le nettoyage */
    pruneDangling(doc);
    return await doc.save({ useObjectStreams: false });
  } finally { cv.width = cv.height = 1; try { await src.destroy(); } catch (e) {} busy(false); }
}

