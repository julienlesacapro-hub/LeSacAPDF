/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, COLORS, CSS_FONT, clamp, esc, icon, toast, uid } from "../core/outils.js";
import { PREF, Prof } from "../core/profils.js";
import { renderItems } from "./annotations.js";
import { getSel, measure, removeItem, select, snapshot, updateUndo } from "./annulation.js";
import { commentSheet, editTextSheet, noteSheet } from "./texte.js";
import { ask } from "../ui/dialogue.js";
import { measureStamp } from "../v31/tampons.js";

/* ================================================ barre contextuelle (ctx) */
export function showProps() {
  const bar = $("#ctxBar");
  const it = getSel();
  if (!it || S.tool !== "select" || S.pending) { bar.hidden = true; bar.innerHTML = ""; document.body.classList.remove("has-sel"); return; }
  const b = (act, html, cls, label) => '<button class="cb ' + (cls || "") + '" data-a="' + act + '"' +
    (label ? ' aria-label="' + label + '"' : "") + ">" + html + "</button>";
  const sep = '<span class="sep"></span>';
  const dots = cur => COLORS.map(c => '<button class="cb" data-a="color" data-c="' + c + '" aria-label="Couleur">' +
    '<span class="dot' + ((cur || "").toLowerCase() === c ? " on" : "") + '" style="background:' + c + '"></span></button>').join("");
  let h = "";
  if (it.type === "text") {
    h += b("edit", icon("edit") + "Modifier") + sep;
    h += b("smaller", icon("minus"), "", "Plus petit") + '<span class="val">' + (Math.round(it.size * 2) / 2) + "</span>" +
         b("bigger", icon("plus"), "", "Plus grand") + sep;
    h += b("bold", "<b>G</b>", it.bold ? "on" : "", "Gras") + b("italic", "<i>I</i>", it.italic ? "on" : "", "Italique");
    h += b("font", '<span style="font-family:' + CSS_FONT[it.font].replace(/"/g, "'") + '">Aa</span>', "", "Police") + sep;
    h += dots(it.color) + sep;
  } else if (it.type === "stamp") {
    h += dots(it.color) + sep + b("smaller", icon("minus"), "", "Plus petit") +
         '<span class="val">' + (Math.round(it.size * 2) / 2) + "</span>" + b("bigger", icon("plus"), "", "Plus grand") + sep;
  } else if (it.type === "check" || it.type === "cross") {
    h += dots(it.color) + sep + b("smaller", icon("minus"), "", "Plus petit") + b("bigger", icon("plus"), "", "Plus grand") + sep;
  } else if (it.type === "circle") {
    h += dots(it.color) + sep + b("thin", icon("minus"), "", "Plus fin") +
         '<span class="val">' + (it.thick || 1.6) + "</span>" + b("thick", icon("plus"), "", "Plus épais") + sep;
  } else if (it.type === "image") {
    h += b("smaller", icon("minus"), "", "Plus petit") + b("bigger", icon("plus"), "", "Plus grand") + sep;
  } else if (it.type === "note") {
    h += b("note", icon("edit") + "Note") + sep;
  } else if (it.type === "rect" || it.type === "line" || it.type === "arrow") {
    h += b("comment", icon("note") + "Commentaire", it.comment ? "on" : "") + sep + dots(it.color) + sep +
         b("thin", icon("minus"), "", "Plus fin") + '<span class="val">' + (it.thick || 2) + "</span>" + b("thick", icon("plus"), "", "Plus épais") + sep;
  } else if (it.type === "ffield") {
    h += b("ffname", icon("edit") + esc(it.name)) + sep;
  }
  h += b("dup", icon("copy"), "", "Dupliquer") + b("del", icon("trash"), "danger", "Supprimer");
  bar.innerHTML = h;
  bar.hidden = false;
  document.body.classList.add("has-sel");   /* la barre recouvre ▶ et le compteur de pages : on les masque */
}

export function ctxAction(a, el) {
  const it = getSel(); if (!it) return;
  const keep = () => {
    if (it.type === "text") {
      PREF.font = it.font; PREF.size = it.size; PREF.color = it.color;
      PREF.bold = it.bold; PREF.italic = it.italic;
    } else if (it.type === "check") PREF.markColor = it.color;
    else if (it.type === "cross") PREF.crossColor = it.color;
    else if (it.type === "circle") { PREF.circleColor = it.color; PREF.circleThick = it.thick; }
    else if (it.type === "stamp") { PREF.stampColor = it.color; PREF.stampSize = it.size; }
    else if (it.type === "rect" || it.type === "line" || it.type === "arrow") { PREF.shapeColor = it.color; PREF.shapeThick = it.thick; }
    Prof.savePref();
  };
  const scaleBox = k => {
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    it.w = Math.max(6, it.w * k); it.h = Math.max(6, it.h * k);
    it.x = cx - it.w / 2; it.y = cy - it.h / 2;
  };
  switch (a) {
    case "edit": editTextSheet(it); return;
    case "note": noteSheet(it); return;
    case "comment": commentSheet(it); return;
    case "ffname": {
      ask("Nom du champ", "Nom unique, visible par les outils qui lisent le formulaire.", it.name).then(v => {
        if (!v || v === it.name) return;
        if (S.items.some(i => i.type === "ffield" && i.name === v) || S.fields.some(f => f.name === v)) { toast("Ce nom est déjà utilisé."); return; }
        snapshot(); it.name = v; renderItems(); showProps();
      });
      return;
    }
    case "del": removeItem(it.id); return;
    case "dup": {
      const c = JSON.parse(JSON.stringify(it));
      c.id = uid(); c.x += 12; c.y += 12;
      if (c.pts) c.pts = c.pts.map(q => [q[0] + 12, q[1] + 12]);
      snapshot(); S.items.push(c); renderItems(); select(c.id);
      return;
    }
    case "color": snapshot(); it.color = el.dataset.c; break;
    case "bold": snapshot(); it.bold = !it.bold; measure(it); break;
    case "italic": snapshot(); it.italic = !it.italic; measure(it); break;
    case "font": {
      snapshot();
      const f = ["Helvetica", "Times", "Courier"];
      it.font = f[(f.indexOf(it.font) + 1) % 3]; measure(it);
      toast("Police : " + it.font, 1200);
      break;
    }
    case "smaller": case "bigger": {
      snapshot();
      if (it.type === "text") { it.size = clamp(it.size + (a === "bigger" ? 1 : -1), 4, 96); measure(it); }
      else if (it.type === "stamp") {
        const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
        it.size = clamp(it.size + (a === "bigger" ? 1 : -1), 5, 60); measureStamp(it);
        it.x = cx - it.w / 2; it.y = cy - it.h / 2;
      }
      else scaleBox(a === "bigger" ? 1.15 : 1 / 1.15);
      break;
    }
    case "thin": case "thick":
      snapshot(); it.thick = clamp(Math.round(((it.thick || 1.6) + (a === "thick" ? 0.4 : -0.4)) * 10) / 10, 0.4, 12); break;
  }
  keep();
  renderItems(); showProps(); updateUndo();
}

