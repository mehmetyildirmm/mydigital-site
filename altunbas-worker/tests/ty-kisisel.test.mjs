import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tyMcpYaniti } from "../src/tyayikla.js";

const ornek = { durum: 200, ham: "Deneme Kisi", veri: { content: [{
  orderNumber: "1", status: "Created", grossAmount: 10, cargoProviderName: "Kargo A", customerId: 5,
  customerFirstName: "Deneme", customerLastName: "Kisi", customerEmail: "a@b.c", identityNumber: "1", taxNumber: "2",
  shipmentAddress: { fullName: "Deneme Kisi", city: "X" }, invoiceAddress: { address1: "Y" }, customerNote: "beni ara 0500",
  userName: "Deneme K.", lines: [{ productName: "Urun", barcode: "123", commission: 4.3,
    claimItems: [{ customerClaimItemReason: { id: 1, name: "Vazgeçtim", code: "V" }, note: "adresim" }] }],
}] } };

test("Trendyol MCP yanıtında müşteri bilgisi kalmaz", async () => {
  const c = await tyMcpYaniti(Promise.resolve(ornek)), j = JSON.stringify(c);
  for (const iz of ["Deneme", "a@b.c", "0500", "adresim", "customer" + "Id", "Address", "identityNumber", "taxNumber"]) assert.ok(!j.includes(iz), iz);
  const o = c.veri.content[0];
  assert.equal(o.orderNumber, "1"); assert.equal(o.grossAmount, 10); assert.equal(o.cargoProviderName, "Kargo A");
  assert.equal(o.lines[0].productName, "Urun"); assert.equal(o.lines[0].barcode, "123"); assert.equal(o.lines[0].commission, 4.3);
  assert.equal(o.lines[0].claimItems[0].customerClaimItemReason.name, "Vazgeçtim");
  assert.equal(c.durum, 200);
});
test("üç Trendyol okuma aracı ayıklayıcıdan geçer", () => {
  const s = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  for (const n of ["siparisler", "iadeler", "sorular"]) assert.ok(s.includes(`case "trendyol_${n}": return tyMcpYaniti(${n}(env, args));`), n);
});
