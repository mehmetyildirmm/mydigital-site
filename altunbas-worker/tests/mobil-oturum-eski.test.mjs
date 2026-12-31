import test from "node:test";
import assert from "node:assert/strict";
import { oturumKarti } from "../src/bekobot-mobil.js";
const simdi = Date.parse("2026-12-31T13:00:00+03:00");
const k = (durum, olcum) => oturumKarti({ oturum: { durum, olcum, tarayici: "Chrome" } }, simdi);
test("eski olcum bilinmiyor kalir, ne goruldugu yazilir", () => {
  const r = k("erisildi", "2026-12-31T10:24:00+03:00");
  assert.equal(r.deger, "bilinmiyor");
  assert.match(r.satirlar.join(" "), /O ölçümde satıcı oturumu açık/);
  assert.match(k("oturum-kapali", "2026-12-31T10:24:00+03:00").satirlar.join(" "), /oturumu KAPALI/);
});
test("taze olcumde ek satir yok", () => {
  assert.doesNotMatch(k("erisildi", "2026-12-31T12:30:00+03:00").satirlar.join(" "), /O ölçümde/);
});
