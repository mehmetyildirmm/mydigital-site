import test from 'node:test';
import assert from 'node:assert/strict';
import { ilanAra, komisyonHesabi, ILAN_LIMIT } from '../src/mobililan.js';
import { katalogSayfasi } from '../src/buyboxfirsat.js';
import { uygulamaIstegi } from '../src/uygulama.js';

const simdi = Date.parse('2026-12-25T20:00:00Z');
const satir = (barkod, ad, o = {}) => ({ barkod, ad, fiyat: 1000, stok: 2, satista: true, model: null, stokKodu: null, komisyon: 17.8, ...o });
const katalog = (satirlar) => katalogSayfasi(null, { sayfa: 0, toplamSayfa: 1, toplamUrun: satirlar.length,
  urunSayisi: satirlar.length, surum: 'v2', satirlar, simdi }).bilgi;
const K = katalog([
  satir('8690000000001', 'Beko B 100 Blender', { stokKodu: '7000000001', model: 'B100X' }),
  satir('8690000000002', 'Beko B 1000 Fırın'),
  satir('8690000000003', 'Komisyonsuz BM 4144', { komisyon: null }),
]);

test('katalog model, stok kodu ve komisyonu saklar', () => {
  assert.deepEqual([K.urun['8690000000001'].stokKodu, K.urun['8690000000001'].model, K.urun['8690000000001'].komisyon],
    ['7000000001', 'B100X', 17.8]);
});
test('hesap masaüstü BekoBot ile aynı yuvarlama', () => {
  assert.deepEqual(komisyonHesabi(8999, 17.8), { komisyon: 1601.82, kalan: 7397.18 });
  assert.deepEqual(komisyonHesabi(1000, null), { komisyon: null, kalan: null });
});
test('barkod, stok kodu ve model kalıbı; B 100 B 1000 ile karışmaz', () => {
  for (const q of ['8690000000001', '7000000001', 'B100', 'b 100'])
    assert.deepEqual(ilanAra(K, q, { simdi }).satirlar.map((x) => x.barkod), ['8690000000001'], q);
});
test('senaryo fiyatı, oran yokken hesap yok, eski veri işareti', () => {
  const s = ilanAra(K, '7000000001', { fiyat: '2000', simdi });
  assert.deepEqual([s.satirlar[0].fiyat, s.satirlar[0].komisyon, s.satirlar[0].senaryo, s.eski], [2000, 356, true, false]);
  assert.equal(ilanAra(K, 'BM 4144', { simdi }).satirlar[0].kalan, null);
  assert.equal(ilanAra(K, 'BM 4144', { simdi: simdi + 13 * 3600_000 }).eski, true);
});
test('boş, kısa, bulunamadı, eski biçim ve sınır', () => {
  assert.equal(ilanAra(null, 'B100').durum, 'katalog-yok');
  assert.equal(ilanAra(K, 'a').durum, 'kisa-sorgu');
  assert.equal(ilanAra(K, 'XYZ999').durum, 'bulunamadi');
  const eski = { surum: 2, baslangic: new Date(simdi).toISOString(), urun: { '1': { ad: 'B 100', fiyat: 5 } } };
  assert.equal(ilanAra(eski, 'B100', { simdi }).alanlarEksik, true);
  const cok = katalog(Array.from({ length: 10 }, (_, i) => satir('869000000010' + i, 'Beko B 100 ' + i)));
  const s = ilanAra(cok, 'B100', { simdi });
  assert.deepEqual([s.toplam, s.satirlar.length], [10, ILAN_LIMIT]);
});
test('uç: kimliksiz istek veri vermez, POST reddedilir', async () => {
  let okuma = 0;
  const env = { DURUM: { get: async () => { okuma++; return K; } } };
  const get = await uygulamaIstegi(new Request('https://x/uygulama/ilan?ara=B100'), env, async () => ({}));
  assert.notEqual(get.status, 200);
  const post = await uygulamaIstegi(new Request('https://x/uygulama/ilan', { method: 'POST' }), env, async () => ({}));
  assert.equal(post.status, 405);
  assert.equal(okuma, 0);
});
test('satışta olmayan ürün de bulunur, fiyat uydurulmaz; doğal soru ve öneri', () => {
  const k = katalog([satir('8690000000011', '960310 G NO FROST BUZDOLABI', { model: '960310 G' }), satir('8690000000012', '950000 X Kapalı Model', { satista: false })]);
  assert.equal(ilanAra(k, '960310 g', { simdi }).satirlar[0].barkod, '8690000000011');
  assert.equal(ilanAra(k, '960310 G komisyon ve sonrası hesabımıza yatacak para', { simdi }).satirlar.length, 1);
  const x = ilanAra(k, '950000x', { simdi }).satirlar[0];
  assert.deepEqual([x.satista, x.fiyat, x.kalan], [false, null, null]);
  assert.ok(ilanAra(k, '960311 g', { simdi }).oneriler.length);
  assert.equal(Object.keys(k.urun).length, 1);
});
