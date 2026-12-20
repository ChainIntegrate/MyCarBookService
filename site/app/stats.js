"use strict";
// A car's statistics from its readable entries (site/app/app.js): what the owner drove and spent, fuel price and
// consumption, monthly spending, spending by kind. Pure functions: no page, no network (tested in test/site/stats.test.js).
//
// Only entries whose mileage seal matches are used for the mileage; a reading lower than an earlier one (a mistake or
// a roll-back) and an entry dated before the car's registration (a wrong date), both flagged in the story, are left out
// of the distances.

const DAY = 86400000;

/**
 * entries: [{ data: { kind, date: "YYYY-MM-DD", km, costCents?, litres? }, sealOk }] → the statistics.
 * period: "last12" (the default), a year ("2025") or dates chosen by the owner ({ from, to }, "YYYY-MM-DD", both
 * included): what the period's figures, its chart and the summary by kind show.
 * kind: only that kind in the period's spending and chart ("all", the default, for every kind).
 * registered: the car's first registration ("YYYY-MM-DD"), for the km per year and the next inspection.
 */
function carStats(entries, { now = Date.now(), period = "last12", kind = "all", registered = null } = {}) {
  const all = entries.filter((e) => e && e.data && /^\d{4}-\d{2}-\d{2}$/.test(e.data.date))
    .map((e) => ({ ...e.data, km: Number(e.data.km), t: Date.parse(e.data.date), sealOk: e.sealOk !== false, early: Boolean(e.beforeRegistration) }))
    .sort((a, b) => a.t - b.t || a.km - b.km);

  // Mileage: sealed readings that never go down.
  const track = [];
  for (const e of all) {
    if (!e.sealOk || e.early || !Number.isFinite(e.km)) continue;
    if (track.length && e.km < track[track.length - 1].km) continue;
    track.push({ t: e.t, km: e.km });
  }
  const kmDriven = track.length > 1 ? track[track.length - 1].km - track[0].km : 0;
  const months = track.length > 1 ? (track[track.length - 1].t - track[0].t) / (30.44 * DAY) : 0;
  const kmPerMonth = months >= 1 ? kmDriven / months : null;

  // Spending.
  const costs = all.filter((e) => Number.isInteger(e.costCents) && e.costCents > 0);
  const spentTotal = costs.reduce((s, e) => s + e.costCents, 0);
  const spent12 = costs.filter((e) => e.t > now - 365 * DAY).reduce((s, e) => s + e.costCents, 0);
  const costPerKm = kmDriven > 0 && spentTotal > 0 ? spentTotal / kmDriven : null; // cents per km

  // Fuel: the price paid over the litres bought; the consumption from the litres put in after the first full tank
  // over the distance between the first and the last refuelling with litres.
  const fuel = all.filter((e) => e.kind === "fuel" && Number(e.litres) > 0 && Number.isFinite(e.km));
  const fuelPaid = fuel.filter((e) => Number.isInteger(e.costCents) && e.costCents > 0);
  const litresPaid = fuelPaid.reduce((s, e) => s + Number(e.litres), 0);
  const pricePerLitre = litresPaid > 0 ? fuelPaid.reduce((s, e) => s + e.costCents, 0) / litresPaid : null; // cents
  let consumption = null; // litres per 100 km
  if (fuel.length > 1) {
    const span = fuel[fuel.length - 1].km - fuel[0].km;
    const litres = fuel.slice(1).reduce((s, e) => s + Number(e.litres), 0);
    if (span > 0) consumption = (litres / span) * 100;
  }

  // The period: its first and last day, and its columns: months, or years when it spans more than 24 months.
  const range = rangeOf(period, now);
  const within = (e) => e.date >= range.from && e.date <= range.to;
  const monthsSpan = (Number(range.to.slice(0, 4)) - Number(range.from.slice(0, 4))) * 12 + Number(range.to.slice(5, 7)) - Number(range.from.slice(5, 7)) + 1;
  const unit = monthsSpan > 24 ? "year" : "month";
  const monthly = [];
  if (unit === "month") {
    for (let i = 0; i < monthsSpan; i++) {
      const m = new Date(Number(range.from.slice(0, 4)), Number(range.from.slice(5, 7)) - 1 + i, 1);
      monthly.push({ key: `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`, month: m.getMonth(), year: m.getFullYear(), unit, cents: 0 });
    }
  } else {
    for (let y = Number(range.from.slice(0, 4)); y <= Number(range.to.slice(0, 4)); y++) monthly.push({ key: String(y), month: 0, year: y, unit, cents: 0 });
  }
  const column = (e) => monthly.find((x) => x.key === (unit === "month" ? e.date.slice(0, 7) : e.date.slice(0, 4)));
  const periodCosts = costs.filter(within);
  const inPeriod = periodCosts.filter((e) => kind === "all" || e.kind === kind);
  for (const e of inPeriod) { const c = column(e); if (c) c.cents += e.costCents; }
  const spentPeriod = inPeriod.reduce((sum, e) => sum + e.costCents, 0);
  // The years with some spending, the latest first (the choices of the period's menu).
  const years = [...new Set(costs.map((e) => e.date.slice(0, 4)))].sort().reverse();

  // The period's distance: its first and last sealed reading; its cost per km over every kind of spending.
  const periodTrack = track.filter((p) => { const d = new Date(p.t).toISOString().slice(0, 10); return d >= range.from && d <= range.to; });
  const kmPeriod = periodTrack.length > 1 ? periodTrack[periodTrack.length - 1].km - periodTrack[0].km : 0;
  const spentPeriodAll = periodCosts.reduce((sum, e) => sum + e.costCents, 0);
  const costPerKmPeriod = kmPeriod > 0 && spentPeriodAll > 0 ? spentPeriodAll / kmPeriod : null;

  // The summary by kind in the period, every kind (the start of the logbook aside): how many entries, how much, the
  // share of the period's spending, the latest date; the largest spending first.
  const byKindMap = new Map();
  for (const e of all.filter(within)) {
    if (e.kind === "start") continue;
    const k = byKindMap.get(e.kind) || { kind: e.kind, cents: 0, count: 0, last: null };
    k.count += 1;
    if (Number.isInteger(e.costCents) && e.costCents > 0) k.cents += e.costCents;
    if (!k.last || e.date > k.last) k.last = e.date;
    byKindMap.set(e.kind, k);
  }
  const byKind = [...byKindMap.values()]
    .map((k) => ({ ...k, share: spentPeriodAll > 0 ? k.cents / spentPeriodAll : 0 }))
    .sort((a, b) => b.cents - a.cents || b.count - a.count);
  const entriesPeriod = byKind.reduce((n, k) => n + k.count, 0);

  // Km per year since the first registration: the latest sealed reading over the car's age (from half a year on).
  const reg = registered && /^\d{4}-\d{2}-\d{2}$/.test(registered) ? Date.parse(registered) : null;
  const last = track[track.length - 1];
  const ageYears = reg && last ? (last.t - reg) / (365.25 * DAY) : 0;
  const kmPerYear = ageYears >= 0.5 ? last.km / ageYears : null;

  // The next inspection, by the Italian rule: four years after the first registration, then every two years after
  // the latest inspection recorded. Only a reminder: the owner checks the date on the registration document.
  let nextInspection = null;
  const inspections = all.filter((e) => e.kind === "inspection");
  if (inspections.length) nextInspection = addYears(inspections[inspections.length - 1].date, 2);
  else if (reg) nextInspection = addYears(registered, 4);
  const inspectionOverdue = nextInspection ? Date.parse(nextInspection) < now : false;

  return { track, kmDriven, kmPerMonth, kmPerYear, spentTotal, spent12, spentPeriod, spentPeriodAll, kmPeriod, costPerKmPeriod, entriesPeriod, range, unit, costPerKm, pricePerLitre, consumption, monthly, byKind, years, nextInspection, inspectionOverdue, entries: all.length };
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** The period's first and last day ("YYYY-MM-DD", both included). */
function rangeOf(period, now) {
  if (period && typeof period === "object") {
    let from = isDay(period.from) ? period.from : null;
    let to = isDay(period.to) ? period.to : iso(new Date(now));
    if (!from) from = `${Number(to.slice(0, 4)) - 1}${to.slice(4)}`;
    if (from > to) [from, to] = [to, from];
    return { from, to };
  }
  if (/^\d{4}$/.test(String(period))) return { from: `${period}-01-01`, to: `${period}-12-31` };
  const d = new Date(now);
  return { from: iso(new Date(d.getFullYear(), d.getMonth() - 11, 1)), to: iso(d) };
}

/** "YYYY-MM-DD" plus whole years (29 February becomes 28). */
function addYears(date, n) {
  const [y, m, dd] = date.split("-").map(Number);
  const out = new Date(Date.UTC(y + n, m - 1, dd));
  if (out.getUTCMonth() !== m - 1) out.setUTCDate(0);
  return out.toISOString().slice(0, 10);
}

/** The North American check digit (position 9) of a 17-character VIN: "ok" or "mismatch" (only a warning). */
function vinCheck(vin) {
  const values = { A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9, S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9 };
  const weights = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (/\d/.test(vin[i]) ? Number(vin[i]) : values[vin[i]]) * weights[i];
  const r = sum % 11;
  return (r === 10 ? "X" : String(r)) === vin[8] ? "ok" : "mismatch";
}

module.exports = { carStats, vinCheck, rangeOf };
