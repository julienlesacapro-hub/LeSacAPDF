/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, esc, icon, store, toast } from "../core/outils.js";
import { Prof } from "../core/profils.js";
import { setPending } from "../edition/interactions.js";
import { ask } from "../ui/dialogue.js";
import { closeSheet, openSheet } from "../ui/feuilles.js";

/* ============================================================ signatures */
export const Sigs = {
  all: () => store.get(Prof.key("sigs"), []),
  save(list) { store.set(Prof.key("sigs"), list); Sigs.render(); Prof.render(); },
  render() {
    for (const hostId of ["#sigList", "#sigList2"]) {
      const host = $(hostId); host.innerHTML = "";
      const list = Sigs.all();
      if (!list.length) {
        host.innerHTML = '<div class="empty-note">Aucune signature pour l\'instant. ' +
          "Créez-la une fois : elle restera disponible sur cet appareil.</div>";
        continue;
      }
      list.forEach((s, i) => {
        const d = document.createElement("div"); d.className = "chip"; d.setAttribute("role", "button");
        d.innerHTML = '<img alt="" src="' + s.src + '"><span class="t"><b>' + esc(s.name) + "</b></span>" +
          '<button class="x" aria-label="Supprimer">' + icon("trash") + "</button>";
        d.querySelector(".x").onclick = async ev => {
          ev.stopPropagation();
          if (!(await ask("Supprimer « " + s.name + " » ?", "Cette signature sera effacée de l'appareil.", null))) return;
          const l = Sigs.all(); l.splice(i, 1); Sigs.save(l);
        };
        d.onclick = () => Sigs.use(s);
        host.appendChild(d);
      });
    }
  },
  use(s) {
    if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; }
    const im = new Image();
    im.onload = () => {
      closeSheet();
      setPending({ kind: "image", src: s.src, w: 150, ratio: im.height / im.width },
                 "Touchez l'endroit où placer la signature");
    };
    im.src = s.src;
  }
};

