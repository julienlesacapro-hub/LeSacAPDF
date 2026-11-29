/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, store } from "../core/outils.js";
import { PREF, Prof } from "../core/profils.js";
import { openBytes } from "../doc/ouverture.js";
import { Org } from "../pages/organiser.js";
import { Scan } from "../scanner/scanner.js";
import { ask } from "../ui/dialogue.js";
import { faireUnDon } from "../ui/dons.js";
import { closePanel, closeSheet, hidePanel, openSheet, panels } from "../ui/feuilles.js";
import { Recents } from "../v31/recents.js";
import { Search } from "../v31/recherche.js";
import { Stamps } from "../v31/tampons.js";

/* ------------------------------------------------- branchements de la v3.1 */
export function initV31() {
  /* recherche */
  $("#btnSearch").onclick = () => Search.open();
  let deb = null;
  $("#searchInput").addEventListener("input", e => { clearTimeout(deb); deb = setTimeout(() => Search.run(e.target.value), 350); });
  $("#searchInput").addEventListener("keydown", e => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault(); clearTimeout(deb);
      if (Search.q !== e.target.value) Search.run(e.target.value); else Search.step(e.shiftKey ? -1 : 1);
    }
    if (e.key === "Escape") Search.close();
  });
  $("#searchPrev").onclick = () => Search.step(-1);
  $("#searchNext").onclick = () => Search.step(1);
  $("#searchClose").onclick = () => Search.close();

  /* tampons */
  $("#stampDate").onchange = e => { PREF.stampDate = e.target.checked; Prof.savePref(); };
  $("#btnNewStamp").onclick = async () => {
    const t = await ask("Nouveau tampon", "Texte du tampon (ex. : « Certifié exact », « Remis en main propre »).", "");
    if (!t) return;
    const l = Stamps.custom(); l.push(t.slice(0, 60)); store.set(Prof.key("stamps"), l);
    Stamps.open();
  };

  /* organiser / scinder / fusionner */
  $("#orgFoot").addEventListener("click", e => { const b = e.target.closest("[data-o]"); if (b && !b.disabled) Org.action(b.dataset.o); });
  $("#orgAdd").onclick = () => $("#fileMerge").click();
  $("#orgAll").onclick = () => {
    Org.sel = Org.sel.length === Org.list.length ? [] : Org.list.map(e => e.id);
    Org.renderSel();
  };
  $("#fileMerge").onchange = e => {
    const files = Array.from(e.target.files); e.target.value = "";
    const go = () => Org.addFiles(files);
    if (!$("#pnOrg").classList.contains("on")) Org.start("merge").then(go); else go();
  };
  $("#pvPrev").onclick = () => Org.pvStep(-1);
  $("#pvNext").onclick = () => Org.pvStep(1);
  $("#pvSel").onclick = () => { Org.toggle(Org.pv); Org.paintPreview(); };
  $$("[data-pclose]").forEach(b => b.onclick = closePanel);

  /* scanner */
  $("#scCam").onclick = () => Scan.pick(true);
  $("#scGal").onclick = () => Scan.pick(false);
  ["#fileScan", "#fileScanGal"].forEach(id => $(id).onchange = e => {
    const files = Array.from(e.target.files); e.target.value = ""; Scan.addFiles(files);
  });
  $("#scFull").onclick = () => {
    const p = Scan.page(), w = p.src.width, h = p.src.height;
    p.q = [[0, 0], [w, 0], [w, h], [0, h]]; p.warp = null; Scan.poly();
  };
  $("#scCropOk").onclick = () => Scan.showFx();
  $("#scRecrop").onclick = () => Scan.showCrop();
  $("#scMore").onclick = () => $("#fileScan").click();
  $("#scDone").onclick = () => Scan.finish();
  $("#scRot").onclick = () => Scan.rotate();
  $("#scDel").onclick = () => Scan.remove();
  $$("#scFx button").forEach(b => b.onclick = async () => {
    const p = Scan.page(); p.fx = b.dataset.fx;
    $$("#scFx button").forEach(x => x.classList.toggle("on", x === b));
    await Scan.process(p); Scan.draw(p.out); Scan.strip();
  });
  let fxT = null;
  ["#scContrast", "#scBright"].forEach(id => $(id).addEventListener("input", () => {
    clearTimeout(fxT);
    fxT = setTimeout(async () => {
      const p = Scan.page(); if (!p) return;
      p.contrast = +$("#scContrast").value; p.bright = +$("#scBright").value;
      await Scan.process(p); Scan.draw(p.out); Scan.strip();
    }, 120);
  }));
  window.addEventListener("resize", () => {
    if (!$("#pnScan").classList.contains("on") || !Scan.page()) return;
    if (Scan.step === "crop") { Scan.draw(Scan.page().src); Scan.poly(); } else if (Scan.page().out) Scan.draw(Scan.page().out);
  });

  /* accueil */
  $("#btnDon").onclick = faireUnDon;
  $("#btnScanHome").onclick = () => openSheet("shScanSrc");
  $("#btnMergeHome").onclick = () => $("#fileMerge").click();

  /* résultat : ouvrir dans l'éditeur */
  $("#doneOpen").onclick = async () => {
    if (!S.out) return;
    const o = S.out;
    closeSheet();
    while (panels.length) hidePanel();
    await openBytes(o.bytes, o.name);
  };

  Recents.render();
}


