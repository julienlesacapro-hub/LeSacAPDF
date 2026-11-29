/* =========================================================================
   LeSacAPDF — remplissage de formulaires, texte, images et signatures.
   Version mobile (Android / iPhone) de l'éditeur PDF.
   100 % local : aucun fichier ne quitte l'appareil.
   © 2026 LESACA Julien — Tous droits réservés.

   Point d'entrée : un module par fonction, assemblés et minifiés par
   tools/build.mjs (esbuild) dans www/js/.
   ========================================================================= */
import "./core/entete.js";
import "./core/pdfjs.js";
import "./core/outils.js";
import "./core/profils.js";
import "./core/etat.js";
import "./ui/feuilles.js";
import "./doc/ouverture.js";
import "./doc/rendu.js";
import "./doc/champs.js";
import "./edition/annulation.js";
import "./edition/annotations.js";
import "./edition/formes.js";
import "./edition/glisser.js";
import "./edition/texte.js";
import "./edition/interactions.js";
import "./edition/barre.js";
import "./edition/outils.js";
import "./edition/pincer.js";
import "./bibliotheque/signatures.js";
import "./bibliotheque/textes.js";
import "./export/vectoriel.js";
import "./export/allege.js";
import "./ui/partage.js";
import "./ui/dialogue.js";
import "./ui/installation.js";
import "./ui/partage-recu.js";
import "./ui/clavier.js";
import "./v31/entete.js";
import "./v31/tampons.js";
import "./v31/recherche.js";
import "./v31/recents.js";
import "./v31/impression.js";
import "./v31/resultat.js";
import "./pages/organiser.js";
import "./scanner/scanner.js";
import "./ui/dons.js";
import "./export/formats.js";
import "./v4/entete.js";
import "./v4/filigrane.js";
import "./v4/censure.js";
import "./securite/chiffrement.js";
import "./diaporama/diaporama.js";
import "./init/v4.js";
import "./init/v31.js";
import "./v48/entetes.js";
import "./v48/signets.js";
import "./v48/voix.js";
import "./v48/commentaires.js";
import "./v48/recadrage.js";
import "./init/versions.js";
import { start } from "./init/demarrage.js";

/* tous les modules sont évalués : l'application peut démarrer */
start();
