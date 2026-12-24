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

test("ekran: olculmemis deger 0 degil tire; eksik kapsam yazilir", async () => {
  const { readFile } = await import("node:fs/promises");
  const src = await readFile(new URL("../src/uygulama.js", import.meta.url), "utf8");
  const bas = src.indexOf("Buybox bizde (ölçülenler içinde)"), son = src.indexOf("Açık iade", bas);
  const govde = src.slice(src.lastIndexOf("+ '", bas), src.lastIndexOf("+ '", son));
  const ciz = new Function("ty", "const sayi=v=>Number.isFinite(Number(v))?String(Number(v)):'—';"
    + "const bbSayi=(v,b)=>v==null?'—':b(v); return ''" + govde);
  const yok = ciz({ buyboxBizde: null, buyboxOlculen: 0, buyboxToplam: null });
  assert.match(yok, /içinde\)<\/span><b>—</);
  assert.match(ciz({ buyboxBizde: 3, buyboxOlculen: 250, buyboxToplam: 255 }), /Kapsam eksik: 5 ürün/);
  assert.doesNotMatch(ciz({ buyboxBizde: 3, buyboxOlculen: 255, buyboxToplam: 255 }), /Kapsam eksik/);
});
