/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { openFile } from "../doc/ouverture.js";

/* -------------------------------------------- fichiers reçus d'autres apps */
export async function receiveShared() {
  /* Android : PDF partagé vers l'application (Web Share Target) */
  if (/[?&]shared=1/.test(location.search) && "caches" in window) {
    try {
      const c = await caches.open("sac-shared");
      const r = await c.match("shared-file");
      if (r) {
        const blob = await r.blob();
        const name = decodeURIComponent(r.headers.get("X-Name") || "document.pdf");
        await c.delete("shared-file");
        openFile(new File([blob], name, { type: "application/pdf" }));
      }
    } catch (e) { console.warn(e); }
    history.replaceState(null, "", location.pathname);
  }
  /* « Ouvrir avec » (File Handling API, ordinateur) */
  if ("launchQueue" in window) {
    window.launchQueue.setConsumer(async params => {
      if (!params.files || !params.files.length) return;
      openFile(await params.files[0].getFile());
    });
  }
}

