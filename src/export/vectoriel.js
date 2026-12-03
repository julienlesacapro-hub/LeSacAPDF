/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, pdfLib, toast } from "../core/outils.js";
import { fitMaxLen } from "../doc/champs.js";
import { Prof } from "../core/profils.js";
import { SHAPES, arrowHead, lineEnds } from "../edition/formes.js";
import { stampMetrics } from "../v31/tampons.js";
import { burnRedactions, hasRedactions } from "../v4/censure.js";
import { WM } from "../v4/filigrane.js";
import { HF } from "../v48/entetes.js";
import { writeOutline } from "../v48/signets.js";

/* ============================================================ export PDF */
export const WINANSI_EXTRA = new Set([0x20AC,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,0x02C6,0x2030,0x0160,0x2039,0x0152,0x017D,0x2018,0x2019,0x201C,0x201D,0x2022,0x2013,0x2014,0x02DC,0x2122,0x0161,0x203A,0x0153,0x017E,0x0178]);
export const clean = s => String(s).split("").map(function (c) { var k = c.charCodeAt(0);
  return (k >= 0x20 && k <= 0xFF) || k === 10 || WINANSI_EXTRA.has(k) ? c : "?"; }).join("");

export function hexRgb(h, PDFLib) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h || "#000000");
  if (!m) return PDFLib.rgb(0, 0, 0);
  return PDFLib.rgb(parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255);
}
export function mapPt(dx, dy, g) {
  switch (g.rot) {
    case 90:  return [dy + g.x1, dx + g.y1];
    case 180: return [g.pw - dx + g.x1, dy + g.y1];
    case 270: return [g.pw - dy + g.x1, g.ph - dx + g.y1];
    default:  return [dx + g.x1, g.ph - dy + g.y1];
  }
}

export async function drawItems(doc, page, items, g, fonts) {
  const L = (await pdfLib());
  const { degrees, LineCapStyle } = L;
  const rot = degrees(g.rot);
  for (const it of items) {
    if (it.type === "mask" || it.type === "redact") {
      const a = mapPt(it.x, it.y + it.h, g);
      page.drawRectangle({ x: a[0], y: a[1], width: it.w, height: it.h,
        color: hexRgb(it.color || "#ffffff", L), rotate: rot });
    } else if (it.type === "image") {
      const img = await embed(doc, it.src);
      if (!img) continue;
      const a = mapPt(it.x, it.y + it.h, g);
      page.drawImage(img, { x: a[0], y: a[1], width: it.w, height: it.h, rotate: rot });
    } else if (it.type === "text") {
      const f = await getFont(doc, fonts, it);
      const lines = String(it.text).split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i]) continue;
        const a = mapPt(it.x, it.y + i * it.size * 1.2 + it.size * 0.856, g);
        page.drawText(clean(lines[i]), { x: a[0], y: a[1], size: it.size, font: f,
          color: hexRgb(it.color, L), rotate: rot });
      }
    } else if (it.type === "stamp") {
      const f = await getFont(doc, fonts, { font: "Helvetica", bold: true });
      const col = hexRgb(it.color, L), m = stampMetrics(it);
      const a = mapPt(it.x + m.bw / 2, it.y + it.h - m.bw / 2, g);
      page.drawRectangle({ x: a[0], y: a[1], width: it.w - m.bw, height: it.h - m.bw,
        borderColor: col, borderWidth: m.bw, rotate: rot });
      it.lines.forEach((line, i) => {
        const t = clean(line), tw = f.widthOfTextAtSize(t, it.size);
        const b = mapPt(it.x + (it.w - tw) / 2, it.y + m.tp + it.size * 0.86 + i * it.size * 1.2, g);
        page.drawText(t, { x: b[0], y: b[1], size: it.size, font: f, color: col, rotate: rot });
      });
    } else if (it.type === "circle") {
      const c = mapPt(it.x + it.w / 2, it.y + it.h / 2, g);
      const swap = g.rot === 90 || g.rot === 270;
      page.drawEllipse({ x: c[0], y: c[1],
        xScale: Math.max(0.5, (swap ? it.h : it.w) / 2 - (it.thick || 1.6) / 2),
        yScale: Math.max(0.5, (swap ? it.w : it.h) / 2 - (it.thick || 1.6) / 2),
        borderWidth: it.thick || 1.6, borderColor: hexRgb(it.color, L) });
    } else if (it.type === "check" || it.type === "cross") {
      const w = it.w, h = it.h, th = Math.max(0.8, Math.min(w, h) * 0.12);
      const col = hexRgb(it.color, L);
      const P = (rx, ry) => mapPt(it.x + rx * w, it.y + ry * h, g);
      const seg = (p1, p2) => page.drawLine({ start: { x: p1[0], y: p1[1] },
        end: { x: p2[0], y: p2[1] }, thickness: th, color: col,
        lineCap: LineCapStyle.Round });
      if (it.type === "check") {
        seg(P(0.12, 0.54), P(0.40, 0.82));
        seg(P(0.40, 0.82), P(0.88, 0.16));
      } else {
        seg(P(0.15, 0.15), P(0.85, 0.85));
        seg(P(0.85, 0.15), P(0.15, 0.85));
      }
    } else if (it.type === "pen" || it.type === "marker") {
      const col = hexRgb(it.color, L);
      const op = it.type === "marker" ? 0.4 : 1;
      for (let i = 1; i < it.pts.length; i++) {
        const p1 = mapPt(it.pts[i - 1][0], it.pts[i - 1][1], g);
        const p2 = mapPt(it.pts[i][0], it.pts[i][1], g);
        page.drawLine({ start: { x: p1[0], y: p1[1] }, end: { x: p2[0], y: p2[1] },
          thickness: it.thick, color: col, opacity: op, lineCap: LineCapStyle.Round });
      }
    }
  }
}

