"use strict";
// The node's URL carries the service's access key (https://rpc.chainintegrate.it/rpc/<key>), and ethers writes the
// whole request URL into its errors' messages and stacks. Everything this service logs or answers goes through
// redact() first: the URL, and the key alone, become "<node>". Same file as api/lib/redact.js (/relay/ keeps its own copy, as it is installed on its own).
function redactor(...urls) {
  const secrets = [];
  for (const u of urls.filter(Boolean)) {
    secrets.push(String(u));
    try {
      const parts = new URL(String(u)).pathname.split("/").filter((p) => p.length >= 8);
      secrets.push(...parts);
    } catch { /* not a URL */ }
  }
  secrets.sort((a, b) => b.length - a.length);
  return (value) => {
    let s = value instanceof Error ? String(value.stack || value.message) : typeof value === "string" ? value : value;
    if (typeof s !== "string") return s;
    for (const x of secrets) s = s.split(x).join("<node>");
    return s;
  };
}

module.exports = { redactor };
