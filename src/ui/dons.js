/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
import { DON_URL } from "../core/entete.js";
import { toast } from "../core/outils.js";

/* ----------------------------------------------------- dons (PROMEDNAV) */
export function faireUnDon() {
  if (!DON_URL) { toast("Le lien de don sera activé prochainement. Merci pour votre soutien !", 3500); return; }
  window.open(DON_URL, "_blank", "noopener");
}

