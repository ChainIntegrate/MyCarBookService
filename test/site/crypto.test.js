// CarTrace's owners' encryption (site/lib/crypto.js, docs/DESIGN.md §5.6).
const { expect } = require("chai");
const { ethers } = require("ethers");
const C = require("../../site/lib/crypto");
const { checkPayload } = require("../../api/lib/payload");
const { checkRecord } = require("../../api/lib/keys");

const FAST = { iter: 1000 }; // the real 600,000 are used once, below

describe("owners' encryption (site/lib/crypto.js)", function () {
  this.timeout(60000);
  let owner;
  before(async () => { owner = await C.createLogbookKey("una password lunga", { ...FAST, lang: "it" }); });

  it("makes a logbook key opened by the password or by 24 Italian words", async () => {
    expect(owner.words.split(" ")).to.have.length(24);
    expect(ethers.wordlists.it.getWordIndex(owner.words.split(" ")[0])).to.be.at.least(0);
    const a = await C.unlockWithPassword(owner.record, "una password lunga");
    const b = await C.unlockWithRecovery(owner.record, "  " + owner.words.toUpperCase().split(" ").join("   ") + " ");
    // Both open the same key: a car key wrapped for the public key opens with either.
    const car = C.newCarKey();
    const w = await C.wrapFor(owner.publicKey, car);
    expect(await C.unwrapMine([w], a, owner.publicKey)).to.deep.equal(car);
    expect(await C.unwrapMine([w], b, owner.publicKey)).to.deep.equal(car);
  });

  it("refuses a wrong password or a wrong code, and a record with another key", async () => {
    await C.unlockWithPassword(owner.record, "un'altra password").then(() => { throw new Error("opened"); }, (e) => expect(e.message).to.equal("wrong_password"));
    const other = await C.createLogbookKey("password diversa", FAST);
    await C.unlockWithRecovery(owner.record, other.words).then(() => { throw new Error("opened"); }, (e) => expect(e.message).to.equal("wrong_recovery"));
    const swapped = { ...owner.record, publicKey: other.publicKey };
    await C.unlockWithPassword(swapped, "una password lunga").then(() => { throw new Error("opened"); }, (e) => expect(e.message).to.equal("the key does not match this record"));
    expect(() => C.createLogbookKey("corta")).to.not.throw; // async: checked below
    await C.createLogbookKey("corta", FAST).then(() => { throw new Error("made"); }, (e) => expect(e.message).to.match(/at least 10/));
  });

  it("changes the password with the old one or with the recovery code; the key stays", async () => {
    const r1 = await C.changePassword(owner.record, "una password lunga", "nuova password sicura", FAST);
    expect(r1.publicKey).to.equal(owner.record.publicKey);
    expect(r1.recovery).to.deep.equal(owner.record.recovery);
    await C.unlockWithPassword(r1, "nuova password sicura");
    await C.unlockWithPassword(r1, "una password lunga").then(() => { throw new Error("opened"); }, () => {});
    const r2 = await C.changePassword(r1, owner.words, "terza password lunga", FAST);
    await C.unlockWithPassword(r2, "terza password lunga");
  });

  it("accepts an English recovery code too", async () => {
    const en = await C.createLogbookKey("english password", { ...FAST, lang: "en" });
    expect(ethers.wordlists.en.getWordIndex(en.words.split(" ")[0])).to.be.at.least(0);
    await C.unlockWithRecovery(en.record, en.words);
  });

  it("encrypts a car's details for its holders, and entries with the car key", async () => {
    const buyer = await C.createLogbookKey("compratore password", FAST);
    const car = C.newCarKey();
    const keys = [await C.wrapFor(owner.publicKey, car), await C.wrapFor(buyer.publicKey, car)];
    const details = { make: "Fiat", model: "Panda", plate: "AB123CD", vin: "ZFA31200000123456" };
    const file = await C.encryptFile(car, "car:1", details, keys);
    const text = new TextDecoder().decode(file);
    expect(text).to.not.include("Panda").and.not.include("AB123CD").and.not.include("ZFA");
    expect(checkPayload("data", Buffer.from(file)).ok).to.equal(true);
    const buyerKey = await C.unlockWithPassword(buyer.record, "compratore password");
    const opened = await C.unwrapMine(C.parseFile(file).keys, buyerKey, buyer.publicKey);
    expect(await C.decryptFile(opened, file)).to.deep.equal(details);
    // A stranger finds no key for itself.
    const stranger = await C.createLogbookKey("estraneo password", FAST);
    expect(await C.unwrapMine(C.parseFile(file).keys, stranger.privateKey, stranger.publicKey)).to.equal(null);
    // An entry: the mileage sealed with a salt kept inside.
    const salt = C.newSalt();
    const entry = await C.encryptFile(car, "car:1", { date: "2026-12-17", km: 48213, kind: "fuel", salt });
    const e = await C.decryptFile(car, entry);
    expect(C.kmCommitment(e.km, e.salt)).to.equal(ethers.solidityPackedKeccak256(["uint256", "bytes32"], [48213, salt]));
    expect(C.fileHash(entry)).to.equal(ethers.keccak256(entry));
  });

  it("encrypts a photo as an opaque file /api/ accepts, bound to its key's name", async () => {
    const car = C.newCarKey();
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 200 }, (_, i) => i % 256)]);
    const blob = await C.encryptBlob(car, "car:1", photo);
    expect(new TextDecoder().decode(blob.subarray(0, 4))).to.equal("CTF1");
    expect(checkPayload("file", Buffer.from(blob)).ok).to.equal(true);
    expect(Buffer.from(blob).includes(Buffer.from([0xff, 0xd8, 0xff]))).to.equal(false);
    expect(await C.decryptBlob(car, "car:1", blob)).to.deep.equal(photo);
    await C.decryptBlob(car, "car:2", blob).then(() => { throw new Error("opened"); }, () => {});
  });

  it("binds a file to its key's name: a file moved to another epoch does not open", async () => {
    const car = C.newCarKey();
    const f = JSON.parse(new TextDecoder().decode(await C.encryptFile(car, "car:1", { a: 1 })));
    f.kid = "car:2";
    await C.decryptFile(car, new TextEncoder().encode(JSON.stringify(f))).then(() => { throw new Error("opened"); }, () => {});
  });

  it("makes a record /api/ accepts, with the real 600,000 iterations", async () => {
    const real = await C.createLogbookKey("password reale lunga");
    expect(real.record.password.iter).to.equal(600000);
    expect(checkRecord(real.record)).to.equal(null);
    expect(checkRecord({ ...real.record, password: { ...real.record.password, iter: 1000 } })).to.equal("password");
    expect(checkRecord({ ...real.record, privateKey: "x" })).to.equal("fields");
  });
});
