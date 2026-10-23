import test from 'node:test';
import assert from 'node:assert/strict';
import { uzunDonemBuyume, tufe12AyOrtalama, pencereBuyume, pencereOrtalama } from './buyume.mjs';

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
