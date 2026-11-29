/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { busy, clamp, loadScript, pdfLib } from "../core/outils.js";
import { openPdf } from "../core/pdfjs.js";
import { renderPages } from "./formats.js";
import { Crypt } from "../securite/chiffrement.js";

/* ===================================================== PDF/A-2b, 2u et 2a
   2b : image fidèle de chaque page, profil sRGB, métadonnées XMP.
   2u : + couche de texte invisible, en Unicode, police Liberation Sans
        intégrée (sous-ensemble) : texte sélectionnable et cherchable.
   2a : + PDF balisé : paragraphes (P) dans un arbre de structure, langue
        du document, image de page déclarée comme élément décoratif.     */
export const SRGB_ICC_B64 = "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";
/* couche de texte : lignes regroupées en paragraphes, matrices en coordonnées de sortie */
export async function textLayer(bytes) {
  const doc = await openPdf(bytes);
  const pages = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), vp = pg.getViewport({ scale: 1 }), ph = vp.height, tc = await pg.getTextContent();
      const out = (x, y) => { const q = vp.convertToViewportPoint(x, y); return [q[0], ph - q[1]]; };
      const items = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const [a, b, c, d, e, f] = it.transform;
        const O = out(e, f), X = out(e + a, f + b), Y = out(e + c, f + d);
        const top = vp.convertToViewportPoint(e, f);
        items.push({ s: it.str, w: it.width || 0, m: [X[0] - O[0], X[1] - O[1], Y[0] - O[0], Y[1] - O[1], O[0], O[1]],
                     y: top[1], x: top[0], h: Math.hypot(c, d) || 10 });
      }
      items.sort((p, q) => p.y - q.y || p.x - q.x);
      const lines = [];
      for (const it of items) {
        const L0 = lines[lines.length - 1];
        if (L0 && Math.abs(it.y - L0.y) < Math.max(it.h, L0.h) * 0.5) { L0.items.push(it); L0.h = Math.max(L0.h, it.h); }
        else lines.push({ y: it.y, h: it.h, items: [it] });
      }
      const paras = [];
      let prev = null;
      for (const L0 of lines) {
        L0.items.sort((p, q) => p.x - q.x);
        const P = paras[paras.length - 1];
        if (P && prev && L0.y - prev.y < Math.max(L0.h, prev.h) * 1.75 && Math.abs(L0.h - prev.h) < 2) P.items.push(...L0.items);
        else paras.push({ items: L0.items.slice() });
        prev = L0;
      }
      pages.push(paras);
      pg.cleanup();
    }
  } finally { try { await doc.destroy(); } catch (e) {} }
  return pages;
}
export async function buildPdfA(bytes, title, level) {
  level = level || "b";
  const L = (await pdfLib()), N = n => L.PDFName.of(n);
  const imgs = await renderPages(bytes.slice(0), 200, "jpg", (i, n) => busy(true, "PDF/A — page " + i + " sur " + n + "…"));
  const doc = await L.PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  let font = null, charset = null, text = null;
  if (level !== "b") {
    busy(true, "PDF/A — couche de texte…");
    await loadScript("vendor/fontkit.umd.min.js");
    doc.registerFontkit(window.fontkit);
    const ttf = new Uint8Array(await (await fetch("vendor/fonts/LiberationSans-Regular.ttf")).arrayBuffer());
    font = await doc.embedFont(ttf, { subset: true });
    charset = new Set(font.getCharacterSet());
    text = await textLayer(bytes.slice(0));
  }
  const tagged = level === "a";
  const rootRef = tagged ? ctx.nextRef() : null, docElRef = tagged ? ctx.nextRef() : null;
  const allP = [], nums = [];
  let words = 0;
  for (let i = 0; i < imgs.length; i++) {
    const im = imgs[i];
    const img = await doc.embedJpg(new Uint8Array(await im.blob.arrayBuffer()));
    const page = doc.addPage([im.pw, im.ph]);
    if (level === "b") { page.drawImage(img, { x: 0, y: 0, width: im.pw, height: im.ph }); continue; }
    const imName = page.node.newXObject("Im", img.ref), fName = page.node.newFontDictionary("F", font.ref);
    let cs = (tagged ? "/Artifact BMC\n" : "") + "q " + im.pw + " 0 0 " + im.ph + " 0 0 cm " + imName + " Do Q\n" + (tagged ? "EMC\n" : "");
    const pageP = [];
    for (const para of (text[i] || [])) {
      let body = "";
      for (const it of para.items) {
        const t = Array.from(it.s).filter(ch => charset.has(ch.codePointAt(0))).join("");
        if (!t.trim()) continue;
        const w1 = font.widthOfTextAtSize(t, 1), sx = Math.hypot(it.m[0], it.m[1]);
        const tz = (w1 > 0 && sx > 0 && it.w > 0) ? clamp(it.w / (w1 * sx) * 100, 10, 1000) : 100;
        body += "BT 3 Tr " + fName + " 1 Tf " + tz.toFixed(2) + " Tz " + it.m.map(v => (+v).toFixed(4)).join(" ") + " Tm " +
          font.encodeText(t).toString() + " Tj ET\n";
        words += t.trim().split(/\s+/).length;
      }
      if (!body) continue;
      if (tagged) {
        const mcid = pageP.length;
        cs += "/P <</MCID " + mcid + ">> BDC\n" + body + "EMC\n";
        const pRef = ctx.register(ctx.obj({ Type: "StructElem", S: "P", P: docElRef, Pg: page.ref, K: mcid }));
        pageP.push(pRef); allP.push(pRef);
      } else cs += body;
    }
    if (tagged && pageP.length) { page.node.set(N("StructParents"), L.PDFNumber.of(i)); nums.push(L.PDFNumber.of(i), ctx.obj(pageP)); }
    page.node.set(N("Contents"), ctx.register(ctx.flateStream(new TextEncoder().encode(cs))));
  }
  if (tagged) {
    ctx.assign(docElRef, ctx.obj({ Type: "StructElem", S: "Document", P: rootRef, K: allP }));
    ctx.assign(rootRef, ctx.obj({ Type: "StructTreeRoot", K: docElRef, ParentTree: ctx.obj({ Nums: nums }), ParentTreeNextKey: imgs.length }));
    doc.catalog.set(N("StructTreeRoot"), rootRef);
    doc.catalog.set(N("MarkInfo"), ctx.obj({ Marked: true }));
    doc.catalog.set(N("Lang"), L.PDFString.of("fr-FR"));
  }
  const now = new Date(); now.setMilliseconds(0);
  const iso = now.toISOString().replace(/\.\d+Z$/, "Z");
  doc.setTitle(title); doc.setProducer("LeSacAPDF"); doc.setCreator("LeSacAPDF");
  doc.setCreationDate(now); doc.setModificationDate(now);
  const icc = Uint8Array.from(atob(SRGB_ICC_B64), c => c.charCodeAt(0));
  const iccRef = ctx.register(ctx.flateStream(icc, { N: 3 }));
  const oi = ctx.obj({ Type: "OutputIntent", S: "GTS_PDFA1", DestOutputProfile: iccRef });
  oi.set(N("OutputConditionIdentifier"), L.PDFString.of("sRGB IEC61966-2.1"));
  oi.set(N("Info"), L.PDFString.of("sRGB IEC61966-2.1"));
  doc.catalog.set(N("OutputIntents"), ctx.obj([ctx.register(oi)]));
  const x = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const xmp = '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>\n' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">' +
    "<pdfaid:part>2</pdfaid:part><pdfaid:conformance>" + level.toUpperCase() + "</pdfaid:conformance>" +
    '<dc:format>application/pdf</dc:format><dc:title><rdf:Alt><rdf:li xml:lang="x-default">' + x(title) + "</rdf:li></rdf:Alt></dc:title>" +
    (tagged ? "<dc:language><rdf:Bag><rdf:li>fr-FR</rdf:li></rdf:Bag></dc:language>" : "") +
    "<xmp:CreatorTool>LeSacAPDF</xmp:CreatorTool><xmp:CreateDate>" + iso + "</xmp:CreateDate><xmp:ModifyDate>" + iso + "</xmp:ModifyDate>" +
    "<xmp:MetadataDate>" + iso + "</xmp:MetadataDate><pdf:Producer>LeSacAPDF</pdf:Producer>" +
    '</rdf:Description></rdf:RDF></x:xmpmeta>\n<?xpacket end="w"?>';
  doc.catalog.set(N("Metadata"), ctx.register(ctx.stream(new TextEncoder().encode(xmp), { Type: "Metadata", Subtype: "XML" })));
  const id = L.PDFHexString.of(Crypt.hex(Crypt.rnd(16)));
  ctx.trailerInfo.ID = ctx.obj([id, id]);
  const saved = await doc.save({ useObjectStreams: false });
  saved.words = words;
  return saved;
}

