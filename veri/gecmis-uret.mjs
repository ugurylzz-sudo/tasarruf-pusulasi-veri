// Altın, gümüş, dolar ve euronun GÜNLÜK geçmiş fiyatları (v1.54): "O parayla altın alsaydın bugün ne ederdi" hesabı.
//
// site/gecmis.json üretir. Biçim: { uretim, seriler: { altin: { bas: '1995-07-24', d: [..] } } }
//   bas her zaman pazartesidir; d her HAFTA İÇİ gün için bir değer taşır (5 değer = 1 hafta), veri olmayan gün 0'dır.
//   Birim: altın ve gümüş TL/gram, dolar ve euro TL. 2005 öncesi yeni TL'ye çevrilmiştir.
//
// Kaynak: TCMB EVDS (BIST Kıymetli Madenler Piyasası, İstanbul Altın Borsası arşivi, döviz satış kuru). Son iki yılın
// altın ve gümüşü, güncel fiyatla aynı kaynaktan (maden-gecmis.json x dolar kuru) alınır; evds-cek.mjs'den SONRA çalışır.
// Yayındaki önceki dosya varsa yalnız son 60 gün yeniden çekilir. Anahtar EVDS_API_KEY ortam değişkeninden okunur.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { gecmisOku } from './maden-gecmis.mjs';

const GUN = 86_400_000;
const ONS = 31.1034768;
export const SERILER = {
  dolar: { parcalar: [['TP.DK.USD.S', '1995-01-02', null]], bol: 1, aralik: [0.01, 10_000] },
  euro: { parcalar: [['TP.DK.EUR.S', '1999-01-04', null]], bol: 1, aralik: [0.1, 10_000] },
  altin: {
    parcalar: [['TP.MK.T.AOF.Y', '1995-07-27', '2018-07-01'], ['TP.ALTINPIYASA.AGORT02', '2018-07-02', null]],
    bol: 1000, sembol: 'XAU', aralik: [0.1, 1_000_000],
  },
  gumus: { parcalar: [['TP.GUMUSPIYASA.AGORT02', '2018-07-02', null]], bol: 1000, sembol: 'XAG', aralik: [0.05, 100_000] },
};

const iso = (msn) => new Date(msn).toISOString().slice(0, 10);
const msn = (t) => Date.parse(t + 'T00:00:00Z');
const evdsGun = (t) => t.split('-').reverse().join('-');

/** [t] gününden başlayıp hafta içi günleri sayan sıra numarası; [bas] pazartesidir. Hafta sonunda -1. */
export function sira(bas, t) {
  const fark = Math.round((msn(t) - msn(bas)) / GUN);
  const hafta = Math.floor(fark / 7), gun = fark - hafta * 7;
  return fark < 0 || gun > 4 ? -1 : hafta * 5 + gun;
}

/** Map(gün -> değer) listesini sıkı biçime çevirir. 6 anlamlı basamak yeterli. */
export function sikistir(harita) {
  const gunler = [...harita.keys()].sort();
  if (!gunler.length) return null;
  const ilk = msn(gunler[0]);
  const bas = iso(ilk - ((new Date(ilk).getUTCDay() + 6) % 7) * GUN);
  const d = [];
  for (const g of gunler) {
    const i = sira(bas, g);
    if (i < 0) continue;
    while (d.length <= i) d.push(0);
    d[i] = Number(harita.get(g).toPrecision(6));
  }
  return { bas, d };
}

export function ac(s) {
  const h = new Map();
  if (!s?.bas || !Array.isArray(s.d)) return h;
  s.d.forEach((v, i) => {
    if (v > 0) h.set(iso(msn(s.bas) + (Math.floor(i / 5) * 7 + (i % 5)) * GUN), v);
  });
  return h;
}

/**
 * Tek günlük sıçrama ya da birim karışması (TL/kg yerine TL/g, eski TL) yakalanır: komşu iki değerin ikisinden de
 * 1,6 kattan fazla ayrılan tek gün atılır.
 */
export function aykiriAt(harita) {
  const g = [...harita.keys()].sort();
  const uzak = (a, b) => Math.max(a / b, b / a) > 1.6;
  const atilan = g.filter((x, i) => i > 0 && i < g.length - 1 && uzak(harita.get(x), harita.get(g[i - 1])) && uzak(harita.get(x), harita.get(g[i + 1])));
  for (const x of atilan) harita.delete(x);
  return atilan;
}

