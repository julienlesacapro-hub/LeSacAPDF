/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { $, $$, clamp, toast } from "../core/outils.js";
import { Org } from "../pages/organiser.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";

/* ---------------------------------------------------- recadrage (version 4.8) */
export const Crop = {
  entries: [], d: null,
  async open(entries) {
    Crop.entries = entries.filter(e => !e.blank);
    if (!Crop.entries.length) { toast("Sélectionnez une page (pas une page blanche)."); return; }
    const e = Crop.entries[0], c = e.crop || [0, 0, 0, 0];
    ["cropT", "cropB", "cropL", "cropR"].forEach((id, k) => { $("#" + id).value = Math.round([c[1], c[3], c[0], c[2]][k] * 100); });
    $("#cropSub").textContent = Crop.entries.length > 1 ? "Le même cadre sera appliqué aux " + Crop.entries.length + " pages sélectionnées." : "Réglez les marges à retirer.";
    openSheet("shCrop");
    const cv = $("#cropCv"), box = $("#cropPrev");
    const r = await Org.drawEntry(e, cv, (w, h) => Math.min(260 / h, (box.clientWidth || 300) / w) * Math.min(window.devicePixelRatio || 1, 2), true);
    cv.style.width = (cv.width / Math.min(window.devicePixelRatio || 1, 2)) + "px";
    Crop.d = r; Crop.show();
  },
  vals() { const v = id => clamp((parseFloat($("#" + id).value) || 0) / 100, 0, 0.45); return [v("cropL"), v("cropT"), v("cropR"), v("cropB")]; },
  show() {
    const [l, t, r, b] = Crop.vals(), f = $("#cropFrame");
    f.style.left = l * 100 + "%"; f.style.top = t * 100 + "%"; f.style.right = r * 100 + "%"; f.style.bottom = b * 100 + "%";
    ["cropT", "cropB", "cropL", "cropR"].forEach(id => { $("#" + id + "V").textContent = $("#" + id).value + " %"; });
  },
  /* marges blanches : zone non blanche de la page, + 1,5 % de marge */
  auto() {
    const cv = $("#cropCv"), x = cv.getContext("2d"), W = cv.width, H = cv.height, d = x.getImageData(0, 0, W, H).data;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const i = (y * W + xx) * 4;
      if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) { toast("Page vide : rien à recadrer."); return; }
    const m = 0.015, pct = v => Math.max(0, Math.round((v - m) * 100));
    $("#cropL").value = pct(x0 / W); $("#cropT").value = pct(y0 / H); $("#cropR").value = pct(1 - (x1 + 1) / W); $("#cropB").value = pct(1 - (y1 + 1) / H);
    Crop.show();
  },
  apply(reset) {
    const v = reset ? null : Crop.vals();
    const none = !v || v.every(x => x === 0);
    for (const e of Crop.entries) e.crop = none ? null : v.slice();
    closeSheet();
    $$(".otile").forEach(t => { if (Crop.entries.some(e => e.id === t.dataset.id)) { t._done = false; Org.paint(t); } });
    Org.sel = []; Org.renderAll();
    toast(none ? "Recadrage retiré." : Crop.entries.length + " page" + (Crop.entries.length > 1 ? "s" : "") + " recadrée" + (Crop.entries.length > 1 ? "s" : "") + " (appliqué à la création du PDF).", 3500);
  }
};
