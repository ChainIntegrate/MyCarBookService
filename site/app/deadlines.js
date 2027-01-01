"use strict";
// What a car has to do next: insurance, road tax, inspection, next service (docs/DESIGN.md §5.8). Pure functions.
const { addYears, isDay } = require("./stats");

const SOON_DAYS = 30, SOON_KM = 1000, DAY = 86400000;

const pad = (n) => String(n).padStart(2, "0");
/** Today where the owner is: a deadline is a day of the calendar, not an instant. */
const localDay = (now) => { const d = new Date(now); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const daysTo = (date, today) => Math.round((Date.parse(date) - Date.parse(today)) / DAY);
const monthEnd = (date) => { const [y, m] = date.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const latest = (list, key) => list.reduce((a, b) => (a && a[key] >= b[key] ? a : b), null);

/**
 * entries: the ones that count (corrections applied), each { data, previous }; registered: the first registration;
 * km: the latest reading → the four deadlines, { kind, date, km, days, state: "none" | "far" | "soon" | "overdue" }.
 * An earlier owner's insurance does not cover the next one; the other three belong to the car.
 */
function deadlinesOf(entries, { registered = null, km = null, now = Date.now() } = {}) {
  const today = localDay(now);
  const data = entries.filter((e) => e.data && isDay(e.data.date));
  const of = (kind) => data.filter((e) => e.data.kind === kind).map((e) => ({ ...e.data, previous: e.previous }));
  const until = (list) => (latest(list.filter((d) => isDay(d.until)), "until") || {}).until || null;
  // The Italian rule: four years after the registration, then every two, by the end of that month.
  const done = latest(of("inspection"), "date");
  const due = done ? addYears(done.date, 2) : isDay(registered) ? addYears(registered, 4) : null;
  const service = latest(of("service"), "date"); // an older service's "next" was done, or changed, by the latest one
  const next = (service && service.next) || {};
  return [
    one("insurance", until(of("insurance").filter((d) => !d.previous))),
    one("tax", until(of("tax"))),
    one("inspection", due && monthEnd(due)),
    one("service", isDay(next.date) ? next.date : null, Number.isInteger(next.km) ? next.km : null),
  ];
  function one(kind, date, atKm = null) { return stateOf(kind, date, atKm, km, today); }
}
function stateOf(kind, date, atKm, km, today) {
  const days = date ? daysTo(date, today) : null;
  const left = atKm !== null && Number.isFinite(km) ? atKm - km : null;
  const state = date === null && atKm === null ? "none"
    : (days !== null && days < 0) || (left !== null && left <= 0) ? "overdue"
    : (days !== null && days <= SOON_DAYS) || (left !== null && left <= SOON_KM) ? "soon" : "far";
  return { kind, date, km: atKm, days, left, state };
}

/** The deadlines' dates alone, for who uses a car without seeing its story. */
const datesOf = (list) => Object.fromEntries(list.filter((d) => d.state !== "none").map((d) => [d.kind, { ...(d.date ? { date: d.date } : {}), ...(d.km !== null ? { km: d.km } : {}) }]));
/** The same four deadlines from those dates (a card written by the car's owner, read field by field). */
function fromDates(due, { km = null, now = Date.now() } = {}) {
  if (!due || typeof due !== "object") return [];
  const today = localDay(now);
  return ["insurance", "tax", "inspection", "service"]
    .map((k) => stateOf(k, due[k] && isDay(due[k].date) ? due[k].date : null, due[k] && Number.isInteger(due[k].km) ? due[k].km : null, km, today))
    .filter((d) => d.state !== "none");
}

/** A calendar file with one all-day event and its reminders, 30 and 7 days before. Made on the device. */
function calendarFile({ date, title, note }, now = Date.now()) {
  const text = (s) => String(s).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
  const day = (d) => d.replace(/-/g, "");
  const after = new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);
  const id = [...globalThis.crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const alarm = (days) => ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${text(title)}`, `TRIGGER:-P${days}D`, "END:VALARM"];
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CarTrace//IT", "METHOD:PUBLISH", "BEGIN:VEVENT", `UID:${id}@cartrace`,
    `DTSTAMP:${new Date(now).toISOString().replace(/[-:]|\.\d+/g, "")}`, `DTSTART;VALUE=DATE:${day(date)}`, `DTEND;VALUE=DATE:${day(after)}`,
    `SUMMARY:${text(title)}`, `DESCRIPTION:${text(note)}`, "TRANSP:TRANSPARENT", ...alarm(30), ...alarm(7), "END:VEVENT", "END:VCALENDAR", ""]
    .map(foldLine).join("\r\n");
}
/** At most 75 bytes per line, as calendars ask; the rest goes on, after a space. */
function foldLine(line) {
  const out = [];
  let cur = "", size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > 74) { out.push(cur); cur = ""; size = 1; }
    cur += ch; size += n;
  }
  return [...out, cur].join("\r\n ");
}

module.exports = { deadlinesOf, datesOf, fromDates, calendarFile, localDay };