async function evds(taban, anahtar, kod, bas, bit) {
  const url = `${taban}series=${encodeURIComponent(kod)}&startDate=${evdsGun(bas)}&endDate=${evdsGun(bit)}&type=json`;
  for (let deneme = 0; ; deneme++) {
    try {
      const y = await fetch(url, { headers: { key: anahtar }, signal: AbortSignal.timeout(30_000) });
      const metin = await y.text();
      if (!y.ok) throw new Error(`HTTP ${y.status}`);
      const sonuc = [];
      for (const x of JSON.parse(metin).items ?? []) {
        const p = String(x.Tarih ?? '').split('-');
        const v = Number(x[kod.replaceAll('.', '_')]);
        if (p.length === 3 && Number.isFinite(v) && v > 0) sonuc.push([p[0].length === 4 ? p.join('-') : p.reverse().join('-'), v]);
      }
      return sonuc;
    } catch (e) {
      if (deneme >= 3) throw new Error(`${kod} ${bas}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 2000 * (deneme + 1)));
    }
  }
}

export async function uret({ taban, anahtar, onceki, maden, bugun = iso(Date.now()) }) {
  const hatalar = [];
  const h = {};
  for (const [ad, s] of Object.entries(SERILER)) {
    h[ad] = ac(onceki?.seriler?.[ad]);
    // Önceki dosya serinin başına kadar gidiyorsa yalnız son günler çekilir; gitmiyorsa hepsi yeniden
    const ilk = [...h[ad].keys()].sort()[0];
    const dolu = h[ad].size > 500 && msn(ilk) - msn(s.parcalar[0][1]) < 30 * GUN;
    for (const [kod, bas, son] of s.parcalar) {
      const bitis = son ?? bugun;
      let t = dolu ? iso(Math.max(msn(bas), msn(bugun) - 60 * GUN)) : bas;
      // İkişer yıllık parçalar: tek istekte satır sınırına takılmasın
      while (t <= bitis) {
        const b = iso(Math.min(msn(t) + 730 * GUN, msn(bitis)));
        try {
          for (const [g, v] of await evds(taban, anahtar, kod, t, b)) {
            // Döviz serileri 2005 öncesinde eski lirayla gelir (1.000.000 eski lira = 1 lira)
            const x = v / s.bol / (g < '2005-01-01' && v / s.bol > 10_000 ? 1e6 : 1);
            if (x >= s.aralik[0] && x <= s.aralik[1]) h[ad].set(g, x);
          }
        } catch (e) {
          hatalar.push(e.message);
        }
        t = iso(msn(b) + GUN);
      }
    }
  }
  // Son iki yıl: güncel fiyatla aynı kaynak (ons x dolar kuru). Kur tatilde yoksa önceki günün kuru.
  for (const [ad, s] of Object.entries(SERILER)) {
    for (const x of (s.sembol && maden?.[s.sembol]) || []) {
      let kur;
      for (let i = 0; i < 7 && !kur; i++) kur = h.dolar.get(iso(msn(x.t) - i * GUN));
      if (kur) h[ad].set(x.t, (x.k * kur) / ONS);
    }
    const atilan = aykiriAt(h[ad]);
    if (atilan.length) hatalar.push(`${ad}: ${atilan.length} aykırı gün atıldı (${atilan.slice(0, 5).join(', ')})`);
  }
  const seriler = {};
  for (const ad of Object.keys(SERILER)) {
    const s = sikistir(h[ad]);
    if (s) seriler[ad] = s;
    else hatalar.push(`${ad}: veri yok`);
  }
  return { uretim: new Date().toISOString(), seriler, hatalar };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const klasor = dirname(fileURLToPath(import.meta.url));
  const anahtar = process.env.EVDS_API_KEY;
  if (!anahtar) throw new Error('EVDS_API_KEY tanımlı değil');
  const ayar = JSON.parse(await readFile(join(klasor, 'seriler.json'), 'utf8'));
  let onceki = null;
  if (process.env.ONCEKI_GECMIS_URL) {
    try {
      const y = await fetch(process.env.ONCEKI_GECMIS_URL, { signal: AbortSignal.timeout(20_000) });
      if (y.ok) onceki = await y.json();
    } catch (e) {
      console.warn('önceki geçmiş okunamadı:', e.message);
    }
  }
  const sonuc = await uret({ taban: process.env.EVDS_TABAN_URL || ayar.tabanUrl, anahtar, onceki, maden: await gecmisOku() });
  const hedef = process.env.GECMIS_CIKTI || join(klasor, 'gecmis.json');
  await writeFile(hedef + '.tmp', JSON.stringify(sonuc), 'utf8');
  await rename(hedef + '.tmp', hedef);
  for (const [ad, s] of Object.entries(sonuc.seriler)) console.log(ad, s.bas, s.d.length, 'gün, son', s.d.at(-1));
  if (sonuc.hatalar.length) console.warn('Hatalar:', sonuc.hatalar.join(' | '));
}
