/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { downscale } from "../bibliotheque/signatures.js";
import { S } from "../core/etat.js";
import { $, $$, esc, toast, uid, busy, lazy } from "../core/outils.js";
import { Docs } from "../doc/documents.js";
import { renderItems } from "../edition/annotations.js";
import { snapshot, updateUndo } from "../edition/annulation.js";
import { setTool } from "../edition/outils.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";
import { Search } from "../v31/recherche.js";
import { WM, WM_DEF, WM_PRESETS } from "../v4/filigrane.js";
import { HF } from "../v48/entetes.js";
import { Crop } from "../v48/recadrage.js";
import { Outline } from "../v48/signets.js";
import { Speak } from "../v48/voix.js";

/* ------------------------------------------------- branchements de la v4 */
export function initV4() {
  /* filigrane */
  const wmDraft = () => S.wmDraft || (S.wmDraft = Object.assign({}, WM_DEF, S.wm || {}));
  const wmSync = () => {
    const w = wmDraft();
    $$("#wmType button").forEach(b => b.classList.toggle("on", b.dataset.t === w.type));
    $$("#shWm .pane").forEach(p => p.classList.toggle("on", p.dataset.pane === w.type));
    $("#wmText").value = w.text; $("#wmFont").value = w.font; $("#wmBold").checked = w.bold;
    $("#wmSize").value = w.size; $("#wmFit").checked = w.fit; $("#wmOpacity").value = Math.round(w.opacity * 100);
    $("#wmPos").value = w.pos; $("#wmPages").value = w.pages; $("#wmScale").value = Math.round(w.scale * 100);
    $("#wmOpacityV").textContent = Math.round(w.opacity * 100) + " %";
    $("#wmSizeV").textContent = w.fit && (w.pos === "diag" || w.pos === "center") ? "auto" : w.size + " pt";
    $$("#wmColors .dot").forEach(d => d.classList.toggle("on", d.dataset.c === w.color));
    $$("#wmPresets button").forEach(b => b.classList.toggle("on", b.textContent === w.text));
    if (w.src) $("#wmImgPrev").src = w.src; else $("#wmImgPrev").removeAttribute("src");
  };
  const wmLive = () => { const w = wmDraft(); if (w.type === "image" && !w.src) { S.wm = null; } else S.wm = Object.assign({}, w); WM.render(); };
  WM.open = () => {
    if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; }
    setTool("select");
    S.wmPrev = S.wm ? Object.assign({}, S.wm) : null;
    S.wmDraft = Object.assign({}, WM_DEF, S.wm || {});
    wmSync(); wmLive();
    openSheet("shWm");
    $("#shWm")._onclose = () => { if (!S.wmKeep) { S.wm = S.wmPrev; WM.render(); } S.wmKeep = false; S.wmDraft = null; };
  };
  $("#wmPresets").innerHTML = WM_PRESETS.map(p => "<button>" + esc(p) + "</button>").join("");
  $$("#wmPresets button").forEach(b => b.onclick = () => { wmDraft().text = b.textContent; wmSync(); wmLive(); });
  $("#wmColors").innerHTML = ["#c0392b", "#111111", "#1d4ed8", "#7f8c8d", "#0a6b2f"].map(c =>
    '<button aria-label="Couleur"><span class="dot" data-c="' + c + '" style="background:' + c + '"></span></button>').join("");
  $$("#wmColors .dot").forEach(d => d.parentNode.onclick = () => { wmDraft().color = d.dataset.c; wmSync(); wmLive(); });
  $$("#wmType button").forEach(b => b.onclick = () => { wmDraft().type = b.dataset.t; wmSync(); wmLive(); });
  const bindIn = (id, fn) => $(id).addEventListener("input", e => { fn(e.target); wmSync(); wmLive(); });
  bindIn("#wmText", t => wmDraft().text = t.value || " ");
  bindIn("#wmFont", t => wmDraft().font = t.value);
  bindIn("#wmBold", t => wmDraft().bold = t.checked);
  bindIn("#wmSize", t => { wmDraft().size = +t.value; wmDraft().fit = false; });
  bindIn("#wmFit", t => wmDraft().fit = t.checked);
  bindIn("#wmOpacity", t => wmDraft().opacity = +t.value / 100);
  bindIn("#wmPos", t => wmDraft().pos = t.value);
  bindIn("#wmPages", t => wmDraft().pages = t.value);
  bindIn("#wmScale", t => wmDraft().scale = +t.value / 100);
  ["#wmFont", "#wmPos", "#wmPages", "#wmBold", "#wmFit"].forEach(id => $(id).addEventListener("change", () => { $(id).dispatchEvent(new Event("input")); }));
  $("#wmPick").onclick = () => $("#fileWm").click();
  $("#fileWm").onchange = e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    const rd = new FileReader();
    rd.onload = async () => {
      const src = await downscale(rd.result, 1600);
      const im = new Image(); im.onload = () => { const w = wmDraft(); w.src = src; w.ratio = im.height / im.width; w.type = "image"; wmSync(); wmLive(); };
      im.src = src;
    };
    rd.readAsDataURL(f);
  };
  $("#wmApply").onclick = () => {
    const w = wmDraft();
    if (w.type === "image" && !w.src) { toast("Choisissez d'abord une image."); return; }
    S.wm = Object.assign({}, w); S.wmKeep = true; closeSheet(); WM.render(); Docs.touch();
    toast("Filigrane appliqué : il sera intégré à l'enregistrement, au partage et à l'impression.", 3500);
  };
  $("#wmRemove").onclick = () => { S.wm = null; S.wmKeep = true; closeSheet(); WM.render(); Docs.touch(); toast("Filigrane retiré."); };

  /* censure */
  $("#searchRedact").onclick = () => {
    if (!Search.hits.length) { toast("Lancez d'abord une recherche."); return; }
    snapshot();
    let n = 0;
    for (const h of Search.hits) for (const r of h.rects) {
      S.items.push({ id: uid(), type: "redact", page: h.page, x: r.x - 1, y: r.y - 1, w: r.w + 2, h: r.h + 2, color: "#000000" }); n++;
    }
    renderItems(); updateUndo();
    toast(n + " zone" + (n > 1 ? "s" : "") + " censurée" + (n > 1 ? "s" : "") + ". La suppression devient définitive à l'enregistrement.", 4500);
  };

  /* chiffrement : afficher les champs */
  $("#encOn").onchange = e => { $("#encBox").hidden = !e.target.checked; if (e.target.checked) $("#encPwd").focus(); };

  /* conversion vers PDF */
  $("#convPick").onclick = () => $("#fileConv").click();
  $("#fileConv").onchange = e => { const f = Array.from(e.target.files); e.target.value = ""; busy(true, "Préparation de la conversion…"); lazy.conversion().then(m => m.Conv.run(f), er => { busy(false); toast(er.message); }); };
  $("#btnConvHome").onclick = () => openSheet("shConv");

  /* comparaison */
  $("#fileCmp").onchange = e => { const f = e.target.files[0]; e.target.value = ""; lazy.comparaison().then(m => m.Cmp.load(f)); };
  $("#cmpPick").onclick = () => $("#fileCmp").click();
  $("#cmpPrev").onclick = () => lazy.comparaison().then(m => m.Cmp.step(-1));
  $("#cmpNext").onclick = () => lazy.comparaison().then(m => m.Cmp.step(1));
  /* version 4.8 */
  $$("#shShapes [data-t], #shFields [data-t]").forEach(b => b.onclick = () => { closeSheet(); setTool(b.dataset.t); });
  ["hfHead", "hfHeadAl", "hfFoot", "hfFootAl", "hfNum", "hfNumAl", "hfStart", "hfSize", "hfSkip"].forEach(id => { $("#" + id).oninput = HF.read; $("#" + id).onchange = HF.read; });
  $("#hfOk").onclick = () => { HF.read(); closeSheet(); Docs.touch(); if (S.hf) toast("En-tête et pied de page appliqués à l'enregistrement."); };
  $("#hfOff").onclick = () => { S.hf = null; HF.render(); closeSheet(); Docs.touch(); toast("En-tête et pied de page retirés."); };
  $("#shHF")._onclose = () => {};
  $("#olAdd").onclick = () => Outline.add();
  $("#olDetect").onclick = () => Outline.detect();
  $("#privOk").onclick = () => { S.clean = $("#privOn").checked; closeSheet();
    toast(S.clean ? "Données cachées effacées à chaque enregistrement de ce document." : "Données cachées conservées.", 3500); };
  $("#saveClean").onchange = () => { S.clean = $("#saveClean").checked; };
  ["cropT", "cropB", "cropL", "cropR"].forEach(id => $("#" + id).oninput = Crop.show);
  $("#cropAuto").onclick = () => Crop.auto();
  $("#cropNone").onclick = () => Crop.apply(true);
  $("#cropOk").onclick = () => Crop.apply(false);
  $("#ttsPlay").onclick = () => Speak.toggle();
  $("#ttsNext").onclick = () => Speak.next();
  $("#ttsPrev").onclick = () => Speak.prev();
  $("#ttsRate").onclick = () => Speak.rate();
  $("#ttsStop").onclick = () => Speak.stop();
  $("#cmpListBtn").onclick = () => {
    const ul = $("#cmpList"), on = ul.hidden; ul.hidden = !on;
    $("#cmpListBtn").setAttribute("aria-pressed", on ? "true" : "false");
  };
  $$("#cmpMode button").forEach(b => b.onclick = () => {
    $$("#cmpMode button").forEach(x => x.classList.toggle("on", x === b));
    lazy.comparaison().then(({ Cmp }) => { Cmp.mode = b.dataset.m; if (Cmp.rows.length) Cmp.render(); });
  });
}

