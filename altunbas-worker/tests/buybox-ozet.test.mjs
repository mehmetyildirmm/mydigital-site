import test from "node:test";
import assert from "node:assert/strict";
import { buyboxHaritaGuncelle, buyboxOzeti } from "../src/buyboxozet.js";

const t = Date.parse("2026-12-23T20:00:00Z"), katalog = { a: {}, b: {}, c: {} };
test("dilimler birikir; yanitsiz ve katalogdan dusen eski sira sayilmaz", () => {
  let h = buyboxHaritaGuncelle({}, { satirlar: [{ barkod: "a", sira: 1 }, { barkod: "b", sira: 3 }], dilim: ["a", "b"], katalog, simdi: t });
  h = buyboxHaritaGuncelle(h, { satirlar: [{ barkod: "c", sira: 1 }], dilim: ["c"], katalog, simdi: t });
  assert.deepEqual(buyboxOzeti(h, 3, t), { buyboxBizde: 2, buyboxOlculen: 3, buyboxToplam: 3 });
  h = buyboxHaritaGuncelle(h, { satirlar: [], dilim: ["a"], katalog: { a: {}, b: {} }, simdi: t });
  assert.deepEqual(buyboxOzeti(h, 2, t), { buyboxBizde: 0, buyboxOlculen: 1, buyboxToplam: 2 });
});
test("bayat veya hic olcum yoksa sifir degil bos doner", () => {
  const h = buyboxHaritaGuncelle({}, { satirlar: [{ barkod: "a", sira: 1 }], dilim: ["a"], katalog, simdi: t });
  assert.equal(buyboxOzeti(h, 3, t + 3 * 3600_000).buyboxBizde, null);
  assert.equal(buyboxOzeti(undefined, undefined, t).buyboxBizde, null);
});
