// Altın ve gümüşün günlük fiyat geçmişi (v1.49, Analiz ekranı için).
//
// Kaynak: Gold-API.com /history (groupBy=day). Bu uç anahtar ister: GitHub'da GOLD_API_KEY secret'ı.
// Ücretsiz anahtar saatte 10 istek verir; her çalıştırmada metal başına 3 istek (en yüksek, en düşük, ortalama) atılır.
// Günlük çubuk: yuksek = gün içi en yüksek, dusuk = gün içi en düşük, kapanis = gün ortalaması.
// Kaynak gün sonu kapanışı vermediği için kapanış yerine gün ortalaması kullanılır; trend hesabında
// (hareketli ortalamalar, ADX) bütün günler aynı yöntemle hesaplandığı için bu tutarlıdır.
//
// Geçmiş veri/maden-gecmis.json'da tutulur. Dosya boşsa (ilk çalıştırma) 2 yıl geriye gidilir,
// sonra her çalıştırmada son 14 gün yeniden çekilip dosyaya işlenir (kaçan günler kendiliğinden tamamlanır).
// Hafta sonu günleri atılır (piyasa kapalı, ince işlem).
//
// Kullanım (deneme): GOLD_API_KEY=... node veri/maden-gecmis.mjs --dene
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const klasor = dirname(fileURLToPath(import.meta.url));
const TABAN = 'https://api.gold-api.com/';
export const SEMBOLLER = ['XAU', 'XAG'];
const ILK_GUN = 730; // dosya yoksa (GitHub iş akışında her çalıştırma) 2 yıl: SMA200 + 1 yıllık grafik için en az 452 iş günü
const YENILE_GUN = 14;
const SAKLA_GUN = 800; // dosya bundan eski günleri tutmaz

async function gecmisIstek(taban, anahtar, sembol, toplama, gun) {
  const bitis = Math.floor(Date.now() / 1000);
  const url =
    `${taban}history?symbol=${sembol}&groupBy=day&aggregation=${toplama}&orderBy=asc` +
    `&startTimestamp=${bitis - gun * 86_400}&endTimestamp=${bitis}`;
  const y = await fetch(url, {
    headers: { 'x-api-key': anahtar, 'user-agent': 'tasarruf-pusulasi' },
    signal: AbortSignal.timeout(30_000),
  });
  const metin = await y.text();
  if (!y.ok) throw new Error(`${sembol} ${toplama}: HTTP ${y.status} ${metin.slice(0, 120)}`);
  let j;
  try {
    j = JSON.parse(metin);
  } catch {
    throw new Error(`${sembol} ${toplama}: JSON değil`);
  }
  if (!Array.isArray(j)) throw new Error(`${sembol} ${toplama}: beklenmeyen yanıt ${metin.slice(0, 120)}`);
  const alan = `${toplama}_price`;
  const harita = new Map();
  for (const x of j) {
    const gunStr = String(x.day ?? '').slice(0, 10);
    const v = Number(x[alan]);
    if (/^\d{4}-\d{2}-\d{2}$/.test(gunStr) && Number.isFinite(v) && v > 0) harita.set(gunStr, v);
  }
  return harita;
}

const haftaSonu = (gun) => {
  const g = new Date(gun + 'T00:00:00Z').getUTCDay();
  return g === 0 || g === 6;
};

/** Dosyadaki geçmişi okur: { XAU: [{t, y, d, k}], XAG: [...] } (eskiden yeniye, USD/ons) */
export async function gecmisOku(dosya = join(klasor, 'maden-gecmis.json')) {
  try {
    const j = JSON.parse(await readFile(dosya, 'utf8'));
    return Object.fromEntries(SEMBOLLER.map((s) => [s, Array.isArray(j[s]) ? j[s] : []]));
  } catch {
    return Object.fromEntries(SEMBOLLER.map((s) => [s, []]));
  }
}

/**
 * Geçmişi Gold-API'den günceller ve dosyaya yazar. Anahtar yoksa ya da istek başarısızsa dosyadaki eski geçmiş döner.
 * @returns {Promise<{ gecmis: Record<string, {t:string,y:number,d:number,k:number}[]>, hatalar: string[], yenilendi: boolean }>}
 */
export async function gecmisGuncelle({
  anahtar = process.env.GOLD_API_KEY,
  taban = process.env.MADEN_TABAN_URL || TABAN,
  dosya = join(klasor, 'maden-gecmis.json'),
} = {}) {
  const gecmis = await gecmisOku(dosya);
  const hatalar = [];
  if (!anahtar) return { gecmis, hatalar: ['GOLD_API_KEY yok: fiyat geçmişi güncellenmedi'], yenilendi: false };
  let yenilendi = false;
  for (const s of SEMBOLLER) {
    try {
      const gun = gecmis[s].length < 300 ? ILK_GUN : YENILE_GUN;
      const [yuksek, dusuk, ort] = [
        await gecmisIstek(taban, anahtar, s, 'max', gun),
        await gecmisIstek(taban, anahtar, s, 'min', gun),
        await gecmisIstek(taban, anahtar, s, 'avg', gun),
      ];
      const tum = new Map(gecmis[s].map((x) => [x.t, x]));
      for (const [t, k] of ort) {
        const y = yuksek.get(t), d = dusuk.get(t);
        if (y === undefined || d === undefined || haftaSonu(t)) continue;
        if (!(d <= k && k <= y)) continue; // bozuk satır
        tum.set(t, { t, y, d, k });
      }
      const sinir = new Date(Date.now() - SAKLA_GUN * 86_400_000).toISOString().slice(0, 10);
      gecmis[s] = [...tum.values()].filter((x) => x.t >= sinir).sort((a, b) => (a.t < b.t ? -1 : 1));
      yenilendi = true;
    } catch (e) {
      hatalar.push(`geçmiş ${s}: ${e.message}`);
    }
  }
  if (yenilendi) {
    await writeFile(dosya + '.tmp', JSON.stringify(gecmis), 'utf8');
    await rename(dosya + '.tmp', dosya);
  }
  return { gecmis, hatalar, yenilendi };
}

// --- komut satırı
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--dene')) {
    const r = await gecmisGuncelle();
    for (const s of SEMBOLLER) {
      const g = r.gecmis[s];
      console.log(`${s}: ${g.length} gün`, g.length ? `${g[0].t} .. ${g[g.length - 1].t}, son ${JSON.stringify(g[g.length - 1])}` : '');
    }
    if (r.hatalar.length) console.warn('Hatalar:', r.hatalar.join(' | '));
  } else {
    console.error('Kullanım: GOLD_API_KEY=... node veri/maden-gecmis.mjs --dene');
    process.exitCode = 2;
  }
}
