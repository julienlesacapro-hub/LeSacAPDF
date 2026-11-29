/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, CSS_FONT, clamp, pdfLib } from "../core/outils.js";
import { measure } from "../edition/annulation.js";
import { clean, embed, getFont, hexRgb, mapPt } from "../export/vectoriel.js";

/* ================================================================ filigrane */
export const WM_PRESETS = ["PROJET", "CONFIDENTIEL", "Usage exclusivement destiné à la location", "COPIE",
                    "BROUILLON", "DOCUMENT DE TRAVAIL", "ANNULÉ", "NE PAS DIFFUSER"];
export const WM_DEF = { type: "text", text: "CONFIDENTIEL", font: "Helvetica", bold: true, color: "#c0392b",
                 opacity: 0.25, pos: "diag", size: 60, fit: true, pages: "all", scale: 0.5, src: null, ratio: 1 };
export const WM = {
  /* taille effective du texte (ajustée à la page si « fit ») */
  size(pw, ph, wm, widthAt100) {
    if (!wm.fit || wm.pos === "tile" || wm.pos === "top" || wm.pos === "bottom") return wm.size;
    const target = wm.pos === "diag" ? Math.hypot(pw, ph) * 0.72 : pw * 0.8;
    return clamp(target / Math.max(1, widthAt100) * 100, 8, 220);
  },
  /* positions (centres) et angle en degrés, sens trigonométrique, repère « écran » */
  places(pw, ph, wm, w, h) {
    const diag = Math.atan2(ph, pw) * 180 / Math.PI;
    switch (wm.pos) {
      case "diag": return [{ cx: pw / 2, cy: ph / 2, a: diag }];
      case "top": return [{ cx: pw / 2, cy: Math.max(h / 2 + 14, ph * 0.06), a: 0 }];
      case "bottom": return [{ cx: pw / 2, cy: ph - Math.max(h / 2 + 14, ph * 0.06), a: 0 }];
      case "tile": {
        const out = [], sx = w * 1.25 + 40, sy = h * 3.2 + 40;
        for (let y = sy / 2, r = 0; y < ph + sy; y += sy, r++)
          for (let x = (r % 2 ? sx / 2 : 0); x < pw + sx; x += sx) out.push({ cx: x, cy: y, a: 30 });
        return out;
      }
      default: return [{ cx: pw / 2, cy: ph / 2, a: 0 }];
    }
  },
  measure(text, font, bold, size) {
    const c = measure._c || (measure._c = document.createElement("canvas").getContext("2d"));
    c.font = (bold ? "bold " : "") + size + "px " + CSS_FONT[font];
    return c.measureText(text).width;
  },
  /* aperçu dans l'éditeur */
  render() {
    $$(".wmk").forEach(e => e.remove());
    const wm = S.wm; if (!wm) return;
    S.pages.forEach((p, i) => {
      if (!p.layer || (wm.pages === "first" && i > 0)) return;
      let w, h, size = 0;
      if (wm.type === "image" && wm.src) { w = p.dw * wm.scale; h = w * wm.ratio; }
      else {
        size = WM.size(p.dw, p.dh, wm, WM.measure(wm.text, wm.font, wm.bold, 100));
        w = WM.measure(wm.text, wm.font, wm.bold, size); h = size;
      }
      for (const q of WM.places(p.dw, p.dh, wm, w, h)) {
        const d = document.createElement("div");
        d.className = "wmk";
        d.style.left = (q.cx * S.scale) + "px"; d.style.top = (q.cy * S.scale) + "px";
        d.style.opacity = wm.opacity;
        d.style.transform = "translate(-50%,-50%) rotate(" + (-q.a) + "deg)";
        if (wm.type === "image" && wm.src) {
          const im = document.createElement("img"); im.src = wm.src; im.alt = "";
          im.style.width = (w * S.scale) + "px"; im.style.height = (h * S.scale) + "px";
          d.appendChild(im);
        } else {
          d.textContent = wm.text; d.style.color = wm.color;
          d.style.font = (wm.bold ? "bold " : "") + (size * S.scale) + "px " + CSS_FONT[wm.font];
        }
        p.layer.prepend(d);
      }
    });
  },
  /* dessin dans le PDF (pdf-lib) */
  async draw(doc, page, g, idx, fonts) {
    const wm = S.wm; if (!wm || (wm.pages === "first" && idx > 0)) return;
    const L = (await pdfLib());
    const pw = (g.rot === 90 || g.rot === 270) ? g.ph : g.pw, ph = (g.rot === 90 || g.rot === 270) ? g.pw : g.ph;
    const geo = (q, w, h, upShift) => {
      const a = q.a * Math.PI / 180, dir = [Math.cos(a), -Math.sin(a)], up = [-Math.sin(a), -Math.cos(a)];
      return mapPt(q.cx - dir[0] * w / 2 - up[0] * upShift, q.cy - dir[1] * w / 2 - up[1] * upShift, g);
    };
    if (wm.type === "image" && wm.src) {
      const img = await embed(doc, wm.src); if (!img) return;
      const w = pw * wm.scale, h = w * wm.ratio;
      for (const q of WM.places(pw, ph, wm, w, h)) {
        const P = geo(q, w, h, h / 2);
        page.drawImage(img, { x: P[0], y: P[1], width: w, height: h, opacity: wm.opacity, rotate: L.degrees(g.rot + q.a) });
      }
      return;
    }
    const f = await getFont(doc, fonts, { font: wm.font, bold: wm.bold });
    const t = clean(wm.text);
    const size = WM.size(pw, ph, wm, f.widthOfTextAtSize(t, 100));
    const w = f.widthOfTextAtSize(t, size), cap = size * 0.7;
    for (const q of WM.places(pw, ph, wm, w, size)) {
      const P = geo(q, w, cap, cap / 2);
      page.drawText(t, { x: P[0], y: P[1], size, font: f, color: hexRgb(wm.color, L), opacity: wm.opacity,
        rotate: L.degrees(g.rot + q.a) });
    }
  }
};