/* annotations PDF (version 4.8) : Text + Popup, Square, Line, avec apparence */
export function addAnnots(doc, page, items, g) {
  const L = window.PDFLib, ctx = doc.context, N = n => L.PDFName.of(n);
  const author = Prof.name() || "LeSacAPDF", when = L.PDFString.fromDate(new Date());
  const col = h => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(h || "#c0392b") || [0, "c0", "39", "2b"];
    return [1, 2, 3].map(i => +(parseInt(m[i], 16) / 255).toFixed(3)); };
  const f = v => (+v).toFixed(2);
  for (const it of items) {
    if (!SHAPES.includes(it.type)) continue;
    const c = col(it.color), th = it.thick || 2;
    let rect, ops, extra;
    if (it.type === "note") {
      const m = mapPt(it.x + it.w / 2, it.y + it.h / 2, g), s = 20;
      rect = [m[0] - s / 2, m[1] - s / 2, m[0] + s / 2, m[1] + s / 2];
      const [x, y] = rect;
      ops = "q " + c.join(" ") + " rg 0.36 0.27 0 RG 0.9 w " + f(x + 1.5) + " " + f(y + 5) + " 17 13.5 re B " +
        f(x + 4) + " " + f(y + 5) + " m " + f(x + 4) + " " + f(y + 1) + " l " + f(x + 8.5) + " " + f(y + 5) + " l f " +
        "0.36 0.27 0 RG 1 w " + [14.5, 11.5, 8.5].map(dy => f(x + 4.5) + " " + f(y + dy) + " m " + f(x + (dy === 8.5 ? 11 : 15.5)) + " " + f(y + dy) + " l S").join(" ") + " Q";
      extra = { Subtype: "Text", Name: "Comment", Open: false };
    } else if (it.type === "rect") {
      const p1 = mapPt(it.x, it.y, g), p2 = mapPt(it.x + it.w, it.y + it.h, g);
      rect = [Math.min(p1[0], p2[0]), Math.min(p1[1], p2[1]), Math.max(p1[0], p2[0]), Math.max(p1[1], p2[1])];
      ops = "q " + c.join(" ") + " RG " + f(th) + " w " + f(rect[0] + th / 2) + " " + f(rect[1] + th / 2) + " " +
        f(rect[2] - rect[0] - th) + " " + f(rect[3] - rect[1] - th) + " re S Q";
      extra = { Subtype: "Square", BS: { W: th, S: "S" } };
    } else {
      const [e1, e2] = lineEnds(it), A = mapPt(e1[0], e1[1], g), B = mapPt(e2[0], e2[1], g), pad = th * 5 + 4;
      rect = [Math.min(A[0], B[0]) - pad, Math.min(A[1], B[1]) - pad, Math.max(A[0], B[0]) + pad, Math.max(A[1], B[1]) + pad];
      ops = "q " + c.join(" ") + " RG " + f(th) + " w 1 J 1 j " + f(A[0]) + " " + f(A[1]) + " m " + f(B[0]) + " " + f(B[1]) + " l S";
      if (it.type === "arrow") { const hd = arrowHead(A[0], A[1], B[0], B[1], th); ops += " " + f(hd[0][0]) + " " + f(hd[0][1]) + " m " + f(hd[1][0]) + " " + f(hd[1][1]) + " l " + f(hd[2][0]) + " " + f(hd[2][1]) + " l S"; }
      ops += " Q";
      extra = { Subtype: "Line", L: [A[0], A[1], B[0], B[1]], LE: ["None", it.type === "arrow" ? "OpenArrow" : "None"], BS: { W: th, S: "S" } };
    }
    /* apparence : BBox = Rect, coordonnées de la page */
    const ap = ctx.register(ctx.stream(new TextEncoder().encode(ops), { Type: "XObject", Subtype: "Form", BBox: rect }));
    const d = ctx.obj(Object.assign({ Type: "Annot", Rect: rect, C: c, F: 4, AP: { N: ap }, P: page.ref }, extra));
    d.set(N("T"), L.PDFHexString.fromText(author));
    d.set(N("M"), when); d.set(N("CreationDate"), when);
    d.set(N("NM"), L.PDFString.of("lesacapdf-" + it.id));
    const txt = it.type === "note" ? it.text : it.comment;
    if (txt) d.set(N("Contents"), L.PDFHexString.fromText(txt));
    const ref = ctx.register(d);
    page.node.addAnnot(ref);
    if (it.type === "note") {
      const pop = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Popup", Parent: ref, Open: false,
        Rect: [rect[2], rect[3] - 90, rect[2] + 190, rect[3]] }));
      d.set(N("Popup"), pop);
      page.node.addAnnot(pop);
    }
  }
}
/* champs de formulaire créés par l'utilisateur : texte, case, signature */
export async function addFormFields(doc, page, items, g) {
  const ffs = items.filter(it => it.type === "ffield");
  if (!ffs.length) return;
  const L = (await pdfLib()), form = doc.getForm(), ctx = doc.context, N = n => L.PDFName.of(n);
  for (const it of ffs) {
    const p1 = mapPt(it.x, it.y, g), p2 = mapPt(it.x + it.w, it.y + it.h, g);
    const x = Math.min(p1[0], p2[0]), y = Math.min(p1[1], p2[1]), w = Math.abs(p2[0] - p1[0]), h = Math.abs(p2[1] - p1[1]);
    try {
      if (it.kind === "text") {
        const tf = form.createTextField(it.name);
        tf.addToPage(page, { x, y, width: w, height: h, borderWidth: 0.8, borderColor: L.rgb(0.55, 0.6, 0.7), backgroundColor: L.rgb(0.94, 0.96, 1) });
        tf.setFontSize(Math.min(12, Math.max(6, h * 0.62)));
      } else if (it.kind === "check") {
        const cb = form.createCheckBox(it.name);
        cb.addToPage(page, { x, y, width: w, height: h, borderWidth: 0.8, borderColor: L.rgb(0.3, 0.35, 0.45) });
      } else {
        /* zone de signature électronique (champ /Sig vide), à signer dans Acrobat ou un autre outil */
        const ap = ctx.register(ctx.stream(new TextEncoder().encode("q 0.55 0.6 0.7 RG 0.8 w 0.4 0.4 " + (w - 0.8).toFixed(2) + " " + (h - 0.8).toFixed(2) + " re S Q"),
          { Type: "XObject", Subtype: "Form", BBox: [0, 0, w, h] }));
        const wd = ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Sig", Rect: [x, y, x + w, y + h], F: 4, P: page.ref, AP: { N: ap } });
        wd.set(N("T"), L.PDFHexString.fromText(it.name));
        const ref = ctx.register(wd);
        page.node.addAnnot(ref);
        form.acroForm.addField(ref);
        form.acroForm.dict.set(N("SigFlags"), L.PDFNumber.of(1));
      }
    } catch (e) { console.warn("champ « " + it.name + " » :", e.message); }
  }
}

