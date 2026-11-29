/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, busy, clamp, icon, pdfLib, toast, uid } from "../core/outils.js";
import { openPdf } from "../core/pdfjs.js";
import { openBytes } from "../doc/ouverture.js";
import { MAX_PX } from "../doc/rendu.js";
import { renderItems } from "../edition/annotations.js";
import { snapshot, updateUndo } from "../edition/annulation.js";
import { buildVector, mapPt, pruneDangling } from "../export/vectoriel.js";
import { closePanel, openPanel } from "../ui/feuilles.js";
import { showResult } from "../v31/resultat.js";
import { Crop } from "../v48/recadrage.js";

/* ================================================ organiser / scinder / fusionner */
export const SRC_COLORS = ["#2D6CDF", "#E07A2E", "#1E8E55", "#9B51E0", "#D13438", "#0F9BB0", "#B08900"];
export const Org = {
  mode: "organize", list: [], sources: {}, order: [], sel: [], obs: null, n: 0, a4: false,

  async start(mode) {
    Org.mode = mode;
    Org.list = []; Org.sources = {}; Org.order = []; Org.sel = []; Org.n = 0; Org.a4 = false;
    $("#orgGrid").innerHTML = "";
    const titles = { organize: "Organiser les pages", split: "Scinder le document", merge: "Fusionner des PDF" };
    $("#orgTitle").textContent = titles[mode];
    openPanel("pnOrg");
    $("#pnOrg")._onclose = () => Org.cleanup();
    if (S.doc) {
      busy(true, "Préparation des pages…");
      try {
        const changed = S.items.some(i => i.type !== "ffield") || S.fields.length ||
          S.pages.some(p => p.rot !== ((p.page.rotate % 360) + 360) % 360);
        const bytes = changed ? await buildVector({ flatten: true, noOverlay: true }) : S.bytes;
        await Org.addSource(bytes, S.name, true);
      } catch (e) { console.error(e); toast("Erreur : " + e.message, 5000); }
      busy(false);
    }
    Org.renderAll();
  },

  cleanup() {
    if (Org.obs) Org.obs.disconnect();
    for (const k in Org.sources) { try { Org.sources[k].pdf.destroy(); } catch (e) {} }
    Org.sources = {}; Org.list = []; Org.sel = [];
    $("#orgGrid").innerHTML = "";
  },

  async addSource(bytes, name, isCurrent) {
    const id = "s" + (Org.n++);
    const pdf = await openPdf(bytes.slice(0));
    const src = { id, name, bytes: bytes.slice(0), pdf, color: SRC_COLORS[Org.order.length % SRC_COLORS.length],
                  letter: String.fromCharCode(65 + Org.order.length), current: !!isCurrent, rot: [] };
    for (let i = 1; i <= pdf.numPages; i++) {
      const pg = await pdf.getPage(i);
      src.rot.push(((pg.rotate % 360) + 360) % 360);
      Org.list.push({ id: uid(), src: id, idx: i - 1, rot: 0 });
    }
    Org.sources[id] = src; Org.order.push(id);
  },

  async addFiles(files) {
    if (!files || !files.length) return;
    busy(true, "Ajout des documents…");
    let n = 0;
    for (const f of files) {
      if (!/\.pdf$/i.test(f.name || "") && f.type !== "application/pdf") continue;
      try { await Org.addSource(new Uint8Array(await f.arrayBuffer()), f.name || "document.pdf"); n++; }
      catch (e) { toast("« " + f.name + " » n'a pas pu être lu.", 4000); }
    }
    busy(false);
    if (n) toast(n + " document" + (n > 1 ? "s ajoutés" : " ajouté") + ".");
    Org.renderAll();
    const g = $("#orgGrid"); g.scrollTo({ top: g.scrollHeight, behavior: "smooth" });
  },

  label(e) {
    if (e.blank) return "Page blanche";
    const s = Org.sources[e.src];
    return (Org.order.length > 1 ? s.letter + " · " : "") + "p. " + (e.idx + 1);
  },

  renderAll() {
    const g = $("#orgGrid");
    if (Org.obs) Org.obs.disconnect();
    Org.obs = new IntersectionObserver(list => {
      for (const en of list) if (en.isIntersecting && !en.target._done) Org.paint(en.target);
    }, { root: g, rootMargin: "400px 0px" });
    const keep = {};
    $$(".otile", g).forEach(t => keep[t.dataset.id] = t);
    g.innerHTML = "";
    for (const e of Org.list) {
      let t = keep[e.id];
      if (!t) {
        t = document.createElement("div");
        t.className = "otile"; t.dataset.id = e.id;
        t.innerHTML = '<span class="ord"></span><div class="ofr"><canvas></canvas></div>' +
          '<button class="oeye" aria-label="Voir en grand">' + icon("eye") + "</button>" +
          '<span class="ohd" aria-label="Déplacer">' + icon("drag") + "</span>" +
          '<span class="dtag"></span><span class="onum"></span>';
        t.addEventListener("click", ev => {
          if (ev.target.closest(".oeye")) { Org.preview(e.id); return; }
          if (ev.target.closest(".ohd")) return;
          Org.toggle(e.id);
        });
        Org.bindDrag(t);
      }
      t.querySelector(".onum").textContent = Org.label(e) + (e.crop ? " · recadrée" : "");
      const tag = t.querySelector(".dtag");
      tag.style.background = e.blank ? "#9aa3ad" : Org.sources[e.src].color;
      tag.hidden = Org.order.length < 2 && !e.blank;
      g.appendChild(t);
      Org.obs.observe(t);
    }
    Org.renderSel();
  },

  async paint(t) {
    const e = Org.list.find(x => x.id === t.dataset.id); if (!e) return;
    t._done = true;
    try {
      const dpr = Math.min(window.devicePixelRatio || 1, 2), cv = t.querySelector("canvas");
      await Org.drawEntry(e, cv, (w, h) => 150 * dpr / Math.max(w, h));
      cv.style.width = (cv.width / dpr / 150 * 100) + "%";
      cv.style.aspectRatio = cv.width + " / " + cv.height;
    } catch (er) { t._done = false; }
  },
  /* taille affichée d'une page (points), avant recadrage */
  async dims(e) {
    if (e.blank) return { w: e.blank.w, h: e.blank.h, pg: null, rot: 0 };
    const s = Org.sources[e.src], pg = await s.pdf.getPage(e.idx + 1), rot = (s.rot[e.idx] + e.rot) % 360;
    const v = pg.getViewport({ scale: 1, rotation: rot });
    return { w: v.width, h: v.height, pg, rot };
  },
  /* rendu d'une entrée (page blanche, recadrage, format A4) ; scaleFn(w, h) -> pixels par point */
  async drawEntry(e, cv, scaleFn, noCrop) {
    const d = await Org.dims(e), cr = (!noCrop && e.crop) || [0, 0, 0, 0];
    const cw = d.w * (1 - cr[0] - cr[2]), ch = d.h * (1 - cr[1] - cr[3]);
    let ow = cw, oh = ch, f = 1, ox = 0, oy = 0;
    if (Org.a4 && !noCrop) {
      const land = cw > ch; ow = land ? 841.89 : 595.28; oh = land ? 595.28 : 841.89;
      f = Math.min(ow / cw, oh / ch); ox = (ow - cw * f) / 2; oy = (oh - ch * f) / 2;
    }
    let k = scaleFn(ow, oh);
    if (ow * oh * k * k > MAX_PX) k = Math.sqrt(MAX_PX / (ow * oh));
    cv.width = Math.max(1, Math.round(ow * k)); cv.height = Math.max(1, Math.round(oh * k));
    const cx = cv.getContext("2d"); cx.fillStyle = "#fff"; cx.fillRect(0, 0, cv.width, cv.height);
    if (!d.pg) return { w: ow, h: oh };
    const vp = d.pg.getViewport({ scale: k * f, rotation: d.rot }), tmp = document.createElement("canvas");
    tmp.width = Math.round(vp.width); tmp.height = Math.round(vp.height);
    await d.pg.render({ canvasContext: tmp.getContext("2d"), viewport: vp }).promise;
    cx.drawImage(tmp, cr[0] * d.w * k * f, cr[1] * d.h * k * f, cw * k * f, ch * k * f, ox * k, oy * k, cw * k * f, ch * k * f);
    tmp.width = tmp.height = 1;
    return { w: ow, h: oh };
  },

  toggle(id) {
    const i = Org.sel.indexOf(id);
    if (i >= 0) Org.sel.splice(i, 1); else Org.sel.push(id);
    Org.renderSel();
  },

  renderSel() {
    $$("#orgGrid .otile").forEach(t => {
      const k = Org.sel.indexOf(t.dataset.id);
      t.classList.toggle("sel", k >= 0);
      t.querySelector(".ord").textContent = k >= 0 ? k + 1 : "";
    });
    const n = Org.list.length, ns = Org.sel.length, nd = Org.order.length;
    $("#orgSub").textContent = n + " page" + (n > 1 ? "s" : "") +
      (nd > 1 ? " · " + Org.order.map(k => Org.sources[k].letter + " = " + Org.sources[k].name).join(", ") : "");
    const hints = {
      organize: "Touchez des pages pour les sélectionner, faites glisser " + "⠿" + " pour les déplacer.",
      split: "Touchez les pages à extraire dans l'ordre voulu : le numéro bleu indique leur ordre dans le nouveau document.",
      merge: "Ajoutez des PDF avec « + PDF », réordonnez en faisant glisser ⠿, puis créez le document."
    };
    $("#orgHint").textContent = !n ? "Aucune page : ajoutez un PDF avec « + PDF »." : hints[Org.mode];
    const f = $("#orgFoot");
    const act = (a, ic, lb, cls) => '<button data-o="' + a + '"' + (cls ? ' class="' + cls + '"' : "") + ">" + icon(ic) + lb + "</button>";
    if (ns) {
      f.innerHTML = '<span class="count">' + ns + " sélectionnée" + (ns > 1 ? "s" : "") + "</span>" +
        '<button class="ghost" data-o="none">Désélectionner</button>' +
        '<div class="acts">' + act("extract", "split", "Nouveau PDF", "go") + act("rotate", "rotate", "Pivoter") +
        act("dup", "copy", "Dupliquer") + act("crop", "crop", "Recadrer") + act("blank", "plus", "Page blanche après") +
        act("first", "up", "Au début") + act("last", "dn", "À la fin") +
        act("del", "trash", "Supprimer", "danger") + "</div>";
    } else {
      const main = Org.mode === "merge" || nd > 1 || !S.doc
        ? '<button class="primary grow" data-o="build"' + (n ? "" : " disabled") + ">" + icon("merge") + " Créer le PDF (" + n + " p.)</button>"
        : Org.mode === "split"
          ? '<button class="primary grow" disabled>Sélectionnez des pages</button>'
          : '<button class="primary grow" data-o="apply">Appliquer au document</button>';
      f.innerHTML = '<div class="orgmore"><button class="ghost" data-o="add">' + icon("plus") + " PDF</button>" +
        '<button class="ghost" data-o="blank">' + icon("plus") + " Page blanche</button>" +
        '<button class="ghost' + (Org.a4 ? " on" : "") + '" data-o="a4" aria-pressed="' + Org.a4 + '">' + icon("a4") + " Tout en A4</button></div>" + main;
    }
  },

  async action(a) {
    const selE = () => Org.sel.map(id => Org.list.find(e => e.id === id)).filter(Boolean);
    switch (a) {
      case "none": Org.sel = []; Org.renderSel(); break;
      case "add": $("#fileMerge").click(); break;
      case "rotate":
        for (const e of selE()) {
          e.rot = (e.rot + 90) % 360;
          const t = $('.otile[data-id="' + e.id + '"]'); if (t) { t._done = false; Org.paint(t); }
        }
        break;
      case "blank": {
        /* page blanche au format de la page voisine (A4 si aucune) */
        const sel = selE(), ref = sel.length ? sel[sel.length - 1] : Org.list[Org.list.length - 1];
        let w = 595.28, h = 841.89;
        if (ref) { try { const d = await Org.dims(ref); w = d.w; h = d.h; } catch (er) {} }
        const ne = { id: uid(), blank: { w, h }, rot: 0 };
        const at = ref ? Org.list.indexOf(ref) + 1 : Org.list.length;
        Org.list.splice(at, 0, ne); Org.sel = []; Org.renderAll();
        toast("Page blanche insérée en position " + (at + 1) + ".");
        break;
      }
      case "a4":
        Org.a4 = !Org.a4;
        $$(".otile").forEach(t => { t._done = false; Org.paint(t); });
        Org.renderSel();
        toast(Org.a4 ? "Toutes les pages seront mises au format A4 (contenu ajusté, sans déformation)." : "Format d'origine conservé.", 3500);
        break;
      case "crop": Crop.open(selE()); break;
      case "dup": {
        const out = [];
        for (const e of Org.list) {
          out.push(e);
          if (Org.sel.includes(e.id)) out.push({ ...e, id: uid() });
        }
        Org.list = out; Org.sel = []; Org.renderAll();
        toast("Pages dupliquées.");
        break;
      }
      case "first": case "last": {
        const s = selE(), rest = Org.list.filter(e => !Org.sel.includes(e.id));
        Org.list = a === "first" ? s.concat(rest) : rest.concat(s);
        Org.renderAll();
        break;
      }
      case "del": {
        const n = Org.sel.length;
        if (n >= Org.list.length) { toast("Le document doit garder au moins une page."); return; }
        Org.list = Org.list.filter(e => !Org.sel.includes(e.id));
        Org.sel = []; Org.renderAll();
        toast(n + " page" + (n > 1 ? "s supprimées" : " supprimée") + ".");
        break;
      }
      case "extract": {
        const s0 = selE().find(x => !x.blank), base = ((s0 && Org.sources[s0.src].name) || "document").replace(/\.pdf$/i, "");
        const bytes = await Org.build(selE());
        if (bytes) showResult(bytes, base + " - extrait.pdf", Org.sel.length + " page" + (Org.sel.length > 1 ? "s" : ""));
        break;
      }
      case "build": {
        const first = Org.sources[Org.order[0]];
        const name = (Org.order.length > 1 ? "Fusion - " : "") + (first ? first.name.replace(/\.pdf$/i, "") : "document") +
          (Org.order.length > 1 ? "" : " - modifié") + ".pdf";
        const bytes = await Org.build(Org.list);
        if (bytes) showResult(bytes, name, Org.list.length + " pages");
        break;
      }
      case "apply": {
        const bytes = await Org.build(Org.list);
        if (!bytes) return;
        const name = S.name;
        /* champs créés : reposés sur leur page dans le nouvel ordre (si la page n'est ni tournée, ni recadrée, ni mise en A4) */
        const cur = Org.order.find(k => Org.sources[k].current), ffs = S.items.filter(i => i.type === "ffield"), kept = [];
        let lost = 0;
        for (const it of ffs) {
          const targets = Org.list.map((e, j) => ({ e, j })).filter(o => !o.e.blank && o.e.src === cur && o.e.idx === it.page);
          if (!targets.length) continue;
          const t = targets[0];
          if (t.e.rot || t.e.crop || Org.a4) { lost++; continue; }
          kept.push({ ...it, page: t.j });
        }
        closePanel();
        snapshot(true);
        if (await openBytes(bytes, name, { force: true, keepUndo: true })) {
          if (kept.length) { S.items = kept; renderItems(); }
          toast("Document mis à jour. « Annuler » revient à l'état précédent." +
            (lost ? " " + lost + " champ" + (lost > 1 ? "s" : "") + " créé" + (lost > 1 ? "s" : "") + " sur des pages tournées, recadrées ou mises en A4 retiré" + (lost > 1 ? "s" : "") + "." : ""), lost ? 6000 : 3500);
        }
        else { S.undo.pop(); updateUndo(); }
        break;
      }
    }
  },

  async build(entries) {
    if (!entries.length) return null;
    busy(true, "Création du PDF…");
    try {
      const L = (await pdfLib()), out = await L.PDFDocument.create(), libs = {};
      for (const e of entries) {
        if (e.blank) {
          const land = e.blank.w > e.blank.h;
          out.addPage(Org.a4 ? (land ? [841.89, 595.28] : [595.28, 841.89]) : [e.blank.w, e.blank.h]);
          continue;
        }
        let d = libs[e.src];
        if (!d) {
          d = await L.PDFDocument.load(Org.sources[e.src].bytes, { ignoreEncryption: true, updateMetadata: false });
          try {
            const f = d.getForm();
            if (f.getFields().length) { f.flatten(); await d.flush(); pruneDangling(d); }
          } catch (er) {}
          libs[e.src] = d;
        }
        const [pg] = await out.copyPages(d, [e.idx]);
        if (e.rot) pg.setRotation(L.degrees((pg.getRotation().angle + e.rot) % 360));
        const R = ((pg.getRotation().angle % 360) + 360) % 360;
        /* recadrage : fractions de la page affichée -> zone visible (CropBox) en coordonnées PDF */
        let box = pg.getCropBox();
        if (e.crop) {
          const [l, t, r, b] = e.crop, g = { x1: box.x, y1: box.y, pw: box.width, ph: box.height, rot: R };
          const dw = R % 180 ? box.height : box.width, dh = R % 180 ? box.width : box.height;
          const p1 = mapPt(l * dw, t * dh, g), p2 = mapPt((1 - r) * dw, (1 - b) * dh, g);
          box = { x: Math.min(p1[0], p2[0]), y: Math.min(p1[1], p2[1]), width: Math.abs(p2[0] - p1[0]), height: Math.abs(p2[1] - p1[1]) };
          pg.setCropBox(box.x, box.y, box.width, box.height);
        }
        if (!Org.a4) { out.addPage(pg); continue; }
        /* format A4 : page incorporée, tournée et ajustée sans déformation, centrée */
        if (!pg.node.Contents()) { out.addPage(box.width > box.height === !(R % 180) ? [841.89, 595.28] : [595.28, 841.89]); continue; }   /* page vide */
        const emb = await out.embedPage(pg, { left: box.x, bottom: box.y, right: box.x + box.width, top: box.y + box.height });
        const W = box.width, H = box.height, dW = R % 180 ? H : W, dH = R % 180 ? W : H;
        const land = dW > dH, Aw = land ? 841.89 : 595.28, Ah = land ? 595.28 : 841.89, s = Math.min(Aw / dW, Ah / dH);
        const np = out.addPage([Aw, Ah]);
        const pos = { 0: [(Aw - W * s) / 2, (Ah - H * s) / 2], 90: [(Aw - H * s) / 2, (Ah - W * s) / 2 + W * s],
          180: [(Aw - W * s) / 2 + W * s, (Ah - H * s) / 2 + H * s], 270: [(Aw - H * s) / 2 + H * s, (Ah - W * s) / 2] }[R];
        np.drawPage(emb, { x: pos[0], y: pos[1], xScale: s, yScale: s, rotate: L.degrees(-R) });
      }
      return await out.save();
    } catch (e) {
      console.error(e); toast("Échec de la création : " + e.message, 6000); return null;
    } finally { busy(false); }
  },

  /* réordonner en faisant glisser la poignée ⠿ */
  bindDrag(t) {
    const hd = t.querySelector(".ohd");
    hd.addEventListener("pointerdown", ev => {
      ev.preventDefault(); ev.stopPropagation();
      try { hd.setPointerCapture(ev.pointerId); } catch (e) {}
      const g = $("#orgGrid");
      const ghost = document.createElement("div"); ghost.className = "dragghost";
      const src = t.querySelector("canvas"), c2 = document.createElement("canvas");
      c2.width = src.width || 1; c2.height = src.height || 1;
      try { c2.getContext("2d").drawImage(src, 0, 0); } catch (e) {}
      ghost.appendChild(c2); document.body.appendChild(ghost);
      t.classList.add("drag");
      let over = null, scrollV = 0, raf = 0;
      const pos = e => { ghost.style.left = e.clientX + "px"; ghost.style.top = e.clientY + "px"; };
      pos(ev);
      const tick = () => { if (scrollV) { g.scrollTop += scrollV; raf = requestAnimationFrame(tick); } else raf = 0; };
      const move = e => {
        pos(e);
        const r = g.getBoundingClientRect();
        scrollV = e.clientY < r.top + 60 ? -10 : e.clientY > r.bottom - 60 ? 10 : 0;
        if (scrollV && !raf) raf = requestAnimationFrame(tick);
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const tt = el && el.closest(".otile");
        if (over && over !== tt) over.classList.remove("over");
        over = tt && tt !== t ? tt : null;
        if (over) over.classList.add("over");
      };
      const up = e => {
        hd.removeEventListener("pointermove", move);
        hd.removeEventListener("pointerup", up);
        hd.removeEventListener("pointercancel", up);
        scrollV = 0; ghost.remove(); t.classList.remove("drag");
        if (over) over.classList.remove("over");
        const from = Org.list.findIndex(x => x.id === t.dataset.id);
        let to = over ? Org.list.findIndex(x => x.id === over.dataset.id) : -1;
        if (!over && e.type === "pointerup") {
          /* lâché après la dernière page : on place à la fin */
          const last = g.lastElementChild;
          if (last && last !== t) { const lr = last.getBoundingClientRect(); if (e.clientY > lr.bottom || (e.clientY > lr.top && e.clientX > lr.right)) to = Org.list.length; }
        }
        if (to >= 0 && from >= 0 && to !== from) {
          const [moved] = Org.list.splice(from, 1);
          Org.list.splice(to > from ? to - 1 : to, 0, moved);
          Org.renderAll();
        }
      };
      hd.addEventListener("pointermove", move);
      hd.addEventListener("pointerup", up);
      hd.addEventListener("pointercancel", up);
    });
  },

  /* visualisation d'une page en grand */
  pv: null,
  preview(id) {
    Org.pv = id;
    openPanel("pnPreview");
    Org.paintPreview();
  },
  async paintPreview() {
    const i = Org.list.findIndex(e => e.id === Org.pv); if (i < 0) return;
    const e = Org.list[i], s = e.blank ? null : Org.sources[e.src];
    $("#pvTitle").textContent = e.blank ? "Page blanche" : (Org.order.length > 1 ? s.letter + " · " : "") + s.name;
    $("#pvSub").textContent = (e.blank ? "" : "Page " + (e.idx + 1) + " du document · ") + "position " + (i + 1) + " sur " + Org.list.length;
    const k = Org.sel.indexOf(e.id);
    $("#pvSel").textContent = k >= 0 ? "Sélectionnée (n° " + (k + 1) + ") — retirer" : "Sélectionner cette page";
    $("#pvSel").classList.toggle("ghost", k >= 0);
    $("#pvSel").classList.toggle("primary", k < 0);
    const body = $("#pvBody"), dpr = Math.min(window.devicePixelRatio || 1, 2.5), cv = $("#pvCanvas");
    let fit = 1;
    const r = await Org.drawEntry(e, cv, (w, h) => { fit = Math.min((body.clientWidth - 24) / w, (body.clientHeight - 24) / h); return fit * dpr; });
    cv.style.width = (r.w * fit) + "px"; cv.style.height = (r.h * fit) + "px";
  },
  pvStep(d) {
    const i = Org.list.findIndex(e => e.id === Org.pv);
    const j = clamp(i + d, 0, Org.list.length - 1);
    if (j !== i) { Org.pv = Org.list[j].id; Org.paintPreview(); }
  }
};

