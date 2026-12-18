// A car's statistics (site/app/stats.js).
const { expect } = require("chai");
const { carStats, vinCheck } = require("../../site/app/stats");

const NOW = Date.parse("2026-12-18T12:00:00Z");
const e = (date, km, extra = {}, sealOk = true) => ({ data: { kind: "fuel", date, km, ...extra }, sealOk });

describe("car statistics (site/app/stats.js)", () => {
  it("distance, spending, cost per km, fuel price and consumption", () => {
    const s = carStats([
      e("2026-09-01", 10000, { litres: 40, costCents: 7000 }),
      e("2026-10-01", 10600, { litres: 36, costCents: 6300 }),
      e("2026-11-01", 11200, { litres: 33, costCents: 5940 }),
      { data: { kind: "service", date: "2026-11-20", km: 11300, costCents: 25000 }, sealOk: true },
    ], { now: NOW });
    expect(s.kmDriven).to.equal(1300);
    expect(s.spentTotal).to.equal(44240);
    expect(Math.round(s.costPerKm)).to.equal(34); // cents per km
    expect(s.pricePerLitre).to.be.closeTo(19240 / 109, 1e-9);
    expect(s.consumption).to.be.closeTo((69 / 1200) * 100, 1e-9); // litres after the first full tank over 1,200 km
    expect(s.byKind.map((k) => k.kind)).to.deep.equal(["service", "fuel"]);
    expect(s.monthly).to.have.length(12);
    expect(s.monthly.at(-1).key).to.equal("2026-12");
    expect(s.monthly.find((m) => m.key === "2026-11").cents).to.equal(5940 + 25000);
  });
  it("leaves out readings that go down and seals that do not match", () => {
    const s = carStats([e("2026-01-01", 5000), e("2026-02-01", 9000), e("2026-03-01", 4000), e("2026-04-01", 9500, {}, false), e("2026-05-01", 9800)], { now: NOW });
    expect(s.track.map((p) => p.km)).to.deep.equal([5000, 9000, 9800]);
    expect(s.kmDriven).to.equal(4800);
  });
  it("leaves out an entry dated before the registration", () => {
    const s = carStats([{ data: { kind: "note", date: "2020-06-01", km: 100 }, sealOk: true, beforeRegistration: true }, e("2026-01-01", 5000), e("2026-06-01", 8000)], { now: NOW });
    expect(s.kmDriven).to.equal(3000);
  });
  it("shows a chosen year, lists the years with spending", () => {
    const list = [e("2025-03-10", 1000, { costCents: 4000 }), e("2025-11-02", 2000, { costCents: 6000 }), { data: { kind: "service", date: "2026-02-01", km: 3000, costCents: 20000 }, sealOk: true }];
    const y = carStats(list, { now: NOW, period: "2025" });
    expect(y.years).to.deep.equal(["2026", "2025"]);
    expect(y.monthly.map((m) => m.key)).to.deep.equal(["2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06", "2025-07", "2025-08", "2025-09", "2025-10", "2025-11", "2025-12"]);
    expect(y.spentPeriod).to.equal(10000);
    expect(y.byKind).to.deep.equal([{ kind: "fuel", cents: 10000 }]);
    const l = carStats(list, { now: NOW });
    expect(l.monthly[0].key).to.equal("2026-01");
    expect(l.spentPeriod).to.equal(20000);
  });
  it("km per year since the registration, and the next inspection by the Italian rule", () => {
    const list = [e("2026-12-01", 30000)];
    const s1 = carStats(list, { now: NOW, registered: "2023-12-01" });
    expect(Math.round(s1.kmPerYear)).to.equal(Math.round(30000 / ((Date.parse("2026-12-01") - Date.parse("2023-12-01")) / (365.25 * 86400000))));
    expect(s1.nextInspection).to.equal("2027-12-01");
    expect(s1.inspectionOverdue).to.equal(false);
    const s2 = carStats([...list, { data: { kind: "inspection", date: "2024-02-29", km: 15000 }, sealOk: true }], { now: NOW, registered: "2020-01-15" });
    expect(s2.nextInspection).to.equal("2026-02-28");
    expect(s2.inspectionOverdue).to.equal(true);
    expect(carStats(list, { now: NOW }).nextInspection).to.equal(null);
  });
  it("has nothing to say without entries", () => {
    const s = carStats([], { now: NOW });
    expect([s.kmDriven, s.spentTotal, s.costPerKm, s.pricePerLitre, s.consumption, s.kmPerMonth]).to.deep.equal([0, 0, null, null, null, null]);
  });
  it("checks the VIN's check digit as a warning", () => {
    expect(vinCheck("1M8GDM9AXKP042788")).to.equal("ok");
    expect(vinCheck("1M8GDM9A1KP042788")).to.equal("mismatch");
  });
});
