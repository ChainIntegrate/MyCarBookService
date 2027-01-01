// Corrections, the insurance policy's own key, deadlines, the calendar file and the PDF (site/app).
const { expect } = require("chai");
const C = require("../../site/lib/crypto");
const E = require("../../site/app/entries");
const D = require("../../site/app/deadlines");
const { createPdf, wrap, codes } = require("../../site/app/pdf");

const A = "0xA", B = "0xB";
const entry = (id, seq, data, holder = A) => ({ id, seq, holder, data: { kind: "fuel", date: "2026-10-01", km: 1000, ...data } });

describe("corrections (site/app/entries.js)", () => {
  it("a correction takes the entry's place and keeps every earlier version", () => {
    const { counted, voided } = E.applyCorrections([entry("1", 1, { km: 100 }), entry("2", 2), entry("3", 3, { km: 110, fix: { of: "1", reason: "km" } }), entry("4", 4, { km: 120, fix: { of: "3", reason: "km" } })]);
    expect(counted.map((e) => e.id).sort()).to.deep.equal(["2", "4"]);
    expect(counted.find((e) => e.id === "4").history.map((e) => e.id)).to.deep.equal(["1", "3"]);
    expect(voided).to.deep.equal([]);
  });
  it("two corrections of the same entry: the later one counts, nothing is counted twice", () => {
    const { counted } = E.applyCorrections([entry("1", 1, {}), entry("3", 3, { fix: { of: "1" } }), entry("2", 2, { fix: { of: "1" } })]);
    expect(counted.map((e) => e.id)).to.deep.equal(["3"]);
    expect(counted[0].history.map((e) => e.id)).to.deep.equal(["1", "2"]);
  });
  it("a double entry leaves the counts, and can come back", () => {
    const list = [entry("1", 1, {}), entry("2", 2, { fix: { of: "1", reason: "double", void: true } })];
    expect(E.applyCorrections(list).counted).to.deep.equal([]);
    expect(E.applyCorrections(list).voided.map((e) => e.id)).to.deep.equal(["2"]);
    expect(E.applyCorrections([...list, entry("3", 3, { fix: { of: "2", reason: "other" } })]).counted.map((e) => e.id)).to.deep.equal(["3"]);
  });
  it("only who wrote an entry corrects it, also from another account of theirs", () => {
    const list = [entry("1", 1, {}), entry("2", 2, { fix: { of: "1", void: true } }, B)];
    expect(E.applyCorrections(list).counted.map((e) => e.id)).to.deep.equal(["1", "2"]); // the claim is an entry of its own
    expect(E.applyCorrections(list, () => true).voided.map((e) => e.id)).to.deep.equal(["2"]);
    expect(E.applyCorrections([entry("9", 9, { fix: { of: "unknown", void: true } })]).counted).to.have.length(1);
  });
});

describe("the insurance policy's key (site/app/entries.js)", () => {
  let owner, story, buyer;
  before(async () => {
    const pair = async () => { const k = await C.createLogbookKey("a long password", { lang: "en", iterations: 1000 }); return { priv: k.privateKey, pub: k.record.publicKey }; };
    [owner, story, buyer] = [await pair(), await pair(), await pair()];
  });
  const policy = { kind: "insurance", date: "2026-12-01", km: 9000, until: "2027-12-01", costCents: 45000, ins: { company: "Acme", policy: "N-123", covers: ["glass"] }, note: "n" };
  it("under the car's key only the kind, the date and the km; the rest for the owner and who sees the story", async () => {
    const kid = E.newPolicyKid();
    const stored = await E.sealPolicy({ ...policy, fix: { of: "x", reason: "amount", note: "private" } }, C.newCarKey(), kid, [owner.pub, story.pub]);
    expect(Object.keys(stored).sort()).to.deep.equal(["date", "fix", "kind", "km", "sealed"]);
    expect(stored.fix).to.deep.equal({ of: "x" });
    expect(JSON.stringify(stored)).not.to.match(/Acme|N-123|45000|2027-12-01|private/);
    for (const who of [owner, story]) {
      const ring = {};
      expect(await E.openPolicy(stored, ring, who.priv, who.pub)).to.deep.include({ ...policy, fix: { of: "x", reason: "amount", note: "private" } });
      expect(ring).to.have.property(kid);
    }
    expect(await E.openPolicy(stored, {}, buyer.priv, buyer.pub)).to.equal(null);
  });
  it("the keys reach another account only when wrapped for it", async () => {
    const kid = E.newPolicyKid(), key = C.newCarKey();
    const stored = await E.sealPolicy(policy, key, kid, [owner.pub]);
    const box = await E.boxPolicies({ [kid]: key }, [owner.pub, story.pub]);
    const moved = {}, sold = {};
    await E.unboxPolicies(box, moved, story.priv, story.pub);
    await E.unboxPolicies(box, sold, buyer.priv, buyer.pub);
    expect((await E.openPolicy(stored, moved, story.priv, story.pub)).ins.company).to.equal("Acme");
    expect(sold).to.deep.equal({});
    expect(await E.boxPolicies({}, [owner.pub])).to.equal(null);
  });
});

