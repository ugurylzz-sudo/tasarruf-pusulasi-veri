// Teknik analizle trend (v1.49, kullanıcı 03.12: "trend gerçekte nasıl hesaplanıyorsa öyle").
//
// Günlük çubuklar (yüksek, düşük, kapanış) üzerinde üç standart ölçü birlikte kullanılır:
//  1. Hareketli ortalama dizilimi: kapanış, SMA50 ve SMA200'e göre nerede
//  2. Eğim: SMA50'nin son 20 işlem günündeki yüzde değişimi
//  3. Güç: ADX(14), Wilder yöntemi. 20'nin altı "belirgin trend yok" kabul edilir
// Kural:
//  yükselen: kapanış > SMA50 > SMA200, SMA50 yukarı eğimli, ADX >= 20
//  düşen   : kapanış < SMA50 < SMA200, SMA50 aşağı eğimli, ADX >= 20
//  yatay   : diğer bütün durumlar
// Ek bilgi: son 60 işlem gününde SMA50'nin SMA200'ü kesmesi (altın kesişim / ölüm kesişimi).

export const ESIK_ADX = 20;
const GUCLU_ADX = 25;

/** n günlük basit hareketli ortalama; ilk n-1 gün null */
export function sma(x, n) {
  const s = new Array(x.length).fill(null);
  let t = 0;
  for (let i = 0; i < x.length; i++) {
    t += x[i];
    if (i >= n) t -= x[i - n];
    if (i >= n - 1) s[i] = t / n;
  }
  return s;
}

/** Wilder ADX(n). Dizi uzunluğu kadar; hesaplanamayan günler null */
export function adx(yuksek, dusuk, kapanis, n = 14) {
  const L = kapanis.length;
  const sonuc = new Array(L).fill(null);
  if (L < 2 * n + 1) return sonuc;
  const tr = [], pdm = [], ndm = [];
  for (let i = 1; i < L; i++) {
    const yukari = yuksek[i] - yuksek[i - 1];
    const asagi = dusuk[i - 1] - dusuk[i];
    pdm.push(yukari > asagi && yukari > 0 ? yukari : 0);
    ndm.push(asagi > yukari && asagi > 0 ? asagi : 0);
    tr.push(Math.max(yuksek[i] - dusuk[i], Math.abs(yuksek[i] - kapanis[i - 1]), Math.abs(dusuk[i] - kapanis[i - 1])));
  }
  let atr = 0, ap = 0, an = 0;
  for (let i = 0; i < n; i++) { atr += tr[i]; ap += pdm[i]; an += ndm[i]; }
  const dx = [];
  const dxEkle = () => {
    const pdi = atr > 0 ? (100 * ap) / atr : 0;
    const ndi = atr > 0 ? (100 * an) / atr : 0;
    dx.push(pdi + ndi > 0 ? (100 * Math.abs(pdi - ndi)) / (pdi + ndi) : 0);
  };
  dxEkle();
  for (let i = n; i < tr.length; i++) {
    atr = atr - atr / n + tr[i];
    ap = ap - ap / n + pdm[i];
    an = an - an / n + ndm[i];
    dxEkle();
  }
  // dx[k] çubuk (n + k) içindir (tr dizisi 1'den başlar)
  let a = 0;
  for (let k = 0; k < n; k++) a += dx[k];
  a /= n;
  sonuc[2 * n] = a;
  for (let k = n; k < dx.length; k++) {
    a = (a * (n - 1) + dx[k]) / n;
    sonuc[n + k + 1] = a;
  }
  return sonuc;
}

/**
 * @param {{tarih:string, yuksek:number, dusuk:number, kapanis:number}[]} c eskiden yeniye günlük çubuklar
 * @returns trend özeti; 200 günden az veri varsa null
 */
export function trendHesapla(c) {
  if (c.length < 220) return null;
  const k = c.map((x) => x.kapanis);
  const s50 = sma(k, 50), s200 = sma(k, 200);
  const a = adx(c.map((x) => x.yuksek), c.map((x) => x.dusuk), k, 14);
  const i = c.length - 1;
  const egim = s50[i] / s50[i - 20] - 1;
  const g = a[i];
  let durum = 'yatay';
  if (k[i] > s50[i] && s50[i] > s200[i] && egim > 0 && g >= ESIK_ADX) durum = 'yukselen';
  else if (k[i] < s50[i] && s50[i] < s200[i] && egim < 0 && g >= ESIK_ADX) durum = 'dusen';
  const guc = g < ESIK_ADX ? 'zayif' : g < GUCLU_ADX ? 'orta' : 'guclu';
  let kesisim = null;
  for (let j = i; j > i - 60 && j > 200; j--) {
    const once = s50[j - 1] - s200[j - 1], sonra = s50[j] - s200[j];
    if (once <= 0 && sonra > 0) { kesisim = { tur: 'altin', tarih: c[j].tarih }; break; }
    if (once >= 0 && sonra < 0) { kesisim = { tur: 'olum', tarih: c[j].tarih }; break; }
  }
  const once = (gun) => k[Math.max(0, i - gun)];
  const r = (x) => Math.round(x * 10000) / 10000;
  return {
    durum,
    guc,
    adx: Math.round(g * 10) / 10,
    son: k[i],
    sonTarih: c[i].tarih,
    sma50: r(s50[i]),
    sma200: r(s200[i]),
    egim20: r(egim),
    kesisim,
    degisim: { ay1: r(k[i] / once(21) - 1), ay3: r(k[i] / once(63) - 1), yil1: r(k[i] / once(252) - 1) },
  };
}

const GRAM_ONS = 31.1034768;

/**
 * Ons (USD) günlük çubuklarını gram TL'ye çevirir. Dolar kuru o günün (yoksa son bilinen günün) kurudur.
 * @param {{t:string,y:number,d:number,k:number}[]} ons Gold-API geçmişi (tarih yyyy-aa-gg)
 * @param {Map<string, number>} usd yyyy-aa-gg -> USD/TRY
 */
export function gramCubuklar(ons, usd) {
  const gunler = [...usd.keys()].sort();
  let j = -1;
  const sonuc = [];
  for (const x of ons) {
    while (j + 1 < gunler.length && gunler[j + 1] <= x.t) j++;
    if (j < 0) continue;
    const kur = usd.get(gunler[j]) / GRAM_ONS;
    sonuc.push({ tarih: x.t, yuksek: x.y * kur, dusuk: x.d * kur, kapanis: x.k * kur });
  }
  return sonuc;
}

/** Uygulamanın Analiz ekranı için özet: trend + son 1 yılın grafiği (fiyat, SMA50, SMA200). Veri yetmezse null. */
export function analizOzeti(c, gun = 252) {
  const t = trendHesapla(c);
  if (!t) return null;
  const k = c.map((x) => x.kapanis);
  const s50 = sma(k, 50), s200 = sma(k, 200);
  const i0 = Math.max(0, k.length - gun);
  const y2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
  return {
    ...t,
    son: y2(t.son),
    seri: {
      tarih: c.slice(i0).map((x) => x.tarih),
      fiyat: k.slice(i0).map(y2),
      ort50: s50.slice(i0).map(y2),
      ort200: s200.slice(i0).map(y2),
    },
  };
}