export const embedCache = new WeakMap();
export async function embed(doc, src) {
  let m = embedCache.get(doc);
  if (!m) { m = new Map(); embedCache.set(doc, m); }
  if (m.has(src)) return m.get(src);
  const bin = Uint8Array.from(atob(src.split(",")[1]), c => c.charCodeAt(0));
  let img = null;
  try { img = /^data:image\/jpe?g/i.test(src) ? await doc.embedJpg(bin) : await doc.embedPng(bin); }
  catch (e) {
    /* format non pris en charge par pdf-lib (HEIC, WebP…) : conversion en PNG */
    try {
      const png = await toPng(src);
      img = await doc.embedPng(Uint8Array.from(atob(png.split(",")[1]), c => c.charCodeAt(0)));
    } catch (e2) { console.warn("image non intégrée", e2); }
  }
  m.set(src, img);
  return img;
}
export function toPng(src) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth; c.height = img.naturalHeight;
      c.getContext("2d").drawImage(img, 0, 0);
      res(c.toDataURL("image/png"));
    };
    img.onerror = rej;
    img.src = src;
  });
}
export async function getFont(doc, fonts, it) {
  const F = (await pdfLib()).StandardFonts;
  const table = {
    Helvetica: [F.Helvetica, F.HelveticaBold, F.HelveticaOblique, F.HelveticaBoldOblique],
    Times: [F.TimesRoman, F.TimesRomanBold, F.TimesRomanItalic, F.TimesRomanBoldItalic],
    Courier: [F.Courier, F.CourierBold, F.CourierOblique, F.CourierBoldOblique]
  };
  const idx = (it.bold ? 1 : 0) + (it.italic ? 2 : 0);
  const nm = (table[it.font] || table.Helvetica)[idx];
  if (!fonts[nm]) fonts[nm] = await doc.embedFont(nm);
  return fonts[nm];
}

