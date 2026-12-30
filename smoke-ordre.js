/* L'ordre personnel des cartes, dans un VRAI navigateur : souris, doigt,
   clavier, filtre actif, synchronisation reçue en plein geste.

   Prérequis : npx playwright install chromium
   Lancement : node smoke-ordre.js [dossier-captures]   (port 8896)  */
let chromium;
try { ({ chromium } = require("playwright")); }
catch { console.log("Playwright absent — npm i -D playwright && npx playwright install chromium"); process.exit(0); }
const http = require("node:http");
const pathmod = require("node:path");
const fs = require("node:fs");
const CAPTURES = process.argv[2] || "";

const lien = n => "https://app.powerbi.com/groups/me/reports/r1/p" + n + "?visual=v" + n;
const NOMS = ["Volumétrie", "Taux de service", "Anticipation des demandes", "Délai de réception",
  "Litiges", "Productivité", "Stock dormant", "Ponctualité transport", "Commandes en retard",
  "Qualité préparation", "Accidents", "Taux de remplissage", "Coûts", "Inventaire tournant"];
const FICHES = NOMS.map((title, i) => ({
  id: "kpi_" + i + "_mensuelle", manual: true, title, freq: "Mensuelle", _mtime: 100, _by: "clement",
  ritual: i % 2 ? "COPIL" : "Revue mensuelle", type: "Contractuel", process: i % 2 ? "Réception" : "Distribution",
  // Hauteurs volontairement inégales, comme dans l'annuaire réel
  desc: i % 3 === 0 ? "Une description assez longue pour occuper plusieurs lignes sur la carte et la rendre plus haute que ses voisines." : "",
  logistiport: lien(i)
}));

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json" };
const serveur = http.createServer((req, res) => {
  const f = pathmod.join(__dirname, decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  if (!f.startsWith(__dirname) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": TYPES[pathmod.extname(f)] || "application/octet-stream" });
  res.end(fs.readFileSync(f));
});

const egal = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m || "différent"}\n      obtenu  : ${JSON.stringify(a)}\n      attendu : ${JSON.stringify(b)}`); };
const vrai = (v, m) => { if (!v) throw new Error(m); };
const etape = async (nom, fn) => {
  try { await fn(); console.log("  ✓ " + nom); }
  catch (e) { console.log("  ✗ " + nom + " → " + e.message); process.exitCode = 1; }
};

async function ouvrir(nav, options, fiches = FICHES) {
  const ctx = await nav.newContext(options);
  const page = await ctx.newPage();
  page.erreurs = [];
  page.on("pageerror", e => page.erreurs.push(e.message));
  // Rien ne doit sortir : ni Firebase, ni polices
  await ctx.route(u => u.hostname !== "127.0.0.1", r => r.abort());
  await page.addInitScript(f => {
    if (localStorage.getItem("kpiManualEntries")) return;
    localStorage.setItem("kpiUser", "clement");
    localStorage.setItem("kpiManualEntries", JSON.stringify(f));
    localStorage.setItem("kpiSyncOptOut", "1");
  }, fiches);
  await page.goto("http://127.0.0.1:8896/index.html", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#kpiContainer .card");
  await page.waitForTimeout(500);
  return page;
}
const titres = page => page.$$eval("#kpiContainer > .card .card-title", l => l.map(x => x.textContent));
const prise = (page, titre) => page.locator("#kpiContainer > .card", { has: page.locator(".card-title", { hasText: titre }) }).locator(".card-prise");
const carte = (page, titre) => page.locator("#kpiContainer > .card", { has: page.locator(".card-title", { hasText: titre }) });
const propre = page => page.evaluate(() => ({
  copies: document.querySelectorAll(".carte-en-main,.carte-soulevee,.depot-avant,.depot-apres").length,
  corps: document.body.classList.contains("glisse-en-cours"), menu: document.querySelectorAll(".menu-ordre").length }));
const PROPRE = { copies: 0, corps: false, menu: 0 };
const sans = (l, x) => l.filter(t => t !== x);
const avant = (l, x, r) => { const m = sans(l, x); m.splice(m.indexOf(r), 0, x); return m; };
const apres = (l, x, r) => { const m = sans(l, x); m.splice(m.indexOf(r) + 1, 0, x); return m; };

/** Glisse à la souris jusqu'à la moitié gauche (ou droite) d'une carte, sans lâcher. */
async function saisir(page, titre, cible, cote = "gauche") {
  await page.evaluate(() => { container.scrollTop = 0; });   // la souris ne vise que ce qui est à l'écran
  const p = await prise(page, titre).boundingBox();
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.down();
  const c = await carte(page, cible).boundingBox();
  await page.mouse.move(c.x + c.width * (cote === "gauche" ? .25 : .75), c.y + c.height / 2, { steps: 12 });
}

(async () => {
  await new Promise(ok => serveur.listen(8896, "127.0.0.1", ok));
  const nav = await chromium.launch();

  console.log("Ordinateur");
  const page = await ouvrir(nav, { viewport: { width: 1440, height: 900 } });
  await etape("sans rien déplacer : ordre d'avant, rien d'enregistré", async () => {
    egal(await titres(page), NOMS);
    egal(await page.evaluate(() => localStorage.getItem("kpiOrdre_clement")), null);
  });
  if (CAPTURES) await page.screenshot({ path: CAPTURES + "/1-ordinateur.png" });

  await etape("glisser vers l'avant : la carte tombe où le trait l'annonce", async () => {
    await saisir(page, "Litiges", "Taux de service");
    egal(await page.$$eval(".depot-avant .card-title", l => l.map(x => x.textContent)), ["Taux de service"]);
    if (CAPTURES) await page.screenshot({ path: CAPTURES + "/2-glisser.png" });
    await page.mouse.up();
    egal(await titres(page), avant(NOMS, "Litiges", "Taux de service"));
    egal(await propre(page), PROPRE);
  });
  await etape("glisser vers l'arrière, côté droit : juste après la cible", async () => {
    const l = await titres(page);
    await saisir(page, "Volumétrie", "Productivité", "droite");
    await page.mouse.up();
    egal(await titres(page), apres(l, "Volumétrie", "Productivité"));
  });
  await etape("l'ordre survit au rechargement", async () => {
    const l = await titres(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#kpiContainer .card");
    egal(await titres(page), l);
  });
  await etape("Échap annule ; lâcher hors de la grille aussi", async () => {
    const l = await titres(page);
    await saisir(page, "Litiges", "Productivité");
    await page.keyboard.press("Escape");
    egal(await propre(page), PROPRE);
    await page.mouse.up();
    await page.waitForTimeout(60);
    egal(await propre(page), PROPRE, "le lâcher après Échap ne doit pas ouvrir le menu");
    await saisir(page, "Litiges", "Productivité");
    await page.mouse.move(100, 400, { steps: 5 });
    await page.mouse.up();
    egal(await titres(page), l);
    egal(await propre(page), PROPRE);
  });
  await etape("un clic ouvre le menu, « Avancer » le garde ouvert et suit la carte", async () => {
    const l = await titres(page), x = l[4];
    await prise(page, x).click();
    if (CAPTURES) await page.screenshot({ path: CAPTURES + "/3-menu.png" });
    await page.getByRole("menuitem", { name: "Avancer d'une place" }).click();
    egal(await titres(page), avant(l, x, l[3]));
    await page.getByRole("menuitem", { name: "Avancer d'une place" }).click();
    egal(await titres(page), avant(l, x, l[2]));
    egal((await propre(page)).menu, 1);
    await page.getByRole("menuitem", { name: "Reculer d'une place" }).click();
    await page.getByRole("menuitem", { name: "Reculer d'une place" }).click();
    egal(await titres(page), l, "aller-retour");
    await page.getByRole("menuitem", { name: "Tout au début" }).click();
    egal(await titres(page), [x, ...sans(l, x)]);
    egal((await propre(page)).menu, 0);
    await prise(page, x).click();
    vrai(await page.getByRole("menuitem", { name: "Tout au début" }).isDisabled(), "déjà au début : choix grisé");
    await page.getByRole("menuitem", { name: "Tout à la fin" }).click();
    egal(await titres(page), [...sans(l, x), x]);
  });
  await etape("menu : clic ailleurs, second clic et Échap le ferment", async () => {
    const x = (await titres(page))[1];
    await prise(page, x).click(); await page.mouse.click(700, 30);
    egal((await propre(page)).menu, 0, "clic ailleurs");
    await prise(page, x).click(); await prise(page, x).click();
    egal((await propre(page)).menu, 0, "second clic");
    await prise(page, x).click(); await page.keyboard.press("Escape");
    egal((await propre(page)).menu, 0, "Échap");
  });
  await etape("tout au clavier", async () => {
    const l = await titres(page);
    await prise(page, l[2]).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    egal(await titres(page), avant(l, l[2], l[1]));
    await page.keyboard.press("Escape");
    vrai(await page.evaluate(() => document.activeElement.classList.contains("card-prise")), "le focus revient sur la poignée");
  });
  await etape("sous un filtre : seule la carte déplacée bouge dans l'ordre complet", async () => {
    const l = await titres(page);
    await page.selectOption("#processFilter", "Réception");
    const v = await titres(page);
    vrai(v.length === 7, "filtre actif");
    await saisir(page, v[4], v[1]);
    await page.mouse.up();
    egal(await titres(page), avant(v, v[4], v[1]));
    await page.selectOption("#processFilter", "");
    egal(await titres(page), avant(l, v[4], v[1]));
  });
  await etape("synchronisation reçue en plein geste : rien ne casse, tout s'affiche au lâcher", async () => {
    const l = await titres(page);
    await saisir(page, l[5], l[1]);
    await page.evaluate(() => {
      manualEntries.push({ id: "kpi_distant", manual: true, title: "Ajout d'un collègue", freq: "Mensuelle", _mtime: 200, _by: "marie" });
      rebuildData(false);
    });
    egal(await titres(page), l, "la grille attend");
    await page.mouse.up();
    egal(await titres(page), [...avant(l, l[5], l[1]), "Ajout d'un collègue"]);
    egal(await propre(page), PROPRE);
  });
  await etape("la carte visée disparaît pendant le geste : aucune erreur", async () => {
    const l = await titres(page);
    const intrus = "Ajout d'un collègue";
    await prise(page, intrus).click();
    await page.getByRole("menuitem", { name: "Tout au début" }).click();
    await saisir(page, l[4], intrus);
    vrai(await page.locator(".depot-avant").count() === 1, "la carte est bien visée");
    await page.evaluate(x => { manualEntries = manualEntries.filter(k => k.title !== x); rebuildData(false); }, intrus);
    await page.mouse.up();
    egal(await titres(page), [l[4], ...sans(sans(l, intrus), l[4])], "posée là où se trouvait la carte disparue");
    egal(await propre(page), PROPRE);
  });
  await etape("la carte tenue est supprimée pendant le geste : elle ne revient pas", async () => {
    const l = await titres(page);
    await saisir(page, l[3], l[1]);
    const ote = await page.evaluate(x => { const k = manualEntries.find(m => m.title === x);
      manualEntries = manualEntries.filter(m => m !== k); rebuildData(false); return k; }, l[3]);
    await page.mouse.up();
    egal(await titres(page), sans(l, l[3]));
    egal(await propre(page), PROPRE);
    await page.evaluate(k => { manualEntries.push(k); rebuildData(false); }, ote);
    egal(await titres(page), avant(l, l[3], l[1]), "restaurée, elle a gardé sa place");
  });
  await etape("renommer une carte par le formulaire ne la déplace pas", async () => {
    const l = await titres(page);
    await carte(page, l[1]).locator('.btn-tool[title="Modifier"]').click();
    await page.fill("#kpiTitleInput", "Carte renommée");
    await page.evaluate(() => saveKpiForm());
    egal(await titres(page), l.map((t, i) => i === 1 ? "Carte renommée" : t));
    await carte(page, "Carte renommée").locator('.btn-tool[title="Modifier"]').click();
    await page.fill("#kpiTitleInput", l[1]);
    await page.evaluate(() => saveKpiForm());
    egal(await titres(page), l);
  });
  await etape("mode sélection : la case et la poignée cohabitent", async () => {
    await page.evaluate(() => basculerModeSelection(true));
    const l = await titres(page);
    await saisir(page, l[3], l[1]);
    await page.mouse.up();
    egal(await titres(page), avant(l, l[3], l[1]));
    egal(await page.evaluate(() => selectionIds.length), 0, "déplacer ne coche rien");
    if (CAPTURES) await page.screenshot({ path: CAPTURES + "/4-selection.png" });
    await page.evaluate(() => basculerModeSelection(false));
  });
  await etape("défilement automatique jusqu'en bas", async () => {
    await page.setViewportSize({ width: 1440, height: 620 });
    const l = await titres(page);
    const p = await prise(page, l[0]).boundingBox();
    await page.mouse.move(p.x + 5, p.y + 5); await page.mouse.down();
    await page.mouse.move(500, 300, { steps: 4 });
    await page.mouse.move(500, 612, { steps: 4 });
    await page.waitForTimeout(1500);
    const bas = await page.evaluate(() => container.scrollTop + container.clientHeight >= container.scrollHeight - 2);
    vrai(bas, "la liste n'est pas descendue jusqu'en bas");
    const c = await carte(page, l[l.length - 1]).boundingBox();
    await page.mouse.move(c.x + c.width * .8, c.y + c.height / 2, { steps: 4 });
    await page.mouse.up();
    egal(await titres(page), [...sans(l, l[0]), l[0]]);
    await page.setViewportSize({ width: 1440, height: 900 });
  });
  await etape("chacun son ordre, et déconnexion propre", async () => {
    const l = await titres(page);
    await page.evaluate(() => { deconnecter(); });
    egal(await propre(page), PROPRE);
    await page.evaluate(f => { localStorage.setItem("kpiManualEntries", JSON.stringify(f)); login("marie"); }, FICHES);
    egal(await titres(page), NOMS, "Marie voit l'ordre habituel");
    await page.evaluate(() => { deconnecter(); });
    await page.evaluate(f => { localStorage.setItem("kpiManualEntries", JSON.stringify(f)); login("clement"); }, FICHES);
    egal(await titres(page), l, "Clément retrouve le sien");
  });
  await etape("« Ordre d'origine » remet tout et efface l'enregistrement", async () => {
    page.once("dialog", d => d.accept());
    await prise(page, "Litiges").click();
    await page.getByRole("menuitem", { name: "Ordre d'origine" }).click();
    egal(await titres(page), NOMS);
    egal(await page.evaluate(() => localStorage.getItem("kpiOrdre_clement")), null);
    await prise(page, "Litiges").click();
    egal(await page.getByRole("menuitem", { name: "Ordre d'origine" }).count(), 0, "plus rien à rétablir : le choix disparaît");
    await page.keyboard.press("Escape");
  });
  await etape("les autres boutons de la carte répondent toujours", async () => {
    await carte(page, "Litiges").locator(".btn-fav").click();
    egal((await titres(page))[0], "Litiges", "sans ordre personnel, un favori remonte comme avant");
    await carte(page, "Litiges").locator('.btn-tool[title="Modifier"]').click();
    vrai(await page.evaluate(() => getComputedStyle(document.getElementById("kpiModal")).display !== "none"), "fenêtre de modification");
  });
  await etape("aucune erreur JavaScript", async () => egal(page.erreurs, []));

  console.log("Téléphone (gestes du doigt)");
  const { devices } = require("playwright");
  const tel = await ouvrir(nav, devices["Pixel 7"]);
  const cdp = await tel.context().newCDPSession(tel);
  const doigt = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  if (CAPTURES) await tel.screenshot({ path: CAPTURES + "/5-telephone.png" });
  await etape("glisser au doigt par la poignée", async () => {
    const p = await prise(tel, "Volumétrie").boundingBox(), c = await carte(tel, "Taux de service").boundingBox();
    const x = p.x + p.width / 2, y = p.y + p.height / 2, y1 = c.y + c.height * .8;
    await doigt("touchStart", x, y);
    for (let i = 1; i <= 12; i++) { await doigt("touchMove", x, y + (y1 - y) * i / 12); await tel.waitForTimeout(16); }
    vrai(await tel.evaluate(() => getComputedStyle(document.querySelector(".carte-soulevee")).opacity) === "0.35", "carte d'origine estompée");
    egal(await tel.$$eval(".depot-apres.depot-vertical .card-title", l => l.map(t => t.textContent)), ["Taux de service"]);
    if (CAPTURES) await tel.screenshot({ path: CAPTURES + "/6-telephone-glisser.png" });
    await doigt("touchEnd");
    egal(await titres(tel), apres(NOMS, "Volumétrie", "Taux de service"));
    egal(await propre(tel), PROPRE);
  });
  await etape("ailleurs que sur la poignée, le doigt fait défiler comme avant", async () => {
    const l = await titres(tel), c = await carte(tel, l[1]).boundingBox();
    await doigt("touchStart", c.x + 60, c.y + c.height / 2);
    for (let i = 1; i <= 12; i++) { await doigt("touchMove", c.x + 60, c.y + c.height / 2 - i * 14); await tel.waitForTimeout(16); }
    await doigt("touchEnd");
    vrai(await tel.evaluate(() => container.scrollTop) > 50, "la page n'a pas défilé");
    egal(await titres(tel), l);
  });
  await etape("toucher la poignée ouvre le menu, entièrement à l'écran", async () => {
    const l = await titres(tel);
    await tel.evaluate(() => { container.scrollTop = 0; });
    await prise(tel, l[1]).tap();
    const m = await tel.locator(".menu-ordre").boundingBox(), v = tel.viewportSize();
    vrai(m.x >= 0 && m.y >= 0 && m.x + m.width <= v.width && m.y + m.height <= v.height, "menu hors écran");
    if (CAPTURES) await tel.screenshot({ path: CAPTURES + "/7-telephone-menu.png" });
    await tel.getByRole("menuitem", { name: "Tout au début" }).tap();
    egal(await titres(tel), [l[1], ...sans(l, l[1])]);
  });
  await etape("aucune erreur JavaScript", async () => egal(tel.erreurs, []));

  await nav.close();
  serveur.close();
  console.log(process.exitCode ? "✗ Échec" : "✓ Ordre des cartes : tout passe");
})();
