// Büyüme hesabı (yan etkisiz, test edilebilir).

/**
 * Uzun dönem bileşik yıllık büyüme: hedef yıl (varsayılan 20) kadar önceki aynı aydan bugüne
 * (son / önceki)^(1/n) - 1. Seri hedef yıla yetmiyorsa mevcut en uzun TAM yıl kullanılır (konut serisi 2010'dan başlar:
 * 16 yıl); en az [enAzYil] (varsayılan 10) yıl gerekir, yoksa uydurma yapılmaz, hata verilir (B18, G2).
 */
export function uzunDonemBuyume(veri, hedefYil = 20, enAzYil = 10) {
  const son = veri[veri.length - 1];
  const [y, a] = String(son.tarih).split('-').map(Number);
  for (let n = hedefYil; n >= enAzYil; n--) {
    const bas = veri.find((x) => x.tarih === `${y - n}-${a}`);
    if (bas) {
      return { oran: Math.pow(son.deger / bas.deger, 1 / n) - 1, yil: n, baslangicTarih: bas.tarih, bitisTarih: son.tarih };
    }
  }
  throw new Error(`${enAzYil} yıl öncesi (${y - enAzYil}-${a}) gözlemi yok; son gözlem ${son.tarih}`);
}

/**
 * TÜFE'nin 12 aylık ortalama değişimi (TBK m.344: yenilenen kira sözleşmesinde yasal artış üst sınırı):
 * son 12 ayın endeks ortalaması / bir önceki 12 ayın endeks ortalaması - 1. 24 gözlem yoksa hata verir.
 */
export function tufe12AyOrtalama(veri) {
  if (veri.length < 24) throw new Error(`TÜFE 12 aylık ortalama için 24 gözlem gerekir; var: ${veri.length}`);
  const ort = (a, b) => veri.slice(a, b).reduce((t, x) => t + x.deger, 0) / (b - a);
  const n = veri.length;
  return { oran: ort(n - 12, n) / ort(n - 24, n - 12) - 1, bitisTarih: veri[n - 1].tarih };
}

/**
 * Son n yılın bileşik yıllık büyümesi (son aydan n yıl önceki aynı aya). O aya ait gözlem yoksa null (uydurma yok).
 */
export function pencereBuyume(veri, n) {
  const son = veri[veri.length - 1];
  const [y, a] = String(son.tarih).split('-').map(Number);
  const bas = veri.find((x) => x.tarih === `${y - n}-${a}`);
  return bas ? Math.pow(son.deger / bas.deger, 1 / n) - 1 : null;
}

/**
 * Son n yılın aylık gözlemlerinin aritmetik ortalaması (örn. brüt mevduat faizi, yüzde puan değil oran: bölen verilir).
 * Pencerenin ilk ayı yoksa (seri yetmiyor) null.
 */
export function pencereOrtalama(veri, n, bolen = 1) {
  const son = veri[veri.length - 1];
  const [y, a] = String(son.tarih).split('-').map(Number);
  if (!veri.some((x) => x.tarih === `${y - n}-${a}`)) return null;
  const idx = (t) => { const [yy, aa] = String(t).split('-').map(Number); return yy * 12 + aa; };
  const alt = (y - n) * 12 + a;
  const s = veri.filter((x) => idx(x.tarih) >= alt);
  return s.reduce((t, x) => t + x.deger, 0) / s.length / bolen;
}

const ayNo = (t) => { const [y, a] = String(t).split('-').map(Number); return y * 12 + (a - 1); };
const ayYazi = (n) => `${Math.floor(n / 12)}-${(n % 12) + 1}`;

/**
 * Vadesiz ve 6 aya kadar vadeli TL mevduat stopajı, o ay yürürlükte olan oran (Resmî Gazete kararları: 2012/4116, 53, 3032,
 * 8434, 9075, 10041). [yıl-ay'dan itibaren, oran]; ay ortasında değişen oran bir sonraki ay başından sayılır.
 */
const STOPAJ = [['2006-1', 0.15], ['2018-9', 0.05], ['2018-12', 0.15], ['2020-10', 0.05], ['2024-5', 0.075], ['2024-11', 0.1], ['2025-2', 0.15], ['2025-8', 0.175]];
export function stopajOrani(ay) {
  let o = STOPAJ[0][1];
  for (const [t, x] of STOPAJ) if (ayNo(t) <= ayNo(ay)) o = x;
  return o;
}