/* pdf-lib 1.17.1 : après form.flatten(), les pages gardent des références
   vers les widgets supprimés (le PDF reste lisible mais est signalé comme
   abîmé par certains lecteurs). On retire ces références orphelines. */
export function pruneDangling(doc) {
  const L = window.PDFLib, ctx = doc.context;
  const dead = o => o instanceof L.PDFRef && !ctx.lookup(o);
  const seen = new Set();
  const walk = o => {
    if (!o || seen.has(o)) return;
    seen.add(o);
    if (o instanceof L.PDFStream) { walk(o.dict); return; }
    if (o instanceof L.PDFDict) {
      for (const [k, v] of o.entries()) { if (dead(v)) o.delete(k); else walk(v); }
    } else if (o instanceof L.PDFArray) {
      for (let i = o.size() - 1; i >= 0; i--) { const v = o.get(i); if (dead(v)) o.remove(i); else walk(v); }
    }
  };
  for (const [, obj] of ctx.enumerateIndirectObjects()) walk(obj);
  walk(ctx.trailerInfo && ctx.trailerInfo.Root && ctx.lookup(ctx.trailerInfo.Root));
}

/* ------------------------------------------- valeurs des champs (version 5.0.1)
   Écrites selon la norme PDF, sans passer par les raccourcis de pdf-lib qui
   perdaient des saisies :
   - case à cocher, bouton radio : /V reçoit le nom de l'état « coché » de la case
     choisie, et chaque case (/AS) prend son état « coché » si c'est le sien, sinon
     /Off. pdf-lib cochait toujours la 1re case d'un groupe de cases (plusieurs cases
     d'un même champ, une valeur par case : « Choix 1 », « Choix 2 »…) et laissait
     décochée une case sans apparence enregistrée. La case choisie est retrouvée
     par sa référence dans le PDF (voir writeButton).
   - texte limité en nombre de caractères (MaxLen, cases « en peigne ») : pdf-lib
     refusait une saisie trop longue et le champ restait vide. La saisie est déjà
     ajustée à l'écran (fitMaxLen) ; une valeur plus ancienne trop longue l'est ici,
     et l'utilisateur en est prévenu.                                              */
