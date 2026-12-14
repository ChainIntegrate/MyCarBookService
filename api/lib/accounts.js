"use strict";
// Only ChainIntegrate Accounts (docs/DESIGN.md §11.3): asked to the account service (/api/account/check, with
// CarTrace's own key). A yes is kept for an hour, a no for a minute; the service unreachable means "try later",
// never "yes".
function createAccountCheck({ url, key, fetchImpl = fetch, yesMs = 3600000, noMs = 60000 }) {
  const cache = new Map();
  return async function isAccount(address) {
    const k = address.toLowerCase();
    const c = cache.get(k);
    if (c && c.until > Date.now()) return c.yes;
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ address }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`account service: ${res.status}`);
    const yes = (await res.json()).account === true;
    cache.set(k, { yes, until: Date.now() + (yes ? yesMs : noMs) });
    return yes;
  };
}

module.exports = { createAccountCheck };
