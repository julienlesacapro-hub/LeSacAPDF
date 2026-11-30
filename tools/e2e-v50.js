// Test de la version 5.0 : plusieurs documents ouverts, volet à gauche.
// Téléphone : ouverture de plusieurs PDF d'un coup, volet affiché dès 2 documents, changement de
// document (annotations, historique d'annulation et champs conservés pour chacun), document déjà
// ouvert, pastille « modifié » retirée à l'enregistrement, fermeture avec confirmation, retour à
// l'accueil. Ordinateur (souris) : le volet replié s'élargit au survol et affiche les titres ; clic
// sur le bouton du volet ; raccourci clavier ; largeur du document ajustée au volet.
// Usage : node tools/serve.js 8765 &
//   node tools/e2e-v50.js <dossier fixtures> <dossier résultats> [android|iphone]
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const [F, outDir, devName] = process.argv.slice(2);
const dev = devName === "iphone"
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1" }
  : devices["Pixel 7"];
const tag = devName || "android";
fs.mkdirSync(outDir, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error("ÉCHEC : " + m); console.log("✓ " + m); };
const fx = n => path.join(F, n);
const out = n => path.join(outDir, tag + "-v50-" + n);
const URL0 = "http://localhost:8765/";

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const watch = p => { p.on("pageerror", e => errors.push(e.message)); p.on("console", m => { if (m.type() === "error") errors.push(m.text()); }); };

  /* =========================================================== téléphone */
  const ctx = await b.newContext({ ...dev, acceptDownloads: true, locale: "fr-FR" });
  await ctx.addInitScript(() => { delete window.showSaveFilePicker; });
  const p = await ctx.newPage(); watch(p);
  await p.goto(URL0); await p.waitForFunction(() => window.__storeReady);
  const title = () => p.locator("#docTitle").textContent();
  const nDocs = () => p.locator("#railList .ritem").count();
  const painted = () => p.waitForFunction(() => document.querySelectorAll(".page canvas").length > 0 &&
    Array.from(document.querySelectorAll(".page canvas")).some(c => c.width > 1), null, { timeout: 20000 });
  const waitDocs = n => p.waitForFunction(k => document.querySelectorAll("#railList .ritem").length === k, n, { timeout: 30000 });
  const items = () => p.locator("#pages .item").count();
  const railItem = name => p.locator("#railList .ritem", { has: p.locator(".rl b", { hasText: new RegExp("^" + name + "$") }) });

  /* 1. un seul document : pas de volet sur téléphone (la largeur reste au document) */
  await p.setInputFiles("#filePdf", fx("test.pdf"));
  await waitDocs(1); await painted();
  ok(await title() === "test", "1er document ouvert");
  ok(!(await p.locator("#docRail").isVisible()), "téléphone, 1 document : volet masqué");
  const bb = await p.locator(".page").first().boundingBox();
  await p.locator(".tool[data-tool=check]").tap();
  await p.locator(".page").first().locator(".layer").tap({ position: { x: bb.width * 0.8, y: bb.height * 0.3 } });
  await p.waitForTimeout(300);
  ok(await items() === 1, "coche ajoutée dans « test »");

  /* 2. deux PDF choisis d'un coup : chacun s'ajoute, sans question ni perte de la coche */
  await p.setInputFiles("#filePdf", [fx("annexe.pdf"), fx("testB.pdf")]);
  await waitDocs(3); await painted();
  ok(!(await p.locator("#shAsk.on").count()), "aucune demande « Ouvrir un autre document ? »");
  ok(await title() === "testB", "dernier PDF choisi affiché");
  ok(await p.locator("#docRail").isVisible(), "téléphone, 3 documents : volet affiché");
  const rw = (await p.locator("#docRail").boundingBox()).width;
  ok(rw >= 44 && rw <= 60, "volet replié étroit sur téléphone (" + Math.round(rw) + " px)");
  ok(await p.locator("#railList .ritem.on .rl b").textContent() === "testB", "document affiché repéré dans le volet");
  await p.waitForFunction(() => document.querySelectorAll("#railList .rthumb canvas").length === 3, null, { timeout: 10000 });
  ok(true, "vignette de la première page pour chaque document");
  ok(await railItem("test").evaluate(e => e.classList.contains("dirty")), "« test » marqué modifié (coche non enregistrée)");
  ok(!(await railItem("annexe").evaluate(e => e.classList.contains("dirty"))), "« annexe » non modifié");
  const vw = await p.evaluate(() => { const v = document.querySelector("#viewer"); return v.scrollWidth <= v.clientWidth + 1; });
  ok(vw, "page ajustée à la largeur restante (pas de défilement horizontal)");
  await p.screenshot({ path: out("volet-replie.png") });

  /* 3. changement de document : la coche et l'historique de « test » sont intacts */
  await railItem("test").locator(".rgo").tap();
  await painted();
  ok(await title() === "test", "retour à « test » d'un appui sur sa vignette");
  ok(await items() === 1, "la coche de « test » est toujours là");
  ok(!(await p.locator("#btnUndo").isDisabled()), "historique d'annulation de « test » conservé");
  await p.locator("#btnUndo").tap(); await p.waitForTimeout(300);
  ok(await items() === 0, "annulation dans « test »");
  await railItem("annexe").locator(".rgo").tap(); await painted();
  ok(await title() === "annexe" && await items() === 0, "« annexe » affiché, sans annotation");
  ok(await p.locator("#btnUndo").isDisabled() && await p.locator("#btnRedo").isDisabled(), "« annexe » : historique distinct (vide)");
  await railItem("test").locator(".rgo").tap(); await painted();
  ok(!(await p.locator("#btnRedo").isDisabled()), "« test » : « Rétablir » toujours disponible");
  await p.locator("#btnRedo").evaluate(e => e.click()); await p.waitForTimeout(300);   /* bouton masqué sur petit écran */
  ok(await items() === 1, "rétablissement de la coche dans « test »");

  /* 4. document déjà ouvert : on y revient au lieu de l'ouvrir deux fois */
  await railItem("annexe").locator(".rgo").tap(); await painted();
  await p.setInputFiles("#filePdf", fx("test.pdf"));
  await p.waitForFunction(() => document.querySelector("#docTitle").textContent === "test", null, { timeout: 10000 });
  ok(await nDocs() === 3, "PDF déjà ouvert : pas de doublon");
  ok(/déjà ouvert/.test(await p.locator("#toast").textContent()), "message « déjà ouvert »");
  ok(await items() === 1, "le document déjà ouvert garde sa coche");

  /* 5. volet déplié d'un appui : titres, nombre de pages, état */
  await p.locator("#railToggle").tap(); await p.waitForTimeout(350);
  ok(await p.locator("#docRail").evaluate(e => e.classList.contains("open")), "volet déplié d'un appui");
  const pw = (await p.locator("#docRail .railpanel").boundingBox()).width;
  ok(pw > 240, "volet déplié : " + Math.round(pw) + " px");
  ok(await p.locator("#railList .ritem.on .rl b").isVisible() && +(await p.locator("#railList .ritem.on .rl").evaluate(e => getComputedStyle(e).opacity)) > 0.9,
    "titres lisibles dans le volet déplié");
  ok(/page/.test(await railItem("test").locator(".rl small").textContent()) && /modifié/.test(await railItem("test").locator(".rl small").textContent()),
    "nombre de pages et état « modifié » affichés");
  ok(await p.locator("#railToggle").getAttribute("aria-expanded") === "true", "accessibilité : aria-expanded");
  await p.screenshot({ path: out("volet-deplie.png") });
  await p.locator("#viewer").tap({ position: { x: 300, y: 300 } }); await p.waitForTimeout(300);
  ok(!(await p.locator("#docRail").evaluate(e => e.classList.contains("open"))), "appui hors du volet : il se replie");

  /* 6. enregistrement du document complet : la pastille « modifié » disparaît */
  await p.locator("#btnSave").tap(); await p.waitForTimeout(300);
  await p.locator('#saveFmt [data-f="pdf"]').tap();
  await p.locator('input[name=smode][value=vector]').check();
  await p.locator("#saveGo").tap();
  await p.waitForSelector("#saveDone:not([hidden])", { timeout: 60000 });
  await Promise.all([p.waitForEvent("download"), p.locator("#doneDl").tap()]);
  await p.evaluate(() => document.querySelector("#scrim").click());
  await p.waitForTimeout(300);
  ok(!(await railItem("test").evaluate(e => e.classList.contains("dirty"))), "après enregistrement : « test » n'est plus marqué modifié");

  /* 7. fermeture d'un document modifié : confirmation, puis document voisin */
  await p.locator(".tool[data-tool=check]").tap();
  await p.locator(".page").first().locator(".layer").tap({ position: { x: bb.width * 0.5, y: bb.height * 0.5 } });
  await p.waitForTimeout(300);
  ok(await railItem("test").evaluate(e => e.classList.contains("dirty")), "nouvelle coche : « test » de nouveau modifié");
  await p.locator("#railToggle").tap(); await p.waitForTimeout(300);
  await railItem("test").locator(".rclose").tap();
  await p.waitForSelector("#shAsk.on");
  ok(/test/.test(await p.locator("#askTitle").textContent()), "confirmation avant de fermer un document modifié");
  await p.locator("#askCancel").tap(); await p.waitForTimeout(300);
  ok(await nDocs() === 3, "« Garder ouvert » : rien n'est fermé");
  await railItem("test").locator(".rclose").tap();
  await p.waitForSelector("#shAsk.on"); await p.locator("#askOk").tap();
  await waitDocs(2); await painted();
  ok(["annexe", "testB"].includes(await title()), "document voisin affiché après fermeture (" + await title() + ")");
  /* fermeture d'un document non affiché et non modifié : sans question */
  const other = (await title()) === "annexe" ? "testB" : "annexe";
  if (!(await p.locator("#docRail").evaluate(e => e.classList.contains("open")))) { await p.locator("#railToggle").tap(); await p.waitForTimeout(300); }
  await railItem(other).locator(".rclose").tap(); await p.waitForTimeout(300);
  ok(!(await p.locator("#shAsk.on").count()) && await nDocs() === 1, "document non modifié fermé sans question");
  ok(!(await p.locator("#docRail").isVisible()), "téléphone, 1 document : volet de nouveau masqué");

  /* 8. menu « Fermer ce document » : dernier document fermé, retour à l'accueil */
  await p.locator("#btnMenu").tap(); await p.waitForTimeout(300);
  await p.locator('#shMenu [data-m="closedoc"]').tap(); await p.waitForTimeout(400);
  ok(await nDocs() === 0, "menu « Fermer ce document »");
  ok(await p.locator("#empty").isVisible() && await title() === "LeSacAPDF", "plus aucun document : écran d'accueil");
  ok(/Tout faire/.test(await p.locator("#docSub").textContent()), "sous-titre d'accueil rétabli");
  ok(await p.locator("#pages .page").count() === 0 && await p.locator("#btnSave").isDisabled(), "accueil : pages et enregistrement retirés");
  await ctx.close();

  /* =========================================================== ordinateur */
  const dctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: "fr-FR" });
  const d = await dctx.newPage(); watch(d);
  await d.goto(URL0); await d.waitForFunction(() => window.__storeReady);
  await d.setInputFiles("#filePdf", fx("test.pdf"));
  await d.waitForFunction(() => document.querySelectorAll("#railList .ritem").length === 1, null, { timeout: 30000 });
  ok(await d.locator("#docRail").isVisible(), "ordinateur : volet affiché dès le 1er document");
  await d.setInputFiles("#filePdf", [fx("annexe.pdf"), fx("cmp-a.pdf")]);
  await d.waitForFunction(() => document.querySelectorAll("#railList .ritem").length === 3, null, { timeout: 30000 });
  await d.waitForTimeout(400);
  const w0 = (await d.locator("#docRail .railpanel").boundingBox()).width;
  ok(w0 <= 64, "volet replié : " + Math.round(w0) + " px");
  ok(+(await d.locator("#railList .ritem .rl").first().evaluate(e => getComputedStyle(e).opacity)) < 0.1, "replié : titres masqués");
  await d.mouse.move(30, 200); await d.waitForTimeout(600);
  const w1 = (await d.locator("#docRail .railpanel").boundingBox()).width;
  ok(w1 > 260, "survol de la souris : volet élargi (" + Math.round(w1) + " px)");
  ok(+(await d.locator("#railList .ritem .rl").first().evaluate(e => getComputedStyle(e).opacity)) > 0.9, "survol : titres des documents affichés");
  ok(await d.locator("#railList .ritem .rclose").first().isVisible(), "survol : bouton de fermeture visible");
  await d.screenshot({ path: out("ordinateur-survol.png") });
  await d.mouse.move(900, 400); await d.waitForTimeout(500);
  ok((await d.locator("#docRail .railpanel").boundingBox()).width <= 64, "souris partie : volet replié");
  /* clic sur le bouton du volet : il reste déplié même souris ailleurs, Échap le replie */
  await d.locator("#railToggle").click(); await d.mouse.move(900, 400); await d.waitForTimeout(500);
  ok((await d.locator("#docRail .railpanel").boundingBox()).width > 260, "clic : volet déplié durablement");
  await d.keyboard.press("Escape"); await d.waitForTimeout(400);
  ok((await d.locator("#docRail .railpanel").boundingBox()).width <= 64, "Échap : volet replié");
  /* clic sur un titre */
  await d.mouse.move(30, 200); await d.waitForTimeout(500);
  await d.locator("#railList .ritem", { hasText: "annexe" }).locator(".rgo").click();
  await d.waitForFunction(() => document.querySelector("#docTitle").textContent === "annexe");
  ok(true, "clic sur un titre : document affiché");
  /* raccourci clavier : document suivant */
  await d.mouse.move(900, 400); await d.locator("#viewer").click({ position: { x: 900, y: 10 } }).catch(() => {});
  await d.keyboard.press("Control+Alt+ArrowDown"); await d.waitForTimeout(400);
  ok(await d.locator("#docTitle").textContent() === "cmp-a", "Ctrl + Alt + ↓ : document suivant");
  const noScroll = await d.evaluate(() => { const v = document.querySelector("#viewer"); return v.scrollWidth <= v.clientWidth + 1; });
  ok(noScroll, "ordinateur : document ajusté à côté du volet");
  /* même nom, contenu différent : ce n'est pas le même fichier, il est bien ouvert */
  const autre = path.join(outDir, "autre-dossier"); fs.mkdirSync(autre, { recursive: true });
  fs.copyFileSync(fx("testB.pdf"), path.join(autre, "test.pdf"));
  await d.setInputFiles("#filePdf", path.join(autre, "test.pdf"));
  await d.waitForFunction(() => document.querySelectorAll("#railList .ritem").length === 4 &&
    document.querySelector("#docTitle").textContent === "test" && document.querySelectorAll(".page canvas").length > 0, null, { timeout: 30000 });
  ok(await d.locator("#railList .ritem .rl b", { hasText: /^test$/ }).count() === 2, "même nom, contenu différent : ouvert comme un autre document");
  await dctx.close();

  ok(errors.length === 0, "aucune erreur JavaScript" + (errors.length ? " : " + errors.join(" | ") : ""));
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