export function writeFields(L, form) {
  const rep = { sep: [], cut: [], fail: [] }, done = new Set();
  for (const f of S.fields) {
    if (done.has(f.name)) continue;
    done.add(f.name);
    const v = S.values[f.name];
    try {
      const field = form.getField(f.name);
      if (f.check || f.radio) {
        if (writeButton(L, field, f, v) === false) rep.fail.push(f.name);
      } else if (field instanceof L.PDFTextField) {
        const r = fitMaxLen(clean(v || ""), field.getMaxLength());
        if (r.how) rep[r.how].push(f.name);
        field.setText(r.t);
      } else if (v && (field instanceof L.PDFDropdown || field instanceof L.PDFOptionList)) {
        field.select(v);
      }
    } catch (e) { rep.fail.push(f.name); console.warn("champ « " + f.name + " » :", e.message); }
  }
  return rep;
}
/* aplatissement : pdf-lib 1.17.1 s'interrompt (« Unexpected N type ») sur une zone sans apparence,
   cas courant d'une zone de signature électronique non signée ; le PDF enregistré était alors
   abîmé (références vers des champs supprimés) et le reste du formulaire n'était pas figé.
   Ces zones reçoivent une apparence vide : figées, elles ne laissent rien sur la page. */
function blankMissingAppearances(L, doc, form) {
  for (const field of form.getFields()) {
    for (const w of field.acroField.getWidgets()) {
      const ap = w.dict.lookup(L.PDFName.of("AP"));
      if (ap instanceof L.PDFDict && ap.get(L.PDFName.of("N"))) continue;
      const r = w.getRectangle();
      w.setNormalAppearance(doc.context.register(doc.context.formXObject([], { BBox: [0, 0, r.width, r.height] })));
    }
  }
}

/* référence pdf.js (« 968R », « 968R2 ») → référence pdf-lib (« 968 0 R », « 968 2 R ») */
function refKey(id) {
  const m = /^(\d+)R(\d*)$/.exec(id || "");
  return m ? m[1] + " " + (m[2] || "0") + " R" : null;
}
/* case à cocher / bouton radio : la case choisie à l'écran est retrouvée par sa référence
   dans le PDF, puis on écrit son nom d'état « coché » (celui de son apparence, ex. /0, /Choix2) */
function writeButton(L, field, f, v) {
  const N = n => L.PDFName.of(n), acro = field.acroField, ws = acro.getWidgets(), kids = acro.Kids();
  const on = v && v !== "Off" ? String(v) : null;
  let target = -1;
  if (on) {
    const pick = S.fields.find(g => g.name === f.name && g.exportValue === on);
    /* valeur déjà présente dans le PDF et qu'aucune case ne porte de façon certaine : on n'y touche pas */
    if (!pick) return true;
    const key = refKey(pick.wid);
    target = ws.findIndex((w, i) => key && String(kids ? kids.get(i) : field.ref) === key);
    if (target < 0) target = ws.findIndex(w => w.getOnValue() === N(on));
    if (target < 0) return false;
  }
  const onName = target >= 0 ? (ws[target].getOnValue() || N("Yes")) : null;
  /* cases à cocher de même valeur : cochées ensemble ; boutons radio : seulement s'ils sont « à l'unisson » */
  const unison = f.check || (f.flags & (1 << 25));
  ws.forEach((w, i) => {
    const st = w.getOnValue() || N("Yes");           /* case sans apparence : état « Yes », dessiné à l'enregistrement */
    w.setAppearanceState(onName && (i === target || (unison && st === onName)) ? st : N("Off"));
  });
  acro.dict.set(N("V"), onName || N("Off"));
  return true;
}

