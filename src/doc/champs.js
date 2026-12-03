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
      /* zone de signature électronique : elle n'accepte pas de texte (ce qui y était tapé
         disparaissait à l'enregistrement). On signe avec l'outil Signature. */
      if (a.fieldType === "Sig") continue;
      const q1 = vp.convertToViewportPoint(a.rect[0], a.rect[1]), q2 = vp.convertToViewportPoint(a.rect[2], a.rect[3]);
      const r = [Math.min(q1[0], q2[0]), Math.min(q1[1], q2[1]), Math.max(q1[0], q2[0]), Math.max(q1[1], q2[1])];
      const f = {
        name: a.fieldName, type: a.fieldType, page: p.num - 1,
        x: r[0], y: r[1], w: r[2] - r[0], h: r[3] - r[1],
        multiline: !!a.multiLine, options: a.options || [],
        maxLen: a.maxLen > 0 ? a.maxLen : 0, comb: !!a.comb,          /* nombre de caractères limité, cases « en peigne » */
        radio: !!a.radioButton, check: !!a.checkBox, flags: a.fieldFlags || 0,
        /* zone du PDF (référence de l'objet) : sert à retrouver la case exacte à l'enregistrement */
        wid: a.id,
        /* valeur « cochée » de la case : pdf.js la donne dans exportValue pour une case à cocher,
           dans buttonValue pour un bouton radio ; « Yes » pour une case sans apparence */
        exportValue: a.checkBox ? (a.exportValue || "Yes") : a.radioButton ? (a.buttonValue || "Yes") : undefined,
        size: a.defaultAppearanceData
          ? (a.defaultAppearanceData.fontSize || 0) : 0
      };
      if (S.values[f.name] === undefined) {
        S.values[f.name] = a.fieldValue != null ? a.fieldValue : (f.check || f.radio ? "Off" : "");
      }
      S.fields.push(f); n++;
    }
  }
  distinguishRadios();
  $("#flatRow").hidden = !n;
  if (n) toast(n + " champ" + (n > 1 ? "s" : "") + " à remplir détecté" + (n > 1 ? "s" : "") +
               " : touchez les zones bleues.", 4000);
}

/* texte plus long que le nombre de caractères permis par le champ (MaxLen, cases « en peigne ») :
   - date, numéro, code (chiffres et majuscules) : espaces, points, barres et tirets sont retirés
     (« 01/02/2024 » → « 01022024 », « 06 12 34 56 78 » → « 0612345678 ») ;
   - sinon, ou si cela ne suffit pas, le texte est coupé à la limite, comme dans Acrobat. */
export function fitMaxLen(t, max) {
  if (!max || t.length <= max) return { t, how: null };
  const s = t.replace(/[\s./\-]/g, "");
  return s.length <= max && /^[0-9A-Z]*$/.test(s) ? { t: s, how: "sep" } : { t: t.slice(0, max), how: "cut" };
}

/* boutons radio d'un même champ portant la même valeur (liste /Opt aux libellés identiques,
   par exemple trois boutons « Choix1 ») : sans l'option « boutons à l'unisson » du PDF, ils
   s'excluent l'un l'autre. Chacun reçoit une valeur distincte, sinon cocher l'un les cochait
   tous à l'écran et le PDF enregistré n'en cochait aucun. */
function distinguishRadios() {
  const groups = new Map();
  for (const f of S.fields) {
    if (!f.radio || (f.flags & (1 << 25))) continue;
    const k = f.name + "\u0000" + f.exportValue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(f);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.forEach((f, i) => { f.exportValue = f.exportValue + " (" + (i + 1) + ")"; });
  }
}

/* un même champ peut avoir plusieurs zones (sur une ou plusieurs pages) : elles
   affichent toutes sa valeur, comme dans un lecteur PDF (version 5.0.1) */
function syncField(name, src) {
  const v = S.values[name];
  $$(".field").forEach(o => {
    if (o === src || o._field !== name) return;
    if (o.type === "checkbox" || o.type === "radio") o.checked = !!v && v !== "Off" && v === o._on;
    else o.value = v || "";
  });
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
      /* chaque case a son état « coché » : dans un groupe de cases (même champ, une valeur par case),
         seule la case dont c'est la valeur est cochée */
      el._on = f.exportValue;
      el.checked = S.values[f.name] === el._on;
      el.onchange = () => {
        snapshot();
        S.values[f.name] = el.checked ? el._on : "Off";
        syncField(f.name, el);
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
      el.oninput = () => {
        if (!el._snap) { snapshot(); el._snap = true; }
        /* nombre de caractères limité par le formulaire : la saisie est ajustée tout de suite,
           ce qui est affiché est ce qui sera enregistré et imprimé */
        if (f.maxLen && el.value.length > f.maxLen) el.value = fitMaxLen(el.value, f.maxLen).t;
        S.values[f.name] = el.value; syncField(f.name, el);
      };
      el.setAttribute("autocomplete", "off");
    }
    el._field = f.name;
    el.className = "field" + (f.comb && f.maxLen ? " comb" : "");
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
      const fs = (f.size || Math.min(12, f.h * 0.66)) * S.scale;
      el.style.fontSize = fs + "px";
      /* cases « en peigne » : un caractère par case (police à chasse fixe, 0,6 em par caractère) */
      if (f.comb && f.maxLen) {
        const cell = f.w * S.scale / f.maxLen, cfs = Math.min(fs, cell / 0.75), ls = Math.max(0, cell - 0.6 * cfs);
        el.style.fontSize = cfs + "px"; el.style.letterSpacing = ls + "px"; el.style.paddingLeft = (ls / 2) + "px";
      }
    }
    p.layer.appendChild(el);
  }
}

