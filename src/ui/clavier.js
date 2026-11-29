/* LeSacAPDF — © 2026 LESACA Julien — Tous droits réservés. */
/* ================================================================ clavier
   iPhone : le clavier virtuel recouvre les feuilles du bas ; on les remonte. */
export function initKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const upd = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty("--kb", (kb > 60 ? kb : 0) + "px");
  };
  vv.addEventListener("resize", upd);
  vv.addEventListener("scroll", upd);
}

