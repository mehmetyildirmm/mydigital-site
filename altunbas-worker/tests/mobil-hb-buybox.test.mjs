import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kopruYukDenetle, mobilOzetYaz, mobilHbOku, mobilOzetOku, HB_UYARI } from "../src/kopru.js";

const once = (saat) => new Date(Date.now() - saat * 3600e3).toISOString();
const grup = (n, ek) => ({ tur: 2, grup: n, olcum: once(1), taranan: 10, yanitlanan: 10,
  kazandik: 1, yakin: 1, geride: 8, listedeYok: 0, ...ek });
const satir = (ek) => ({ tur: 2, sku: "HBCV0000000TEST", sira: 2, bizim: 99, kazanan: 100, farkYuzde: -1, ...ek });
const hb = (ek) => ({ tur: 2, aktifKatalog: 30, gruplar: [grup(0), grup(1)], enYakin: [satir()], ...ek });
const yuk = (b) => ({ uretilme: once(0), personel: [{ kod: "stok" }], gorevler: [], hbBuybox: b });
const kv = () => { let v = null; return { DURUM: { get: async () => v && JSON.parse(v), put: async (_k, s) => { v = s; } } }; };

test("gecersiz HB personeli dusurmez, sabit uyari doner, eski HB kalmaz", async () => {
  const env = kv();
  await mobilOzetYaz(env, { yuk: yuk(hb()) });
  const r = await mobilOzetYaz(env, { yuk: yuk({ gizli: "SIZMA-DENEMESI" }) });
  assert.equal(r.yazildi, true);
  assert.equal(r.personel, 1);
  assert.equal(r.hbUyari, HB_UYARI);
  assert.doesNotMatch(JSON.stringify([r, await mobilHbOku(env)]), /SIZMA/);
  assert.deepEqual(await mobilHbOku(env), { gecersiz: true, uyari: HB_UYARI });
  const ofis = await mobilOzetOku(env);
  assert.equal("hbBuybox" in ofis || "hbGecersiz" in ofis, false);
  assert.ok(kopruYukDenetle({ ...yuk(hb()), maliyet: 1 }).hata);
});

test("tutarsiz sayi ve karisik tur HB'yi dislar", () => {
  for (const kotu of [hb({ gruplar: [grup(0, { geride: 7 })] }), hb({ gruplar: [grup(0), grup(1, { tur: 1 })] }),
    hb({ gruplar: [grup(0), grup(0)] }), hb({ aktifKatalog: 15 }), hb({ enYakin: [satir({ tur: 1 })] }),
    hb({ gruplar: [grup(0, { olcum: { toString: 1 } })] })]) {
    const d = kopruYukDenetle(yuk(kotu));
    assert.equal(d.temiz.hbBuybox, undefined);
    assert.equal(d.hbUyari, HB_UYARI);
    assert.equal(d.temiz.personel.length, 1);
  }
});

test("sira: null kabul, sifir ret; not yalniz sira>1 ve fiyat dusukse", () => {
  assert.equal(kopruYukDenetle(yuk(hb({ enYakin: [satir({ sira: null })] }))).temiz.hbBuybox.enYakin[0].sira, null);
  assert.equal(kopruYukDenetle(yuk(hb({ enYakin: [satir({ sira: 0 })] }))).temiz.hbBuybox, undefined);
  assert.match(readFileSync(new URL("../src/uygulama.js", import.meta.url), "utf8"), /x\.sira > 1 && x\.bizim < x\.kazanan/);
});

test("bayat en eski olcume gore; eksik tur isaretlenir; blok yoksa null", async () => {
  const env = kv();
  await mobilOzetYaz(env, { yuk: yuk(hb({ gruplar: [grup(0, { olcum: once(7) }), grup(1)] })) });
  const r = await mobilHbOku(env);
  assert.deepEqual([r.bayat, r.eksik, r.taranan, r.yanitlanan, r.aktifKatalog, r.geride], [true, true, 20, 20, 30, 16]);
  await mobilOzetYaz(env, { yuk: yuk(undefined) });
  assert.equal(await mobilHbOku(env), null);
});
