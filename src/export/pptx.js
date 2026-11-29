/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { busy, clamp } from "../core/outils.js";
import { NS } from "../edition/annotations.js";
import { extractText, renderPages, xe, zipStore } from "./formats.js";

/* ===================================================== PowerPoint (.pptx)
   Une diapositive par page : image fidèle de la page, ou texte modifiable. */
export async function buildPptx(bytes, title, mode) {
  const imgs = await renderPages(bytes.slice(0), 150, "jpg", (i, n) => busy(true, "Diapositive " + i + " sur " + n + "…"));
  const texts = mode === "text" ? await extractText(bytes.slice(0)) : null;
  const E = 12700;                               /* 1 point = 12 700 EMU */
  const W = Math.round(imgs[0].pw * E), H = Math.round(imgs[0].ph * E);
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const hdr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const RT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
  const files = [], slideIds = [], presRels = [], ctOver = [];
  const spTree = inner => '<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' + inner + "</p:spTree></p:cSld>";
  for (let i = 0; i < imgs.length; i++) {
    const n = i + 1, im = imgs[i];
    /* chaque diapositive garde le format de la page, centrée si les pages diffèrent */
    let cx = W, cy = Math.round(W * im.ph / im.pw);
    if (cy > H) { cy = H; cx = Math.round(H * im.pw / im.ph); }
    const ox = Math.round((W - cx) / 2), oy = Math.round((H - cy) / 2);
    let inner, rels = '<Relationship Id="rId1" Type="' + RT + 'slideLayout" Target="../slideLayouts/slideLayout1.xml"/>';
    if (mode === "text") {
      const paras = (texts[i] || []).map(p => {
        const sz = Math.round(clamp(p.size, 8, 40) * 100);
        return "<a:p>" + p.lines.map((l, k) => (k ? "<a:br><a:rPr lang=\"fr-FR\" sz=\"" + sz + "\"/></a:br>" : "") +
          '<a:r><a:rPr lang="fr-FR" sz="' + sz + '" dirty="0"/><a:t>' + xe(l) + "</a:t></a:r>").join("") + "</a:p>";
      }).join("") || "<a:p><a:endParaRPr lang=\"fr-FR\"/></a:p>";
      const m = Math.round(0.05 * W);
      inner = '<p:sp><p:nvSpPr><p:cNvPr id="2" name="Texte"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' + m + '" y="' + m +
        '"/><a:ext cx="' + (W - 2 * m) + '" cy="' + (H - 2 * m) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>' +
        '<p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>' + paras + "</p:txBody></p:sp>";
    } else {
      files.push({ name: "ppt/media/page" + n + ".jpg", data: new Uint8Array(await im.blob.arrayBuffer()) });
      rels += '<Relationship Id="rId2" Type="' + RT + 'image" Target="../media/page' + n + '.jpg"/>';
      inner = '<p:pic><p:nvPicPr><p:cNvPr id="2" name="Page ' + n + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>' +
        '<p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' + ox + '" y="' + oy +
        '"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
    }
    files.push({ name: "ppt/slides/slide" + n + ".xml", data: hdr + "<p:sld " + NS + ">" + spTree(inner) + "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>" });
    files.push({ name: "ppt/slides/_rels/slide" + n + ".xml.rels", data: hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels + "</Relationships>" });
    slideIds.push('<p:sldId id="' + (255 + n) + '" r:id="rId' + (n + 1) + '"/>');
    presRels.push('<Relationship Id="rId' + (n + 1) + '" Type="' + RT + 'slide" Target="slides/slide' + n + '.xml"/>');
    ctOver.push('<Override PartName="/ppt/slides/slide' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>');
  }
  const theme = hdr + '<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="LeSacAPDF"><a:themeElements>' +
    '<a:clrScheme name="LeSacAPDF"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>' +
    '<a:dk2><a:srgbClr val="1B3558"/></a:dk2><a:lt2><a:srgbClr val="EEF1F5"/></a:lt2><a:accent1><a:srgbClr val="2D6CDF"/></a:accent1><a:accent2><a:srgbClr val="E5484D"/></a:accent2>' +
    '<a:accent3><a:srgbClr val="C98B4E"/></a:accent3><a:accent4><a:srgbClr val="1E8E55"/></a:accent4><a:accent5><a:srgbClr val="9B51E0"/></a:accent5><a:accent6><a:srgbClr val="0F9BB0"/></a:accent6>' +
    '<a:hlink><a:srgbClr val="2D6CDF"/></a:hlink><a:folHlink><a:srgbClr val="9B51E0"/></a:folHlink></a:clrScheme>' +
    '<a:fontScheme name="LeSacAPDF"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>' +
    '<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>' +
    '<a:fmtScheme name="LeSacAPDF"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>' +
    '<a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="38100"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>' +
    '<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>' +
    "</a:fmtScheme></a:themeElements></a:theme>";
  const master = hdr + "<p:sldMaster " + NS + "><p:cSld><p:bg><p:bgRef idx=\"1001\"><a:schemeClr val=\"bg1\"/></p:bgRef></p:bg>" + spTree("").replace("<p:cSld>", "").replace("</p:cSld>", "") +
    '</p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>' +
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>';
  const layout = hdr + "<p:sldLayout " + NS + ' type="blank" preserve="1">' + spTree("").replace("<p:cSld>", '<p:cSld name="Vide">') + "<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>";
  const rel = (id, type, target) => '<Relationship Id="' + id + '" Type="' + RT + type + '" Target="' + target + '"/>';
  const rels = x => hdr + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + x + "</Relationships>";
  const pres = hdr + "<p:presentation " + NS + ' saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>' +
    "<p:sldIdLst>" + slideIds.join("") + '</p:sldIdLst><p:sldSz cx="' + W + '" cy="' + H + '"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>';
  const ct = hdr + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/>' +
    '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
    '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>' +
    '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>' +
    '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>' +
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' + ctOver.join("") + "</Types>";
  const core = hdr + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
    'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + xe(title) + '</dc:title><dc:creator>LeSacAPDF</dc:creator>' +
    '<dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString().slice(0, 19) + "Z</dcterms:created></cp:coreProperties>";
  return zipStore([
    { name: "[Content_Types].xml", data: ct },
    { name: "_rels/.rels", data: rels(rel("rId1", "officeDocument", "ppt/presentation.xml") +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>') },
    { name: "docProps/core.xml", data: core },
    { name: "ppt/presentation.xml", data: pres },
    { name: "ppt/_rels/presentation.xml.rels", data: rels(rel("rId1", "slideMaster", "slideMasters/slideMaster1.xml") + presRels.join("") +
      rel("rId" + (imgs.length + 2), "theme", "theme/theme1.xml")) },
    { name: "ppt/slideMasters/slideMaster1.xml", data: master },
    { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: rels(rel("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml") + rel("rId2", "theme", "../theme/theme1.xml")) },
    { name: "ppt/slideLayouts/slideLayout1.xml", data: layout },
    { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: rels(rel("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")) },
    { name: "ppt/theme/theme1.xml", data: theme }
  ].concat(files));
}

