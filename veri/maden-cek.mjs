// Altın ve gümüş (v1.49) ons fiyatını (USD) Gold-API.com'dan çeker, dolar kuruyla gram TL'ye çevirir.
//
// Gold-API.com: ücretsiz, anahtarsız. Kullanım koşulları (gold-api.com/terms) API'nin web ve mobil
// uygulamalarda dahil ticari kullanımına izin verdiğini yazar; veri "olduğu gibi" sunulur, koşullar
// değişebilir ve süreklilik garantisi yoktur. Bu yüzden çağıran taraf başarısızlığa hazırlıklı olmalıdır.
//
// Hesap: gram TL = ons fiyatı (USD) x USD/TRY ÷ 31,1034768
//
// Kullanım (anahtar gerekmez):
//   node veri/maden-cek.mjs --dene            canlı fiyatı çeker, dolar kurunu TCMB'nin günlük dosyasından alır
//   node veri/maden-cek.mjs --dene 49.37      dolar kurunu elle verir
import { fileURLToPath, pathToFileURL } from 'node:url';

export const GRAM_ONS = 31.1034768;
const TABAN = 'https://api.gold-api.com/';

// Makul aralıklar (USD/ons). Bozuk veya yanlış okunmuş yanıt kullanıcıya yanlış fiyat göstermesin.
const ARALIK = { XAU: [300, 30000], XAG: [3, 1000] };
const EN_ESKI_GUN = 3;

async function fiyatAl(taban, sembol) {
  const yanit = await fetch(`${taban}price/${sembol}`, {
    headers: { 'user-agent': 'tasarruf-pusulasi' },
    signal: AbortSignal.timeout(10_000),
  });
  if (!yanit.ok) throw new Error(`${sembol}: HTTP ${yanit.status}`);
  const j = await yanit.json();
  const fiyat = Number(j.price);
  const [alt, ust] = ARALIK[sembol];
  if (j.currency !== 'USD') throw new Error(`${sembol}: para birimi USD değil (${j.currency})`);
  if (!Number.isFinite(fiyat) || fiyat < alt || fiyat > ust) throw new Error(`${sembol}: fiyat makul aralık dışı (${j.price})`);
  const zaman = new Date(j.updatedAt);
  if (Number.isNaN(zaman.getTime())) throw new Error(`${sembol}: güncelleme zamanı geçersiz`);
  if (Date.now() - zaman.getTime() > EN_ESKI_GUN * 86_400_000) throw new Error(`${sembol}: veri ${EN_ESKI_GUN} günden eski`);
  return { onsUSD: fiyat, guncelleme: zaman.toISOString() };
}

/**
 * @param {{ usdTL: number, taban?: string }} girdi
 * @returns {Promise<{ altin: {onsUSD:number, gramTL:number, guncelleme:string}, gumus?: {onsUSD:number, gramTL:number, guncelleme:string}, gumusHata?: string }>}
 * Gümüş alınamazsa altın yine döner (gumusHata dolu olur).
 */
export async function madenGetir({ usdTL, taban = process.env.MADEN_TABAN_URL || TABAN }) {
  if (!Number.isFinite(usdTL) || usdTL < 1 || usdTL > 10000) throw new Error(`dolar kuru geçersiz: ${usdTL}`);
  const altin = await fiyatAl(taban, 'XAU');
  const gram = (onsUSD) => Math.round(((onsUSD * usdTL) / GRAM_ONS) * 100) / 100;
  const sonuc = { altin: { ...altin, gramTL: gram(altin.onsUSD) } };
  try {
    const gumus = await fiyatAl(taban, 'XAG');
    sonuc.gumus = { ...gumus, gramTL: gram(gumus.onsUSD) };
  } catch (e) {
    sonuc.gumusHata = e.message;
  }
  return sonuc;
}

async function tcmbDolar() {
  const y = await fetch('https://www.tcmb.gov.tr/kurlar/today.xml', { signal: AbortSignal.timeout(10_000) });
  const xml = await y.text();
  const blok = xml.match(/CurrencyCode="USD"[\s\S]*?<ForexSelling>([\d.]+)<\/ForexSelling>/);
  if (!blok) throw new Error('TCMB günlük dosyasında dolar bulunamadı');
  return Number(blok[1]);
}

// --- komut satırı: yalnızca bu dosya doğrudan çalıştırılırsa
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--dene')) {
    try {
      const elle = Number(process.argv[process.argv.indexOf('--dene') + 1]);
      const usd = Number.isFinite(elle) && elle > 0 ? elle : await tcmbDolar();
      const m = await madenGetir({ usdTL: usd });
      console.log(`Dolar kuru: ${usd}`);
      console.log(`Altın : ${m.altin.onsUSD} USD/ons  ->  ${m.altin.gramTL} TL/gram   (güncelleme ${m.altin.guncelleme})`);
      if (m.gumus) console.log(`Gümüş : ${m.gumus.onsUSD} USD/ons  ->  ${m.gumus.gramTL} TL/gram   (güncelleme ${m.gumus.guncelleme})`);
      else console.log(`Gümüş alınamadı: ${m.gumusHata}`);
    } catch (e) {
      console.error('Başarısız:', e.message);
      process.exitCode = 1;
    }
  } else {
    console.error('Kullanım: node veri/maden-cek.mjs --dene [DOLAR_KURU]');
    process.exitCode = 2;
  }
}