/**
 * Brüt mevduat faizinden (yüzde, yıllık bileşik) her ay vergisi kesilip üstüne eklenen net endeks. Bir ayın faizi SONRAKİ
 * ayın endeksine yazılır; eksik ayda önceki ayın faizi sürer.
 */
export function mevduatEndeksi(faiz) {
  const m = new Map(faiz.map((x) => [ayNo(x.tarih), x.deger / 100]));
  const ilk = ayNo(faiz[0].tarih), son = ayNo(faiz[faiz.length - 1].tarih);
  const l = [];
  let endeks = 100, r = m.get(ilk);
  for (let n = ilk; n <= son; n++) {
    l.push({ tarih: ayYazi(n), deger: endeks });
    r = m.get(n) ?? r;
    endeks *= 1 + (Math.pow(1 + r, 1 / 12) - 1) * (1 - stopajOrani(ayYazi(n)));
  }
  return l;
}

/** Günlük ons (USD) ve dolar kurundan aylık ortalama gram fiyatı: [{tarih:'yyyy-a', deger}]. Ayda en az 10 gün gerekir. */
export function aylikGram(onsGunluk, usdHarita) {
  const g = new Map();
  let kur;
  for (const x of onsGunluk) {
    kur = usdHarita.get(x.t) ?? kur; // tatil gününde son kur
    if (!kur) continue;
    const [y, a] = x.t.split('-').map(Number);
    const k = `${y}-${a}`;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push((x.k * kur) / 31.1034768);
  }
  return [...g].filter(([, l]) => l.length >= 10).map(([tarih, l]) => ({ tarih, deger: l.reduce((t, x) => t + x, 0) / l.length }));
}

/** [ana] serinin bittiği aydan sonrasını [ek] ile tamamlar; ek, son ortak aydaki orana göre ölçeklenir (iki kaynak arasındaki prim farkı). */
export function seriTamamla(ana, ek) {
  const e = new Map(ek.map((x) => [x.tarih, x.deger]));
  const ortak = [...ana].reverse().find((x) => e.has(x.tarih));
  if (!ortak) return ana;
  const oran = ortak.deger / e.get(ortak.tarih);
  const son = ayNo(ana[ana.length - 1].tarih);
  return [...ana, ...ek.filter((x) => ayNo(x.tarih) > son).map((x) => ({ tarih: x.tarih, deger: x.deger * oran }))];
}

/**
 * Aynı dönemde kaç katına çıktı (v1.52): bütün seriler AYNI ayda biter (hepsinde bulunan son ay) ve n yıl önceki aynı aydan
 * başlar. [yillar] için ve bütün serilerin yettiği en uzun tam yıl için hesaplanır. Bir yılda verisi olmayan seri o yıla
 * yazılmaz. En uzun yıl 10'dan kısaysa eklenmez.
 */
export function donemKatlari(seriler, yillar = [1, 3, 5, 10]) {
  const haritalar = Object.entries(seriler).map(([ad, v]) => [ad, new Map(v.map((x) => [ayNo(x.tarih), x.deger]))]);
  if (!haritalar.length) throw new Error('dönem: seri yok');
  const bitis = Math.min(...haritalar.map(([, m]) => Math.max(...m.keys())));
  for (const [ad, m] of haritalar) if (!m.has(bitis)) throw new Error(`dönem: ${ad} serisinde ${ayYazi(bitis)} yok`);
  let enUzun = 0;
  for (let n = 1; n <= 30; n++) if (haritalar.every(([, m]) => m.has(bitis - 12 * n))) enUzun = n;
  const sonuc = {};
  for (const n of [...new Set([...yillar, ...(enUzun >= 10 ? [enUzun] : [])])].sort((a, b) => a - b)) {
    const o = {};
    for (const [ad, m] of haritalar) {
      const bas = m.get(bitis - 12 * n);
      if (bas) o[ad] = Number((m.get(bitis) / bas).toFixed(4));
    }
    if (Object.keys(o).length) sonuc[n] = o;
  }
  return { bitisTarih: ayYazi(bitis), yillar: sonuc };
}
