/* 촬영 화면과 인쇄 창이 함께 쓰는 코드. 이름과 로고는 여기 없고 연결한 뒤 받아 온다. */
const Booth = (() => {
  /* 인쇄 설정: 점 찍는 방식 [가로, 세로, 몫]과 진하기. 인쇄 창에서 고른다 */
  const WHITE = .95, TONE = { light: .8, normal: .7, dark: .58 }, EVEN = { keep: .02, pull: .5, detail: 1.35, edge: .5, press: 1.45 };
  const DITHER = {
    atkinson: [8, [1, 0, 1], [2, 0, 1], [-1, 1, 1], [0, 1, 1], [1, 1, 1], [0, 2, 1]],
    floyd: [16, [1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]],
    jarvis: [48, [1, 0, 7], [2, 0, 5], [-2, 1, 3], [-1, 1, 5], [0, 1, 7], [1, 1, 5], [2, 1, 3], [-2, 2, 1], [-1, 2, 3], [0, 2, 5], [1, 2, 3], [2, 2, 1]]
  };

  /* 단위는 프린터 점(180dpi). 인쇄 폭은 512점 */
  const W = 512;
  const KIND = {
    one: { n: 1, w: 452, h: 536, H: 700, book: 572, at: [[52, 16]], demo: ['demo-0.png'] },
    four: { n: 4, take: 6, w: 222, h: 258, H: 732, book: 604, at: [[18, 28], [272, 28], [18, 296], [272, 296]], demo: ['demo-1.png', 'demo-2.png', 'demo-3.png', 'demo-4.png'] }
  };
  const FONT = '"IBM Plex Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif';

  /* 개인 계정과 학교(기관) 계정은 주소 모양이 달라서 한 가지로 맞춘다. 아이패드에서 여는 주소(#r=…)를 넣어도 알아듣는다 */
  const relay = u => {
    const t = u.replace(/\s+/g, ''), m = t.match(/^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/([\w-]+)\/exec\/?$/) || t.match(/#r=([\w-]{20,})$/);
    return m ? `https://script.google.com/macros/s/${m[1]}/exec` : '';
  };

  const wait = ms => new Promise(r => setTimeout(r, ms));
  const get = k => { try { return localStorage.getItem('booth-' + k) || ''; } catch { return ''; } };
  const put = (k, v) => { try { localStorage.setItem('booth-' + k, v); return true; } catch { return false; } };

  /* ---------- 암호 ----------
   * 연결 암호 하나에서 두 값을 만든다.
   *  - 출입 확인값: 중계 서버가 아는 값. 이것으로는 사진을 풀 수 없다.
   *  - 사진 열쇠: 아이패드와 PC 안에서만 만들어지고 밖으로 나가지 않는다.
   */
  const te = new TextEncoder();
  const norm = p => p.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const memo = {};
  async function keys(pass, use = ['encrypt', 'decrypt']) {
    const p = norm(pass), at = p + use;
    if (memo[at]) return memo[at];
    const base = await crypto.subtle.importKey('raw', te.encode(p), 'PBKDF2', false, ['deriveBits', 'deriveKey']);
    const how = salt => ({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(salt), iterations: 200000 });
    const id = new Uint8Array(await crypto.subtle.deriveBits(how('booth-id'), base, 192));
    const photo = await crypto.subtle.deriveKey(how('booth-photo'), base, { name: 'AES-GCM', length: 256 }, false, use);
    return memo[at] = { id: [...id].map(b => b.toString(16).padStart(2, '0')).join(''), photo };
  }
  /* 공용 PC의 인쇄 창은 암호를 저장하지 않는다. 확인값과, 값을 꺼내 볼 수 없는 풀기 전용 열쇠만 쥔다 */
  let held = null;
  const hold = k => { held = k || null; };
  const who = async () => held || keys(get('pass'));
  function newPass() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', out = [];
    while (out.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && out.length < 16) out.push(abc[b % 31]);
    return out.join('').replace(/(.{4})(?=.)/g, '$1-');
  }
  const b64 = u => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
  const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

  /* 한 바이트에 점 여덟 개. 1이 검은 점이고 프린터가 받는 순서와 같다 */
  function pack(bits) {
    const u = new Uint8Array(bits.w / 8 * bits.h);
    for (let i = 0; i < bits.o.length; i++) if (bits.o[i]) u[i >> 3] |= 128 >> (i & 7);
    return u;
  }
  /* 첫 바이트는 종류(1 또는 4, 추가 출력이면 +128), 나머지는 검은 점 자료 */
  async function seal(bits, pass) {
    const raw = new Uint8Array(1 + W / 8 * bits.h);
    raw[0] = (bits.kind === 'four' ? 4 : 1) + (bits.again ? 128 : 0); raw.set(pack(bits), 1);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, (await keys(pass)).photo, raw));
    const all = new Uint8Array(12 + box.length); all.set(iv); all.set(box, 12);
    return b64(all);
  }
  async function unseal(s) {
    const all = un64(s);
    const raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, (await who()).photo, all.subarray(12)));
    const again = raw[0] > 127, kind = (raw[0] & 127) === 4 ? 'four' : 'one', h = KIND[kind].H, o = new Uint8Array(W * h);
    if (raw.length !== 1 + W / 8 * h) throw new Error('size');
    for (let i = 0; i < o.length; i++) o[i] = raw[1 + (i >> 3)] & (128 >> (i & 7)) ? 1 : 0;
    return { kind, again, w: W, h, o };
  }

  /* ---------- 중계 서버 ---------- */
  async function call(act, more = {}, ms = 20000) {
    const url = get('url');
    if (relay(url) !== url || !(held || get('pass'))) return { ok: false, error: 'setup' };
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { method: 'POST', body: JSON.stringify({ act, id: (await who()).id, ...more }), signal: c.signal, referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store' });
      return await r.json();
    } catch { return { ok: false, error: 'net' }; } finally { clearTimeout(t); }
  }
  /* ---------- QR로 받기 ----------
   * 영수증을 새 열쇠로 한 번 더 잠가 임시 보관함에 두고, 열쇠는 QR 주소의 # 뒤에만 넣는다.
   * # 뒤의 값은 서버로 가지 않으므로 구글이나 깃허브는 열쇠를 알 수 없다.
   */
  const url64 = u => b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const un64url = s => un64(s.replace(/-/g, '+').replace(/_/g, '/'));
  const aes = (k, use) => crypto.subtle.importKey('raw', k, 'AES-GCM', false, [use]);
  async function share(bits) {
    const k = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), t = url64(crypto.getRandomValues(new Uint8Array(16)));
    const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aes(k, 'encrypt'), pack(bits)));
    const all = new Uint8Array(12 + box.length); all.set(iv); all.set(box, 12);
    const r = await call('share', { t, box: b64(all) });
    return r.ok ? new URL('get.html', location.href).href.split('#')[0] + '#' + [get('url').split('/')[5], t, url64(k)].join('.') : '';
  }
  async function take(hash) {
    const m = hash.match(/^#([\w-]{10,200})\.([\w-]{22})\.([\w-]{22})$/);
    if (!m) return { error: 'gone' };
    let r;
    try { r = await (await fetch(`https://script.google.com/macros/s/${m[1]}/exec`, { method: 'POST', body: JSON.stringify({ act: 'take', t: m[2] }), referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store' })).json(); } catch { return { error: 'net' }; }
    if (!r.ok || !r.box) return { error: 'gone' };
    try {
      const all = un64(r.box), raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, await aes(un64url(m[3]), 'decrypt'), all.subarray(12)));
      const h = raw.length / (W / 8), o = new Uint8Array(W * h);
      if (!Object.values(KIND).some(K => K.H === h)) throw 0;
      for (let i = 0; i < o.length; i++) o[i] = raw[i >> 3] & (128 >> (i & 7)) ? 1 : 0;
      return { bits: { w: W, h, o } };
    } catch { return { error: 'gone' }; }
  }
  async function brand() {
    const r = await call('brand');
    if (r.ok && r.brand) { put('brand', JSON.stringify(r.brand)); return r; }
    if (r.error === 'net') { try { const b = JSON.parse(get('brand')); if (b) return { ok: true, brand: b }; } catch { } }
    return r;
  }

  /* ---------- 사진을 검은 점(1)과 흰 바탕(0)으로 ----------
   * 1) 카메라 노이즈를 지우되 윤곽은 남긴다  2) 고르지 않은 빛을 펴고 얼굴 밝기를 맞춘다
   * 3) 오차 확산으로 점을 찍는다(기본은 앳킨슨)
   */
  function dots(px, w, h, set = {}) {
    const [div, ...cells] = DITHER[set.dither] || DITHER.atkinson, aim = TONE[set.tone] || TONE.normal;
    const n = w * h, g = new Float32Array(n), s = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = .299 * px[i * 4] + .587 * px[i * 4 + 1] + .114 * px[i * 4 + 2];
    const near = [], tone = new Float32Array(256);
    for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (i * i + j * j <= 10) near.push([i, j, Math.exp(-(i * i + j * j) / 9.7)]);
    for (let i = 0; i < 256; i++) tone[i] = Math.exp(-i * i / 1568);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = g[y * w + x]; let t = 0, c = 0;
      for (const [i, j, k] of near) { const X = x + i, Y = y + j; if (X < 0 || X >= w || Y < 0 || Y >= h) continue; const q = g[Y * w + X], m = k * tone[Math.abs(q - v) | 0]; t += q * m; c += m; }
      s[y * w + x] = t / c;
    }
    /* 네모 평균. 누적합을 써서 반지름이 커도 빠르다 */
    const box = (v, r) => {
      const t = new Float32Array(n), u = new Float32Array(n);
      for (let y = 0; y < h; y++) { let c = 0, m = 0; const q = y * w; for (let x = 0; x < Math.min(r, w); x++) { c += v[q + x]; m++; } for (let x = 0; x < w; x++) { if (x + r < w) { c += v[q + x + r]; m++; } if (x - r > 0) { c -= v[q + x - r - 1]; m--; } t[q + x] = c / m; } }
      for (let x = 0; x < w; x++) { let c = 0, m = 0; for (let y = 0; y < Math.min(r, h); y++) { c += t[y * w + x]; m++; } for (let y = 0; y < h; y++) { if (y + r < h) { c += t[(y + r) * w + x]; m++; } if (y - r > 0) { c -= t[(y - r - 1) * w + x]; m--; } u[y * w + x] = c / m; } }
      return u;
    };
    const span = (v, p, q) => {
      const H = new Uint32Array(1024); let min = Infinity, max = -Infinity; for (const k of v) { if (k < min) min = k; if (k > max) max = k; }
      const f = 1023 / (max - min || 1); for (const k of v) H[(k - min) * f | 0]++;
      const at = z => { let t = 0; for (let i = 0; i < 1024; i++) { t += H[i]; if (t >= n * z) return min + i / f; } return max; };
      return [at(p), at(q)];
    };
    const a = new Float32Array(n);
    let [lo, hi] = span(s, .01, .985); if (hi - lo < 50) { const m = (hi + lo) / 2; lo = m - 25; hi = m + 25; }
    for (let i = 0; i < n; i++) a[i] = Math.min(1, Math.max(0, (s[i] - lo) / (hi - lo)));
    /* 빛이 고르지 않은 자리(창이나 형광등을 등진 얼굴)를 편다. 윤곽을 넘지 않는 넓은 밝기만 가운데로 모으고 세부는 살린다 */
    const R = Math.round(w / 9), m1 = box(a, R), sq = new Float32Array(n); for (let i = 0; i < n; i++) sq[i] = a[i] * a[i];
    const m2 = box(sq, R), A = new Float32Array(n), B = new Float32Array(n);
    for (let i = 0; i < n; i++) { const v = Math.max(0, m2[i] - m1[i] * m1[i]); A[i] = v / (v + EVEN.keep); B[i] = m1[i] * (1 - A[i]); }
    const mA = box(A, R), mB = box(B, R), fine = box(a, 2);
    for (let i = 0; i < n; i++) { const base = mA[i] * a[i] + mB[i]; sq[i] = base + EVEN.pull * (.6 - base) + (a[i] - base) * EVEN.detail + (a[i] - fine[i]) * EVEN.edge; }
    [lo, hi] = span(sq, .015, WHITE);
    for (let i = 0; i < n; i++) a[i] = Math.min(1, Math.max(0, (sq[i] - lo) / (hi - lo || 1)));
    /* 얼굴이 오는 가운데 밝기를 재서 늘 비슷한 밝기로 찍히게 맞춘다 */
    const mid = []; for (let y = h * .2 | 0; y < h * .68; y += 2) for (let x = w * .25 | 0; x < w * .75; x += 2) mid.push(a[y * w + x]);
    mid.sort((x, y) => x - y); const c = Math.min(.95, Math.max(.08, mid[mid.length * .55 | 0])), gamma = Math.min(1.25, Math.max(.45, Math.log(aim) / Math.log(c)));
    /* 얼굴보다 어두운 곳(머리카락, 눈)은 조금 더 눌러 또렷하게 한다 */
    const dark = aim * .8;
    for (let i = 0; i < n; i++) { const v = Math.pow(a[i], gamma); a[i] = v < dark ? dark * Math.pow(v / dark, EVEN.press) : v; }
    const o = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
      const d = y & 1 ? -1 : 1;
      for (let k = 0; k < w; k++) {
        const x = d > 0 ? k : w - 1 - k, i = y * w + x, b = a[i] > .5 ? 1 : 0, e = (a[i] - b) / div; o[i] = b ? 0 : 1;
        for (const [dx, dy, m] of cells) { const X = x + dx * d, Y = y + dy; if (X >= 0 && X < w && Y < h) a[Y * w + X] += e * m; }
      }
    }
    return o;
  }

  /* ---------- 영수증 한 장 ---------- */
  const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`; };
  async function compose(kind, shots, brand) {
    const K = KIND[kind], H = K.H, c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true }), name = brand.name, date = today();
    try { await Promise.race([Promise.all([document.fonts.load('700 36px "IBM Plex Sans KR"', name), document.fonts.load('500 24px "IBM Plex Sans KR"', date)]), wait(2500)]); } catch { }
    const line = (d, w) => { x.lineWidth = w; x.stroke(new Path2D(d)); };
    const low = d => `M3 ${572 + d}C96 ${562 + d} 212 ${562 + d} 256 ${580 + d}C300 ${562 + d} 416 ${562 + d} 509 ${572 + d}`;
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.fillStyle = x.strokeStyle = '#000'; x.lineJoin = 'round';
    x.save(); x.translate(0, 8);
    if (kind === 'one') {
      x.fill(new Path2D('M12 0H46V572H12C5 572 0 567 0 560V12C0 5 5 0 12 0Z'));
      x.strokeStyle = x.fillStyle = '#fff'; line('M0 40H44M0 50H44', 3); x.fillRect(7, 452, 30, 50);
      x.strokeStyle = '#000'; line('M12 465H32M12 477H32M12 489H26', 3);
      line('M44 2H502C506 2 510 6 510 10V550H44', 4); line('M44 557H503M44 563H503', 2); line('M44 570H512', 4);
    } else {
      line('M256 16C212 0 96 0 3 10V572C96 562 212 562 256 580C300 562 416 562 509 572V10C416 0 300 0 256 16ZM256 16V580', 4);
      line(low(7) + low(13), 2); line('M3 570V592M509 570V592', 4); line(low(20), 4);
    }
    x.restore(); x.fillStyle = '#000';
    const y = 8 + K.book + 28;
    if (brand.a) { const w = 68, h = Math.round(w * brand.h / brand.w); x.save(); x.beginPath(); x.rect(0, y + 42 - (h >> 1), w, h); x.clip(); x.translate(0, y + 42 - (h >> 1)); x.scale(w / brand.w, h / brand.h); x.fill(new Path2D(brand.a), 'evenodd'); x.fill(new Path2D(brand.b)); x.restore(); }
    if ('letterSpacing' in x) x.letterSpacing = '-0.72px';
    x.font = '700 36px ' + FONT; x.fillText(name, 86, y + 34);
    if ('letterSpacing' in x) x.letterSpacing = '0px';
    x.font = '500 24px ' + FONT; x.fillText(date, 87, y + 74);
    const px = x.getImageData(0, 0, W, H).data, o = new Uint8Array(W * H);
    for (let i = 0; i < o.length; i++) o[i] = px[i * 4] < 128 ? 1 : 0;
    shots.forEach((s, k) => { const [X, Y] = K.at[k]; for (let j = 0; j < K.h; j++) o.set(s.subarray(j * K.w, (j + 1) * K.w), (Y + j) * W + X); });
    return { kind, w: W, h: H, o };
  }
  function paint(bits, c) {
    const im = new ImageData(bits.w, bits.h); c.width = bits.w; c.height = bits.h;
    for (let i = 0; i < bits.o.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = bits.o[i] ? 0 : 255; im.data[i * 4 + 3] = 255; }
    c.getContext('2d').putImageData(im, 0, 0);
  }
  const seen = new Map();
  function fit(c) {
    const bits = seen.get(c), w = Math.round(c.clientWidth * (devicePixelRatio || 1));
    if (!bits || !w || (c.width === w && c.dataset.ok)) return;
    const a = document.createElement('canvas'), b = document.createElement('canvas'); paint(bits, a);
    b.width = bits.w * 4; b.height = bits.h * 4; const y = b.getContext('2d'); y.imageSmoothingEnabled = false; y.drawImage(a, 0, 0, b.width, b.height);
    c.width = w; c.height = Math.round(w * bits.h / bits.w); const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(b, 0, 0, c.width, c.height);
    a.width = b.width = 0; c.dataset.ok = 1;
  }
  function view(bits, c) { if (bits) { seen.set(c, bits); c.width = bits.w; c.height = bits.h; } else { seen.delete(c); c.width = c.width; } delete c.dataset.ok; fit(c); }
  const refit = () => seen.forEach((_, c) => fit(c));
  addEventListener('resize', refit);
  /* 예시 그림으로 만든 견본 영수증 */
  async function demo(kind, brand) {
    const K = KIND[kind], shots = [];
    for (const f of K.demo) {
      const i = new Image(); i.src = f; await i.decode();
      const c = document.createElement('canvas'); c.width = K.w; c.height = K.h;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(i, 0, 0, K.w, K.h);
      const px = x.getImageData(0, 0, K.w, K.h).data, o = new Uint8Array(K.w * K.h);
      for (let j = 0; j < o.length; j++) o[j] = px[j * 4] < 128 ? 1 : 0;
      shots.push(o);
    }
    return compose(kind, shots, brand);
  }
  return { KIND, relay, wait, get, put, norm, keys, hold, newPass, b64, pack, seal, unseal, call, share, take, brand, dots, compose, paint, view, refit, demo };
})();
