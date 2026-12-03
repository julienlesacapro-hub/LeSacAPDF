// Test de la version 5.0.1 : un formulaire rempli doit être enregistré et imprimé tel qu'il est
// affiché. Formulaire de synthèse tests/fixtures/formulaire.pdf (tools/make-form-fixture.py) :
// groupe de cases de valeurs différentes, boutons radio à libellés /Opt identiques, case sans
// apparence enregistrée, texte en peigne limité à 8 caractères, texte limité à 5 caractères,
// zone de signature électronique.
// Vérifications : écran (une seule case cochée par choix, saisie ajustée à la limite), PDF enregistré
// non aplati (valeurs /V et états /AS, lus par pikepdf), PDF enregistré aplati et impression (cases
// réellement noircies, mesurées sur l'image de la page).
// Usage : node tools/serve.js 8765 &
//   node tools/e2e-v501.js <dossier fixtures> <dossier résultats> [android|iphone]
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const [F, outDir, devName] = process.argv.slice(2);
const dev = devName === "iphone"
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1" }
  : devices["Pixel 7"];
const tag = devName || "android";
fs.mkdirSync(outDir, { recursive: true });
const ok = (c, m) => { if (!c) throw new Error("ÉCHEC : " + m); console.log("✓ " + m); };
const out = n => path.join(outDir, tag + "-v501-" + n);
const run = (cmd, args) => execFileSync(cmd, args).toString();
const PY = process.env.PYTHON || "python3";
let pike = true; try { execFileSync(PY, ["-c", "import pikepdf"]); } catch (e) { pike = false; }

/* cases du formulaire (points PDF, origine en bas à gauche, côté 14) */
const PAGE_H = 842;
const BOX = { choix1: [200, 726], choix2: [260, 726], statut1: [200, 676], statut2: [260, 676], statut3: [320, 676], accord: [200, 626] };
/* proportion de pixels sombres à l'intérieur d'une case (bord exclu) ; img = { w, h, px(x, y) → 0..255 }, s = pixels par point */
const ink = (img, s, [x, y]) => {
  let n = 0, d = 0;
  for (let yy = Math.round((PAGE_H - y - 11) * s); yy < Math.round((PAGE_H - y - 3) * s); yy++)
    for (let xx = Math.round((x + 3) * s); xx < Math.round((x + 11) * s); xx++) { n++; if (img.px(xx, yy) < 128) d++; }
  return d / n;
};
/* page 1 d'un PDF en niveaux de gris (pdftoppm, format PGM) */
const raster = (f, dpi) => {
  const pre = f.replace(/\.pdf$/, "");
  run("pdftoppm", ["-r", String(dpi), "-gray", "-f", "1", "-l", "1", "-singlefile", f, pre]);
  const b = fs.readFileSync(pre + ".pgm"), m = b.toString("latin1", 0, 40).match(/^P5\s+(\d+)\s+(\d+)\s+255\s/);
  const w = +m[1], off = m[0].length;
  return { w, h: +m[2], px: (x, y) => b[off + y * w + x] };
};
const checked = (img, s) => Object.fromEntries(Object.entries(BOX).map(([k, b]) => [k, ink(img, s, b) > 0.08]));
const expectBoxes = { choix1: false, choix2: true, statut1: false, statut2: false, statut3: true, accord: true };
const same = (a, e) => Object.keys(e).every(k => a[k] === e[k]);

