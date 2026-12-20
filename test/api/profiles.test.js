// Finding an account by name (api/lib/profiles.js): LUKSO's profile index, "@name#abcd".
const { expect } = require("chai");
const { ethers } = require("ethers");
const { createProfiles, tagOf, pictureOf } = require("../../api/lib/profiles");

describe("finding an account by name (api/lib/profiles.js)", () => {
  const a = "0x4a2605796e0d91A9667d6E30365aEEC384C48c27";
  const b = "0x9fB11A09f930089EfCF28dB2F7df050BB4530ec2";
  const calls = [];
  const index = createProfiles({
    url: "https://index.example/graphql",
    fetchImpl: async (url, init) => {
      const { query, variables } = JSON.parse(init.body);
      calls.push({ url, query, variables });
      const rows = [
        { id: a.toLowerCase(), name: "Mario", profileImages: [{ width: 32, url: "ipfs://Qm" + "S".repeat(44) }, { width: 256, url: "ipfs://Qm" + "B".repeat(44) }] },
        { id: ethers.getAddress(b), name: "Mario", profileImages: [{ width: 256, url: "https://elsewhere.example/x.png" }] },
      ];
      if (/search_profiles/.test(query)) return { ok: true, json: async () => ({ data: { search_profiles: rows } }) };
      return { ok: true, json: async () => ({ data: { Profile: rows.filter((r) => variables.ids.includes(r.id)) } }) };
    },
  });

  it("shows a profile as @name#abcd, its picture only from ipfs", () => {
    expect(tagOf(a, "Mario")).to.equal("@Mario#4a26");
    expect(tagOf(a, "")).to.equal("#4a26");
    expect(pictureOf([{ width: 32, url: "ipfs://Qm" + "S".repeat(44) }, { width: 256, url: "ipfs://Qm" + "B".repeat(44) }])).to.equal("ipfs://Qm" + "B".repeat(44));
    expect(pictureOf([{ width: 256, url: "https://elsewhere.example/x.png" }])).to.equal(null);
  });
  it("searches by name, narrows by #abcd, finds by address", async () => {
    const all = await index.search("Mario");
    expect(all.map((p) => p.tag)).to.deep.equal(["@Mario#4a26", "@Mario#9fb1"]);
    expect(all[0].address).to.equal(ethers.getAddress(a));
    expect(calls.at(-1).variables).to.deep.equal({ search: "Mario" });
    expect((await index.search("@Mario#9fb1")).map((p) => p.address)).to.deep.equal([ethers.getAddress(b)]);
    expect((await index.search(a)).map((p) => p.tag)).to.deep.equal(["@Mario#4a26"]);
    expect((await index.byAddress(b.toLowerCase())).tag).to.equal("@Mario#9fb1"); // kept checksummed by the index
    expect(await index.search("#")).to.deep.equal([]);
  });
});
