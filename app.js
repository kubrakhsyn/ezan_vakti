(() => {
  'use strict';

  /* ---------- Ayarlar ---------- */
  const METHOD = 13; // 13 = Diyanet İşleri Başkanlığı (Türkiye)
  // Kerahat süreleri (dakika, yaklaşık). İstersen buradan değiştirebilirsin.
  const KERAHAT = { gunes: 45, istiva: 45, gurub: 45 };

  const PR = [['Fajr','İmsak'],['Sunrise','Güneş'],['Dhuhr','Öğle'],['Asr','İkindi'],['Maghrib','Akşam'],['Isha','Yatsı']];
  const HIJRI = ['Muharrem','Safer','Rebiülevvel','Rebiülahir','Cemaziyelevvel','Cemaziyelahir','Recep','Şaban','Ramazan','Şevval','Zilkade','Zilhicce'];
  const NAMAZ = ['Sabah','Öğle','İkindi','Akşam','Yatsı','Vitir']; // 6. eleman Vitir (5 vakit sayımına dahil değil)
  const FARZ = 5;

  /* ---------- Yardımcılar ---------- */
  const $ = (s) => document.querySelector(s);
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const LS = {
    get(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch { return def; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const fmtDate = (d) => d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

  /* ---------- Ortak yardımcılar (nafile, zikir, dua, oruç) ---------- */
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtShort = (k) => parseIso(k).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'short' });
  const monShort = (d) => d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });

  // Hicri ay başları (1448). Umm al-Qura takvimiyle hesaplanır; Diyanet'ten ±1 gün farklı olabilir,
  // bu yüzden sayfalarda başlangıç tarihi elle düzeltilebilir.
  const HY = 1448;
  const FALLBACK_START = { 7: '2026-12-10', 8: '2027-01-09', 9: '2027-02-08', 10: '2027-03-09' };
  const hijriCalc = (() => {
    const out = {};
    try {
      const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { year: 'numeric', month: 'numeric', day: 'numeric' });
      for (let d = new Date(2026, 10, 15); d < new Date(2027, 4, 15); d = addDays(d, 1)) {
        const o = {}; f.formatToParts(d).forEach((p) => { o[p.type] = parseInt(p.value, 10); });
        if (o.year === HY && o.day === 1 && !out[o.month]) out[o.month] = iso(d);
      }
    } catch {}
    for (const m of [7, 8, 9, 10]) if (!out[m]) out[m] = FALLBACK_START[m];
    return out;
  })();
  const AY_BASI = 'ezan_ay_basi';
  const monthStart = (m) => LS.get(AY_BASI, {})[m] || hijriCalc[m];
  const setMonthStart = (m, v) => {
    const o = LS.get(AY_BASI, {});
    if (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v !== hijriCalc[m]) o[m] = v; else delete o[m];
    LS.set(AY_BASI, o);
  };
  const monthLen = (m) => {
    const n = Math.round((parseIso(hijriCalc[m + 1]) - parseIso(hijriCalc[m])) / 864e5);
    return n === 29 || n === 30 ? n : 30;
  };

  // Açılır kart (details/summary)
  function acc(id, title, meta, body, openSet, cls = '') {
    return `<details class="acc ${cls}" data-acc="${esc(id)}"${openSet.has(id) ? ' open' : ''}><summary><span class="an">${esc(title)}</span><span class="am">${esc(meta)}</span></summary><div class="ab">${body}</div></details>`;
  }
  function trackOpen(openSet) {
    document.addEventListener('toggle', (e) => {
      const id = e.target.dataset && e.target.dataset.acc; if (!id) return;
      if (e.target.open) openSet.add(id); else openSet.delete(id);
    }, true);
  }
  const logMeta = (list, unit) => list.length ? `${list.reduce((s, e) => s + e.n, 0)} ${unit} · ${list.length} kez` : 'kayıt yok';
  function logBody(id, list, unit, def) {
    const rows = list.slice().sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0)).map((e) =>
      `<div class="entry"><span>${esc(fmtShort(e.d))}</span><b>${e.n} ${unit}</b><button type="button" class="x" data-del="${esc(id)}" data-eid="${e.id}">Sil</button></div>`
    ).join('') || '<p class="knote">Henüz kayıt yok.</p>';
    return `<form class="logform" data-id="${esc(id)}"><input type="date" name="d" value="${iso(new Date())}" required>` +
      `<input type="number" name="n" min="1" inputmode="numeric" value="${def}" required aria-label="${unit}"><button class="btn">Ekle</button></form>` +
      `<div class="entries">${rows}</div>`;
  }
  function wireLogs(getLog, save, rerender) {
    document.addEventListener('submit', (e) => {
      const f = e.target.closest('.logform'); if (!f) return;
      e.preventDefault();
      const d = f.elements.d.value, n = parseInt(f.elements.n.value, 10);
      if (!d || !(n > 0)) return;
      const log = getLog(); (log[f.dataset.id] = log[f.dataset.id] || []).push({ id: uid(), d, n });
      save(); rerender();
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-eid]'); if (!b) return;
      const log = getLog(); log[b.dataset.del] = (log[b.dataset.del] || []).filter((x) => x.id !== b.dataset.eid);
      save(); rerender();
    });
  }

  /* ---------- Servis çalışanı (çevrimdışı) ---------- */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }

  const page = document.body.dataset.page;
  $('#date').textContent = fmtDate(new Date());

  const wrapEl = $('.wrap');
  if (wrapEl) { const v = document.createElement('p'); v.className = 'status'; v.textContent = 'Sürüm v4'; wrapEl.appendChild(v); }
  ({ home: initHome, track: initTrack, nafile: initNafile, zikir: initZikir, dua: initDua, oruc: initOruc }[page] || initTrack)();

  /* =====================================================
     ANA SAYFA: ezan vakitleri
     ===================================================== */
  function initHome() {
    let cities = LS.get('ezan_cities', []);
    let active = LS.get('ezan_active', null);
    let cache = LS.get('ezan_cache', {});
    let T = null;            // bugünün vakitleri
    let shownDate = '';
    let timer = null;

    const cityKey = (c) => `${c.name}|${c.country}`;
    const activeCity = () => cities.find((c) => cityKey(c) === active) || cities[0] || null;
    const saveCache = () => LS.set('ezan_cache', cache);

    function prune() {
      const limit = iso(addDays(new Date(), -3));
      for (const k of Object.keys(cache)) {
        for (const d of Object.keys(cache[k])) if (d < limit) delete cache[k][d];
      }
    }

    async function fetchMonth(city, y, m) {
      const url = `https://api.aladhan.com/v1/calendarByCity/${y}/${m}?city=${encodeURIComponent(city.name)}&country=${encodeURIComponent(city.country)}&method=${METHOD}`;
      const r = await fetch(url);
      if (!r.ok) throw new Error('http');
      const j = await r.json();
      if (j.code !== 200 || !Array.isArray(j.data)) throw new Error('data');
      const key = cityKey(city);
      cache[key] = cache[key] || {};
      for (const it of j.data) {
        const [dd, mm, yy] = it.date.gregorian.date.split('-');
        const o = {};
        for (const [k] of PR) o[k] = String(it.timings[k]).slice(0, 5);
        const h = it.date.hijri;
        o.hijri = `${parseInt(h.day, 10)} ${HIJRI[Number(h.month.number) - 1]} ${h.year}`;
        cache[key][`${yy}-${mm}-${dd}`] = o;
      }
      prune();
      saveCache();
    }

    // Verilen gün önbellekte yoksa, o ayın tamamını bir kerede çeker.
    async function ensure(city, d) {
      const key = cityKey(city);
      if (cache[key] && cache[key][iso(d)]) return true;
      if (!navigator.onLine) return false;
      try { await fetchMonth(city, d.getFullYear(), d.getMonth() + 1); } catch { return false; }
      return !!(cache[key] && cache[key][iso(d)]);
    }

    const toDate = (base, hhmm, addMin = 0) => {
      const [h, m] = hhmm.split(':').map(Number);
      const d = new Date(base); d.setHours(h, m + addMin, 0, 0); return d;
    };
    const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

    /* ---- Çizim ---- */
    function renderChips() {
      const ac = activeCity();
      $('#chips').innerHTML =
        cities.map((c) => `<button class="chip ${ac && cityKey(c) === cityKey(ac) ? 'active' : ''}" data-k="${esc(cityKey(c))}">${esc(c.name)}</button>`).join('') +
        `<button class="chip add" id="addChip">＋ Şehir</button>`;
    }

    async function render() {
      clearInterval(timer);
      const now = new Date();
      shownDate = iso(now);
      $('#date').textContent = fmtDate(now);
      renderChips();

      const city = activeCity();
      ['hero', 'times', 'kerahat', 'empty'].forEach((id) => $('#' + id).hidden = true);
      $('#status').innerHTML = '';

      if (!city) {
        $('#emptyMsg').textContent = 'Başlamak için bir şehir ekle.';
        $('#empty').hidden = false;
        $('#hijri').textContent = '';
        return;
      }

      const ok = await ensure(city, now);
      ensure(city, addDays(now, 1)); // yarının imsak vakti için (ay sonunda gerekli)
      T = cache[cityKey(city)] && cache[cityKey(city)][iso(now)];

      if (!ok || !T) {
        $('#emptyMsg').textContent = navigator.onLine
          ? 'Vakitler alınamadı. Şehir adını kontrol et ya da biraz sonra tekrar dene.'
          : 'İnternet yok ve bu gün için kayıtlı veri bulunamadı. Bir kere internete bağlanman yeterli.';
        $('#emptyBtn').textContent = 'Tekrar dene';
        $('#empty').hidden = false;
        $('#hijri').textContent = '';
        return;
      }

      $('#hijri').textContent = T.hijri || '';
      $('#times').innerHTML = PR.map(([k, n]) =>
        `<div class="row ${k === 'Sunrise' ? 'minor' : ''}" data-k="${k}"><span class="n">${n}</span><span class="t">${T[k]}</span></div>`
      ).join('');

      const dh = toDate(now, T.Dhuhr), mg = toDate(now, T.Maghrib), sr = toDate(now, T.Sunrise);
      const ranges = [
        { n: 'Güneş doğarken', a: sr, b: toDate(now, T.Sunrise, KERAHAT.gunes) },
        { n: 'Öğleye doğru (istiva)', a: toDate(now, T.Dhuhr, -KERAHAT.istiva), b: dh },
        { n: 'Güneş batarken', a: toDate(now, T.Maghrib, -KERAHAT.gurub), b: mg }
      ];
      $('#kerahat').innerHTML = `<h3>Kerahat vakitleri <small>(yaklaşık)</small></h3>` +
        ranges.map((r, i) => `<div class="krow" data-i="${i}"><span>${r.n}</span><span class="t">${hm(r.a)} – ${hm(r.b)}</span></div>`).join('') +
        `<p class="knote">Bu vakitlerde nafile namaz kılınmaz.</p>`;
      render.ranges = ranges;

      ['hero', 'times', 'kerahat'].forEach((id) => $('#' + id).hidden = false);
      const age = LS.get('ezan_last_fetch_' + cityKey(city), null);
      $('#status').innerHTML = `${esc(city.name)} · Diyanet hesaplaması · çevrimdışı çalışır · <a href="#" id="refresh">yenile</a>`;
      tick();
      timer = setInterval(tick, 1000);
    }

    function tick() {
      const now = new Date();
      if (iso(now) !== shownDate) { render(); return; }
      const city = activeCity();
      const ev = PR.map(([k, n]) => ({ k, n, d: toDate(now, T[k]) }));
      let next = ev.find((e) => e.d > now);
      if (!next) {
        const tt = cache[cityKey(city)] && cache[cityKey(city)][iso(addDays(now, 1))];
        if (tt) next = { k: 'Fajr', n: 'İmsak', d: toDate(addDays(now, 1), tt.Fajr) };
      }
      const cur = [...ev].reverse().find((e) => e.d <= now);

      if (next) {
        const s = Math.max(0, Math.floor((next.d - now) / 1000));
        const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
        $('#heroName').textContent = next.n;
        $('#heroTime').textContent = hm(next.d);
        $('#heroCount').textContent = `${pad(h)}:${pad(m)}:${pad(sec)} kaldı`;
      } else {
        $('#heroName').textContent = 'Yarın imsak';
        $('#heroTime').textContent = '--:--';
        $('#heroCount').textContent = 'Yarının verisi için bir kere internete bağlan';
      }
      document.querySelectorAll('#times .row').forEach((r) => {
        r.classList.toggle('now', !!cur && r.dataset.k === cur.k);
        r.classList.toggle('next', !!next && next.k === r.dataset.k && next.d.getDate() === now.getDate());
      });
      (render.ranges || []).forEach((r, i) => {
        const el = document.querySelector(`.krow[data-i="${i}"]`);
        if (el) el.classList.toggle('on', now >= r.a && now < r.b);
      });
    }

    /* ---- Şehir yönetimi ---- */
    const dlg = $('#cityDlg');
    function renderCityList() {
      $('#cityList').innerHTML = cities.length
        ? cities.map((c) => `<li><span>${esc(c.name)} <small>${esc(c.country)}</small></span><button type="button" data-del="${esc(cityKey(c))}">Sil</button></li>`).join('')
        : '<li><small>Henüz şehir yok.</small></li>';
    }
    function openDlg() { renderCityList(); $('#cityMsg').textContent = ''; dlg.showModal(); }

    $('#cityClose').addEventListener('click', () => dlg.close());
    $('#cityList').addEventListener('click', (e) => {
      const k = e.target.dataset.del; if (!k) return;
      cities = cities.filter((c) => cityKey(c) !== k);
      delete cache[k]; saveCache();
      if (active === k) active = cities[0] ? cityKey(cities[0]) : null;
      LS.set('ezan_cities', cities); LS.set('ezan_active', active);
      renderCityList(); render();
    });
    $('#cityForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#cityName').value.trim();
      const country = $('#cityCountry').value.trim() || 'Turkey';
      if (!name) return;
      const city = { name, country };
      $('#cityMsg').textContent = 'Vakitler alınıyor…';
      $('#cityAdd').disabled = true;
      try {
        const n = new Date();
        await fetchMonth(city, n.getFullYear(), n.getMonth() + 1);
      } catch {
        $('#cityMsg').textContent = navigator.onLine
          ? 'Şehir bulunamadı. Adı İngilizce/ASCII yazmayı dene (örn. Istanbul, Izmir).'
          : 'İnternet yok. Şehir eklemek için bağlanman gerek.';
        $('#cityAdd').disabled = false;
        return;
      }
      $('#cityAdd').disabled = false;
      if (!cities.some((c) => cityKey(c) === cityKey(city))) cities.push(city);
      active = cityKey(city);
      LS.set('ezan_cities', cities); LS.set('ezan_active', active);
      $('#cityName').value = '';
      dlg.close();
      render();
    });

    $('#chips').addEventListener('click', (e) => {
      if (e.target.id === 'addChip') return openDlg();
      const k = e.target.dataset.k; if (!k) return;
      active = k; LS.set('ezan_active', active); render();
    });
    $('#emptyBtn').addEventListener('click', () => {
      if (!activeCity()) openDlg(); else render();
    });
    document.addEventListener('click', async (e) => {
      if (e.target.id !== 'refresh') return;
      e.preventDefault();
      const city = activeCity(); if (!city) return;
      if (!navigator.onLine) { $('#status').textContent = 'İnternet yok, kayıtlı veri kullanılıyor.'; return; }
      $('#status').textContent = 'Yenileniyor…';
      try { const n = new Date(); await fetchMonth(city, n.getFullYear(), n.getMonth() + 1); } catch {}
      render();
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && T && iso(new Date()) !== shownDate) render(); });

    render();
  }

  /* =====================================================
     TAKİP SAYFASI: kılınan namazlar
     ===================================================== */
  function initTrack() {
    let log = LS.get('ezan_kilinan', {});   // { "2026-11-04": [sabah,öğle,ikindi,akşam,yatsı,vitir] }
    let days = 30;

    const get = (k) => { const a = (log[k] || []).slice(0, 6); while (a.length < 6) a.push(false); return a; };
    const count = (k) => get(k).slice(0, FARZ).filter(Boolean).length; // sadece 5 vakit

    function toggle(k, i) {
      const a = [...get(k)]; a[i] = !a[i];
      if (a.some(Boolean)) log[k] = a; else delete log[k];
      LS.set('ezan_kilinan', log);
      render();
    }

    function label(i, d) {
      if (i === 0) return 'Bugün';
      if (i === 1) return 'Dün';
      return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', weekday: 'short' });
    }

    function render() {
      const today = new Date(), tk = iso(today);
      $('#date').textContent = fmtDate(today);

      // Bugün
      const t = get(tk);
      $('#today').innerHTML =
        `<div class="today-title"><b>Bugün</b><span>${count(tk)}/5 vakit</span></div>` +
        `<div class="prayers">` + NAMAZ.map((n, i) =>
          `<button class="pray ${t[i] ? 'done' : ''}" data-k="${tk}" data-i="${i}"><div class="c">✓</div>${n}</button>`
        ).join('') + `</div>`;

      // İstatistik
      let week = 0;
      for (let i = 0; i < 7; i++) week += count(iso(addDays(today, -i)));
      let streak = 0, i0 = count(tk) === 5 ? 0 : 1;
      for (let i = i0; i < 3650; i++) { if (count(iso(addDays(today, -i))) === 5) streak++; else break; }
      const total = Object.values(log).reduce((s, a) => s + a.slice(0, FARZ).filter(Boolean).length, 0);
      const vitir = Object.values(log).reduce((s, a) => s + (a[5] ? 1 : 0), 0);
      $('#stats').innerHTML =
        `<div><b>${week}/35</b><span>Son 7 gün</span></div>` +
        `<div><b>${streak}</b><span>Tam gün serisi</span></div>` +
        `<div><b>${total}</b><span>Toplam vakit</span></div>` +
        `<div><b>${vitir}</b><span>Vitir</span></div>`;

      // Geçmiş
      let html = `<div class="hhead"><div class="dots">${NAMAZ.map((n) => `<span>${n.slice(0, 2)}</span>`).join('')}</div><span style="width:30px"></span></div>`;
      for (let i = 1; i <= days; i++) {
        const d = addDays(today, -i), k = iso(d), a = get(k);
        html += `<div class="hrow"><span class="d">${label(i, d)}</span><div class="dots">` +
          a.map((v, j) => `<button class="dot ${v ? 'done' : ''}" data-k="${k}" data-i="${j}" aria-label="${NAMAZ[j]}">✓</button>`).join('') +
          `</div><span class="k">${count(k)}/5</span></div>`;
      }
      $('#history').innerHTML = html;
      $('#moreBtn').hidden = days >= 365;
    }

    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-k][data-i]'); if (!b) return;
      toggle(b.dataset.k, Number(b.dataset.i));
    });
    $('#moreBtn').addEventListener('click', () => { days = Math.min(365, days + 30); render(); });

    $('#exportBtn').addEventListener('click', async () => {
      const txt = JSON.stringify(log);
      try { await navigator.clipboard.writeText(txt); $('#status').textContent = 'Yedek panoya kopyalandı. Notlar gibi bir yere yapıştırıp sakla.'; }
      catch { window.prompt('Yedeği kopyala:', txt); }
    });
    $('#importBtn').addEventListener('click', () => {
      const txt = window.prompt('Yedeği buraya yapıştır:');
      if (!txt) return;
      try {
        const data = JSON.parse(txt);
        for (const [k, v] of Object.entries(data)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Array.isArray(v) && (v.length === 5 || v.length === 6)) { const a = v.map(Boolean); while (a.length < 6) a.push(false); log[k] = a; }
        LS.set('ezan_kilinan', log); render();
        $('#status').textContent = 'Yedek yüklendi.';
      } catch { $('#status').textContent = 'Yedek okunamadı.'; }
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });

    render();
  }

  /* =====================================================
     NAFİLE NAMAZLAR
     ===================================================== */
  function initNafile() {
    const ITEMS = [['teheccud', 'Teheccüd', 2], ['kusluk', 'Kuşluk (Duha)', 2], ['evvabin', 'Evvabin', 6], ['teravih', 'Teravih'],
      ['hacet', 'Hacet', 2], ['tovbe', 'Tövbe', 2], ['istihare', 'İstihare', 2], ['sukur', 'Şükür', 2]]; // son sayı: varsayılan rekat
    const TKEY = 'ezan_teravih_' + HY;
    let log = LS.get('ezan_nafile', {});
    let ter = LS.get(TKEY, { n: {}, k: false });
    const open = new Set();
    const saveLog = () => LS.set('ezan_nafile', log);
    const saveTer = () => LS.set(TKEY, ter);
    const nightDate = (N) => addDays(parseIso(monthStart(9)), N - 2); // 1. gece = ilk orucun bir önceki akşamı

    function teravihHtml() {
      const L = monthLen(9);
      const cells = Array.from({ length: 30 }, (_, i) => {
        const N = i + 1;
        return `<button class="night ${ter.n[N] ? 'done' : ''} ${N === 27 ? 'kadir' : ''} ${N > L ? 'maybe' : ''}" data-night="${N}"><b>${N}</b><small>${monShort(nightDate(N))}</small></button>`;
      }).join('');
      const kd = nightDate(27).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
      const kadir = acc('kadir', '★ Kadir Gecesi', ter.k ? 'ihya edildi' : '',
        `<p class="ktext">Ramazan'ın 27. gecesi: <b>${esc(kd)} akşamı</b>. Çoğunlukla 27. gece kabul edilir; son on gecenin tek gecelerini de değerlendirmek isteyebilirsin. Kesin tarih için Diyanet takvimine bak.</p>` +
        `<button class="btn ${ter.k ? '' : 'ghost'} wide" data-kadir>${ter.k ? '✓ İhya ettim' : 'İhya ettim olarak işaretle'}</button>`, open, 'sub');
      return `<label class="startrow">Ramazan ${HY} · 1. gün<input type="date" class="startin" id="ramStart" value="${esc(monthStart(9))}"></label>` +
        `<p class="knote" style="margin:0 0 4px">1. gece, ilk orucun bir önceki akşamıdır. Kıldığın geceye dokun.</p>` +
        `<div class="nights">${cells}</div>` + kadir;
    }

    function render() {
      const cnt = Object.values(ter.n).filter(Boolean).length;
      $('#list').innerHTML = ITEMS.map(([id, name, def]) => {
        if (id === 'teravih') return acc(id, name, `${cnt}/30 gece`, teravihHtml(), open);
        const list = log[id] || [];
        return acc(id, name, logMeta(list, 'rekat'), logBody(id, list, 'rekat', def), open);
      }).join('');
    }

    trackOpen(open);
    wireLogs(() => log, saveLog, render);
    document.addEventListener('click', (e) => {
      const nb = e.target.closest('[data-night]');
      if (nb) { const N = nb.dataset.night; if (ter.n[N]) delete ter.n[N]; else ter.n[N] = true; saveTer(); render(); return; }
      if (e.target.closest('[data-kadir]')) { ter.k = !ter.k; saveTer(); render(); }
    });
    document.addEventListener('change', (e) => {
      if (e.target.id === 'ramStart') { setMonthStart(9, e.target.value); render(); }
    });
    render();
  }

  /* =====================================================
     ZİKİR / TESBİH
     ===================================================== */
  function initZikir() {
    let list = LS.get('ezan_zikir_list', []);
    let log = LS.get('ezan_zikir_log', {});
    const open = new Set();
    const saveList = () => LS.set('ezan_zikir_list', list);
    const saveLog = () => LS.set('ezan_zikir_log', log);

    function render() {
      $('#list').innerHTML = list.length
        ? list.map((z) => {
            const l = log[z.id] || [];
            return acc(z.id, z.name, logMeta(l, 'adet'),
              logBody(z.id, l, 'adet', 33) + `<button type="button" class="btn ghost wide delz" data-zdel="${esc(z.id)}">Bu zikri sil</button>`, open);
          }).join('')
        : '<section class="card empty"><p>Henüz zikir yok. Yukarıya bir zikir adı yazıp ekle.</p></section>';
    }

    trackOpen(open);
    wireLogs(() => log, saveLog, render);
    $('#zForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('#zName').value.trim(); if (!name) return;
      const z = { id: uid(), name };
      list.push(z); open.add(z.id); saveList();
      $('#zName').value = '';
      render();
    });
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-zdel]'); if (!b) return;
      const z = list.find((x) => x.id === b.dataset.zdel); if (!z) return;
      if (!window.confirm(`"${z.name}" ve bu zikrin tüm kayıtları silinsin mi?`)) return;
      list = list.filter((x) => x.id !== z.id); delete log[z.id]; open.delete(z.id);
      saveList(); saveLog(); render();
    });
    render();
  }

  /* =====================================================
     DUALAR
     ===================================================== */
  function initDua() {
    let list = LS.get('ezan_dualar', []);   // [{id, t: başlık, x: metin}]
    let editId = null;
    const save = () => LS.set('ezan_dualar', list);

    function resetForm() {
      editId = null;
      $('#duaForm').reset();
      $('#duaSave').textContent = 'Kaydet';
      $('#duaCancel').hidden = true;
    }

    function render() {
      $('#list').innerHTML = list.length
        ? list.map((d) =>
            `<article class="card dua">${d.t ? `<h3>${esc(d.t)}</h3>` : ''}<p dir="auto">${esc(d.x)}</p>` +
            `<div class="dua-actions"><button type="button" class="lnk" data-edit="${d.id}">Düzenle</button><button type="button" class="lnk warn" data-dd="${d.id}">Sil</button></div></article>`
          ).join('')
        : '<section class="card empty"><p>Henüz dua eklemedin. Beğendiğin bir duayı yukarıdan ekleyebilirsin.</p></section>';
    }

    $('#duaForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const t = $('#duaTitle').value.trim(), x = $('#duaText').value.trim();
      if (!x) return;
      if (editId) { const it = list.find((a) => a.id === editId); if (it) { it.t = t; it.x = x; } }
      else list.unshift({ id: uid(), t, x });
      save(); resetForm(); render();
    });
    $('#duaCancel').addEventListener('click', resetForm);
    document.addEventListener('click', (e) => {
      const ed = e.target.closest('[data-edit]');
      if (ed) {
        const it = list.find((a) => a.id === ed.dataset.edit); if (!it) return;
        editId = it.id; $('#duaTitle').value = it.t || ''; $('#duaText').value = it.x;
        $('#duaSave').textContent = 'Güncelle'; $('#duaCancel').hidden = false;
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      const dd = e.target.closest('[data-dd]');
      if (dd) {
        if (!window.confirm('Bu dua silinsin mi?')) return;
        list = list.filter((a) => a.id !== dd.dataset.dd);
        if (editId === dd.dataset.dd) resetForm();
        save(); render();
      }
    });
    render();
  }

  /* =====================================================
     NAFİLE ORUÇ
     ===================================================== */
  function initOruc() {
    let fast = LS.get('ezan_oruc', {});   // { "2026-12-14": true }
    const MONTHS = [7, 8, 9];
    const WD = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
    $('.hijri').textContent = `Nafile oruç · ${HY}`;

    function render() {
      const todayK = iso(new Date());
      $('#months').innerHTML = MONTHS.map((m) => {
        const s = parseIso(monthStart(m)), L = monthLen(m);
        const off = (s.getDay() + 6) % 7;
        let cells = '<span></span>'.repeat(off), n = 0;
        for (let i = 0; i < 30; i++) {
          const d = addDays(s, i), k = iso(d);
          if (fast[k]) n++;
          const mo = (i === 0 || d.getDate() === 1) ? `<span class="mo">${esc(d.toLocaleDateString('tr-TR', { month: 'short' }))}</span>` : '';
          cells += `<button class="cal ${fast[k] ? 'done' : ''} ${k === todayK ? 'today' : ''} ${i + 1 > L ? 'maybe' : ''}" data-fd="${k}">${mo}<span class="g">${d.getDate()}</span><span class="h">${i + 1}</span></button>`;
        }
        return `<section class="card"><div class="mhead"><b>${HIJRI[m - 1]} ${HY}</b><span>${n} gün tutuldu</span></div>` +
          `<label class="startrow">1. gün<input type="date" class="startin" data-m="${m}" value="${esc(monthStart(m))}"></label>` +
          `<div class="calhead">${WD.map((w) => `<span>${w}</span>`).join('')}</div><div class="calgrid">${cells}</div></section>`;
      }).join('');
    }

    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-fd]'); if (!b) return;
      const k = b.dataset.fd;
      if (fast[k]) delete fast[k]; else fast[k] = true;
      LS.set('ezan_oruc', fast); render();
    });
    document.addEventListener('change', (e) => {
      if (!e.target.classList.contains('startin')) return;
      setMonthStart(Number(e.target.dataset.m), e.target.value); render();
    });
    render();
  }
})();
