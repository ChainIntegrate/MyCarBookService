"use strict";
// Finding a ChainIntegrate Account by its name, with LUKSO's profile index (the indexer Universal Everything and
// LUKSO's own apps use: search_profiles, by name or address). Names are chosen by each profile and are not unique:
// a profile is shown as "@name#abcd", the first four characters of its address after "0x" (LUKSO's convention).
// Asked by CarTrace's server, so a client's browser talks to CarTrace only.
const { ethers } = require("ethers");

const DEFAULT_URL = "https://envio.lukso-mainnet.universal.tech/v1/graphql";
const SEARCH = `query SearchProfiles($search: String!) {
  search_profiles(args: { search: $search }, limit: 20) {
    id
    name
    profileImages(where: { error: { _is_null: true } }, order_by: { width: asc }) { width url }
  }
}`;
// The index may keep an address in lower case or checksummed: both are asked.
const BY_ADDRESS = `query GetProfile($ids: [String!]!) {
  Profile(where: { id: { _in: $ids } }, limit: 1) {
    id
    name
    profileImages(where: { error: { _is_null: true } }, order_by: { width: asc }) { width url }
  }
}`;

/** "@name#abcd" (or "#abcd" without a name). */
const tagOf = (address, name) => `${name ? "@" + name : ""}#${address.slice(2, 6).toLowerCase()}`;

/** The smallest picture at least 64 px wide, as an ipfs:// address (shown through ChainIntegrate's gateway), or null. */
function pictureOf(images) {
  const list = Array.isArray(images) ? images : [];
  const pick = list.find((i) => Number(i.width) >= 64) || list[list.length - 1];
  const url = pick && typeof pick.url === "string" ? pick.url : "";
  return /^ipfs:\/\/[A-Za-z0-9]{46,100}$/.test(url) ? url : null;
}

function shape(p) {
  if (!p || typeof p.id !== "string" || !ethers.isAddress(p.id)) return null;
  const address = ethers.getAddress(p.id);
  const name = typeof p.name === "string" ? p.name.trim().slice(0, 64) : "";
  return { address, name, tag: tagOf(address, name), picture: pictureOf(p.profileImages) };
}

function createProfiles({ url = DEFAULT_URL, fetchImpl = fetch } = {}) {
  async function query(q, variables) {
    const res = await fetchImpl(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query: q, variables }), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`profile index: ${res.status}`);
    const body = await res.json();
    if (body.errors) throw new Error("profile index: " + String(body.errors[0] && body.errors[0].message).slice(0, 120));
    return body.data || {};
  }
  return {
    /**
     * Profiles matching `text`: a name, "@name#abcd" (the name searched, the "#abcd" kept to narrow), or an address.
     * → [{ address, name, tag, picture }]
     */
    async search(text) {
      const raw = String(text || "").trim();
      if (ethers.isAddress(raw)) { const p = await this.byAddress(raw); return p ? [p] : []; }
      const m = /^@?([^#]{1,64})(?:#([0-9a-fA-F]{1,4}))?$/.exec(raw);
      if (!m) return [];
      const data = await query(SEARCH, { search: m[1].trim() });
      const out = (data.search_profiles || []).map(shape).filter(Boolean);
      return m[2] ? out.filter((p) => p.address.slice(2).toLowerCase().startsWith(m[2].toLowerCase())) : out;
    },
    async byAddress(address) {
      const data = await query(BY_ADDRESS, { ids: [address.toLowerCase(), ethers.getAddress(address)] });
      return shape((data.Profile || [])[0]) || shape({ id: address });
    },
  };
}

module.exports = { createProfiles, tagOf, pictureOf };
