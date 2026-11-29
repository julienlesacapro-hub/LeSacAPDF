/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { S } from "../core/etat.js";
import { $, esc, icon, store, toast } from "../core/outils.js";
import { Prof } from "../core/profils.js";
import { setPending } from "../edition/interactions.js";
import { textSheet } from "../edition/texte.js";
import { ask } from "../ui/dialogue.js";
import { closeSheet } from "../ui/feuilles.js";

/* ======================================================= blocs de texte */
export const Snips = {
  all: () => store.get(Prof.key("snips"), []),
  save(l) { store.set(Prof.key("snips"), l); Snips.render(); Prof.render(); },
  render() {
    for (const hostId of ["#snipList", "#snipList2"]) {
      const host = $(hostId); host.innerHTML = "";
      const list = Snips.all();
      if (!list.length) {
        host.innerHTML = '<div class="empty-note">Enregistrez ici les textes que vous réutilisez ' +
          "(en-tête, adresse, RPPS…).</div>";
        continue;
      }
      list.forEach((s, i) => {
        const d = document.createElement("div"); d.className = "chip"; d.setAttribute("role", "button");
        d.innerHTML = '<span class="t"><b>' + esc(s.name) + "</b><small>" + esc(s.text.replace(/\n/g, " · ")) +
          '</small></span><button class="x" aria-label="Supprimer">' + icon("trash") + "</button>";
        d.querySelector(".x").onclick = async ev => {
          ev.stopPropagation();
          if (!(await ask("Supprimer « " + s.name + " » ?", "", null))) return;
          const l = Snips.all(); l.splice(i, 1); Snips.save(l);
        };
        d.onclick = () => {
          if (!S.doc) { toast("Ouvrez d'abord un PDF."); return; }
          closeSheet();
          setPending({ kind: "text", text: s.text }, "Touchez l'endroit où placer « " + s.name + " »");
        };
        host.appendChild(d);
      });
    }
  },
  openNew() { textSheet({ kind: "snip" }, "Nouveau texte enregistré", "", true); }
};

