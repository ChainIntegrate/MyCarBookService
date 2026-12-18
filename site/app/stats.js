"use strict";
// A car's statistics from its readable entries (site/app/app.js): what the owner drove and spent, fuel price and
// consumption, monthly spending, spending by kind. Pure functions: no page, no network (tested in test/site/stats.test.js).
//
// Only entries whose mileage seal matches are used for the mileage; a reading lower than an earlier one (a mistake or
// a roll-back) and an entry dated before the car's registration (a wrong date), both flagged in the story, are left out
// of the distances.

const DAY = 86400000;

/** entries: [{ data: { kind, date: "YYYY-MM-DD", km, costCents?, litres? }, sealOk }] → the statistics. */
function carStats(entries, { now = Date.now() } = {}) {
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

  // The last 12 months, oldest first, each with what was spent.
  const monthly = [];
  const d = new Date(now);
  for (let i = 11; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
    monthly.push({ key, month: m.getMonth(), cents: 0 });
  }
  for (const e of costs) {
    const slot = monthly.find((x) => x.key === e.date.slice(0, 7));
    if (slot) slot.cents += e.costCents;
  }

  // By kind, the largest first.
  const byKindMap = new Map();
  for (const e of costs) byKindMap.set(e.kind, (byKindMap.get(e.kind) || 0) + e.costCents);
  const byKind = [...byKindMap].map(([kind, cents]) => ({ kind, cents })).sort((a, b) => b.cents - a.cents);

  return { track, kmDriven, kmPerMonth, spentTotal, spent12, costPerKm, pricePerLitre, consumption, monthly, byKind, entries: all.length };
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

module.exports = { carStats, vinCheck };