export function initSigSheet() {
  const pad = $("#sigPad");
  let ctx = null, drawing = false, last = null, imported = null, color = "#15307a";

  const sw = $("#sigColors");
  ["#15307a", "#111111", "#1d4ed8"].forEach(c => {
    const b = document.createElement("button");
    b.innerHTML = '<span class="dot' + (c === color ? " on" : "") + '" style="background:' + c + '"></span>';
    b.onclick = () => { color = c; $$(".dot", sw).forEach(d => d.classList.toggle("on", d.style.background === b.firstChild.style.background)); };
    sw.appendChild(b);
  });

  function fitPad() {
    const r = pad.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    pad.width = Math.round(r.width * dpr); pad.height = Math.round(r.height * dpr);
    ctx = pad.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = ctx.lineCap = "round";
    pad.dataset.ready = "1";
  }
  const pos = e => { const r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  pad.addEventListener("pointerdown", e => {
    if (!pad.dataset.ready) fitPad();
    try { pad.setPointerCapture(e.pointerId); } catch (er) {}
    drawing = true; last = pos(e);
    ctx.beginPath(); ctx.arc(last[0], last[1], $("#sigW").value / 2, 0, 7);
    ctx.fillStyle = color; ctx.fill();
  });
  pad.addEventListener("pointermove", e => {
    if (!drawing) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    ctx.strokeStyle = color;
    ctx.lineWidth = +$("#sigW").value;
    for (const ce of (evs.length ? evs : [e])) {
      const p = pos(ce);
      ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(p[0], p[1]); ctx.stroke();
      last = p;
    }
  });
  ["pointerup", "pointercancel"].forEach(ev => pad.addEventListener(ev, () => drawing = false));
  $("#sigClear").onclick = () => { if (ctx) ctx.clearRect(0, 0, pad.width, pad.height); };
  window.addEventListener("resize", () => { if ($("#shNewSig").classList.contains("on")) fitPad(); });

  $$("#sigTabs button").forEach(b => b.onclick = () => {
    $$("#sigTabs button").forEach(x => x.classList.toggle("on", x === b));
    $$("#shNewSig .pane").forEach(p => p.classList.toggle("on", p.dataset.pane === b.dataset.tab));
    if (b.dataset.tab === "draw") setTimeout(fitPad, 30);
  });

  $("#sigPick").onclick = () => $("#fileSig").click();
  $("#fileSig").onchange = e => {
    const f = e.target.files[0]; e.target.value = "";
    if (!f) return;
    const rd = new FileReader();
    rd.onload = async () => {
      imported = await downscale(rd.result, 1600);
      refreshPrev();
      if (!$("#sigName").value) $("#sigName").value = (f.name || "").replace(/\.[^.]+$/, "").slice(0, 30);
    };
    rd.readAsDataURL(f);
  };
  const refreshPrev = async () => {
    if (!imported) return;
    $("#sigThrV").textContent = $("#sigThr").value;
    const out = $("#sigTrans").checked
      ? await cleanSignature(imported, +$("#sigThr").value) : imported;
    $("#sigPrev").src = out;
    $("#sigPrev").dataset.out = out;
  };
  $("#sigThr").oninput = refreshPrev;
  $("#sigTrans").onchange = refreshPrev;

  Sigs.openNew = () => {
    $("#sigName").value = "";
    imported = null; $("#sigPrev").removeAttribute("src"); delete $("#sigPrev").dataset.out;
    $$("#sigTabs button")[0].click();
    openSheet("shNewSig");
    setTimeout(() => { fitPad(); }, 320);
  };
  $("#btnNewSig").onclick = Sigs.openNew;

  $("#sigSave").onclick = () => {
    const useDraw = $("#sigTabs .on").dataset.tab === "draw";
    let src;
    if (useDraw) {
      src = pad.dataset.ready ? trimCanvas(pad) : null;
      if (!src) { toast("Signez d'abord dans le cadre."); return; }
    } else {
      src = $("#sigPrev").dataset.out || imported;
      if (!src) { toast("Choisissez une image."); return; }
    }
    const list = Sigs.all();
    const s = { name: $("#sigName").value.trim() || ("Signature " + (list.length + 1)), src };
    list.push(s);
    Sigs.save(list);
    closeSheet();
    toast("Signature enregistrée.");
    if (S.doc) setTimeout(() => Sigs.use(s), 350);
  };
}

/* réduit une image trop grande (photos de téléphone : 12 Mpx et plus) */
export function downscale(src, max) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      if (k >= 1) { res(src); return; }
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      res(/^data:image\/png/i.test(src) ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.88));
    };
    img.onerror = () => res(src);
    img.src = src;
  });
}

/* rend le fond blanc transparent, puis recadre sur le tracé */
export function cleanSignature(src, thr) {
  return new Promise(res => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      const max = 1400, k = Math.min(1, max / Math.max(img.width, img.height));
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const x = c.getContext("2d");
      x.drawImage(img, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height), a = d.data;
      const lo = thr * 0.45;
      for (let i = 0; i < a.length; i += 4) {
        const lum = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2];
        let al = lum >= thr ? 0 : (lum <= lo ? 255 : Math.round(255 * (thr - lum) / (thr - lo)));
        a[i + 3] = Math.min(a[i + 3], al);
        if (al > 0) { const f = 0.75; a[i] *= f; a[i + 1] *= f; a[i + 2] *= f; }
      }
      x.putImageData(d, 0, 0);
      res(trimCanvas(c) || c.toDataURL("image/png"));
    };
    img.onerror = () => res(src);
    img.src = src;
  });
}

/* recadre un canvas sur ses pixels non transparents */
export function trimCanvas(cv) {
  const x = cv.getContext("2d");
  const d = x.getImageData(0, 0, cv.width, cv.height).data;
  let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
  for (let y = 0; y < cv.height; y++) for (let X = 0; X < cv.width; X++) {
    if (d[(y * cv.width + X) * 4 + 3] > 8) {
      if (X < x0) x0 = X; if (X > x1) x1 = X;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(cv.width - 1, x1 + pad); y1 = Math.min(cv.height - 1, y1 + pad);
  const o = document.createElement("canvas");
  o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
  o.getContext("2d").drawImage(cv, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
  return o.toDataURL("image/png");
}

