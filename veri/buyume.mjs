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
