// TCMB EVDS 3'ten doğrulanmış serileri çekip veri/market.json üretir. Bağımlılık yok (Node 18+).
//
// Kullanım:
//   node veri/evds-cek.mjs                      doğrulanmış serileri çeker, market.json yazar
//   node veri/evds-cek.mjs --dene TP.DK.USD.S   tek bir seri kodunu dener ve son değerleri gösterir
//                                               (seriler.json'a dokunmaz; kodu doğrulamak için)
//
// API anahtarı ortam değişkeninden okunur: EVDS_API_KEY. Anahtar dosyaya yazılmaz.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { madenGetir } from './maden-cek.mjs';
import { gecmisGuncelle } from './maden-gecmis.mjs';
import { analizOzeti, gramCubuklar, trendHesapla } from './trend.mjs';
import { uzunDonemBuyume, tufe12AyOrtalama, pencereBuyume, pencereOrtalama, donemKatlari, mevduatEndeksi, seriTamamla, aylikGram } from './buyume.mjs';

const klasor = dirname(fileURLToPath(import.meta.url));
const anahtar = process.env.EVDS_API_KEY;
if (!anahtar) {
  console.error('EVDS_API_KEY tanımlı değil. Yeni bir PowerShell penceresi aç (setx sonrası gerekir) ve tekrar dene.');
  process.exit(2);
}