/* compte rendu à l'utilisateur : jamais de champ vidé ou modifié en silence */
function fieldReport(rep) {
  const list = a => a.slice(0, 3).map(n => "« " + n + " »").join(", ") + (a.length > 3 ? "…" : "");
  const msg = [];
  if (rep.cut.length) msg.push(rep.cut.length + " champ" + (rep.cut.length > 1 ? "s" : "") + " coupé" + (rep.cut.length > 1 ? "s" : "") +
    " au nombre de cases prévu (" + list(rep.cut) + ")");
  if (rep.sep.length) msg.push(rep.sep.length + " champ" + (rep.sep.length > 1 ? "s" : "") + " sans espaces ni séparateurs pour tenir dans ses cases (" + list(rep.sep) + ")");
  if (rep.fail.length) msg.push(rep.fail.length + " champ" + (rep.fail.length > 1 ? "s" : "") + " non écrit" + (rep.fail.length > 1 ? "s" : "") + " (" + list(rep.fail) + ")");
  if (msg.length) toast(msg.join(" · ") + ".", 8000);
}

export async function buildVector(opt) {
  const sansAnnotations = !!(opt && opt.skipItems);
  const L = (await pdfLib());
  const doc = await L.PDFDocument.load(S.bytes, { ignoreEncryption: true, updateMetadata: false });
  const pages = doc.getPages();

  if (S.fields.length) {
    let form = null;
    try { form = doc.getForm(); } catch (e) {}
    if (form) {
      fieldReport(writeFields(L, form));
      if ((opt && opt.flatten) || $("#chkFlatten").checked || (!sansAnnotations && hasRedactions())) {
        try {
          form.updateFieldAppearances();
          blankMissingAppearances(L, doc, form);
          form.flatten({ updateFieldAppearances: false });
        } catch (e) {
          console.warn(e);
          toast("Le formulaire n'a pu être figé qu'en partie : certains champs restent modifiables.", 6000);
        }
        /* même après un aplatissement interrompu : pas de référence vers un champ supprimé */
        try { await doc.flush(); pruneDangling(doc); } catch (e) { console.warn(e); }
      }
    }
  }

  const fonts = {};
  for (let i = 0; i < S.pages.length; i++) {
    const p = S.pages[i], items = S.items.filter(it => it.page === i && !(opt && opt.noOverlay && it.type === "ffield"));
    if (p.rot !== ((p.page.rotate % 360) + 360) % 360) {
      try { pages[i].setRotation(L.degrees(p.rot)); } catch (e) {}
    }
    if (sansAnnotations) continue;
    const g = { x1: p.view[0], y1: p.view[1], pw: p.pw, ph: p.ph, rot: p.rot };
    if (items.length) await drawItems(doc, pages[i], items, g, fonts);
    /* noOverlay (organiser) : filigrane et en-têtes restent des réglages, appliqués à l'enregistrement */
    if (S.wm && !(opt && opt.noOverlay)) await WM.draw(doc, pages[i], g, i, fonts);
    if (S.hf && !(opt && opt.noOverlay)) await HF.draw(doc, pages[i], g, i, fonts);
    if (items.length) { addAnnots(doc, pages[i], items, g); await addFormFields(doc, pages[i], items, g); }
  }
  if (!sansAnnotations && S.outlineDirty && !(opt && opt.noOverlay)) writeOutline(doc);
  const saved = await doc.save({ useObjectStreams: false });
  /* censure définitive : pages concernées remplacées par une image noircie */
  return (!sansAnnotations && hasRedactions()) ? burnRedactions(saved) : saved;
}

