const { expect } = require("chai");
const L = require("../../site/ops/lsp");

describe("operator page helpers (site/ops/lsp.js)", () => {
  const asset = "0x7dEba0721335F97c25A48ad86bB4717B1E2c8Bd4";

  it("appends the first entry of LSP12IssuedAssets[]", () => {
    const { keys, values } = L.lsp12Append("0x", asset);
    expect(keys).to.deep.equal([
      L.LSP12_ARRAY_KEY,
      "0x7c8c3416d6cda87cd42c71ea1843df2800000000000000000000000000000000",
      "0x74ac2555c10b9349e78f0000" + asset.slice(2).toLowerCase(),
    ]);
    expect(values).to.deep.equal([
      "0x00000000000000000000000000000001",
      asset,
      "0x3a27170600000000000000000000000000000000",
    ]);
  });

  it("appends after existing entries", () => {
    const { keys, values } = L.lsp12Append("0x00000000000000000000000000000002", asset);
    expect(keys[1]).to.equal("0x7c8c3416d6cda87cd42c71ea1843df2800000000000000000000000000000002");
    expect(values[0]).to.equal("0x00000000000000000000000000000003");
    expect(values[2]).to.equal("0x3a27170600000000000000000000000000000002");
  });

  it("converts dates for the date inputs", () => {
    const s = L.endOfDay("2027-12-13");
    const d = new Date(s * 1000);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).to.deep.equal([2027, 11, 13, 23, 59]);
    expect(L.dateInput(s)).to.equal("2027-12-13");
    expect(L.dateInput(L.plusOneYear(s))).to.equal("2028-12-13");
    expect(L.endOfDay("13/12/2027")).to.equal(null);
  });
});
