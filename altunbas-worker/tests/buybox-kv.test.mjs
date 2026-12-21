// node --test altunbas-worker/tests/buybox-kv.test.mjs
// No production credentials, external network, or Worker deployment needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const filename = new URL('../src/buyboxfirsat.js', import.meta.url);
const source = await readFile(filename, 'utf8');
const code = Buffer.from(source).toString('base64');
const { firsatlariIsle, firsatBildirimiOnayla } =
  await import('data:text/javascript;base64,' + code);

function setup() {
  const memory = new Map();
  let writes = 0;
  return {
    memory,
    get writes() { return writes; },
    env: { DURUM: {
      async get(key) { return memory.get(key) ?? null; },
      async put(key, raw) { writes++; memory.set(key, JSON.parse(raw)); },
    } },
  };
}
const product = i => ({
  barkod: 'sku-' + i, ad: 'Ürün ' + i,
  sira: 2, bizim: 101, buybox: 100,
  fark: 1, farkYuzde: 1,
});

test('unchanged opportunities do not create repeated KV writes or notifications', async () => {
  const d = setup();
  const rows = [1, 2, 3].map(product);
  const first = await firsatlariIsle(d.env, { satirlar: rows });
  assert.equal(first.bildirilecek.length, 3);
  assert.equal(d.writes, 3);
  for (const item of first.bildirilecek) await firsatBildirimiOnayla(d.env, item);
  const baseline = d.writes;
  const next = await firsatlariIsle(d.env, { satirlar: rows });
  assert.equal(next.bildirilecek.length, 0);
  assert.equal(d.writes, baseline);
});

test('notification cap does not silently discard the fourth opportunity', async () => {
  const d = setup();
  const rows = [1, 2, 3, 4].map(product);
  const first = await firsatlariIsle(d.env, { satirlar: rows });
  assert.equal(first.bildirilecek.length, 3);
  assert.equal(first.bildirimLimitindenBekleyen, 1);
  for (const item of first.bildirilecek) await firsatBildirimiOnayla(d.env, item);
  const second = await firsatlariIsle(d.env, { satirlar: rows });
  assert.equal(second.bildirilecek.length, 1);
  assert.equal(second.bildirilecek[0].barkod, 'sku-4');
  assert.equal(second.bildirimLimitindenBekleyen, 0);
});

test('a changed opportunity is re-queued, but prior acknowledgement does not erase it', async () => {
  const d = setup();
  const old = await firsatlariIsle(d.env, { satirlar: [product(1)] });
  const changed = { ...product(1), bizim: 102, fark: 2, farkYuzde: 2 };
  const next = await firsatlariIsle(d.env, { satirlar: [changed] });
  assert.equal(next.bildirilecek.length, 1);
  assert.equal((await firsatBildirimiOnayla(d.env, old.bildirilecek[0])).onaylandi, false);
  assert.equal(d.memory.get('firsat:bb:trendyol:sku-1').bildirimBekliyor, true);
  assert.equal((await firsatBildirimiOnayla(d.env, next.bildirilecek[0])).onaylandi, true);
});


test('a small price change refreshes data even if notification bucket is unchanged', async () => {
  const d=setup();
  const a=await firsatlariIsle(d.env,{satirlar:[product(1)]});
  await firsatBildirimiOnayla(d.env,a.bildirilecek[0]);
  const b=await firsatlariIsle(d.env,{satirlar:[{...product(1),bizim:101.1,fark:1.1,farkYuzde:1.1}]});
  assert.equal(b.bildirilecek.length,0);
  assert.equal(d.memory.get('firsat:bb:trendyol:sku-1').bizimFiyat,101.1);
});

test('a won Buybox closes a pending opportunity; invalid data does not', async () => {
  const d=setup();
  const a=await firsatlariIsle(d.env,{satirlar:[product(1)]});
  await firsatlariIsle(d.env,{satirlar:[{...product(1),buybox:null}]});
  assert.equal(d.memory.get('firsat:bb:trendyol:sku-1').aktif,true);
  const b=await firsatlariIsle(d.env,{satirlar:[{...product(1),sira:1}]});
  assert.equal(b.kapanan,1);
  assert.equal(d.memory.get('firsat:bb:trendyol:sku-1').aktif,false);
  const c=await firsatlariIsle(d.env,{satirlar:[product(1)]});
  assert.equal(c.bildirilecek.length,1);
  assert.equal((await firsatBildirimiOnayla(d.env,a.bildirilecek[0])).onaylandi,false);
});

test('new measurement after three hours needs no per-product write for identical data', async()=>{
  const d=setup(), t=Date.now()-4*3600_000;
  const first=await firsatlariIsle(d.env,{satirlar:[product(1)],simdi:t});
  await firsatBildirimiOnayla(d.env,first.bildirilecek[0],t);
  const writes=d.writes;
  const next=await firsatlariIsle(d.env,{satirlar:[product(1)],simdi:t+4*3600_000});
  assert.equal(d.writes,writes);assert.equal(next.olcumler[0].zaman,new Date(t+4*3600_000).toISOString());
  assert.equal(next.bildirilecek.length,0);
});
test('budget denial never publishes or confirms a skipped observation',async()=>{
  const d=setup();
  const denied=await firsatlariIsle(d.env,{satirlar:[product(1)],yaz:async()=>false});
  assert.equal(denied.butceBekleyen,1);assert.equal(denied.olcumler.length,0);assert.equal(denied.bildirilecek.length,0);
  const first=await firsatlariIsle(d.env,{satirlar:[product(1)]});
  assert.equal((await firsatBildirimiOnayla(d.env,first.bildirilecek[0],Date.now(),async()=>false)).onaylandi,false);
  assert.equal(d.memory.get('firsat:bb:trendyol:sku-1').bildirimBekliyor,true);
});
test('daily buybox write budget resets, and measured global guard leaves reserve',async()=>{
  const {buyboxYazmaButcesi}=await import('data:text/javascript;base64,'+code);
  const d={}; const b=buyboxYazmaButcesi(d,"2026-12-21",500);
  for(let i=0;i<160;i++){assert.ok(b.kalan()>0);b.harca();}
  assert.equal(b.kalan(),0);
  assert.equal(buyboxYazmaButcesi(d,"2026-12-21",0).kalan(),0);
  assert.equal(buyboxYazmaButcesi(d,"2026-12-22",699).kalan(),1);
});
