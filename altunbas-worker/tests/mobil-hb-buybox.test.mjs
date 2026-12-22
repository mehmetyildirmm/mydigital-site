import test from "node:test";
import assert from "node:assert/strict";
import { kopruYukDenetle, mobilHbOku, mobilOzetOku } from "../src/kopru.js";

const hb = { olcum: new Date(Date.now() - 7 * 3600e3).toISOString(), taranan: 50, toplam: 249,
  kazandik: 3, yakin: 4, geride: 43, listedeYok: 0,
  enYakin: [{ sku: "HBCV0000000TEST", bizim: 99, kazanan: 100, farkYuzde: -1 }], enGeride: [] };
const yuk = (ek) => ({ uretilme: new Date().toISOString(), personel: [], gorevler: [], hbBuybox: { ...hb, ...ek } });

test("HB blogu kabul edilir, bilinmeyen alan reddedilir", () => {
  assert.equal(kopruYukDenetle(yuk({})).temiz.hbBuybox.geride, 43);
  assert.ok(kopruYukDenetle(yuk({ maliyet: 1 })).hata);
  assert.ok(kopruYukDenetle(yuk({ taranan: 300 })).hata);
});

test("eski olcum bayat isaretlenir ve ofis yanitina sizmaz", async () => {
  const kayit = { yazilma: new Date().toISOString(), veri: kopruYukDenetle(yuk({})).temiz };
  const env = { DURUM: { get: async () => kayit } };
  assert.equal((await mobilHbOku(env)).bayat, true);
  assert.equal("hbBuybox" in (await mobilOzetOku(env)), false);
});