describe("deadlines (site/app/deadlines.js)", () => {
  const NOW = new Date(2026, 11, 18, 12).getTime();
  const of = (list, more = {}) => Object.fromEntries(D.deadlinesOf(list.map((d) => ({ data: d, previous: d.previous })), { now: NOW, ...more }).map((d) => [d.kind, d]));
  it("none, far, within 30 days, overdue the day after", () => {
    const ins = (until) => of([{ kind: "insurance", date: "2026-01-01", until }]).insurance;
    expect(of([]).insurance.state).to.equal("none");
    expect(ins("2027-02-01").state).to.equal("far");
    expect(ins("2027-01-17")).to.include({ state: "soon", days: 30 });
    expect(ins("2026-12-18")).to.include({ state: "soon", days: 0 }); // the last day still counts
    expect(ins("2026-12-17").state).to.equal("overdue");
  });
  it("the latest renewal counts, and not an earlier owner's insurance; the road tax stays with the car", () => {
    const o = of([{ kind: "insurance", date: "2026-12-10", until: "2027-12-20" }, { kind: "insurance", date: "2025-12-10", until: "2026-12-20" }, { kind: "insurance", date: "2026-12-11", until: "2029-01-01", previous: true }, { kind: "tax", date: "2026-02-01", until: "2027-01-31", previous: true }]);
    expect(o.insurance.date).to.equal("2027-12-20");
    expect(o.tax.date).to.equal("2027-01-31");
  });
  it("the inspection by the end of its month; the next service by date or km, from the latest service only", () => {
    expect(of([], { registered: "2022-12-05" }).inspection).to.include({ date: "2026-12-31", state: "soon" });
    expect(of([{ kind: "inspection", date: "2026-06-10" }], { registered: "2022-12-05" }).inspection.date).to.equal("2028-06-30");
    const s = { kind: "service", date: "2026-03-01", next: { date: "2027-03-01", km: 30000 } };
    expect(of([s], { km: 20000 }).service.state).to.equal("far");
    expect(of([s], { km: 29200 }).service.state).to.equal("soon");
    expect(of([s], { km: 30000 }).service.state).to.equal("overdue");
    expect(of([s, { kind: "service", date: "2026-09-01" }], { km: 31000 }).service.state).to.equal("none");
  });
  it("the dates alone go to who sees only their entries", () => {
    const due = D.datesOf(D.deadlinesOf([{ data: { kind: "insurance", date: "2026-01-01", until: "2026-12-20", costCents: 1, ins: { company: "Acme" } } }], { now: NOW }));
    expect(due).to.deep.equal({ insurance: { date: "2026-12-20" } });
    expect(D.fromDates(due, { now: NOW })[0]).to.include({ kind: "insurance", state: "soon", days: 2 });
    expect(D.fromDates({ insurance: { date: "<b>" }, tax: 3 }, { now: NOW })).to.deep.equal([]);
  });
  it("a calendar file with its reminders", () => {
    const ics = D.calendarFile({ date: "2027-12-31", title: "Assicurazione, Fiat Panda; è in scadenza con un nome piuttosto lungo per la riga", note: "a\nb" }, NOW);
    expect(ics).to.match(/DTSTART;VALUE=DATE:20271231\r\nDTEND;VALUE=DATE:20280101\r\n/);
    expect(ics).to.include("TRIGGER:-P30D").and.to.include("SUMMARY:Assicurazione\\, Fiat Panda\\;").and.to.include("DESCRIPTION:a\\nb");
    for (const l of ics.split("\r\n")) expect(Buffer.byteLength(l)).to.be.at.most(75);
  });
});

describe("the PDF writer (site/app/pdf.js)", () => {
  it("wraps, cuts a word longer than the line, and keeps the accents and the euro", () => {
    expect(codes("è € ł\u{1F697}")).to.deep.equal([232, 32, 128, 32, 63, 63]);
    for (const l of wrap("una riga " + "x".repeat(300), "F1", 10, 200)) expect(l.length).to.be.below(60);
  });
  it("writes pages whose index points at every object", () => {
    const doc = createPdf({ title: "Prova", footer: "piede" });
    for (let i = 0; i < 90; i++) doc.split(`Voce ${i}`, "1 gen 2027").text("Città, perché: € 60,00", { dim: true });
    doc.photos([{ bytes: new Uint8Array([255, 216, 255, 217]), w: 10, h: 20 }]);
    const bytes = doc.finish(), text = Buffer.from(bytes).toString("latin1");
    const at = Number(/startxref\n(\d+)/.exec(text)[1]);
    const rows = text.slice(at).match(/\d{10} 00000 n /g);
    rows.forEach((r, i) => expect(text.slice(Number(r.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).to.equal(true));
    expect(Number(/\/Count (\d+)/.exec(text)[1])).to.be.above(3);
  });
});