const ayar = JSON.parse(await readFile(join(klasor, 'seriler.json'), 'utf8'));
if (process.env.EVDS_TABAN_URL) ayar.tabanUrl = process.env.EVDS_TABAN_URL; // yalnızca yerel deneme için
const gunFormat = (d) =>
  `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
const bitis = new Date();
const baslangic = new Date(bitis.getTime() - 400 * 86_400_000);
const ms = (t) => {
  // Desteklenen biçimler: gg-aa-yyyy, aa-yyyy ve EVDS 3'ün aylık serilerde verdiği yyyy-a (örn. 2026-9)
  const p = String(t).split('-').map(Number);
  if (p.length === 3) return p[0] > 1000 ? Date.UTC(p[0], p[1] - 1, p[2]) : Date.UTC(p[2], p[1] - 1, p[0]);
  return p[0] > 1000 ? Date.UTC(p[0], p[1] - 1, 1) : Date.UTC(p[1], p[0] - 1, 1);
};

/** Bağlantı kopması ve geçici sunucu hatasında 3 kez daha dener; tek kopukluk dolar gibi bir seriyi dosyadan düşürmesin. */
async function getir(url) {
  for (let deneme = 0; ; deneme++) {
    try {
      const yanit = await fetch(url, { headers: { key: anahtar }, signal: AbortSignal.timeout(20_000) });
      if (deneme >= 3 || (yanit.status < 500 && yanit.status !== 429)) return yanit;
    } catch (e) {
      if (deneme >= 3) throw e;
    }
    await new Promise((r) => setTimeout(r, 2000 * (deneme + 1)));
  }
}

async function istek(kod, gun) {
  const bas = gun ? new Date(bitis.getTime() - gun * 86_400_000) : baslangic;
  const url =
    `${ayar.tabanUrl}series=${encodeURIComponent(kod)}` +
    `&startDate=${gunFormat(bas)}&endDate=${gunFormat(bitis)}&type=json`;
  const yanit = await getir(url);
  const metin = await yanit.text();
  if (!yanit.ok) throw new Error(`HTTP ${yanit.status}: ${metin.slice(0, 200)}`);
  try {
    return JSON.parse(metin);
  } catch {
    throw new Error(`JSON değil: ${metin.slice(0, 200)}`);
  }
}

/** Yanıttaki satırlardan (tarih, değer) çiftlerini çıkarır. Değer alanı adı seriye göre değişir. */
function satirlar(govde) {
  const items = Array.isArray(govde?.items) ? govde.items : [];
  const sonuc = [];
  for (const x of items) {
    const tarih = x.Tarih ?? x.TARIH ?? x.tarih;
    if (!tarih) continue;
    const deger = Object.entries(x)
      .filter(([k]) => !/^(tarih|unixtime)$/i.test(k))
      .map(([, v]) => Number(v))
      .find((v) => Number.isFinite(v));
    if (deger !== undefined && deger > 0) sonuc.push({ tarih, deger });
  }
  return sonuc;
}

async function seriCek(ad, s) {
  const veri = satirlar(await istek(s.kod));
  if (veri.length < 2) throw new Error(`${ad}: yeterli veri yok`);
  const son = veri[veri.length - 1];
  const hedefMs = ms(son.tarih) - 365 * 86_400_000;
  const enYakin = veri.reduce((e, x) => (Math.abs(ms(x.tarih) - hedefMs) < Math.abs(ms(e.tarih) - hedefMs) ? x : e), veri[0]);
  const bol = s.birim === 'yuzde' ? 100 : 1;
  return {
    ozet: {
      kod: s.kod,
      son: son.deger / bol,
      sonTarih: son.tarih,
      yillikDegisimYaklasik: son.deger / enYakin.deger - 1,
    },
    veri,
  };
}

// --- tek seri deneme modu
const denemeIndeks = process.argv.indexOf('--dene');
if (denemeIndeks !== -1) {
  const kod = process.argv[denemeIndeks + 1];
  if (!kod) {
    console.error('Kullanım: node veri/evds-cek.mjs --dene SERI.KODU');
    process.exitCode = 2;
  } else {
    try {
      const govde = await istek(kod);
      const veri = satirlar(govde);
      console.log(`Seri: ${kod}`);
      console.log(`Satır sayısı: ${veri.length}`);
      veri.slice(-5).forEach((x) => console.log(`  ${x.tarih}  ${x.deger}`));
      if (veri.length === 0) console.log('Ham yanıt (ilk 300 karakter):', JSON.stringify(govde).slice(0, 300));
      process.exitCode = veri.length ? 0 : 1;
    } catch (e) {
      console.error('Başarısız:', e.message);
      process.exitCode = 1;
    }
  }
} else {
  await normalMod();
}

/** Aylık seriyi (frequency=5) 1990'dan çeker; {tarih: 'yyyy-a', deger} listesi döndürür. */
async function aylikSeri(kod) {
  const url =
    `${ayar.tabanUrl}series=${encodeURIComponent(kod)}&startDate=01-01-1990&endDate=${gunFormat(new Date())}` +
    `&frequency=5&aggregationTypes=avg&type=json`;
  const yanit = await getir(url);
  const metin = await yanit.text();
  if (!yanit.ok) throw new Error(`HTTP ${yanit.status}: ${metin.slice(0, 120)}`);
  return satirlar(JSON.parse(metin));
}

// --- normal mod
async function normalMod() {
  const sonuc = { uretim: new Date().toISOString(), kaynak: 'TCMB EVDS', degerler: {}, atlananlar: [], hatalar: [] };
  const tarihceler = {};
  for (const [ad, s] of Object.entries(ayar.seriler)) {
    if (!s.kod || !s.dogrulandi) {
      sonuc.atlananlar.push(ad);
      continue;
    }
    try {
      const { ozet, veri } = await seriCek(ad, s);
      sonuc.degerler[ad] = ozet;
      tarihceler[ad] = veri;
    } catch (e) {
      sonuc.hatalar.push(`${ad}: ${e.message}`);
    }
  }

  // Uzun dönem bileşik büyüme (Q7, B18, G2): altın, dolar, TÜFE, araç son 20 yıl; konut mevcut en uzun tam yıl (2010'dan, 16 yıl).
  sonuc.uzunDonemBuyume = {};
  for (const [ad, s] of Object.entries(ayar.uzunSeriler ?? {})) {
    if (ad.startsWith('_')) continue;
    try {
      sonuc.uzunDonemBuyume[ad] = { kod: s.kod, ...uzunDonemBuyume(await aylikSeri(s.kod), s.hedefYil ?? 20) };
    } catch (e) {
      sonuc.hatalar.push(`uzun dönem büyüme ${ad}: ${e.message}`);
    }
  }


  // Akıllı öneri: son 1-10 yılın ortalamaları (hesaplanmış). Araç/konut/TÜFE bileşik artış, mevduat BRÜT aylık ortalama (stopaj uygulamada düşülür).
  try {
    const arac = await aylikSeri(ayar.uzunSeriler.arac.kod);
    const konut = await aylikSeri(ayar.uzunSeriler.konut.kod);
    const tufe = await aylikSeri(ayar.uzunSeriler.tufe.kod);
    const mev = await aylikSeri(ayar.seriler.mevduatYillik.kod);
    // Reel fiyat (fiyat / TÜFE): son 12 ay ve 13 yıllık ortalama yıllık reel artış (Akıllı öneri: eksi reel artış 13 yıllık ortalamaya doğru kapanır)
    const reel = (seri, n) => {
      const g = pencereBuyume(seri, n);
      const t = pencereBuyume(tufe, n);
      return g == null || t == null ? null : (1 + g) / (1 + t) - 1;
    };
    sonuc.reelFiyat = {
      aciklama: 'Yıllık reel artış = (1 + fiyat artışı) / (1 + TÜFE) - 1; araç: TÜİK motorlu taşıtlar, konut: TCMB konut fiyat endeksi',
      arac: { son12Ay: reel(arac, 1), ort13Yil: reel(arac, 13) },
      konut: { son12Ay: reel(konut, 1), ort13Yil: reel(konut, 13) },
    };
    sonuc.pencere = {};
    for (let n = 1; n <= 10; n++) {
      const o = { arac: pencereBuyume(arac, n), konut: pencereBuyume(konut, n), tufe: pencereBuyume(tufe, n), mevduatBrut: pencereOrtalama(mev, n, 100) };
      for (const k of Object.keys(o)) if (o[k] == null) delete o[k];
      if (Object.keys(o).length) sonuc.pencere[n] = o;
    }
  } catch (e) {
    sonuc.hatalar.push(`pencere ortalamaları: ${e.message}`);
  }

  // TCMB Piyasa Katılımcıları Anketi beklentileri (Akıllı öneri: enflasyon ve faiz beklentisi, yanılma payı tabanı).
  // Seri kodları seriler.json "beklentiSeriler"de, 21.10.2026'da doğrulandı. Değerler % olarak gelir; ondalığa çevrilir.
  try {
    const bs = ayar.beklentiSeriler ?? {};
    const son = async (ad) => {
      const v = await aylikSeri(bs[ad].kod);
      const x = v[v.length - 1];
      if (!x) throw new Error(`${ad}: veri yok`);
      return { deger: x.deger / 100, tarih: x.tarih };
    };
    const t12 = await son('tufe12Ay');
    const t24 = await son('tufe24Ay');
    const f12 = await son('faiz12Ay');
    const f24 = await son('faiz24Ay');
    const ys = await son('tufeYilSonu');
    const pf = await seriCek('politikaFaizi', { kod: bs.politikaFaiziGuncel.kod, birim: 'yuzde' });
    sonuc.beklenti = {
      kaynak: 'TCMB Piyasa Katılımcıları Anketi (EVDS TP.PKAUO) ve politika faizi (TP.APIFON4)',
      anketTarihi: t12.tarih,
      tufeYilSonu: ys.deger,
      tufe12Ay: t12.deger,
      tufe24Ay: t24.deger,
      faiz12Ay: f12.deger,
      faiz24Ay: f24.deger,
      politikaFaizi: pf.ozet.son,
      politikaFaiziTarih: pf.ozet.sonTarih,
    };
  } catch (e) {
    sonuc.hatalar.push(`beklenti: ${e.message}`);
  }

  // Kira artışı varsayımı: TÜFE 12 aylık ortalama değişimi (TBK m.344 yasal üst sınır; hesapkurdu.com ile 2026-9 için %31,49 örtüştü)
  try {
    const tk = ayar.uzunSeriler?.tufe?.kod;
    sonuc.kiraArtisi = { kod: tk, ...tufe12AyOrtalama(await aylikSeri(tk)) };
  } catch (e) {
    sonuc.hatalar.push(`kira artışı: ${e.message}`);
  }

  // Altın: güncel ons fiyatı (Gold-API.com) x dolar kuru ÷ 31,1035. EVDS'teki gram altın serisi
  // geç güncelleniyor; yalnızca bir yıl önceki değer (yıllık değişim) için kullanılır, canlı fiyat yoksa yedektir.
  const usd = sonuc.degerler.usdTL?.son;
  if (process.env.MADEN_KAYNAK === 'kapali') {
    sonuc.atlananlar.push('altın canlı fiyat (kapalı)');
  } else if (!usd) {
    sonuc.hatalar.push('maden: dolar kuru yok, gram fiyatı hesaplanamadı');
  } else {
    try {
      const m = await madenGetir({ usdTL: usd });
      const gun = (iso) => gunFormat(new Date(iso));
      const gecmis = tarihceler.gramAltinTL;
      let altinYillik;
      if (gecmis?.length) {
        const hedefMs = Date.now() - 365 * 86_400_000;
        const yakin = gecmis.reduce((e, x) => (Math.abs(ms(x.tarih) - hedefMs) < Math.abs(ms(e.tarih) - hedefMs) ? x : e), gecmis[0]);
        // Bir yıl önceki gözlem gerçekten bir yıl civarındaysa kullan (en çok 45 gün sapma)
        if (Math.abs(ms(yakin.tarih) - hedefMs) <= 45 * 86_400_000) altinYillik = m.altin.gramTL / yakin.deger - 1;
      }
      sonuc.degerler.gramAltinTL = {
        kod: 'gold-api.com XAU x USDTRY / 31.1035',
        son: m.altin.gramTL,
        sonTarih: gun(m.altin.guncelleme),
        ...(altinYillik !== undefined ? { yillikDegisimYaklasik: altinYillik } : {}),
      };
      if (m.gumus) {
        sonuc.degerler.gramGumusTL = {
          kod: 'gold-api.com XAG x USDTRY / 31.1035',
          son: m.gumus.gramTL,
          sonTarih: gun(m.gumus.guncelleme),
          onsUSD: m.gumus.onsUSD,
        };
      } else {
        sonuc.hatalar.push(`gümüş: ${m.gumusHata}`);
      }
      sonuc.degerler.gramAltinTL.onsUSD = m.altin.onsUSD;
      sonuc.kaynak = 'TCMB EVDS + Gold-API.com';
    } catch (e) {
      sonuc.hatalar.push(`maden: ${e.message} (varsa EVDS'teki eski gram altın verisi kullanıldı)`);
    }
  }

  let gramAylik = []; // günlük altın geçmişinden aylık gram ortalaması (aşağıda, dönem kıyasında kullanılır)

  // Analiz (v1.49): altın ve gümüşte teknik trend. Fiyat geçmişi Gold-API /history (GOLD_API_KEY) ile
  // veri/maden-gecmis.json'da birikir; gram TL için EVDS günlük dolar kuru (800 gün) kullanılır.
  if (process.env.MADEN_KAYNAK !== 'kapali') {
    try {
      const { gecmis, hatalar } = await gecmisGuncelle();
      sonuc.hatalar.push(...hatalar);
      const usdHarita = new Map(
        satirlar(await istek(ayar.seriler.usdTL.kod, 800)).map((x) => [new Date(ms(x.tarih)).toISOString().slice(0, 10), x.deger]),
      );
      gramAylik = aylikGram(gecmis.XAU, usdHarita);
      const analiz = {};
      for (const [ad, sembol] of [['altin', 'XAU'], ['gumus', 'XAG']]) {
        const ons = gecmis[sembol];
        const gram = analizOzeti(gramCubuklar(ons, usdHarita));
        if (!gram) continue; // 220 iş gününden az geçmiş: henüz trend yok
        const o = trendHesapla(ons.map((x) => ({ tarih: x.t, yuksek: x.y, dusuk: x.d, kapanis: x.k })));
        analiz[ad] = { gram, ons: o && { durum: o.durum, guc: o.guc, adx: o.adx, son: o.son, sonTarih: o.sonTarih } };
      }
      if (Object.keys(analiz).length) sonuc.analiz = { yontem: 'SMA50/SMA200 + 20 gün eğim + ADX(14) >= 20', ...analiz };
    } catch (e) {
      sonuc.hatalar.push(`analiz: ${e.message}`);
    }
    // Geçmiş bu çalıştırmada alınamadıysa (anahtar sınırı, ağ hatası) yayındaki önceki analiz korunur
    if (!sonuc.analiz && process.env.ONCEKI_MARKET_URL) {
      try {
        const y = await fetch(process.env.ONCEKI_MARKET_URL, { signal: AbortSignal.timeout(15_000) });
        const onceki = y.ok ? await y.json() : null;
        if (onceki?.analiz) {
          sonuc.analiz = onceki.analiz;
          sonuc.hatalar.push('analiz: bu çalıştırmada hesaplanamadı, önceki analiz kullanıldı');
        }
      } catch (e) {
        sonuc.hatalar.push(`önceki analiz: ${e.message}`);
      }
    }
  }

  // Dönem kıyası (v1.52): makaleler ve "O gün alsaydım". Bütün seriler aynı ayda başlar ve biter. Altının aylık serisi geç
  // güncellendiği için son aylar günlük altın geçmişiyle tamamlanır. Biri çekilemezse öbürleriyle devam edilir (TÜFE şart).
  try {
    const u = ayar.uzunSeriler;
    const kodlar = { tufe: u.tufe.kod, gramAltinTL: u.gramAltinTL.kod, usdTL: u.usdTL.kod, eurTL: ayar.seriler.eurTL?.kod, konut: u.konut.kod, arac: u.arac.kod, mevduat: ayar.seriler.mevduatYillik.kod };
    const seriler = {};
    for (const [ad, kod] of Object.entries(kodlar)) {
      if (!kod) continue;
      try {
        const v = await aylikSeri(kod);
        if (!v.length) throw new Error('veri yok');
        seriler[ad] = ad === 'mevduat' ? mevduatEndeksi(v) : ad === 'gramAltinTL' ? seriTamamla(v, gramAylik) : v;
      } catch (e) {
        sonuc.hatalar.push(`dönem ${ad}: ${e.message}`);
      }
    }
    if (!seriler.tufe) throw new Error('TÜFE yok');
    sonuc.donemler = donemKatlari(seriler);
  } catch (e) {
    sonuc.hatalar.push(`dönem kıyası: ${e.message}`);
  }

  if (Object.keys(sonuc.degerler).length === 0) {
    console.error('Hiç seri çekilemedi:', JSON.stringify(sonuc, null, 2));
    process.exitCode = 1;
    return;
  }

  // Yarım yazılmış dosya yayına gitmesin: önce geçici dosya, sonra yeniden adlandır.
  const hedef = process.env.EVDS_CIKTI || join(klasor, 'market.json');
  await writeFile(hedef + '.tmp', JSON.stringify(sonuc, null, 2), 'utf8');
  await rename(hedef + '.tmp', hedef);
  console.log('market.json yazıldı:', Object.keys(sonuc.degerler).join(', '));
  if (sonuc.atlananlar.length) console.warn('Atlandı:', sonuc.atlananlar.join(', '));
  if (sonuc.hatalar.length) console.warn('Hatalar:', sonuc.hatalar.join(' | '));
}
