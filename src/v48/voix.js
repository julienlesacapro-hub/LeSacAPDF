/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, icon, toast } from "../core/outils.js";
import { PREF, Prof } from "../core/profils.js";
import { Search } from "../v31/recherche.js";

/* =====================================================================
   VERSION 4.8 — lecture à voix haute (synthèse vocale du téléphone),
   phrase par phrase, avec surlignage et défilement automatique.
   ===================================================================== */
export const Speak = {
  on: false, page: 0, chunks: [], k: 0, rates: [0.8, 1, 1.25, 1.5, 1.75], token: 0,
  voice() {
    const vs = speechSynthesis.getVoices();
    return vs.find(v => /^fr(-|_)FR/i.test(v.lang) && v.localService) || vs.find(v => /^fr/i.test(v.lang)) || null;
  },
  /* phrases d'une page, avec les zones de texte correspondantes */
  async pageChunks(i) {
    const p = S.pages[i]; if (!p) return [];
    const t = await Search.pageText(p), out = [];
    let cur = null;
    t.items.forEach(it => {
      const s = it.str || ""; if (!s.trim()) { if (cur && it.hasEOL) cur.text += " "; return; }
      if (!cur) cur = { text: "", boxes: [], page: i };
      cur.text += (cur.text && !/\s$/.test(cur.text) && !/^[,.;:!?)]/.test(s) ? " " : "") + s;
      cur.boxes.push(Search.rect(p, it, 0, s.length));
      if (/[.!?…:;]["»)]?\s*$/.test(s) || cur.text.length > 280) { out.push(cur); cur = null; }
      else if (it.hasEOL) cur.text += " ";
    });
    if (cur) out.push(cur);
    return out.filter(c => /[\p{L}\p{N}]/u.test(c.text));
  },
  async start(from) {
    if (!("speechSynthesis" in window)) { toast("Lecture à voix haute indisponible sur ce navigateur."); return; }
    Speak.stop(true);
    Speak.on = true; Speak.paused = false; Speak.page = from || 0; Speak.k = 0;
    $("#ttsBar").hidden = false; document.body.classList.add("speaking"); Speak.bar();
    Speak.chunks = await Speak.pageChunks(Speak.page);
    if (!Speak.chunks.length) {
      /* page sans texte : on cherche la suivante, sinon on prévient */
      let j = Speak.page + 1;
      while (j < S.pages.length && !(Speak.chunks = await Speak.pageChunks(j)).length) j++;
      if (!Speak.chunks.length) { Speak.stop(); toast("Pas de texte à lire. Pour un scan : menu ⋮ → Reconnaître le texte.", 5000); return; }
      Speak.page = j;
    }
    Speak.say();
  },
  say() {
    const tok = ++Speak.token, c = Speak.chunks[Speak.k];
    if (!Speak.on || !c) return;
    Speak.mark(c);
    const u = new SpeechSynthesisUtterance(c.text);
    u.lang = "fr-FR"; const v = Speak.voice(); if (v) u.voice = v;
    u.rate = PREF.ttsRate || 1;
    u.onend = () => { if (tok === Speak.token && Speak.on && !Speak.paused) Speak.next(); };
    u.onerror = e => { if (tok === Speak.token && e.error !== "interrupted" && e.error !== "canceled") { console.warn("synthèse vocale :", e.error); Speak.next(); } };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    Speak.bar();
  },
  async next() {
    if (Speak.k < Speak.chunks.length - 1) { Speak.k++; Speak.say(); return; }
    let j = Speak.page + 1, ch = [];
    while (j < S.pages.length && !(ch = await Speak.pageChunks(j)).length) j++;
    if (!ch.length) { Speak.stop(); toast("Lecture terminée."); return; }
    Speak.page = j; Speak.chunks = ch; Speak.k = 0; Speak.say();
  },
  async prev() {
    if (Speak.k > 0) { Speak.k--; Speak.say(); return; }
    let j = Speak.page - 1, ch = [];
    while (j >= 0 && !(ch = await Speak.pageChunks(j)).length) j--;
    if (!ch.length) { Speak.say(); return; }
    Speak.page = j; Speak.chunks = ch; Speak.k = ch.length - 1; Speak.say();
  },
  /* pause : on interrompt et on reprend au début de la phrase (pause native peu fiable sur Android) */
  toggle() {
    if (!Speak.on) return;
    Speak.paused = !Speak.paused;
    if (Speak.paused) { Speak.token++; speechSynthesis.cancel(); } else Speak.say();
    Speak.bar();
  },
  rate() {
    const r = Speak.rates, k = r.indexOf(PREF.ttsRate || 1);
    PREF.ttsRate = r[(k + 1) % r.length]; Prof.savePref(); Speak.bar();
    if (Speak.on && !Speak.paused) Speak.say();
  },
  stop(silent) {
    Speak.token++; Speak.on = false; Speak.paused = false;
    try { speechSynthesis.cancel(); } catch (e) {}
    $$(".ttshl").forEach(e => e.remove());
    $("#ttsBar").hidden = true; document.body.classList.remove("speaking");
  },
  mark(c) {
    $$(".ttshl").forEach(e => e.remove());
    const p = S.pages[c.page]; if (!p || !p.layer) return;
    for (const b of c.boxes) {
      const d = document.createElement("div"); d.className = "ttshl";
      d.style.cssText = "left:" + b.x * S.scale + "px;top:" + b.y * S.scale + "px;width:" + b.w * S.scale + "px;height:" + b.h * S.scale + "px";
      p.layer.appendChild(d);
    }
    const v = $("#viewer"), b0 = c.boxes[0];
    if (b0) {
      const y = p.el.offsetTop + b0.y * S.scale;
      if (y < v.scrollTop + 60 || y > v.scrollTop + v.clientHeight - 160) v.scrollTo({ top: y - v.clientHeight * 0.3, behavior: "smooth" });
    }
  },
  bar() {
    $("#ttsPlay").innerHTML = icon(Speak.paused ? "run" : "pause");
    $("#ttsPlay").setAttribute("aria-label", Speak.paused ? "Reprendre" : "Pause");
    $("#ttsRate").textContent = "× " + String(PREF.ttsRate || 1).replace(".", ",");
    $("#ttsInfo").textContent = "Page " + (Speak.page + 1);
  }
};

