// EVDS 3'te veri grubu ve seri kodu arar. Çıktı kısadır (kod | ad | sıklık).
//
// Kullanım:
//   node veri/seri-ara.mjs altın            adında "altın" geçen TÜM veri gruplarını listeler
//   node veri/seri-ara.mjs "tüketici fiyat" birden fazla kelime: hepsi geçmeli
//   node veri/seri-ara.mjs --grup bie_mt100h  o veri grubundaki serilerin hepsini listeler
//
// Anahtar ortam değişkeninden okunur: EVDS_API_KEY.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const klasor = dirname(fileURLToPath(import.meta.url));
const anahtar = process.env.EVDS_API_KEY;
if (!anahtar) {
  console.error('EVDS_API_KEY tanımlı değil. Yeni bir PowerShell penceresi aç ve tekrar dene.');
  process.exitCode = 2;
} else {
  process.exitCode = await calistir();
}

async function calistir() {
  const ayar = JSON.parse(await readFile(join(klasor, 'seriler.json'), 'utf8'));
  const taban = process.env.EVDS_TABAN_URL || ayar.tabanUrl;
  const args = process.argv.slice(2);

  const al = async (yol) => {
    const y = await fetch(taban + yol, { headers: { key: anahtar } });
    return { durum: y.status, metin: await y.text() };
  };
  const liste = (metin) => {
    try {
      const j = JSON.parse(metin);
      return Array.isArray(j) ? j : Array.isArray(j?.items) ? j.items : null;
    } catch {
      return null;
    }
  };
  const alan = (o, ...adaylar) => {
    for (const a of adaylar) if (o[a] != null && o[a] !== '') return String(o[a]);
    const k = Object.keys(o).find((x) => adaylar.some((a) => x.toUpperCase() === a.toUpperCase()));
    return k ? String(o[k]) : '';
  };

  // --- bir grubun serileri
  const grupIndeks = args.indexOf('--grup');
  if (grupIndeks !== -1) {
    const kod = args[grupIndeks + 1];
    if (!kod) {
      console.error('Kullanım: node veri/seri-ara.mjs --grup VERI_GRUBU_KODU');
      return 2;
    }
    const r = await al(`serieList/type=json&code=${encodeURIComponent(kod)}`);
    const seriler = r.durum === 200 ? liste(r.metin) : null;
    if (!seriler) {
      console.log(`Seri listesi alınamadı (HTTP ${r.durum}): ${r.metin.slice(0, 300)}`);
      return 1;
    }
    console.log(`${kod}: ${seriler.length} seri`);
    seriler.slice(0, 120).forEach((s) =>
      console.log(`  ${alan(s, 'SERIE_CODE')} | ${alan(s, 'SERIE_NAME')} | ${alan(s, 'FREQUENCY_STR')}`),
    );
    if (seriler.length > 120) console.log(`  ... ve ${seriler.length - 120} seri daha`);
    return 0;
  }

  // --- veri grubu arama
  const kelimeler = args.map((k) => k.toLocaleLowerCase('tr'));
  if (kelimeler.length === 0) {
    console.error('Kullanım: node veri/seri-ara.mjs ANAHTAR_KELIME   veya   --grup KOD');
    return 2;
  }
  const grup = await al('datagroups/mode=0&type=json');
  const gruplar = grup.durum === 200 ? liste(grup.metin) : null;
  if (!gruplar) {
    console.log(`Veri grupları listesi alınamadı (HTTP ${grup.durum}). Yanıtın başı:`);
    console.log(grup.metin.slice(0, 400));
    return 1;
  }
  const metinler = (o) =>
    [alan(o, 'DATAGROUP_NAME'), alan(o, 'DATAGROUP_NAME_ENG'), alan(o, 'DATAGROUP_CODE')].join(' ').toLocaleLowerCase('tr');
  const eslesen = gruplar.filter((g) => kelimeler.every((k) => metinler(g).includes(k)));
  console.log(`"${kelimeler.join(' ')}" için ${eslesen.length} veri grubu bulundu (toplam ${gruplar.length}):`);
  eslesen.forEach((g) => console.log(`  ${alan(g, 'DATAGROUP_CODE')} | ${alan(g, 'DATAGROUP_NAME')} | ${alan(g, 'FREQUENCY_STR')}`));
  console.log('\nBir grubun serilerini görmek için: node veri/seri-ara.mjs --grup GRUP_KODU');
  return 0;
}
