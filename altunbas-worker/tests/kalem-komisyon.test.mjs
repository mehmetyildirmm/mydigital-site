import test from "node:test";
import assert from "node:assert/strict";
import { kalemKomisyonu } from "../src/index.js";

/* Tüm veriler uydurmadır; gerçek sipariş içermez. */
const k = (commission, amount, quantity = 1) => ({ commission, amount, quantity });

test("tek kalem: eski hesapla birebir aynı", () => {
  const r = kalemKomisyonu([k(9, 26489)], 26414);
  assert.deepEqual([r.oran, r.tutar, r.yontem], [9, 2377.26, undefined]);
});
test("çok kalem, aynı oran: sonuç değişmez", () => {
  const r = kalemKomisyonu([k(10, 8900), k(10, 8900)], 17800);
  assert.deepEqual([r.oran, r.tutar, r.yontem], [10, 1780, undefined]);
});
test("çok kalem, farklı oran ve adet: kalem payına göre", () => {
  const r = kalemKomisyonu([k(10, 1000, 2), k(20, 2000, 1)], 4000);
  assert.deepEqual([r.oran, r.tutar, r.yontem], [15, 600, "kalem-agirlikli"]);
});
test("sipariş indirimi kalemlere payıyla yansır", () => {
  const r = kalemKomisyonu([k(10, 3000), k(20, 1000)], 3600);
  assert.deepEqual([r.oran, r.tutar], [12.5, 450]);
});
test("oranı olmayan kalem işaretlenir", () => {
  assert.equal(kalemKomisyonu([k(10, 1000), k(undefined, 1000)], 2000).eksik, true);
});
test("kalem tutarı yoksa tahmin edilmez, işaretlenir", () => {
  const r = kalemKomisyonu([k(10, undefined), k(20, 1000)], 1000);
  assert.deepEqual([r.oran, r.yontem, r.eksik], [10, undefined, true]);
});