(async () => {
  const b = await chromium.launch();
  const errors = [];
  const ctx = await b.newContext({ ...dev, acceptDownloads: true, locale: "fr-FR" });
  await ctx.addInitScript(() => {
    delete window.showSaveFilePicker;
    window.print = () => { window.__printed = Array.from(document.querySelectorAll("#printArea img")).map(i => i.src); };
  });
  const p = await ctx.newPage();
  p.on("pageerror", e => errors.push(e.message));
  p.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await p.goto("http://localhost:8765/"); await p.waitForFunction(() => window.__storeReady);
  await p.setInputFiles("#filePdf", path.join(F, "formulaire.pdf"));
  await p.waitForFunction(() => document.querySelectorAll(".field").length > 0, null, { timeout: 30000 });
  await p.waitForTimeout(500);

  const fld = (name, i) => p.locator(".field[title='" + name + "']").nth(i || 0);
  const isOn = async (name, i) => fld(name, i).evaluate(e => e.checked);
  ok(await p.locator(".field").count() === 9, "9 zones à remplir (2 cases « Choix », 3 boutons « Statut », « Accord », 3 textes)");
  ok(await p.locator(".field[title='Signature']").count() === 0, "zone de signature électronique : pas de zone de texte trompeuse");

  /* ---------------------------------------------------------------- écran */
  await fld("Choix", 1).tap();
  ok(!(await isOn("Choix", 0)) && await isOn("Choix", 1), "« Choix » : la 2e case cochée seule");
  await fld("Choix", 0).tap();
  ok(await isOn("Choix", 0) && !(await isOn("Choix", 1)), "« Choix » : la 1re case cochée décoche la 2e (même champ)");
  await fld("Choix", 1).tap();
  await fld("Statut", 2).tap();
  ok(!(await isOn("Statut", 0)) && !(await isOn("Statut", 1)) && await isOn("Statut", 2),
     "« Statut » (libellés identiques) : seul le 3e bouton est coché");
  await fld("Accord").tap();
  ok(await isOn("Accord"), "« Accord » (case sans apparence) cochée");
  await fld("Date").tap(); await p.keyboard.type("01/02/2024");
  ok(await fld("Date").inputValue() === "01022024", "date en peigne (8 cases) : « 01/02/2024 » saisi → « 01022024 »");
  await fld("CP").tap(); await p.keyboard.type("75 001");
  ok(await fld("CP").inputValue() === "75001", "code postal (5 caractères) : « 75 001 » saisi → « 75001 »");
  await fld("Nom").tap(); await p.keyboard.type("Dupont-Martin Jean");
  ok(await fld("Nom").inputValue() === "Dupont-Martin Jean", "texte libre inchangé");
  await p.screenshot({ path: out("ecran.png") });

  /* ---------------------------------------------------------- enregistrement */
  const save = async (name, flat) => {
    await p.locator("#btnSave").tap(); await p.waitForTimeout(300);
    await p.locator('#saveFmt [data-f="pdf"]').tap();
    await p.locator('input[name=smode][value=vector]').check();
    ok(await p.locator("#flatRow").isVisible(), "réglage « aplatir le formulaire » proposé");
    await p.locator("#chkFlatten").setChecked(flat);
    await p.locator("#saveGo").tap();
    await p.waitForSelector("#saveDone:not([hidden])", { timeout: 60000 });
    const [d] = await Promise.all([p.waitForEvent("download"), p.locator("#doneDl").tap()]);
    const f = out(name); await d.saveAs(f);
    await p.locator("#doneClose").tap(); await p.waitForTimeout(400);
    return f;
  };
  const fNon = await save("non-aplati.pdf", false);
  if (pike) {
    const r = JSON.parse(execFileSync(PY, ["-c", `import pikepdf,sys,json
p=pikepdf.open(sys.argv[1]); o={}
for f in p.Root.AcroForm.Fields:
  ks=f.get('/Kids')
  ws=list(ks) if ks is not None else [f]
  o[str(f.T)]={'v':str(f.get('/V','')),'as':[str(w.get('/AS','')) for w in ws],'ap':[('/AP' in w) for w in ws]}
print(json.dumps(o))`, fNon]).toString());
    ok(r.Choix.v === "/Choix2" && r.Choix.as.join() === "/Off,/Choix2", "PDF : « Choix » = /Choix2, 2e case seule cochée (" + r.Choix.v + " " + r.Choix.as + ")");
    ok(r.Statut.v === "/2" && r.Statut.as.join() === "/Off,/Off,/2", "PDF : « Statut » = /2, 3e bouton seul coché (" + r.Statut.v + " " + r.Statut.as + ")");
    ok(r.Accord.v === "/Yes" && r.Accord.as[0] === "/Yes" && r.Accord.ap[0], "PDF : « Accord » cochée, apparence créée");
    ok(r.Date.v === "01022024" && r.CP.v === "75001" && r.Nom.v === "Dupont-Martin Jean", "PDF : les 3 textes enregistrés");
  } else console.log("(pikepdf absent : lecture des valeurs du PDF non vérifiée)");
  const txt = run("pdftotext", ["-layout", fNon, "-"]);
  ok(/Dupont-Martin Jean/.test(txt) && /75001/.test(txt), "PDF non aplati : textes visibles (pdftotext)");
  const imgNon = checked(raster(fNon, 144), 2);
  ok(same(imgNon, expectBoxes), "PDF non aplati : cases dessinées comme à l'écran " + JSON.stringify(imgNon));

  const fFlat = await save("aplati.pdf", true);
  /* la zone de signature sans apparence interrompait l'aplatissement : PDF abîmé, champs restés actifs */
  const info = spawnSync("pdfinfo", [fFlat]).stderr.toString();
  ok(!/error/i.test(info), "PDF aplati : structure intacte (pdfinfo sans erreur)" + (info ? " — " + info.split("\n")[0] : ""));
  if (pike) {
    const n = execFileSync(PY, ["-c", "import pikepdf,sys\np=pikepdf.open(sys.argv[1])\nprint(sum(1 for a in p.pages[0].get('/Annots',[]) if a is not None and a.get('/Subtype')=='/Widget'))", fFlat]).toString().trim();
    ok(n === "0", "PDF aplati : plus aucune zone modifiable (" + n + ")");
  }
  const t2 = run("pdftotext", ["-layout", fFlat, "-"]);
  ok(/Dupont-Martin Jean/.test(t2) && /75001/.test(t2) && /0\s*1\s*0\s*2\s*2\s*0\s*2\s*4/.test(t2), "PDF aplati : textes et date en peigne présents");
  const imgFlat = checked(raster(fFlat, 144), 2);
  ok(same(imgFlat, expectBoxes), "PDF aplati : cases dessinées comme à l'écran " + JSON.stringify(imgFlat));

  /* ---------------------------------------------------------------- impression */
  await p.evaluate(() => { window.__printed = undefined; });
  await p.locator("#btnMenu").tap(); await p.waitForTimeout(300);
  await p.locator('#shMenu [data-m="print"]').tap();
  await p.waitForFunction(() => window.__printed !== undefined, null, { timeout: 30000 });
  const prn = await p.evaluate(async () => {
    const img = document.querySelector("#printArea img"); await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data, g = new Uint8Array(c.width * c.height);
    for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
    return { w: c.width, h: c.height, g: Array.from(g) };
  });
  const imgPrn = checked({ w: prn.w, h: prn.h, px: (x, y) => prn.g[y * prn.w + x] }, prn.w / 595);
  ok(same(imgPrn, expectBoxes), "impression : cases imprimées comme à l'écran " + JSON.stringify(imgPrn));

  ok(errors.length === 0, "aucune erreur JavaScript" + (errors.length ? " : " + errors.join(" | ") : ""));
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
