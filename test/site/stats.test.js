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
  it("the cost per km counts from the first expense recorded", () => {
    const since = { how: "used", date: "2020-01-01", km: 20000 };
    const s = carStats([e("2026-09-01", 110000, { costCents: 6000 }), e("2026-10-01", 110500, { costCents: 6000 }), e("2026-11-01", 111000, { costCents: 6000 })], { now: NOW, since });
    expect(s.kmDriven).to.equal(91000);
    expect(s.costPerKm).to.equal(18000 / 1000);
    expect(s.costPerKmPeriod).to.equal(18000 / 1000);
    // An expense between two readings (an insurance): the km of that day, in proportion.
    const i = carStats([e("2026-01-01", 1000), { data: { kind: "insurance", date: "2026-02-10", km: 1000, costCents: 40000 }, sealOk: true }, e("2026-03-22", 3000)], { now: NOW });
    expect(i.costPerKm).to.equal(40000 / 1000);
  });
  it("consumption between full tanks: a partial one joins the next full, a refuelling without litres leaves its stretch out", () => {
    const s = carStats([e("2026-01-01", 1000, { litres: 40, full: true }), e("2026-01-10", 1300, { litres: 10, full: false }), e("2026-01-20", 1600, { litres: 20, full: true }),
      e("2026-02-01", 1900, { full: false }), e("2026-02-10", 2200, { litres: 20, full: true }), e("2026-02-20", 2700, { litres: 25, full: true }), e("2026-03-01", 2800, { litres: 30, full: false })], { now: NOW });
    expect(s.consumption).to.be.closeTo(((30 + 25) / (600 + 500)) * 100, 1e-9);
    expect(carStats([e("2026-01-01", 1000, { litres: 10, full: false }), e("2026-02-01", 1300, { litres: 10, full: false })], { now: NOW }).consumption).to.equal(null);
  });
  it("insurance and road tax are spending, never a reading", () => {
    const s = carStats([e("2026-01-01", 5000), e("2026-03-01", 9000), { data: { kind: "insurance", date: "2026-02-01", km: 9000, costCents: 40000 }, sealOk: true }], { now: NOW });
    expect(s.track.map((p) => p.km)).to.deep.equal([5000, 9000]);
    expect(s.spentTotal).to.equal(40000);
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
    expect(y.byKind).to.deep.equal([{ kind: "fuel", cents: 10000, count: 2, last: "2025-11-02", share: 1 }]);
    const l = carStats(list, { now: NOW });
    expect(l.monthly[0].key).to.equal("2026-01");
    expect(l.spentPeriod).to.equal(20000);
  });
  it("dates chosen by the owner: the period's figures, months or years, a kind alone", () => {
    const list = [
      { data: { kind: "start", date: "2024-01-10", km: 1000 }, sealOk: true },
      e("2024-02-01", 1500, { litres: 30, costCents: 5000 }),
      { data: { kind: "service", date: "2024-06-15", km: 4000, costCents: 30000 }, sealOk: true },
      e("2024-09-01", 6000, { litres: 30, costCents: 5500 }),
      { data: { kind: "km", date: "2024-10-01", km: 6500 }, sealOk: true },
      e("2026-03-01", 20000, { litres: 30, costCents: 6000 }),
    ];
    const s = carStats(list, { now: NOW, period: { from: "2024-02-01", to: "2024-10-31" } });
    expect(s.range).to.deep.equal({ from: "2024-02-01", to: "2024-10-31" });
    expect(s.unit).to.equal("month");
    expect(s.monthly.map((m) => m.key)).to.deep.equal(["2024-02", "2024-03", "2024-04", "2024-05", "2024-06", "2024-07", "2024-08", "2024-09", "2024-10"]);
    expect([s.spentPeriod, s.spentPeriodAll, s.kmPeriod, s.entriesPeriod]).to.deep.equal([40500, 40500, 5000, 4]);
    expect(s.costPerKmPeriod).to.equal(40500 / 5000);
    expect(s.byKind.map((k) => [k.kind, k.count, k.cents, k.last])).to.deep.equal([["service", 1, 30000, "2024-06-15"], ["fuel", 2, 10500, "2024-09-01"], ["km", 1, 0, "2024-10-01"]]);
    expect(s.byKind[0].share).to.be.closeTo(30000 / 40500, 1e-9);
    // Only the fuel: the chart and the period's spending; the summary by kind still lists every kind.
    const f = carStats(list, { now: NOW, period: { from: "2024-02-01", to: "2024-10-31" }, kind: "fuel" });
    expect(f.spentPeriod).to.equal(10500);
    expect(f.monthly.find((m) => m.key === "2024-06").cents).to.equal(0);
    expect(f.byKind).to.have.length(3);
    // Over 24 months the columns are years; dates given the wrong way round are swapped.
    const w = carStats(list, { now: NOW, period: { from: "2026-12-18", to: "2024-01-01" } });
    expect(w.unit).to.equal("year");
    expect(w.monthly.map((m) => [m.key, m.cents])).to.deep.equal([["2024", 40500], ["2025", 0], ["2026", 6000]]);
  });
  it("a new car starts from 0 km at its registration; a used one from the km at its purchase", () => {
    // New: the logbook was started late (0 typed by mistake today), an inspection in between.
    const panda = carStats([
      { data: { kind: "inspection", date: "2025-03-01", km: 15162 }, sealOk: true },
      { data: { kind: "start", date: "2026-12-01", km: 0 }, sealOk: true },
    ], { now: NOW, registered: "2023-03-01", since: { how: "new" } });
    expect(panda.origin).to.include({ how: "new", date: "2023-03-01", km: 0 });
    expect(panda.track.map((p) => p.km)).to.deep.equal([0, 15162]);
    expect(panda.kmDriven).to.equal(15162);
    expect(panda.kmPerYearOwned).to.equal(null); // the same as the km per year since the registration
    // Used: the previous owner's inspection before the purchase, then the owner's own km and spending.
    const ford = carStats([
      { data: { kind: "inspection", date: "2024-01-10", km: 40000, costCents: 7900 }, sealOk: true },
      { data: { kind: "start", date: "2024-06-01", km: 45000 }, sealOk: true },
      e("2026-12-01", 60000, { litres: 40, costCents: 7000 }),
    ], { now: NOW, registered: "2018-05-01", since: { how: "used", date: "2024-06-01", km: 45000 } });
    expect(ford.kmDriven).to.equal(15000);
    expect(ford.costPerKm).to.equal(null); // the spending before the purchase is not the owner's, and nothing was driven since the first expense
    expect(ford.kmPerYearOwned).to.be.closeTo(15000 / ((Date.parse("2026-12-01") - Date.parse("2024-06-01")) / (365.25 * 86400000)), 1e-6);
    expect(ford.track.map((p) => p.km)).to.deep.equal([40000, 45000, 45000, 60000]);
    // Without the information: from the first reading, as before.
    expect(carStats([e("2026-01-01", 5000), e("2026-06-01", 8000)], { now: NOW }).kmDriven).to.equal(3000);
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
