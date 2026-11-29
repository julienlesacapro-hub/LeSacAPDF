/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, toast } from "../core/outils.js";

/* ------------------------------------------------------- recherche de texte */
export const normc = c => /\s/.test(c) ? " " : c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const Search = {
  hits: [], cur: -1, token: 0, q: "",
  reset() { Search.hits = []; Search.cur = -1; Search.q = ""; Search.token++; $("#searchCount").textContent = "";
            if ($("#searchInput")) $("#searchInput").value = ""; $("#searchBar").hidden = true; Search.render(); },
  open() {
    if (!S.doc) return;
    $("#searchBar").hidden = false;
    const inp = $("#searchInput");
    inp.focus(); try { inp.select(); } catch (e) {}
  },
  close() { Search.reset(); },
  async pageText(p) {
    if (p._txt) return p._txt;
    const tc = await p.page.getTextContent();
    let norm = ""; const map = [];
    tc.items.forEach((it, ii) => {
      const str = it.str || "";
      for (let ci = 0; ci < str.length; ci++) {
        const n = normc(str[ci]);
        for (const ch of n) {
          if (ch === " " && norm.endsWith(" ")) continue;
          norm += ch; map.push([ii, ci]);
        }
      }
      if (it.hasEOL && !norm.endsWith(" ")) { norm += " "; map.push([-1, 0]); }
    });
    p._txt = { norm, map, items: tc.items };
    return p._txt;
  },
  rect(p, item, c0, c1) {
    const [a, b, c, d, e, f] = item.transform;
    const len = Math.max(1, item.str.length);
    const dl = Math.hypot(a, b) || 1, fs = Math.hypot(c, d) || 1;
    const ux = a / dl, uy = b / dl, vx = c / fs, vy = d / fs;
    const t0 = item.width * c0 / len, t1 = item.width * c1 / len;
    const vp = p.page.getViewport({ scale: 1, rotation: p.rot });
    const pts = [];
    for (const t of [t0, t1]) for (const k of [-0.22, 0.95]) {
      pts.push(vp.convertToViewportPoint(e + ux * t + vx * fs * k, f + uy * t + vy * fs * k));
    }
    const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
    const x = Math.min.apply(null, xs), y = Math.min.apply(null, ys);
    return { x, y, w: Math.max.apply(null, xs) - x, h: Math.max.apply(null, ys) - y };
  },
  async run(q) {
    const tok = ++Search.token;
    Search.q = q; Search.hits = []; Search.cur = -1;
    const nq = Array.from(q).map(normc).join("").replace(/\s+/g, " ").trim();
    if (!nq) { $("#searchCount").textContent = ""; Search.render(); return; }
    $("#searchCount").textContent = "…";
    for (let i = 0; i < S.pages.length; i++) {
      const p = S.pages[i];
      let t;
      try { t = await Search.pageText(p); } catch (e) { continue; }
      if (tok !== Search.token) return;
      let from = 0, k;
      while ((k = t.norm.indexOf(nq, from)) >= 0) {
        from = k + nq.length;
        /* regroupe les caractères trouvés par élément de texte */
        const parts = [];
        for (let j = k; j < k + nq.length; j++) {
          const [ii, ci] = t.map[j]; if (ii < 0) continue;
          const last = parts[parts.length - 1];
          if (last && last.ii === ii) last.c1 = ci + 1; else parts.push({ ii, c0: ci, c1: ci + 1 });
        }
        const rects = parts.map(pt => Search.rect(p, t.items[pt.ii], pt.c0, pt.c1));
        if (rects.length) Search.hits.push({ page: i, rects });
      }
      if (Search.hits.length && Search.cur < 0) { Search.cur = 0; Search.render(); Search.show(); }
    }
    if (tok !== Search.token) return;
    Search.count();
    Search.render();
    if (!Search.hits.length) toast("Aucun résultat pour « " + q + " ».", 2000);
  },
  count() {
    $("#searchCount").textContent = Search.hits.length ? (Search.cur + 1) + " / " + Search.hits.length : "0";
  },
  render() {
    $$(".hit").forEach(e => e.remove());
    Search.hits.forEach((h, i) => {
      const p = S.pages[h.page]; if (!p || !p.layer) return;
      for (const r of h.rects) {
        const d = document.createElement("div");
        d.className = "hit" + (i === Search.cur ? " cur" : "");
        d.style.left = (r.x * S.scale - 1) + "px"; d.style.top = (r.y * S.scale - 1) + "px";
        d.style.width = (r.w * S.scale + 2) + "px"; d.style.height = (r.h * S.scale + 2) + "px";
        p.layer.prepend(d);
      }
    });
  },
  show() {
    const h = Search.hits[Search.cur]; if (!h) return;
    const p = S.pages[h.page], r = h.rects[0], v = $("#viewer");
    v.scrollTo({ top: p.el.offsetTop + r.y * S.scale - v.clientHeight * 0.3,
                 left: Math.max(0, p.el.offsetLeft + r.x * S.scale - v.clientWidth * 0.3), behavior: "smooth" });
  },
  step(d) {
    if (!Search.hits.length) return;
    Search.cur = (Search.cur + d + Search.hits.length) % Search.hits.length;
    Search.count(); Search.render(); Search.show();
  }
};

