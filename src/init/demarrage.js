/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { Sigs, downscale, initSigSheet } from "../bibliotheque/signatures.js";
import { Snips } from "../bibliotheque/textes.js";
import { APP_VERSION } from "../core/entete.js";
import { S } from "../core/etat.js";
import { $, $$, KV, busy, clamp, store, toast, lazy, pdfLib } from "../core/outils.js";
import { pdfjsLib } from "../core/pdfjs.js";
import { PREF, Prof } from "../core/profils.js";
import { Show, initShow } from "../diaporama/diaporama.js";
import { Docs, Rail } from "../doc/documents.js";
import { openFile } from "../doc/ouverture.js";
import { buildThumbs, repaintAll } from "../doc/rendu.js";
import { renderItems } from "../edition/annotations.js";
import { addItem, getSel, redo, removeItem, select, snapshot, undo } from "../edition/annulation.js";
import { ctxAction } from "../edition/barre.js";
import { setPending } from "../edition/interactions.js";
import { fitWidth, setScale, setTool } from "../edition/outils.js";
import { initPinch } from "../edition/pincer.js";
import { textOk } from "../edition/texte.js";
import { Mo, fmtMo } from "../export/allege.js";
import { makeExport, saveFiles, shareFiles } from "../export/formats.js";
import { buildVector } from "../export/vectoriel.js";
import { initV31 } from "./v31.js";
import { initV4 } from "./v4.js";
import { showNews, watchUpdates } from "./versions.js";
import { Org } from "../pages/organiser.js";
import { encryptPdf } from "../securite/chiffrement.js";
import { initKeyboard } from "../ui/clavier.js";
import { ask, roBlock } from "../ui/dialogue.js";
import { faireUnDon } from "../ui/dons.js";
import { bindSheetDrag, closeSheet, curSheet, openSheet } from "../ui/feuilles.js";
import { initInstall } from "../ui/installation.js";
import { curFmt, download, makePdf, openSave, setDoneMode, shareOrSave, syncFmt, syncSmall } from "../ui/partage.js";
import { receiveShared } from "../ui/partage-recu.js";
import { printDoc } from "../v31/impression.js";
import { Recents } from "../v31/recents.js";
import { Search } from "../v31/recherche.js";
import { Stamps } from "../v31/tampons.js";
import { WM } from "../v4/filigrane.js";
import { Comments } from "../v48/commentaires.js";
import { HF } from "../v48/entetes.js";
import { Outline } from "../v48/signets.js";
import { Speak } from "../v48/voix.js";

