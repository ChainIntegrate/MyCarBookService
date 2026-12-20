"use strict";
// A copy of api/lib/accounts.js (the relay is deployed on its own). Only ChainIntegrate Accounts with CarTrace: asked to the account service
// (/api/account/check, with CarTrace's own key). Its answer is { account, projects }: projects null means every
// project, otherwise the list of the account's projects ("cartrace" among them, or not). A yes is kept for an hour,
// a no for a minute; the service unreachable means "try later", never "yes".
const PROJECT = "cartrace";

/** The service's answer, as { account, cartrace }. */
function readAnswer(out) {
  const account = !!out && out.account === true;
  const projects = out && out.projects;
  const cartrace = account && (projects === null || projects === undefined || (Array.isArray(projects) && projects.includes(PROJECT)));
  return { account, cartrace };
}

function createAccountCheck({ url, key, fetchImpl = fetch, yesMs = 3600000, noMs = 60000 }) {
  const cache = new Map();
  /** { account, cartrace } for an address. */
  return async function checkAccount(address) {
    const k = address.toLowerCase();
    const c = cache.get(k);
    if (c && c.until > Date.now()) return c.answer;
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ address }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`account service: ${res.status}`);
    const answer = readAnswer(await res.json());
    cache.set(k, { answer, until: Date.now() + (answer.cartrace ? yesMs : noMs) });
    return answer;
  };
}

module.exports = { createAccountCheck, readAnswer, PROJECT };
