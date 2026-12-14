"use strict";
// Counters: per minute in memory (by IP), per day kept in a file (by account or register), so that a restart does
// not reset the day.
const fs = require("fs");
const path = require("path");

function perMinute() {
  const hits = new Map();
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (now - v.start > 60000) hits.delete(k); }, 60000).unref();
  return (key, max) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || now - h.start > 60000) { hits.set(key, { start: now, n: 1 }); return true; }
    h.n += 1;
    return h.n <= max;
  };
}

class Daily {
  constructor(dir) { this.file = path.join(dir, "daily.json"); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); this.state = this.load(); }
  today() { return new Date().toISOString().slice(0, 10); }
  load() {
    try { const s = JSON.parse(fs.readFileSync(this.file, "utf8")); if (s.day === this.today()) return s; } catch { /* none yet */ }
    return { day: this.today(), counts: {} };
  }
  /** Reserves `n` of `what` for `who` if the total stays within `max`; true when reserved. */
  take(who, what, max, n = 1) {
    if (this.state.day !== this.today()) this.state = { day: this.today(), counts: {} };
    const k = `${what}:${who}`;
    const cur = this.state.counts[k] || 0;
    if (cur + n > max) return false;
    this.state.counts[k] = cur + n;
    const tmp = this.file + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.state), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    return true;
  }
}

module.exports = { perMinute, Daily };
