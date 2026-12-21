import test from 'node:test';
import assert from 'node:assert/strict';
import { buyboxDegerlendir } from '../src/zamanlayici.js';
test('no price recommendation or net profit without cost',()=>{
  const r=buyboxDegerlendir({bizimFiyat:101,buyboxFiyat:100,komisyonOrani:10});
  assert.deepEqual(r.eksikVeri,['alisMaliyeti','kargoMaliyeti']);
  assert.equal(r.netKar,null);
  assert.equal(r.onerilenFiyat,undefined);
  assert.equal(r.senaryoFiyati,undefined);
});
test('cost supplied yields a scenario only, not a net-profit or price recommendation',()=>{
  const r=buyboxDegerlendir({bizimFiyat:101,buyboxFiyat:100,komisyonOrani:10,alisMaliyeti:70,kargoMaliyeti:5});
  assert.equal(r.senaryoFiyati,99);
  assert.equal(r.tahminiKatkiHedef,14.1);
  assert.equal(r.netKar,null);
  assert.equal(r.onerilenFiyat,undefined);
});
