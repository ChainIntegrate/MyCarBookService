// Browser test of insurance, road tax, deadlines, corrections and the story's PDF (docs/DESIGN.md §5.8):
// node test-site/logbook.e2e.js (after `npx hardhat compile`; its own node on port 8548).
// Simone owns the car, Mario uses it, Anna buys it; then Anna's other account (Mario's, standing in) gets it.
const fs = require("fs");
const path = require("path");
const { start, createKey, SHOTS, openAll, carTiles } = require("./harness");
const C = require("../site/lib/crypto");

let checks = 0;
function assert(cond, msg) { if (!cond) throw new Error("FAILED: " + msg); checks++; console.log("  ok  " + msg); }
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return local(d); };
const flat = async (loc) => (await loc.innerText()).replace(/\s+/g, " ");

async function main() {
  const { upAddr, ownerKey, buyerAddr, buyerKey, annaAddr, annaKey, url, openAccount, errors, files, dataDir, stop } = await start({ port: 8548 });
  const pages = [];
  try {
    const owner = await openAccount(upAddr, ownerKey, []), mario = await openAccount(buyerAddr, buyerKey, []), anna = await openAccount(annaAddr, annaKey, []);
    pages.push(["owner", owner], ["mario", mario], ["anna", anna]);
    for (const [, p] of pages) p.on("dialog", (d) => d.accept());
    const tag = (n, a) => `@${n}#${a.slice(2, 6).toLowerCase()}`;
    const marioTag = tag("Mario", buyerAddr), annaTag = tag("Anna", annaAddr);
    await Promise.all([createKey(owner, url, "password del proprietario"), createKey(mario, url, "password di mario"), createKey(anna, url, "password di anna")]);
    const last = await owner.locator("main button").last().innerText();
    assert(last === "Esci" && await owner.locator("header").getByRole("button").count() === 0, "\"Sign out\" is the last thing of \"My cars\", no longer at the top");
    const photo = path.join(SHOTS, "logbook-photo.png");
    fs.writeFileSync(photo, await owner.screenshot());
    const next = (pg) => pg.getByRole("button", { name: "Continua" }).click();
    const seal = async (pg, said) => { await pg.getByRole("button", { name: "Conferma e sigilla" }).click(); await pg.getByText(said).waitFor({ timeout: 60000 }); await pg.locator(".story").waitFor(); };

    await owner.getByRole("button", { name: "Aggiungi un'auto" }).click();
    for (const [l, v] of [[/Numero di telaio/, "1M8GDM9AXKP042788"], ["Marca", "Fiat"], ["Modello", "Panda"], [/Data di immatricolazione/, day(-400)], [/Targa/, "AB123CD"], [/Chilometri di oggi/, "12000"]]) await owner.getByLabel(l).fill(v);
    await owner.getByLabel(/Nuova/).check();
    await next(owner);
    await owner.getByRole("button", { name: "Conferma e sigilla" }).click();
    await owner.getByText("Auto aggiunta al libretto.").waitFor({ timeout: 60000 });
    await owner.getByRole("button", { name: /Fiat Panda/ }).click();
    await owner.locator(".story").waitFor();
    assert(await owner.locator(".alert").count() === 0 && /Scadenze · prossima: Revisione/.test(await flat(owner.locator("details.fold > summary").first())) && await owner.locator(".msg").count() === 0, "nothing near: the deadlines are one closed line; the earlier message is gone");

    // ---- The form shows what the kind needs; insurance from the deadlines.
    await owner.getByRole("button", { name: "Nuova voce" }).click();
    assert(await owner.getByLabel(/Litri/).count() === 1 && await owner.getByLabel(/Ultimi: 12\.000 km/).count() === 1, "a refuelling: litres, and the latest km as a hint");
    await owner.getByLabel("Tipo").selectOption("repair");
    assert(await owner.getByLabel(/Litri/).count() === 0 && await owner.getByLabel(/Ho fatto il pieno/).count() === 0, "a repair: no litres");
    await owner.getByRole("button", { name: "Indietro" }).click();
    await owner.locator("details.fold > summary").first().click();
    await owner.locator(".due", { hasText: "Assicurazione" }).getByRole("button", { name: "Aggiungi", exact: true }).click();
    assert(await owner.getByLabel("Tipo").inputValue() === "insurance" && await owner.getByLabel(/^Chilometri/).count() === 0, "insurance: no mileage asked");
    await owner.getByLabel("Compagnia").fill("Acme Assicurazioni");
    await owner.getByLabel("Inizio").fill(day(-345));
    const until = await owner.getByLabel("Scadenza").inputValue();
    assert(until > day(15) && until < day(25), "the expiry follows the start, a year later: " + until);
    await owner.getByLabel(/Spesa/).fill("450,00");
    await owner.getByText("Altri dati (facoltativi)").click();
    await owner.getByLabel(/Numero di polizza/).fill("POL-998877");
    await owner.getByLabel("Cristalli").check();
    await owner.locator("input[type=file]").setInputFiles(photo);
    await owner.locator(".photos-field img.thumb").first().waitFor();
    await owner.screenshot({ path: path.join(SHOTS, "logbook-insurance.png"), fullPage: true });
    await next(owner);
    await owner.getByText("non passano mai a chi la compra").waitFor();
    await seal(owner, "Assicurazione salvata.");
    await openAll(owner);
    const due = await flat(owner.locator(".alert"));
    assert(/Assicurazione .*: tra \d+ giorni/.test(due) && due.includes("Controlla la tua polizza") && due.includes("Ho rinnovato"), "within 30 days the box opens: " + due);
    await owner.locator(".entries img.thumb.ready").first().waitFor({ timeout: 30000 });
    const policyLine = await flat(owner.locator(".entries li", { hasText: "Acme" }));
    assert(policyLine.includes("POL-998877") && policyLine.includes("Cristalli") && !/12\.000 km/.test(policyLine), "the story has the policy, its photo, and no mileage on it");
    await owner.evaluate(() => window.scrollTo(0, 0));
    await owner.screenshot({ path: path.join(SHOTS, "logbook-deadlines.png") });

    // ---- The calendar, as a page's file (the app on the phone fetches it, so the page's policy must let it).
    const grab = async (pg, act) => { const [d] = await Promise.all([pg.waitForEvent("download"), act()]); return { name: d.suggestedFilename(), bytes: fs.readFileSync(await d.path()) }; };
    const ics = await grab(owner, () => owner.locator(".alert").getByRole("button", { name: "Aggiungi al calendario" }).click());
    assert(/^Assicurazione-Fiat-Panda-AB123CD-.*\.ics$/.test(ics.name) && ics.bytes.toString().includes("DTSTART;VALUE=DATE:" + until.replace(/-/g, "")) && !/Acme|POL/.test(ics.bytes.toString()), "the calendar file: the day, without the policy: " + ics.name);
    assert(await owner.evaluate(async () => (await (await fetch(URL.createObjectURL(new Blob(["x"])))).text()) === "x"), "the page's policy lets the account's app read a file the page made");

    // ---- Road tax, service with the next one by km, two refuellings, one of them wrong, then corrected.
    async function write(pg, kind, fill, said) {
      await pg.getByRole("button", { name: "Nuova voce" }).click();
      await pg.getByLabel("Tipo").selectOption(kind);
      for (const [l, v] of fill) await pg.getByLabel(l).fill(v);
      await next(pg);
      await seal(pg, said);
    }
    await write(owner, "tax", [["Pagato fino al", day(200)], [/Spesa/, "180"]], "Bollo salvato.");
    await write(owner, "service", [[/^Chilometri/, "12100"], ["A chilometri", "12900"], [/Note/, "Olio e filtri"]], "Manutenzione salvata.");
    assert(/Tagliando 12\.900 km/.test(await flat(owner.locator(".alert"))), "the next service, 800 km away, joins the box");
    await write(owner, "fuel", [[/^Chilometri/, "21200"], [/Spesa/, "60"], [/Litri/, "35"]], "Rifornimento salvato.");
    assert(/Tagliando 12\.900 km: data passata/.test(await flat(owner.locator(".alert"))) && /21\.200 km/.test(await flat(owner.locator(".car-facts"))), "a typing mistake moves the km and makes the service overdue");
    await owner.locator(".entries li", { hasText: "Rifornimento" }).getByRole("button", { name: /^Correggi/ }).click();
    assert(await owner.getByLabel(/^Chilometri/).inputValue() === "21200" && await owner.getByLabel(/Spesa/).inputValue() === "60,00", "correcting starts from what was written");
    await owner.getByLabel(/^Chilometri/).fill("12200");
    await next(owner);
    await owner.getByText("Scegli il motivo.").waitFor();
    await owner.getByLabel("Perché la correggi?").selectOption("km");
    await next(owner);
    const fixing = await flat(owner.locator("section.review"));
    assert(/21\.200 km → 12\.200 km/.test(fixing) && fixing.includes("Chilometri sbagliati") && fixing.includes("resta visibile"), "the correction's review: before → now, and why");
    await owner.screenshot({ path: path.join(SHOTS, "logbook-fix-review.png"), fullPage: true });
    await seal(owner, "Correzione salvata.");
    await openAll(owner);
    const fixed = await flat(owner.locator(".entries li", { hasText: "Rifornimento" }));
    assert(await owner.locator(".entries li", { hasText: "Rifornimento" }).count() === 1 && /Corretta/.test(fixed) && /21\.200 km → 12\.200 km/.test(fixed) && /Motivo: Chilometri sbagliati/.test(fixed), "the story: one entry, corrected, with the original value and the reason: " + fixed);
    assert(/12\.200 km/.test(await flat(owner.locator(".car-facts"))) && !/21\.200/.test(await carTiles(owner)) && (await carTiles(owner)).includes("€ 690,00 spesa totale"), "the km and the statistics use the corrected value, once");
    // The same refuelling twice.
    await write(owner, "fuel", [[/^Chilometri/, "12200"], [/Spesa/, "60"], [/Litri/, "35"]], "Rifornimento salvato.");
    await owner.locator(".entries li", { hasText: "Rifornimento" }).first().getByRole("button", { name: /^Correggi/ }).click();
    await owner.getByLabel("Perché la correggi?").selectOption("double");
    assert(await owner.getByLabel(/Spesa/).count() === 0, "entered twice: no values to type again");
    await next(owner);
    await seal(owner, "Correzione salvata.");
    await openAll(owner);
    assert(/Non conta: Voce doppia/.test(await flat(owner.locator(".entries li.gone"))) && (await carTiles(owner)).includes("€ 690,00 spesa totale"), "a double entry stays visible and no longer counts");
    await owner.screenshot({ path: path.join(SHOTS, "logbook-story.png"), fullPage: true });

    // ---- The PDF, whole and to show.
    const pdf = async (pg, which) => { await pg.getByRole("button", { name: "Scarica la storia" }).click(); await pg.getByLabel(which).check(); const f = await grab(pg, () => pg.getByRole("button", { name: "Crea il PDF" }).click()); await pg.getByText("PDF scaricato").waitFor(); const to = path.join(SHOTS, f.name.replace(".pdf", which instanceof RegExp ? "-full.pdf" : "-short.pdf")); fs.writeFileSync(to, f.bytes); return { ...f, text: require("child_process").execFileSync("pdftotext", ["-layout", to, "-"]).toString() }; };
    const whole = await pdf(owner, /^Completa/);
    assert(/^Fiat-Panda-AB123CD-storia-\d{4}-\d\d-\d\d\.pdf$/.test(whole.name) && ["POL-998877", "Olio e filtri", "€ 450,00", "Voce doppia", "da 21.200 km a 12.200 km"].every((x) => whole.text.includes(x)) && whole.bytes.includes("/DCTDecode"), "the whole PDF: policy, notes, costs, corrections, photos: " + whole.name);
    const short = await pdf(owner, "Senza spese e note");
    assert(!/POL-998877|Acme|Olio e filtri|€|Assicurazione/.test(short.text) && /Manutenzione/.test(short.text) && short.text.includes("da 21.200 km a 12.200 km") && !short.bytes.includes("/DCTDecode"), "the one to show: entries, km and corrections; no costs, notes, photos or insurance");

    // ---- Who sees only their own entries sees the dates; who sees the story, the policy too.
    await owner.getByRole("button", { name: "Fai usare quest'auto" }).click();
    await owner.getByLabel(/Cerca la persona/).fill("Mario");
    await owner.getByRole("button", { name: "Cerca", exact: true }).click();
    await owner.getByRole("button", { name: new RegExp(marioTag) }).click();
    await owner.getByLabel(/Vede solo le sue voci/).check();
    await owner.getByRole("button", { name: /Controlla l'invito/ }).click();
    await owner.getByRole("button", { name: "Conferma e invita" }).click();
    await owner.getByText(/Invito pronto/).waitFor({ timeout: 30000 });
    await mario.getByRole("button", { name: "Aggiorna" }).click();
    await mario.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).click();
    await mario.getByRole("button", { name: "Accetta" }).click();
    await mario.getByText("Fatto: ora puoi aggiungere voci").waitFor();
    const own = await flat(mario.locator("main"));
    assert(/Assicurazione .*: tra \d+ giorni/.test(own) && !/Acme|POL-998877|450|Ho rinnovato/.test(own), "only their own entries: the insurance's date, nothing else of it");
    await mario.getByRole("button", { name: "Nuova voce" }).click();
    assert(!(await mario.getByLabel("Tipo").locator("option").allInnerTexts()).includes("Assicurazione"), "insurance and road tax are the owner's to write");
    await mario.getByRole("button", { name: "Indietro" }).click();
    await owner.getByRole("button", { name: "Falle vedere tutta la storia" }).click();
    await owner.getByRole("button", { name: "Conferma il cambio" }).click();
    await owner.getByText("Fatto: hai cambiato cosa vede.").waitFor({ timeout: 60000 });
    await mario.getByText("Accesso aggiornato").waitFor({ timeout: 45000 });
    await openAll(mario);
    await mario.getByText("POL-998877").waitFor({ timeout: 5000 });
    assert(await mario.getByRole("button", { name: /^Correggi|Scarica la storia/ }).count() === 0, "the whole story: the policy written before they were let in, and no corrections");

    // ---- A renewal, then the list of cars.
    await owner.getByRole("button", { name: "Ho rinnovato" }).click();
    assert(await owner.getByLabel("Compagnia").inputValue() === "Acme Assicurazioni" && await owner.getByLabel("Inizio").inputValue() === until, "a renewal starts where the latest one ends, same company");
    await owner.getByRole("button", { name: "Indietro" }).click();
    await owner.getByRole("button", { name: /Le mie auto/ }).click();
    await owner.locator(".cars .tag", { hasText: /Assicurazione: tra/ }).waitFor();
    await owner.reload();
    await owner.getByLabel(/Password/).fill("password del proprietario");
    await owner.getByRole("button", { name: "Apri", exact: true }).click();
    await owner.locator(".cars .tag", { hasText: /Assicurazione: tra/ }).waitFor({ timeout: 30000 });
    assert(true, "the list of cars shows what is near, also just after opening the logbook");
    await owner.screenshot({ path: path.join(SHOTS, "logbook-list.png"), fullPage: true });

    // ---- Sold to Anna with the entries: everything but the policy.
    async function offer(from, name, t, move) {
      await from.getByRole("button", { name: move ? "Sposta su un altro mio account" : "Vendi o cedi" }).click();
      await from.getByLabel(/Cerca (chi riceve|il tuo altro)/).fill(name);
      await from.getByRole("button", { name: "Cerca", exact: true }).click();
      await from.getByRole("button", { name: new RegExp(t) }).click();
      await from.getByRole("button", { name: /^Controlla (l'offerta|lo spostamento) a/ }).click();
      const review = await flat(from.locator("section.review"));
      await from.getByRole("button", { name: /^Conferma e (offri|sposta)$/ }).click();
      await from.getByText(/Offerta inviata|Quasi fatto/).waitFor({ timeout: 60000 });
      return review;
    }
    await owner.getByRole("button", { name: /Fiat Panda/ }).click();
    await owner.locator(".story").waitFor();
    assert(/L'assicurazione resta a te/.test(await offer(owner, "Anna", annaTag)), "the sale's review says the insurance stays");
    await anna.getByRole("button", { name: "Aggiorna" }).click();
    await anna.locator(".offered").getByRole("button", { name: /Fiat Panda/ }).click();
    await anna.getByRole("button", { name: "Ricevi l'auto" }).last().click();
    await anna.getByText("Fatto: l'auto è nel tuo libretto.").waitFor({ timeout: 60000 });
    await anna.getByRole("button", { name: /Fiat Panda/ }).click();
    await openAll(anna);
    const bought = await flat(anna.locator("main"));
    assert(bought.includes("Olio e filtri") && /21\.200 km → 12\.200 km/.test(bought) && bought.includes("Voce doppia") && bought.includes("restano al proprietario precedente") && !/Acme|POL-998877|450,00/.test(bought), "the buyer reads the entries and the corrections, never the policy");
    assert(/Assicurazione da indicare/.test(bought) && await anna.locator(".entries li", { hasText: "Proprietario precedente" }).getByRole("button", { name: /^Correggi/ }).count() === 0, "the buyer has no insurance yet, and cannot correct the seller's entries");
    // As someone keeping every file and key would: wraps, rings, and the files inside the files.
    async function readableBy(addr, password) {
      const record = JSON.parse(fs.readFileSync(path.join(dataDir, "keys", addr.toLowerCase() + ".json"), "utf8")).versions.at(-1).record;
      const priv = await C.unlockWithPassword(record, password), keys = new Map(), out = new Set();
      const inside = (v, list) => { if (v && typeof v === "object") { if (v.alg === "A256GCM" && v.ct) list.push(JSON.stringify(v)); Object.values(v).forEach((x) => inside(x, list)); } return list; };
      let todo = [...files.values()].filter((b) => { try { C.parseFile(b); return true; } catch { return false; } });
      for (let again = true; again;) {
        again = false;
        for (const b of todo.slice()) {
          const mine = await C.unwrapMine(C.parseFile(b).keys, priv, record.publicKey).catch(() => null);
          if (mine && !keys.has(C.b64(mine))) { keys.set(C.b64(mine), mine); again = true; }
          for (const k of [...keys.values()]) {
            let d; try { d = await C.decryptFile(k, b); } catch { continue; }
            const text = JSON.stringify(d);
            if (out.has(text)) break;
            out.add(text); again = true;
            for (const r of Object.values({ ...d.ring, ...(C.parseFile(b).kid === "policies" ? d : {}) })) { const raw = C.unb64(r, 32); keys.set(r, raw); }
            todo.push(...inside(d, []));
            break;
          }
        }
      }
      return [...out].join("\n");
    }
    const annaReads = await readableBy(annaAddr, "password di anna");
    assert(annaReads.includes("Olio e filtri") && !/Acme|POL-998877|45000/.test(annaReads), "with every file of the archive and every key they can reach, the buyer never opens the policy");

    // ---- Anna's own insurance goes with the car to her other account.
    await anna.locator(".due", { hasText: "Assicurazione" }).getByRole("button", { name: "Aggiungi", exact: true }).click();
    await anna.getByLabel("Compagnia").fill("Beta");
    await next(anna);
    await seal(anna, "Assicurazione salvata.");
    await offer(anna, "Mario", marioTag, true);
    await mario.getByRole("button", { name: "Aggiorna" }).click();
    await mario.locator(".offered:not(.used)").getByRole("button", { name: /Fiat Panda/ }).click();
    await mario.getByRole("button", { name: "È mia, sposta qui" }).click();
    await mario.getByText(/Fatto: l'auto è su questo account/).waitFor({ timeout: 60000 });
    await mario.getByRole("button", { name: /Fiat Panda/ }).first().click();
    await openAll(mario);
    const moved = await flat(mario.locator("main"));
    assert(/Beta · fino al/.test(moved) && !/Assicurazione da indicare/.test(moved), "a move to one's other account takes the insurance along");
    await mario.locator(".entries li", { hasText: "Beta" }).getByRole("button", { name: /^Correggi/ }).click();
    await mario.getByLabel("Compagnia").fill("Gamma");
    await mario.getByLabel("Perché la correggi?").selectOption("typing");
    await next(mario);
    await seal(mario, "Correzione salvata.");
    await openAll(mario);
    assert(/Compagnia: Beta → Gamma/.test(await flat(mario.locator(".entries"))) && await mario.locator(".entries li", { hasText: "Gamma" }).count() === 1, "and an entry written from the other account can still be corrected");
    for (const [name, p] of pages) assert((await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0, "no horizontal scroll on a phone: " + name);
    assert(errors.length === 0, "no console errors" + (errors.length ? ": " + errors.join(" | ") : ""));
    console.log(`insurance, deadlines, corrections, PDF: all ${checks} checks passed`);
  } catch (e) {
    for (const [name, p] of pages) { try { console.error(`--- ${name}: ` + (await flat(p.locator("#app"))).slice(0, 900)); } catch { /* closed */ } }
    console.error("errors: " + errors.join(" | "));
    throw e;
  } finally { await stop(); }
}

main().catch((e) => { console.error(e); process.exit(1); });
