import test from 'node:test';
import assert from 'node:assert/strict';
import { uaUrunAra, uaKomisyonNiyeti, uaRaporSorusu, uaNorm } from '../src/urun-arama.js';

/* Yapay katalog: farkli kod bicimleri. */
const u = (ad, model, kod) => ({ ad, model, stokKodu: kod, barkod: kod, marka: 'MARKA' });
const L = [
  u('960310 G NO FROST BUZDOLABI', '960310 G', '9250000001'),
  u('970505 MB NO FROST BUZDOLABI', '970505 MB', '9250000002'),
  u('BM 4144 OK Çamaşır Makinesi', 'BM4144OK', '7000000003'),
  u('B 100 Blender', null, '7000000004'), u('B 1000 Fırın', null, '7000000005'),
  u('CMXD-9120 Kurutma Makinesi', 'CMXD 9120', '7000000006'),
  u('D3 50 Bulaşık Makinesi', 'D3-50', '8690000000007'),
];
const tek = (q) => uaUrunAra(L, q).liste.map((r) => r.stokKodu);

test('her kayıt model, stok kodu ve barkoduyla farklı yazımlarda bulunur', () => {
  for (const r of L) {
    const bicimler = [r.stokKodu, r.barkod, r.model].filter(Boolean).flatMap((k) => [k, k.toLowerCase(), k.replace(/[\s-]/g, ''), k.replace(/[\s-]/g, '-')]);
    for (const b of bicimler) assert.ok(tek(b + ' komisyon sonrası').includes(r.stokKodu), r.ad + ' / ' + b);
  }
});
test('rakam+harf, harf+rakam ve ayrık yazım', () => {
  for (const q of ['960310 g', '960310G', '960310-g', '960310 G komisyon ve sonrası hesabımıza yatacak para', 'altunbaş 960310 g buzdolabı elimize kaç kalır', "960310'un komisyonu"])
    assert.deepEqual(tek(q), ['9250000001'], q);
  assert.deepEqual(tek('b100 kaç para kalır'), ['7000000004']);
  assert.deepEqual(tek('cmxd9120 hakediş'), ['7000000006']);
  assert.deepEqual(tek('bm 4144 25.000 TL satarsam'), ['7000000003']);
});
test('sıfır eşleşme: uydurmaz, yakın kod önerir', () => {
  const s = uaUrunAra(L, '960311 g komisyon');
  assert.deepEqual([s.liste.length, s.kodlu], [0, true]);
  assert.ok(s.oneriler.some((r) => r.stokKodu === '9250000001'));
});
test('ürünsüz finans sorusu ürün aramasına düşmez', () => {
  for (const q of ['bu ay komisyon ne kadar', 'son 30 gün ciro', '28.599 TL satarsam %12 komisyonla ne kalır', '2026 satışları']) {
    const s = uaUrunAra(L, q);
    assert.deepEqual([s.kodlu, s.liste.length], [false, 0], q);
  }
});
test('niyet: esnek Türkçe', () => {
  for (const q of ['komisyon ve sonrası', 'hesabımıza yatacak para', 'elimize ne kalır', 'kaç para', 'hakedişi', 'KOMİSYONU', 'satsak ne geçer'])
    assert.ok(uaKomisyonNiyeti(q), q);
  assert.equal(uaKomisyonNiyeti('müşteri sorusu var mı'), false);
  assert.ok(uaRaporSorusu('960310 g kaç adet sattık'));
  assert.equal(uaNorm('İşÇ-9 ğ'), 'isc9g');
});
test('rakamsız ve çok parçalı kodlar da birebir bulunur; uzun kod kısa parçaya kaymaz', () => {
  const K = [u('Ürün A', 'Gri Çeyiz', 'KUCUK-ALET'), u('Klima', '61205 A++ 12.000 BTU', '7000000009'), u('Diğer A', null, '12000'), u('B 811 I SD', 'B 811 I SD', '7000000010'), u('B 811 I', null, '7000000011')];
  const t = (q) => uaUrunAra(K, q).liste.map((r) => r.stokKodu);
  assert.deepEqual(t('griçeyiz elimize kaç kalır'), ['KUCUK-ALET']);
  assert.deepEqual(t('kucukalet komisyon'), ['KUCUK-ALET']);
  assert.deepEqual(t('61205 a++ 12.000 btu komisyon'), ['7000000009']);
  assert.deepEqual(t('b 811 ı sd kaç para'), ['7000000010']);
});
