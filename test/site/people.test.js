// People who use a car (site/app/people.js): entries written by another account are never taken as they come.
const { expect } = require("chai");
const C = require("../../site/lib/crypto");
const P = require("../../site/app/people");

const NOW = Date.parse("2026-12-29T12:00:00Z");
const good = { v: 1, kind: "fuel", date: "2026-12-29", km: 12500, note: "Pieno", costCents: 5000, litres: 30.5 };
const keyPair = async () => { const { record, privateKey } = await C.createLogbookKey("una password lunga", { iter: 1000 }); return { publicKey: record.publicKey, privateKey }; };

describe("people who use a car (site/app/people.js)", () => {
  it("takes an entry field by field, and refuses what does not hold", () => {
    const { v, ...fields } = good; // eslint-disable-line no-unused-vars
    expect(P.cleanEntry(good, NOW)).to.deep.equal(fields);
    // What only the owner's page may write does not come through.
    const more = P.cleanEntry({ ...good, by: { tag: "@Altro#0000" }, pid: "x", photos: [{ ref: "ipfs://x" }], salt: "0x" }, NOW);
    expect(more).to.deep.equal(fields);
    expect(P.cleanEntry({ ...good, note: "x".repeat(5000) }, NOW).note).to.have.length(1000);
    expect(P.cleanEntry({ ...good, note: { a: 1 } }, NOW).note).to.equal("");
    expect(P.cleanEntry({ ...good, kind: "tyres" }, NOW)).to.not.have.property("litres");
    for (const bad of [null, [], { ...good, v: 2 }, { ...good, kind: "start" }, { ...good, kind: "__proto__" }, { ...good, date: "2027-02-01" }, { ...good, date: "2026-13-45" }, { ...good, date: 5 },
      { ...good, km: -1 }, { ...good, km: 1.5 }, { ...good, km: "12500" }, { ...good, km: 5000001 }, { ...good, costCents: -1 }, { ...good, costCents: "1" }, { ...good, litres: 0 }, { ...good, litres: null }]) {
      expect(P.cleanEntry(bad, NOW), JSON.stringify(bad)).to.equal(null);
    }
  });

  it("a waiting entry opens for the owner and for its author, for nobody else", async () => {
    const [owner, author, other] = await Promise.all([keyPair(), keyPair(), keyPair()]);
    const { v, ...entry } = { ...good, date: "2026-01-02" }; // eslint-disable-line no-unused-vars
    const s = await P.sealPending(entry, [owner.publicKey, author.publicKey]);
    for (const who of [owner, author]) expect((await P.openPending(s.file, who.privateKey, who.publicKey)).entry).to.deep.equal(entry);
    expect(await P.openPending(s.file, other.privateKey, other.publicKey)).to.equal(null);
    const card = P.cardOf({ make: "Fiat", model: "Panda", plate: "AB123CD", vin: "1M8GDM9AXKP042788" }, { km: 12500, date: "2026-01-02" });
    expect(card).to.not.have.property("vin");
    const sealed = await P.sealCard(card, [author.publicKey]);
    expect(await P.openCard(sealed, author.privateKey, author.publicKey)).to.deep.equal(card);
    expect(await P.openCard(sealed, other.privateKey, other.publicKey)).to.equal(null);
  });

  it("says when the car's key is with someone it should not be with, or misses someone", async () => {
    const [owner, person] = await Promise.all([keyPair(), keyPair()]);
    const wraps = [await C.wrapFor(owner.publicKey, C.newCarKey()), await C.wrapFor(person.publicKey, C.newCarKey())];
    expect(await P.accessOf(wraps, [owner.publicKey, person.publicKey])).to.deep.equal({ extra: false, missing: false });
    expect(await P.accessOf(wraps, [owner.publicKey])).to.deep.equal({ extra: true, missing: false });
    expect(await P.accessOf([wraps[0]], [owner.publicKey, person.publicKey])).to.deep.equal({ extra: false, missing: true });
  });

  it("warns of a mileage under an earlier reading, not of an older entry added late", () => {
    const readings = [{ date: "2026-10-01", km: 10000 }, { date: "2026-12-01", km: 12000 }];
    expect(P.readingAbove(readings, { date: "2026-12-10", km: 11000 })).to.equal(12000);
    expect(P.readingAbove(readings, { date: "2026-11-01", km: 11000 })).to.equal(null);
    expect(P.readingAbove(readings, { date: "2026-12-10", km: 12100 })).to.equal(null);
  });

  it("a car moved between accounts of the same owner is still one they added themselves", () => {
    const moved = { moved: "2026-12-29T10:00:00Z", movedFrom: ["0xA"] };
    expect(P.addedBy("0xA", {}, "0xA")).to.equal("own");
    expect(P.addedBy("0xA", moved, "0xB")).to.equal("moved");
    expect(P.addedBy("0xA", { ...moved, moved: undefined }, "0xB")).to.equal("other"); // offered, not yet confirmed as one's own
    expect(P.addedBy("0xC", moved, "0xB")).to.equal("other"); // added by an earlier owner, then moved
    expect(P.addedBy("0xA", null, "0xB")).to.equal("other");
  });
});
