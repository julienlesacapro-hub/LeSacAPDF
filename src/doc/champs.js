/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, $$, toast } from "../core/outils.js";
import { snapshot } from "../edition/annulation.js";

/* ============================================ champs de formulaire AcroForm */
export async function readFormFields() {
  let n = 0;
  for (const p of S.pages) {
    let annots = [];
    try { annots = await p.page.getAnnotations({ intent: "display" }); } catch (e) {}
    const vp = p.page.getViewport({ scale: 1, rotation: p.rot });
    for (const a of annots) {
      if (a.subtype !== "Widget" || !a.fieldName) continue;
      if (a.fieldType === "Btn" && a.pushButton) continue;
      const q1 = vp.convertToViewportPoint(a.rect[0], a.rect[1]), q2 = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
      const r = [Math.min(q1[0], q2[0]), Math.min(q1[1], q2[1]), Math.max(q1[0], q2[0]), Math.max(q1[1], q2[1])];
      const f = {
        name: a.fieldName, type: a.fieldType, page: p.num - 1,
        x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1],
        multiline: !!a.multiLine, options: a.options || [],
        radio: !!a.radioButton, check: !!a.checkBox,
        exportValue: a.buttonValue, size: a.defaultAppearanceData
          ? (a.defaultAppearanceData.fontSize || 0) : 0
      };
      if (S.values[f.name] === undefined) {
        S.values[f.name] = a.fieldValue != null ? a.fieldValue : (f.check || f.radio ? "Off" : "");
      }
      S.fields.push(f); n++;
    }
  }
  $("#flatRow").hidden = !n;
  if (n) toast(n + " champ" + (n > 1 ? "s" : "") + " à remplir détecté" + (n > 1 ? "s" : "") +
               " : touchez les zones bleues.", 4000);
}

export function renderFields() {
  $$(".field").forEach(e => e.remove());
  for (const f of S.fields) {
    const p = S.pages[f.page]; if (!p || !p.layer) continue;
    let el;
    if (f.check || f.radio) {
      el = document.createElement("input");
      el.type = f.radio ? "radio" : "checkbox";
      if (f.radio) el.name = "rg_" + f.name;
      el.checked = f.radio ? S.values[f.name] === f.exportValue
                           : (S.values[f.name] && S.values[f.name] !== "Off");
      el.onchange = () => {
        snapshot();
        S.values[f.name] = el.checked ? (f.exportValue || "Yes") : "Off";
      };
    } else if (f.options && f.options.length) {
      el = document.createElement("select");
      for (const o of f.options) {
        const op = document.createElement("option");
        op.value = o.exportValue != null ? o.exportValue : o;
        op.textContent = o.displayValue != null ? o.displayValue : o;
        el.appendChild(op);
      }
      el.value = S.values[f.name] || "";
      el.onchange = () => { snapshot(); S.values[f.name] = el.value; };
    } else {
      el = document.createElement(f.multiline ? "textarea" : "input");
      if (!f.multiline) el.type = "text";
      el.value = S.values[f.name] || "";
      /* texte : une étape par saisie (au premier caractère tapé dans le champ) */
      el.onfocus = () => { el._snap = false; };
      el.oninput = () => { if (!el._snap) { snapshot(); el._snap = true; } S.values[f.name] = el.value; };
      el.setAttribute("autocomplete", "off");
    }
    el.className = "field";
    el.title = f.name;
    if (S.readOnly) el.disabled = true;
    el.style.left = (f.x * S.scale) + "px";
    el.style.top = (f.y * S.scale) + "px";
    if (f.check || f.radio) {
      const s = Math.min(f.w, f.h) * S.scale;
      el.style.width = s + "px"; el.style.height = s + "px";
    } else {
      el.style.width = (f.w * S.scale) + "px";
      el.style.height = (f.h * S.scale) + "px";
      el.style.fontSize = ((f.size || Math.min(12, f.h * 0.66)) * S.scale) + "px";
    }
    p.layer.appendChild(el);
  }
}

