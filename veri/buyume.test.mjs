import test from 'node:test';
import assert from 'node:assert/strict';
import { uzunDonemBuyume, tufe12AyOrtalama, pencereBuyume, pencereOrtalama, donemKatlari, mevduatEndeksi, stopajOrani, seriTamamla, aylikGram } from './buyume.mjs';

// Aylık seri: baslangicYil-1 ... son yıl/ay arası; yalnız 10 yıl önceki ay ile son ay hesapta kullanılır.
const seri = (baslangicYil, sonYil, sonAy, bas, son) => {
  const liste = [];
  for (let y = baslangicYil; y <= sonYil; y++) {
    for (let a = 1; a <= 12; a++) {
      if (y === sonYil && a > sonAy) break;
      liste.push({ tarih: `${y}-${a}`, deger: 1 });
    }
  }
  const ilk = liste.find((x) => x.tarih === `${sonYil - (sonYil - baslangicYil)}-${sonAy}`);
  if (ilk) ilk.deger = bas;
  liste[liste.length - 1].deger = son;
  return liste;
};

test('100 -> 200 olan seri 20 yılda yıllık %3,53 büyür (elle: 2^(1/20) - 1)', () => {
  const v = seri(2006, 2026, 3, 100, 200); // son gözlem 2026-3, 20 yıl önce 2006-3
  const s = uzunDonemBuyume(v);
  assert.equal(s.yil, 20);
  assert.equal(s.baslangicTarih, '2006-3');
  assert.equal(s.bitisTarih, '2026-3');
  assert.ok(Math.abs(s.oran - (Math.pow(2, 1 / 20) - 1)) < 1e-12);
  assert.ok(Math.abs(s.oran - 0.0353) < 5e-5);
});

test('seri 20 yıla yetmiyorsa mevcut en uzun tam yıl kullanılır (16 yıl: 100 -> 200, elle 2^(1/16) - 1)', () => {
  const v = seri(2010, 2026, 3, 100, 200); // ilk gözlem 2010; 2006-3 yok, 2010-3 var
  const s = uzunDonemBuyume(v);
  assert.equal(s.yil, 16);
  assert.equal(s.baslangicTarih, '2010-3');
  assert.ok(Math.abs(s.oran - (Math.pow(2, 1 / 16) - 1)) < 1e-12);
});

test('10 yıl bile yoksa uydurma yapılmaz, hata verir', () => {
  const v = seri(2019, 2026, 3, 100, 200); // geçmiş 10 yıla yetmiyor
  assert.throws(() => uzunDonemBuyume(v), /10 yıl öncesi/);
});

test('TÜFE 12 aylık ortalama değişim: ilk 12 ay 100, son 12 ay 130 ise %30 (elle)', () => {
  const v = [];
  for (let i = 0; i < 24; i++) v.push({ tarih: `${2024 + Math.floor(i / 12)}-${(i % 12) + 1}`, deger: i < 12 ? 100 : 130 });
  const s = tufe12AyOrtalama(v);
  assert.ok(Math.abs(s.oran - 0.3) < 1e-12);
  assert.equal(s.bitisTarih, '2025-12');
  assert.throws(() => tufe12AyOrtalama(v.slice(0, 23)), /24 gözlem/);
});

test('pencereBuyume: n yıl önceki aynı aya göre bileşik; gözlem yoksa null', () => {
  const veri = [{ tarih: '2023-9', deger: 100 }, { tarih: '2024-9', deger: 150 }, { tarih: '2025-9', deger: 225 }, { tarih: '2026-9', deger: 337.5 }];
  assert.ok(Math.abs(pencereBuyume(veri, 3) - 0.5) < 1e-12);
  assert.ok(Math.abs(pencereBuyume(veri, 1) - 0.5) < 1e-12);
  assert.equal(pencereBuyume(veri, 4), null);
});

test('pencereOrtalama: pencere içindeki aylıkların ortalaması / bölen; pencerenin ilk ayı yoksa null', () => {
  const veri = [{ tarih: '2024-8', deger: 99 }, { tarih: '2024-9', deger: 40 }, { tarih: '2025-9', deger: 50 }, { tarih: '2026-9', deger: 60 }];
  assert.ok(Math.abs(pencereOrtalama(veri, 2, 100) - 0.5) < 1e-12); // 2024-9..2026-9 -> (40+50+60)/3
  assert.equal(pencereOrtalama(veri, 3, 100), null);
});

const aylik = (bas, son, f) => {
  const l = [];
  for (let n = bas[0] * 12 + bas[1] - 1, i = 0; n <= son[0] * 12 + son[1] - 1; n++, i++) l.push({ tarih: `${Math.floor(n / 12)}-${(n % 12) + 1}`, deger: f(i) });
  return l;
};

test('donemKatlari: farklı ayda biten seriler aynı aya, farklı yılda başlayanlar en uzun ortak yıla çekilir', () => {
  const a = aylik([2006, 1], [2026, 11], (i) => 100 * Math.pow(2, i / 12)); // her yıl 2 katı
  const b = aylik([2010, 1], [2026, 5], () => 50); // sabit, Mayıs 2026'da bitiyor
  const s = donemKatlari({ a, b });
  assert.equal(s.bitisTarih, '2026-5');
  assert.deepEqual(Object.keys(s.yillar), ['1', '3', '5', '10', '16']);
  assert.equal(s.yillar[1].a, 2);
  assert.equal(s.yillar[3].a, 8);
  assert.equal(s.yillar[16].b, 1);
});

test('mevduatEndeksi: %12 bileşik brüt, %15 stopaj: bir yılda elle hesapla aynı', () => {
  const e = mevduatEndeksi(aylik([2010, 1], [2011, 1], () => 12));
  const beklenen = Math.pow(1 + (Math.pow(1.12, 1 / 12) - 1) * 0.85, 12);
  assert.ok(Math.abs(e[12].deger / e[0].deger - beklenen) < 1e-12);
  assert.equal(stopajOrani('2021-3'), 0.05);
  assert.equal(stopajOrani('2026-12'), 0.175);
});

test('seriTamamla: ek kaynak son ortak ayda ana seriye ölçeklenir', () => {
  const s = seriTamamla([{ tarih: '2026-4', deger: 100 }, { tarih: '2026-5', deger: 110 }], [{ tarih: '2026-5', deger: 100 }, { tarih: '2026-6', deger: 120 }]);
  assert.equal(s.length, 3);
  assert.ok(Math.abs(s[2].deger - 132) < 1e-9);
});

test('aylikGram: ay ortalaması; 10 günden az ay atılır', () => {
  const ons = [];
  for (let g = 1; g <= 12; g++) ons.push({ t: `2026-06-${String(g).padStart(2, '0')}`, k: 31.1034768 });
  ons.push({ t: '2026-07-01', k: 1 });
  const s = aylikGram(ons, new Map([['2026-06-01', 40]]));
  assert.equal(s.length, 1);
  assert.ok(Math.abs(s[0].deger - 40) < 1e-9);
});
