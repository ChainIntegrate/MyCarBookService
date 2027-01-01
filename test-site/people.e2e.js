// Browser test of the people who use a car without owning it (docs/DESIGN.md §5.7): node test-site/people.e2e.js
// (after `npx hardhat compile`; its own node on port 8547, so it can run beside app.e2e.js).
// Simone owns the car, Mario uses it, Anna buys it.
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const { start, openLogbook, createKey, SHOTS, openAll, carTiles } = require("./harness");
const C = require("../site/lib/crypto");

const VIN = "1M8GDM9AXKP042788";
let checks = 0;
function assert(cond, msg) { if (!cond) throw new Error("FAILED: " + msg); checks++; console.log("  ok  " + msg); }
const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const flat = async (loc) => (await loc.innerText()).replace(/\s+/g, " ");

async function main() {
  const { vehicles, upAddr, ownerKey, buyerAddr, buyerKey, annaAddr, annaKey, url, openAccount, errors, files, dataDir, stop } = await start({ port: 8547 });
  const pages = [];
  try {
    const sent = [], marioSent = [], refuse = {};
    const updateRecord = new ethers.Interface(["function updateRecord(bytes32,bytes32,bytes)"]).getFunction("updateRecord").selector;
    const owner = await openAccount(upAddr, ownerKey, sent, refuse), mario = await openAccount(buyerAddr, buyerKey, marioSent), anna = await openAccount(annaAddr, annaKey, []);
    pages.push(["owner", owner], ["mario", mario], ["anna", anna]);
    for (const [, p] of pages) p.on("dialog", (d) => d.accept());
    const tag = (n, a) => `@${n}#${a.slice(2, 6).toLowerCase()}`;
    const marioTag = tag("Mario", buyerAddr), simoneTag = tag("Simone", upAddr), annaTag = tag("Anna", annaAddr);
    const photo = path.join(SHOTS, "people-photo.png");
    fs.writeFileSync(photo, await owner.screenshot());
    await Promise.all([createKey(owner, url, "password del proprietario"), createKey(mario, url, "password di mario"), createKey(anna, url, "password di anna")]);

    // The car, with an entry of the owner's.
    await owner.getByRole("button", { name: "Aggiungi un'auto" }).click();
    for (const [l, v] of [[/Numero di telaio/, VIN], ["Marca", "Fiat"], ["Modello", "Panda"], [/Data di immatricolazione/, "2021-03-15"], [/Targa/, "AB123CD"], [/Chilometri di oggi/, "12000"]]) await owner.getByLabel(l).fill(v);
    await owner.getByLabel(/Nuova/).check();
    await owner.getByRole("button", { name: "Continua" }).click();
    await owner.getByRole("button", { name: "Conferma e sigilla" }).click();
    await owner.getByText("Auto aggiunta al libretto.").waitFor({ timeout: 60000 });
    await owner.locator(".cars").waitFor();
    async function write(pg, { date = day(0), km, cost, litres, note, withPhoto }) {
      await pg.getByRole("button", { name: "Nuova voce" }).click();
      await pg.getByLabel("Data", { exact: true }).fill(date);
      await pg.getByLabel(/^Chilometri/).fill(String(km));
      if (cost) await pg.getByLabel(/Spesa/).fill(cost);
      if (litres) await pg.getByLabel(/Litri/).fill(litres);
      const notes = pg.locator("form details.fold:not([open]) > summary");
      if (note && await notes.count()) await notes.last().click();
      if (note) await pg.getByLabel(/Note/).fill(note);
      if (withPhoto) { await pg.locator("input[type=file]").setInputFiles(photo); await pg.locator(".photos-field img.thumb").first().waitFor(); }
      await pg.getByRole("button", { name: /^(Continua|Controlla la voce)$/ }).click();
      await pg.locator("section.review").waitFor();
    }
    const seal = async () => { await owner.getByRole("button", { name: "Conferma e sigilla" }).click(); await owner.getByText(/salvat[aeio]\.$|Voce confermata/).waitFor({ timeout: 60000 }); await owner.locator(".entries").last().waitFor(); };
    await write(owner, { km: 12100, cost: "300", note: "Nota del proprietario", withPhoto: true });
    await seal();
    const tokenId = (await vehicles.tokenIdsOf(upAddr))[0];

    // Every car key Mario's logbook key can reach, as someone keeping every file and key would: wraps, then rings.
    const record = JSON.parse(fs.readFileSync(path.join(dataDir, "keys", buyerAddr.toLowerCase() + ".json"), "utf8")).versions.at(-1).record;
    const marioPrivate = await C.unlockWithPassword(record, "password di mario");
    async function readableByMario() {
      const keys = [], parsed = [...files.values()].map((b) => { try { return { b, f: C.parseFile(b) }; } catch { return null; } }).filter(Boolean);
      for (const { f } of parsed) { const k = await C.unwrapMine(f.keys, marioPrivate, record.publicKey); if (k) keys.push(k); }
      const out = [];
      for (const { b } of parsed) for (const k of keys) { try { const d = await C.decryptFile(k, b); out.push(d); for (const r of Object.values(d.ring || {})) keys.push(C.unb64(r, 32)); } catch { /* not this key */ } }
      // A second time: a ring may open files already passed.
      for (const { b } of parsed) for (const k of keys) { try { out.push(await C.decryptFile(k, b)); } catch { /* not this key */ } }
      return JSON.stringify(out);
    }

    // ---- Only their own entries.
    async function invite(scope) {
      await owner.getByRole("button", { name: "Fai usare quest'auto" }).click();
      await owner.getByLabel(/Cerca la persona/).fill("Mario");
      await owner.getByRole("button", { name: "Cerca", exact: true }).click();
      await owner.getByRole("button", { name: new RegExp(marioTag) }).click();
      await owner.getByLabel(scope === "own" ? /Vede solo le sue voci/ : /Vede tutta la storia/).check();
      if (scope === "own") await owner.screenshot({ path: path.join(SHOTS, "people-invite.png"), fullPage: true });
      await owner.getByRole("button", { name: `Controlla l'invito a ${marioTag}` }).click();
      const review = await flat(owner.locator("section.review"));
      await owner.getByRole("button", { name: "Conferma e invita" }).click();
      await owner.getByText(/Invito pronto/).waitFor({ timeout: 60000 });
      return review;
    }
    let n = sent.length;
    assert(/Non serve nessuna conferma/.test(await invite("own")) && sent.length === n, "inviting someone who sees only their own entries asks no confirmation");
    assert(/Vede solo le sue voci · non ha ancora accettato/.test(await flat(owner.locator(".users"))), "the car's page lists who was invited, and that they have not accepted yet");
    await mario.getByRole("button", { name: "Aggiorna" }).click();
    await mario.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).click();
    const inv = await flat(mario.locator("section.review"));
    assert(inv.includes(simoneTag) && inv.includes("AB123CD") && /vedrai solo le tue/.test(inv) && !inv.includes(VIN), "the invitation says whose car it is and what one will see, not the VIN");
    await mario.screenshot({ path: path.join(SHOTS, "people-invitation.png"), fullPage: true });
    await mario.getByRole("button", { name: "Accetta" }).click();
    await mario.getByText("Fatto: ora puoi aggiungere voci").waitFor();
    let seen = await flat(mario.locator("main"));
    assert(/12\.100 km/.test(seen) && !seen.includes(VIN) && !seen.includes("Nota del proprietario") && !seen.includes("300") && await mario.locator(".stats").count() === 0, "with only their own entries: plate and latest km, no VIN, story, expenses or statistics");
    assert(await mario.getByRole("button", { name: /Vendi|Correggi la scheda|Sposta|Fai usare/ }).count() === 0, "who uses the car cannot sell, move, edit or share it");
    await owner.getByText(/non ha ancora accettato/).waitFor({ state: "detached", timeout: 45000 });
    assert(true, "the owner's page left open shows the acceptance by itself");

    const archived = files.size;
    await write(mario, { km: 12500, cost: "50,00", litres: "30", note: "Pieno di Mario", withPhoto: true });
    const sending = await flat(mario.locator("section.review"));
    assert(sending.includes(`La invii a ${simoneTag}`) && /lo leggete solo tu e il proprietario/.test(sending) && !/archivio pubblico/.test(sending), "before sending: who receives it, nothing about the public record");
    await mario.getByRole("button", { name: "Invia al proprietario" }).click();
    await mario.getByText(/Inviata: entra nella storia/).waitFor({ timeout: 30000 });
    await mario.locator(".waiting img.ready").waitFor();
    assert(/In attesa/.test(await flat(mario.locator(".waiting"))) && marioSent.length === 0, "the entry waits, with its photo; Mario's account was asked nothing");
    await mario.screenshot({ path: path.join(SHOTS, "people-own.png"), fullPage: true });
    const stored = fs.readFileSync(path.join(dataDir, "people", tokenId + ".json"), "utf8");
    assert(files.size === archived && !/Pieno di Mario|AB123CD|12500/.test(stored), "waiting, it is on the server only, encrypted: nothing reached the file archive");

    await owner.getByRole("heading", { name: "Da confermare: 1 voce" }).waitFor({ timeout: 45000 });
    await owner.locator(".waiting img.ready").waitFor();
    assert(true, "the owner's page left open shows the entry to confirm, with its photo");
    await owner.screenshot({ path: path.join(SHOTS, "people-owner.png"), fullPage: true });
    await owner.evaluate(() => window.scrollTo(0, 0));
    await owner.screenshot({ path: path.join(SHOTS, "people-owner-top.png") });
    await owner.getByRole("button", { name: "Gestisci" }).click();
    await owner.waitForFunction(() => { const r = document.getElementById("manage").getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; });
    await owner.screenshot({ path: path.join(SHOTS, "people-owner-manage.png") });
    assert(true, "\"Manage\" at the top brings the rare acts on the screen");
    await owner.getByRole("button", { name: "Controlla e conferma" }).click();
    await owner.getByRole("heading", { name: "Controlla la voce prima di sigillarla" }).waitFor();
    const check = await flat(owner.locator("section.review"));
    assert(check.includes(`Aggiunta da ${marioTag}`) && check.includes("Pieno di Mario") && await owner.locator("section.review img.thumb").count() === 1, "the owner reads all of it before sealing: " + marioTag);
    n = sent.length;
    await seal();
    assert(sent.length === n + 1 && await owner.locator(".waiting").count() === 0, "one confirmation seals it, and nothing is left to confirm");
    const story = await flat(owner.locator(".entries li", { hasText: "Pieno di Mario" }));
    assert(story.includes(`Aggiunta da ${marioTag}`) && /✓ Sigillati/.test(story) && /350,00/.test(await carTiles(owner)), "it is in the story with who added it, and in the statistics");
    await owner.locator(".entries li", { hasText: "Pieno di Mario" }).locator("img.ready").waitFor();
    assert(!fs.existsSync(path.join(dataDir, "people", tokenId)) || fs.readdirSync(path.join(dataDir, "people", tokenId)).length === 0, "its photo opens from the story and is no longer on the server");
    await mario.getByText("Confermata").waitFor({ timeout: 45000 });
    assert(/Pieno di Mario/.test(await flat(mario.locator(".waiting"))), "Mario sees it confirmed, and still reads what they wrote");
    assert(await readableByMario() === "[]", "Mario's key opens none of the car's files");

    // Refused, withdrawn, and a mileage that goes down.
    await write(mario, { km: 1250, note: "Chilometri sbagliati" });
    assert(/l'ultima lettura era già 12\.500 km/.test(await flat(mario.locator("section.review"))), "a mileage under the latest one is pointed out to who writes it");
    await mario.getByRole("button", { name: "Invia al proprietario" }).click();
    await mario.getByText(/Inviata: entra/).waitFor();
    await owner.getByRole("button", { name: "Aggiorna" }).click();
    await owner.getByRole("button", { name: "Controlla e conferma" }).click();
    await owner.getByText(/l'ultima lettura era già 12\.500 km/).waitFor();
    assert(true, "and to the owner before sealing it");
    await owner.getByRole("button", { name: "Rifiuta" }).click();
    await owner.getByText("Voce rifiutata.").waitFor();
    await mario.getByRole("button", { name: "Aggiorna" }).click();
    await mario.getByText("Rifiutata", { exact: true }).waitFor();
    await mario.getByRole("button", { name: "Togli dall'elenco" }).click();
    await mario.getByText("Chilometri sbagliati").waitFor({ state: "detached" });
    await write(mario, { km: 12550, note: "Da ritirare" });
    await mario.getByRole("button", { name: "Invia al proprietario" }).click();
    await mario.getByRole("button", { name: "Ritira" }).click();
    await mario.getByText("Da ritirare").waitFor({ state: "detached" });
    await owner.getByRole("button", { name: "Aggiorna" }).click();
    await owner.locator(".busy").waitFor({ state: "detached" });
    assert(await owner.locator(".waiting").count() === 0, "a refused entry is shown as such and cleared; a withdrawn one leaves the owner's page");

    // ---- The whole story.
    n = sent.length;
    await owner.getByRole("button", { name: "Falle vedere tutta la storia" }).click();
    await owner.screenshot({ path: path.join(SHOTS, "people-story-review.png"), fullPage: true });
    await owner.getByRole("button", { name: "Conferma il cambio" }).click();
    await owner.getByText("Fatto: hai cambiato cosa vede.").waitFor({ timeout: 60000 });
    assert(sent.length === n + 1 && await owner.getByRole("button", { name: "Completa", exact: true }).count() === 0, "showing the whole story takes one confirmation");
    assert(/Accesso aggiornato/.test(await flat(owner.locator(".entries").last())), "the story says that the access changed, not the car's details");
    await mario.getByText("Nota del proprietario").waitFor({ timeout: 45000 });
    await openAll(mario);
    seen = await flat(mario.locator("main"));
    assert(seen.includes("Nota del proprietario") && seen.includes("Pieno di Mario") && /350,00/.test(await carTiles(mario)) && !seen.includes("Proprietario precedente"), "Mario now reads the whole story, from before too, with the statistics");
    await mario.locator(".entries li", { hasText: "Nota del proprietario" }).locator("img.ready").waitFor({ timeout: 20000 });
    assert(await mario.getByRole("button", { name: /Vendi|Correggi la scheda|Sposta|Fai usare/ }).count() === 0, "with the owner's photos, and still cannot sell, move, edit or share");
    await mario.screenshot({ path: path.join(SHOTS, "people-story.png"), fullPage: true });

    // ---- Back to their own entries: what is written next stays closed.
    await owner.getByRole("button", { name: "Falle vedere solo le sue voci" }).click();
    await owner.getByRole("button", { name: "Conferma il cambio" }).click();
    await owner.getByText("Fatto: hai cambiato cosa vede.").waitFor({ timeout: 60000 });
    await write(owner, { km: 12600, note: "Segreta uno" });
    await seal();
    await mario.getByText("Nota del proprietario").waitFor({ state: "detached", timeout: 45000 });
    let open = await readableByMario();
    assert(open.includes("Nota del proprietario") && !open.includes("Segreta uno"), "back to their own entries: Mario's keys open what they could read before, not what was written after");

    // ---- Taken out, with the confirmation refused: the page says what is missing and completes it.
    await owner.getByRole("button", { name: "Falle vedere tutta la storia" }).click();
    await owner.getByRole("button", { name: "Conferma il cambio" }).click();
    await owner.getByText("Fatto: hai cambiato cosa vede.").waitFor({ timeout: 60000 });
    refuse.adminOnce = updateRecord;
    await owner.getByRole("button", { name: "Togli", exact: true }).click();
    await owner.getByText(/manca la tua conferma/).waitFor({ timeout: 60000 });
    assert(await owner.getByText(/può ancora leggere le voci nuove. Completa/).isVisible() && await owner.locator(".users").count() === 0, "taken out at once; without the confirmation the page says who can still read, and offers to complete");
    await mario.getByText(/Non usi più quest'auto/).waitFor({ timeout: 45000 });
    assert(await mario.locator(".used").count() === 0, "Mario's page left open says they no longer use the car");
    await owner.getByRole("button", { name: "Completa", exact: true }).click();
    await owner.getByText("Fatto: ora la storia la legge solo chi deve.").waitFor({ timeout: 60000 });
    await write(owner, { km: 12700, note: "Segreta due" });
    await seal();
    open = await readableByMario();
    assert(open.includes("Segreta uno") && !open.includes("Segreta due"), "after completing it, what is written next does not open with Mario's keys");

    // ---- An offer cancelled: the buyer had received a key, so the page asks to renew it.
    async function offerTo(name, t) {
      await owner.getByRole("button", { name: "Vendi o cedi" }).click();
      await owner.getByLabel(/Cerca chi riceve/).fill(name);
      await owner.getByRole("button", { name: "Cerca", exact: true }).click();
      await owner.getByRole("button", { name: new RegExp(t) }).click();
      await owner.getByRole("button", { name: `Controlla l'offerta a ${t}` }).click();
      const review = await flat(owner.locator("section.review"));
      await owner.getByRole("button", { name: "Conferma e offri" }).click();
      await owner.getByText(/Offerta inviata/).waitFor({ timeout: 60000 });
      return review;
    }
    await offerTo("Anna", annaTag);
    await owner.getByRole("button", { name: "Annulla l'offerta" }).click();
    await owner.getByText(/Offerta annullata/).waitFor({ timeout: 60000 });
    await owner.getByRole("button", { name: "Completa", exact: true }).click();
    await owner.getByText("Fatto: ora la storia la legge solo chi deve.").waitFor({ timeout: 60000 });
    assert(await owner.getByRole("button", { name: "Completa", exact: true }).count() === 0, "after a cancelled offer, a new key leaves out who had been offered the car");

    // ---- Sold while Mario uses it and an entry waits.
    n = sent.length;
    assert(/tutto di quest'auto/.test(await invite("story")) && sent.length === n + 1, "inviting someone to the whole story says so and takes one confirmation");
    await mario.getByRole("button", { name: "Aggiorna" }).click();
    await mario.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).click();
    await mario.getByRole("button", { name: "Accetta" }).click();
    await mario.getByText("Segreta due").waitFor({ timeout: 30000 });
    await write(mario, { km: 12800, note: "Mai confermata" });
    await mario.getByRole("button", { name: "Invia al proprietario" }).click();
    await mario.getByText(/Inviata: entra/).waitFor();
    await owner.getByRole("button", { name: "Aggiorna" }).click();
    await owner.getByRole("heading", { name: "Da confermare: 1 voce" }).waitFor();
    const sale = await offerTo("Anna", annaTag);
    assert(/C'è una voce da confermare/.test(sale) && /Chi usa l'auto adesso non potrà più farlo/.test(sale), "the sale's review tells of the entry waiting and of who uses the car");
    await mario.getByRole("button", { name: "Aggiorna" }).click();
    await mario.getByText(/La storia non è ancora leggibile/).waitFor({ timeout: 30000 });
    assert(!(await flat(mario.locator("main"))).includes(VIN), "while the car is offered, Mario no longer reads the story");
    await anna.getByRole("button", { name: "Aggiorna" }).click();
    await anna.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).click();
    await anna.getByRole("button", { name: "Ricevi l'auto" }).last().click();
    await anna.getByText("Fatto: l'auto è nel tuo libretto.").waitFor({ timeout: 60000 });
    await anna.getByRole("button", { name: /Fiat Panda/ }).click();
    await anna.locator(".story").waitFor({ timeout: 30000 });
    await openAll(anna);
    await anna.getByText("Pieno di Mario").waitFor({ timeout: 30000 });
    const bought = await flat(anna.locator("main"));
    assert(bought.includes("Segreta due") && bought.includes(`Aggiunta da ${marioTag}`) && !bought.includes("Mai confermata") && await anna.locator(".users, .waiting").count() === 0, "the buyer reads the whole story, with nobody else on the car and nothing waiting");
    await mario.getByText(/Non usi più quest'auto/).waitFor({ timeout: 45000 });
    assert(!fs.existsSync(path.join(dataDir, "people", tokenId + ".json")), "the sale ends Mario's permission and erases what was waiting");

    // ---- The other way round: Anna lets Simone in, who leaves by themselves. In English, on a phone.
    await anna.getByRole("button", { name: "Fai usare quest'auto" }).click();
    await anna.getByLabel(/Cerca la persona/).fill("Simone");
    await anna.getByRole("button", { name: "Cerca", exact: true }).click();
    await anna.getByRole("button", { name: new RegExp(simoneTag) }).click();
    await anna.getByLabel(/Vede solo le sue voci/).check();
    await anna.getByRole("button", { name: /Controlla l'invito/ }).click();
    await anna.getByRole("button", { name: "Conferma e invita" }).click();
    await anna.getByText(/Invito pronto/).waitFor({ timeout: 30000 });
    await owner.goto(url);
    await openLogbook(owner, "password del proprietario", true);
    await owner.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).click();
    await owner.getByRole("button", { name: "Accetta" }).click();
    await owner.getByText("Fatto: ora puoi aggiungere voci").waitFor();
    // The phone closes the page while they are typing. The new entry starts from the list, without opening the car.
    await owner.getByRole("button", { name: /Le mie auto/ }).click();
    await owner.locator(".used").waitFor();
    await owner.locator(".busy").waitFor({ state: "detached" });
    await owner.screenshot({ path: path.join(SHOTS, "people-list.png"), fullPage: true });
    await owner.getByRole("button", { name: "Nuova voce" }).click();
    await owner.getByLabel(/^Chilometri/).fill("13000");
    await owner.evaluate(() => new Promise((r) => { window.dispatchEvent(new Event("pagehide")); setTimeout(r, 500); }));
    await owner.reload();
    await owner.getByText("Ripreso da dove eri rimasto.").waitFor({ timeout: 30000 });
    assert(await owner.getByLabel(/^Chilometri/).inputValue() === "13000", "a page closed while writing on a car one uses comes back with what was typed");
    await owner.getByRole("button", { name: "Indietro" }).click();
    await owner.getByRole("button", { name: "English" }).click();
    await owner.getByRole("button", { name: "I no longer use this car" }).waitFor();
    for (const [name, p] of pages) assert((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, "no horizontal scroll on a phone: " + name);
    await owner.getByRole("button", { name: "I no longer use this car" }).click();
    await owner.getByText("Done: you no longer use this car.").waitFor();
    assert(await owner.locator(".used").count() === 0, "who uses a car leaves by themselves");
    assert(errors.length === 0, "no console errors" + (errors.length ? ": " + errors.join(" | ") : ""));
    console.log(`people who use a car: all ${checks} checks passed`);
  } catch (e) {
    for (const [name, p] of pages) { try { console.error(`--- ${name}: ` + (await flat(p.locator("#app"))).slice(0, 700)); } catch { /* closed */ } }
    console.error("errors: " + errors.join(" | "));
    throw e;
  } finally { await stop(); }
}

main().catch((e) => { console.error(e); process.exit(1); });