/* ============================================================== démarrage */
export function init() {
  $("#appVer").textContent = "version " + APP_VERSION;
  $$(".ver").forEach(e => e.textContent = "version " + APP_VERSION);
  initV31();
  initV4();
  initShow();
  Prof.init();
  /* signatures : chargement depuis IndexedDB (et migration), puis affichage */
  window.__appStore = store;                                       /* accès pour les tests */
  window.__pdfjsVersion = () => pdfjsLib && pdfjsLib.version;
  window.__docBytes = () => S.bytes ? Array.from(S.bytes) : null;
  window.__buildVector = () => buildVector();
  window.__pdfLib = pdfLib;                                        /* tests : pdf-lib à la demande */
  if (!/[?&]shared=1/.test(location.search)) showNews();
  window.__storeReady = KV.load().then(() => { Sigs.render(); Prof.render(); },
    e => console.warn("IndexedDB :", e && e.message));
  initSigSheet();
  initPinch();
  initKeyboard();
  const install = initInstall();
  $$(".sheet").forEach(bindSheetDrag);
  $("#scrim").onclick = closeSheet;
  $$("[data-close]").forEach(b => b.onclick = closeSheet);

  /* ouverture */
  const pick = () => $("#filePdf").click();
  $("#btnOpen2").onclick = pick;
  $("#btnHome").onclick = () => { if (!S.doc) pick(); else $("#viewer").scrollTo({ top: 0, behavior: "smooth" }); };
  /* version 5.0 : plusieurs PDF choisis d'un coup s'ouvrent chacun dans le volet de gauche */
  $("#filePdf").onchange = async e => {
    const fs = Array.from(e.target.files); e.target.value = "";
    for (const f of fs) await openFile(f);
  };
  Rail.init(pick);

  /* outils */
  $$(".tool[data-tool]").forEach(b => b.onclick = () => {
    if (!S.doc && b.dataset.tool !== "select") { toast("Ouvrez d'abord un PDF."); return; }
    setTool(S.tool === b.dataset.tool && b.dataset.tool !== "select" ? "select" : b.dataset.tool);
  });
  const dateStr = d => String(d.getDate()).padStart(2, "0") + "/" +
    String(d.getMonth() + 1).padStart(2, "0") + "/" + d.getFullYear();
  const heureStr = d => String(d.getHours()).padStart(2, "0") + "h" +
    String(d.getMinutes()).padStart(2, "0");
  const acts = {
    sign() {
      if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; }
      setTool("select");
      if (!Sigs.all().length) Sigs.openNew(); else openSheet("shSigs");
    },
    date() { setPending({ kind: "text", text: dateStr(new Date()) }, "Touchez l'endroit où placer la date"); },
    image() { if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; } $("#fileImg").click(); },
    snips() { setTool("select"); openSheet("shSnips"); },
    shapes() { if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; } setTool("select"); openSheet("shShapes"); },
    fields() { if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; } setTool("select"); openSheet("shFields"); },
    stamp() { Stamps.open(); },
    wm() { WM.open(); }
  };
  $$(".tool[data-act]").forEach(b => b.onclick = () => { if (roBlock()) return; acts[b.dataset.act](); });
  $("#hintDone").onclick = () => setTool("select");
  $("#btnNewSnip").onclick = () => Snips.openNew();
  $("#txtOk").onclick = textOk;
  $("#txtArea").addEventListener("keydown", e => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); textOk(); }
  });

  $("#ctxBar").addEventListener("click", e => {
    const b = e.target.closest("[data-a]"); if (b) ctxAction(b.dataset.a, b);
  });

  $("#btnUndo").onclick = undo;
  $("#btnRedo").onclick = redo;

  /* image */
  $("#fileImg").onchange = e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    const rd = new FileReader();
    rd.onload = async () => {
      const src = await downscale(rd.result, 2000);
      const im = new Image();
      im.onload = () => {
        const w = Math.min(220, im.width);
        setPending({ kind: "image", src, w, ratio: im.height / im.width }, "Touchez l'endroit où placer l'image");
      };
      im.onerror = () => toast("Format d'image non pris en charge.");
      im.src = src;
    };
    rd.readAsDataURL(f);
  };

  /* menu */
  $("#btnMenu").onclick = () => {
    $$("#shMenu .needdoc").forEach(b => b.disabled = !S.doc);
    $("#menuProf").textContent = Prof.name();
    openSheet("shMenu");
  };
  const menu = {
    open() { closeSheet(); pick(); },
    closedoc() { closeSheet(); if (Docs.active) Docs.close(Docs.active); },
    pages() { buildThumbs(); openSheet("shPages"); },
    show() { closeSheet(); setTimeout(() => Show.start(0), 50); },
    rotate() {
      closeSheet();
      const p = S.pages[S.cur]; if (!p) return;
      if (S.items.some(i => i.page === S.cur)) {
        toast("Faites pivoter la page avant d'y ajouter des annotations.", 3500); return;
      }
      snapshot(true);
      p.rot = (p.rot + 90) % 360;
      const vp = p.page.getViewport({ scale: 1, rotation: p.rot });
      p.dw = vp.width; p.dh = vp.height;
      S.fields.filter(f => f.page === S.cur).length && toast("Les champs de cette page restent à leur position d'origine.");
      repaintAll();
    },
    fit() { closeSheet(); fitWidth(); },
    redo() { closeSheet(); redo(); },
    recents() { Recents.render(); openSheet("shRecents"); },
    scan() { openSheet("shScanSrc"); },
    organize() { closeSheet(); Org.start("organize"); },
    split() { closeSheet(); Org.start("split"); },
    merge() {
      closeSheet();
      if (S.doc) { Org.start("merge"); toast("Ajoutez les PDF à fusionner avec « + PDF ».", 3500); }
      else $("#fileMerge").click();
    },
    search() { closeSheet(); Search.open(); },
    print() { printDoc(); },
    convert() { $("#convOcr").checked = PREF.convOcr !== false; openSheet("shConv"); },
    ocr() { closeSheet(); lazy.conversion().then(m => m.ocrCurrent()); },
    comments() { closeSheet(); Comments.open(); },
    outline() { Outline.open(); },
    hf() { HF.open(); },
    privacy() { closeSheet(); lazy.confidentialite().then(m => m.Privacy.open()); },
    speak() {
      closeSheet();
      /* iPhone : la synthèse doit démarrer dans le geste de l'utilisateur */
      try { if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(" ")); } catch (e) {}
      Speak.start(S.cur);
    },
    compare() { closeSheet(); lazy.comparaison().then(m => m.Cmp.start()); },
    wm() { WM.open(); },
    redact() { closeSheet(); setTool("redact"); },
    encrypt() {
      closeSheet(); setTool("select"); select(null);
      setTimeout(() => {
        $$("#saveFmt button").forEach(x => x.classList.toggle("on", x.dataset.f === "pdf"));
        $("#encOn").checked = true;
        openSave("save");
        $("#encBox").hidden = false;
      }, 320);
    },
    don() { closeSheet(); faireUnDon(); },
    time() { closeSheet(); setPending({ kind: "text", text: heureStr(new Date()) }, "Touchez l'endroit où placer l'heure"); },
    datetime() {
      closeSheet(); const d = new Date();
      setPending({ kind: "text", text: dateStr(d) + " à " + heureStr(d) }, "Touchez l'endroit où placer la date et l'heure");
    },
    library() { openSheet("shLibrary"); },
    profiles() { Prof.render(); openSheet("shProfiles"); },
    backup() { openSheet("shBackup"); },
    install() { install(); },
    help() { openSheet("shHelp"); }
  };
  /* lecture seule : actions qui modifient le document */
  ["organize", "split", "ocr", "wm", "redact", "encrypt", "time", "datetime", "rotate", "hf", "outline", "privacy"].forEach(k => {
    const f = menu[k]; menu[k] = () => { if (roBlock()) { closeSheet(); return; } f(); };
  });
  { const f = menu.merge; menu.merge = () => { if (S.doc && roBlock()) { closeSheet(); return; } f(); }; }
  { const f = menu.print; menu.print = () => { if (S.readOnly && !(S.perm & 4)) { closeSheet(); toast("L'auteur de ce PDF en interdit l'impression."); return; } f(); }; }
  $$("#shMenu [data-m]").forEach(b => b.onclick = () => menu[b.dataset.m]());
  $$("#shLibrary [data-go]").forEach(b => b.onclick = () => {
    if (b.dataset.go === "newsig") Sigs.openNew(); else Snips.openNew();
  });
  $("#pagePill").onclick = menu.pages;

  /* utilisateurs */
  $("#profAdd").onclick = async () => {
    const n = await ask("Nouvel utilisateur", "Il démarre avec une bibliothèque vide.", "");
    if (n) { Prof.add(n); toast("Utilisateur créé : " + n); }
  };
  $("#profRen").onclick = async () => {
    const n = await ask("Renommer", "", Prof.name());
    if (n) Prof.rename(n);
  };
  $("#profDel").onclick = async () => {
    const ok = await ask("Supprimer « " + Prof.name() + " » ?",
      "Ses signatures et textes seront définitivement effacés de cet appareil.", null);
    if (ok) Prof.remove();
  };
  $("#profExp").onclick = () => Prof.exportAll();
  $("#profImp").onclick = () => $("#fileConf").click();
  $("#fileConf").onchange = e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    const rd = new FileReader();
    rd.onload = () => { closeSheet(); Prof.importAll(rd.result); };
    rd.readAsText(f);
  };
  $("#chkFlatten").onchange = e => { PREF.flatten = e.target.checked; Prof.savePref(); };

  /* enregistrement / partage */
  $("#btnSave").onclick = () => { if (roBlock()) return; setTool("select"); select(null); openSave("save"); };
  $("#btnShare").onclick = () => { if (roBlock()) return; setTool("select"); select(null); openSave("share"); };
  $("#btnPrint").onclick = () => printDoc();
  $$('input[name=smode]').forEach(r => r.onchange = syncSmall);
  $$("#saveFmt button").forEach(b => b.onclick = () => {
    $$("#saveFmt button").forEach(x => x.classList.toggle("on", x === b)); syncFmt();
  });
  $("#saveGo").onclick = async () => {
    const mode = $$('input[name=smode]').find(r => r.checked).value;
    const fmt = curFmt();
    const base = $("#saveName").value.trim().replace(/[\\/:*?"<>|]+/g, "-").replace(/\.(pdf|png|jpe?g|docx|odt|txt|zip)$/i, "") || "document";
    if (fmt !== "pdf") {
      document.activeElement && document.activeElement.blur && document.activeElement.blur();
      try {
        const r = await makeExport(fmt, base, {
          imgType: $$('input[name=imgType]').find(x => x.checked).value, dpi: +$("#imgDpi").value,
          withImages: $("#txtImages").checked, pptMode: $$('input[name=pptMode]').find(x => x.checked).value,
          pdfaLevel: $$('input[name=pdfaLevel]').find(x => x.checked).value });
        S.out = { files: r.files, name: r.files.length > 1 ? base + " - images.zip" : r.files[0].name };
        $("#doneName").textContent = r.files.length > 1 ? r.files.length + " images · " + base : r.files[0].name;
        $("#doneInfo").textContent = "Prêt · " + r.info;
        $("#saveForm").hidden = true; $("#saveDone").hidden = false;
        $("#doneOpen").hidden = true;
        setDoneMode(S.intent);
        $("#shSave").scrollTop = 0;
        if (r.empty) toast("Aucun texte trouvé : ce PDF est probablement scanné.", 5000);
      } catch (e) {
        console.error(e);
        toast("Échec de l'export : " + e.message, 7000);
      }
      return;
    }
    const nm = base + ".pdf";
    const enc = $("#encOn").checked ? $("#encPwd").value : "";
    if ($("#encOn").checked) {
      if (enc.length < 4) { toast("Choisissez un mot de passe d'au moins 4 caractères."); $("#encPwd").focus(); return; }
      if (enc !== $("#encPwd2").value) { toast("Les deux mots de passe ne correspondent pas."); $("#encPwd2").focus(); return; }
    }
    const cible = Math.max(0.2, parseFloat(String($("#saveTarget").value).replace(",", ".")) || 5) * Mo;
    const gris = $("#saveGray").checked;
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
    try {
      const r = await makePdf(mode, cible, gris);
      if (S.clean) { busy(true, "Effacement des données cachées…"); try { r.bytes = await (await lazy.confidentialite()).Privacy.clean(r.bytes); } finally { busy(false); } }
      if (enc) {
        busy(true, "Chiffrement AES-256…");
        try { r.bytes = await encryptPdf(r.bytes, enc); } finally { busy(false); }
        r.note = (r.note ? r.note + " · " : "") + "protégé par mot de passe (AES-256)";
      }
      S.out = { whole: true, bytes: r.bytes, name: nm, files: [{ name: nm, blob: new Blob([r.bytes], { type: "application/pdf" }), type: "application/pdf" }] };
      $("#doneName").textContent = nm;
      $("#doneInfo").textContent = "PDF prêt · " + fmtMo(r.bytes.length) + (r.note ? " · " + r.note : "");
      $("#saveForm").hidden = true; $("#saveDone").hidden = false;
      $("#doneOpen").hidden = true;
      setDoneMode(S.intent);
      if (!enc && !S.wasLocked) Recents.add(r.bytes, nm);   /* document déverrouillé : pas de copie en clair */
      $("#shSave").scrollTop = 0;
    } catch (e) {
      console.error(e);
      toast("Échec : " + e.message + " — essayez « Fichier allégé ».", 7000);
    }
  };
  $("#doneShare").onclick = async () => {
    if (!S.out) return;
    if (!S.out.bytes) { const r = await shareFiles(S.out.files); if (r === "shared") toast("Partagé."); return; }
    const r = await shareOrSave(new Blob([S.out.bytes], { type: "application/pdf" }), S.out.name, "application/pdf");
    if (r === "shared") toast("Document partagé.");
    if (r !== "aborted" && S.out.whole) Docs.saved();
  };
  $("#doneDl").onclick = async () => {
    if (!S.out) return;
    if (!S.out.bytes) { saveFiles(S.out.files, S.out.name); return; }
    const blob = new Blob([S.out.bytes], { type: "application/pdf" });
    if (typeof window.showSaveFilePicker === "function") {
      try {
        const h = await window.showSaveFilePicker({ suggestedName: S.out.name,
          types: [{ description: "Document PDF", accept: { "application/pdf": [".pdf"] } }] });
        const w = await h.createWritable(); await w.write(blob); await w.close();
        if (S.out.whole) Docs.saved();
        toast("Enregistré : " + h.name); return;
      } catch (e) { if (e && e.name === "AbortError") return; }
    }
    download(blob, S.out.name);
    if (S.out.whole) Docs.saved();
    toast("Fichier téléchargé : " + S.out.name, 4000);
  };
  $("#doneClose").onclick = closeSheet;

  /* glisser-déposer (tablette / ordinateur) */
  const vw = $("#viewer");
  ["dragenter", "dragover"].forEach(ev => vw.addEventListener(ev, e => { e.preventDefault(); vw.classList.add("drag"); }));
  ["dragleave", "drop"].forEach(ev => vw.addEventListener(ev, e => {
    e.preventDefault();
    if (ev === "dragleave" && vw.contains(e.relatedTarget)) return;
    vw.classList.remove("drag");
  }));
  vw.addEventListener("drop", async e => {
    const all = Array.from(e.dataTransfer.files), f = all[0]; if (!f) return;
    const pdfs = all.filter(x => /\.pdf$/i.test(x.name || "") || x.type === "application/pdf");
    if (pdfs.length > 1) { for (const x of pdfs) await openFile(x); return; }
    if (/^image\//.test(f.type) && S.doc) {
      const rd = new FileReader();
      rd.onload = () => {
        const im = new Image();
        im.onload = () => {
          const pageEl = e.target.closest(".page");
          const p = pageEl ? S.pages[+pageEl.dataset.page - 1] : S.pages[S.cur];
          const r = p.layer.getBoundingClientRect();
          const w = Math.min(220, im.width);
          const h = w * im.height / im.width;
          addItem({ type: "image", page: p.num - 1,
            x: clamp((e.clientX - r.left) / S.scale - w / 2, 0, p.dw - w),
            y: clamp((e.clientY - r.top) / S.scale - h / 2, 0, p.dh - h),
            w, h, src: rd.result, lockRatio: true });
        };
        im.src = rd.result;
      };
      rd.readAsDataURL(f);
    } else openFile(f);
  });

  /* clavier physique (tablette avec clavier, ordinateur) */
  document.addEventListener("keydown", e => {
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const c = e.ctrlKey || e.metaKey;
    if (c && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (c && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
    if (c && e.key.toLowerCase() === "s") { e.preventDefault(); openSave("save"); return; }
    if (c && e.key.toLowerCase() === "f") { e.preventDefault(); Search.open(); return; }
    if (c && e.key.toLowerCase() === "p") { e.preventDefault(); printDoc(); return; }
    if (c && e.key.toLowerCase() === "o") { e.preventDefault(); pick(); return; }
    if (c && (e.key === "+" || e.key === "=")) { e.preventDefault(); setScale(S.scale * 1.2); return; }
    if (c && e.key === "-") { e.preventDefault(); setScale(S.scale / 1.2); return; }
    if (c) return;
    if (e.key === "Escape") { if (curSheet) closeSheet(); else { setTool("select"); select(null); } return; }
    if (curSheet) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      if (S.sel) { e.preventDefault(); removeItem(S.sel); } return;
    }
    const it = getSel();
    if (it && e.key.startsWith("Arrow")) {
      e.preventDefault();
      const d = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
      const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
      it.x += dx; it.y += dy;
      if (it.pts) it.pts = it.pts.map(q => [q[0] + dx, q[1] + dy]);
      renderItems();
      return;
    }
    const keys = { v: "select", t: "text", c: "check", x: "cross", e: "circle", d: "pen", s: "marker", m: "mask" };
    if (S.doc && keys[e.key.toLowerCase()]) setTool(keys[e.key.toLowerCase()]);
  });

  /* page courante au défilement */
  $("#viewer").addEventListener("scroll", updatePill, { passive: true });

  /* rotation de l'écran : la page reste ajustée à la largeur si elle l'était */
  let lastW = $("#viewer").clientWidth;
  window.addEventListener("resize", () => {
    const w = $("#viewer").clientWidth;
    if (S.doc && Math.abs(w - lastW) > 40) {
      const maxW = Math.max.apply(null, S.pages.map(p => p.dw));
      if (Math.abs(S.scale - (lastW - 24) / maxW) < 0.02) fitWidth();
    }
    lastW = w;
  });

  window.addEventListener("beforeunload", e => {
    if (Docs.anyDirty()) { e.preventDefault(); e.returnValue = ""; }
  });

  /* stockage persistant (évite l'effacement automatique des signatures) */
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  receiveShared();
}


export function updatePill() {
  /* pages pas encore affichées (document en cours d'ouverture, version 5.0) : rien à compter */
  if (!S.pages.length || !S.pages.every(p => p.el && p.el.isConnected)) return;
  const v = $("#viewer");
  const mid = v.getBoundingClientRect().top + v.clientHeight * 0.35;
  for (let i = 0; i < S.pages.length; i++) {
    const r = S.pages[i].el.getBoundingClientRect();
    if (r.top <= mid && r.bottom + 16 > mid) { S.cur = i; break; }
  }
  $("#pageNum").textContent = (S.cur + 1) + " / " + S.pages.length;
}

/* démarrage : appelé par main.js, une fois tous les modules chargés */
export function start() {
  /* mode hors ligne */
  if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").then(watchUpdates).catch(e => console.warn("service worker :", e));
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}
