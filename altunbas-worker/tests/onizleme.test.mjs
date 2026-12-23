import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../src/index.js";

const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");

test("previews bloğu yalnız SURUM taşır; üretim bağlaması yok", () => {
  const satirlar = toml.split("\n").map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));
  const i = satirlar.indexOf("[previews.vars]");
  assert.ok(i >= 0);
  assert.equal(satirlar.filter((s) => /^\[+previews/.test(s)).length, 1);
  assert.deepEqual(satirlar.slice(i + 1), ['SURUM = "onizleme"']);
});

test("yalnız SURUM ile (ön izleme ortamı) hiçbir veri ucu açılmaz", async () => {
  const env = { SURUM: "onizleme" };
  const istek = (yol, secenek) => worker.fetch(new Request("https://onizleme.test" + yol, secenek), env);
  const sahte = { headers: { Authorization: "Bearer undefined", "Cf-Access-Jwt-Assertion": "a.b.c" } };
  for (const yol of ["/durum", "/medya/x.png"]) assert.equal((await istek(yol, sahte)).status, 401, yol);
  assert.equal((await istek("/mcp", { method: "POST", ...sahte })).status, 401);
  assert.equal((await istek("/uretim/x.png", { method: "PUT", ...sahte })).status, 503);
  for (const yol of ["profil", "buybox", "veri", "galeri", "islem", "medya/x.png"]) {
    const r = await istek("/uygulama/" + yol, sahte);
    assert.ok([401, 403, 405, 503].includes(r.status), yol + " " + r.status);
  }
});
