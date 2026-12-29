{
const $ = i => document.getElementById(i);
/* 예비 프로그램이 이 PC에서 띄운 창이면 크롬 인쇄 대신 프린터로 바로 보낸다 */
const NEAR = location.host === 'localhost:8123', SITE = NEAR ? 'https://ahri23.github.io/receipt-booth/' : new URL('./', location.href).href;
/* 창이 다른 창에 가려지면 크롬이 일반 타이머를 1분에 한 번으로 늦춘다. 따로 도는 시계를 쓰면 늦춰지지 않는다 */
const wait = (() => {
  try {
    const w = new Worker('tick.js'), on = new Map(); let n = 0;
    w.onmessage = e => { on.get(e.data)?.(); on.delete(e.data); };
    let bad = false; w.onerror = () => { bad = true; on.forEach(f => f()); on.clear(); };
    return ms => bad ? Booth.wait(ms) : new Promise(r => { on.set(++n, r); w.postMessage([n, ms]); });
  } catch { return Booth.wait; }
})();
/* 켜 둔 동안 PC 화면이 저절로 꺼지거나 이 창이 잠들지 않게 한다 */
const awake = () => { if (!document.hidden) navigator.wakeLock?.request('screen').catch(() => { }); };
awake(); document.addEventListener('visibilitychange', awake); navigator.locks?.request('booth', () => new Promise(() => { }));
/* 열쇠 보관: 브라우저 안에만 있고 값을 읽거나 복사할 수 없는 형태로 둔다 */
const vault = (mode, f) => new Promise((ok, no) => {
  const r = indexedDB.open('booth', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onerror = () => no(r.error);
  r.onsuccess = () => { const d = r.result, t = d.transaction('k', mode), q = f(t.objectStore('k')); t.oncomplete = () => { d.close(); ok(q.result); }; t.onerror = t.onabort = () => { d.close(); no(t.error); }; };
});
let held = null, made = false, saved = false;
async function keep(pass) {
  held = await Booth.keys(pass, ['decrypt']); Booth.hold(held);
  try { await vault('readwrite', s => s.put(held, 'k')); return true; } catch { return false; }
}
/* 긴 연결 주소를 옮기지 않아도 되게, 잠근 주소를 여기 두고 8자리 코드로만 푼다. 코드는 저장소에 없다. 사진을 여는 암호와는 다른 것이다 */
const LINK = 'pbQBqRODLfZYEytijts26k+s8Wkk+X17XrKI/tqcwfWjcFVN+itqNynmwS4fJr7d2oEVyOd5QcjCHkUHjHVu+sPNJvdpp8sKlOzpomJE5ZTN5x79xR/riNwRCrsLa7P1x+odZA==';
async function address(t) {
  if (!/^\s*[a-z0-9]{4}[-\s]?[a-z0-9]{4}\s*$/i.test(t)) return Booth.relay(t);
  try {
    const e = new TextEncoder(), all = Uint8Array.from(atob(LINK), c => c.charCodeAt(0));
    const base = await crypto.subtle.importKey('raw', e.encode(Booth.norm(t)), 'PBKDF2', false, ['deriveKey']);
    const k = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode('booth-link'), iterations: 600000 }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return Booth.relay('#r=' + new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, k, all.subarray(12))));
  } catch { return ''; }
}
let chain = Promise.resolve(), count = 0, brand = null;
const say = t => { if ($('state').textContent !== t) $('state').textContent = t; };

/* 이 PC에는 파일을 남기지 않는다. 인쇄가 끝난 영수증만 관리자의 드라이브로 보낸다 */
function sheet(bits, keep) {
  chain = chain.then(async () => {
    const raw = NEAR ? Booth.b64(Booth.pack(bits)) : '';
    const c = document.createElement('canvas'); Booth.paint(bits, c); bits.o.fill(0);
    const blob = await new Promise(r => c.toBlob(r, 'image/png')), src = URL.createObjectURL(blob), im = $('sheet');
    c.width = c.height = 0;
    try {
      if (raw) { await direct(raw, bits.h); if (keep) await store(blob, bits.kind); return; }
      im.src = src; await im.decode(); $('roll').style.height = Math.ceil(bits.h * 8 / 15) + 'px';
      await wait(100);
      const end = new Promise(r => addEventListener('afterprint', r, { once: true }));
      print(); await Promise.race([end, wait(8000)]);
      if (keep) await store(blob, bits.kind);
    } finally { im.removeAttribute('src'); URL.revokeObjectURL(src); }
  }).catch(() => say('인쇄하지 못했어요'));
  return chain;
}
/* 윈도우 드라이버를 거치지 않고, 이 PC에서 켜 둔 예비 프로그램에 점을 그대로 넘긴다 */
async function direct(data, h) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await (await fetch('/print', { method: 'POST', body: JSON.stringify({ w: 512, h, data }), credentials: 'omit' })).json();
      if (r.ok) return; say('프린터를 확인해 주세요');
    } catch { say('검은 창이 꺼졌어요. start를 다시 켜 주세요'); }
    await wait(3000);
  }
  throw new Error('direct');
}
async function store(blob, kind) {
  const u = new Uint8Array(await blob.arrayBuffer()); let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192));
  const r = await Booth.call('save', { png: btoa(t), kind }, 40000);
  $('kept').textContent = r.ok ? `드라이브에 보관한 영수증: 오늘 ${r.today}장` : '방금 영수증은 드라이브에 보관하지 못했어요';
}
/* 드라이브에서 내려받은 영수증 파일을 같은 크기로 다시 인쇄 */
async function reprint(file) {
  const b = await createImageBitmap(file), k = Object.values(Booth.KIND).some(K => K.H === b.height);
  if (b.width !== 512 || !k) return say('이 사진기에서 만든 영수증 파일이 아니에요');
  const c = document.createElement('canvas'); c.width = b.width; c.height = b.height; const x = c.getContext('2d'); x.drawImage(b, 0, 0);
  const px = x.getImageData(0, 0, b.width, b.height).data, o = new Uint8Array(b.width * b.height); for (let i = 0; i < o.length; i++) o[i] = px[i * 4] < 128 ? 1 : 0;
  sheet({ kind: '', w: b.width, h: b.height, o });
}
async function loop() {
  for (; ;) {
    if (!brand) {
      const r = await Booth.brand();
      const why = r.ok ? '연결됐어요' : r.error === 'id' ? '암호가 맞지 않아요. 아이패드에 넣은 암호와 같은지 확인해 주세요' : r.error === 'setup' ? '' : '연결하지 못했어요. 주소와 인터넷을 확인해 주세요';
      if (why && saved) $('cm').textContent = why;
      if (r.ok) { brand = r.brand; $('look').disabled = false; paintSet(r.set || {}); }
      else { say(r.error === 'setup' ? '연결 설정이 필요해요' : r.error === 'id' ? '연결 암호가 맞지 않아요' : '연결하지 못했어요. 주소와 인터넷을 확인해 주세요'); if (r.error !== 'net') $('set').open = true; await wait(3000); continue; }
    }
    const r = await Booth.call('next');
    if (!r.ok) { say(r.error === 'id' ? '연결 암호가 맞지 않아요' : '인터넷 연결을 확인해 주세요'); await wait(3000); continue; }
    say('연결됨 · 사진을 기다리는 중');
    if (r.box) {
      say('인쇄 중');
      try { const b = await Booth.unseal(r.box); await sheet(b, !b.again); count++; $('log').textContent = `이 창을 연 뒤 ${count}장 인쇄`; }
      catch { say('사진을 풀지 못했어요. 아이패드와 암호가 같은지 확인해 주세요'); await wait(4000); }
      continue;
    }
    await wait(2500);
  }
}
/* 인쇄 설정은 구글에 두고, 아이패드가 처음 화면으로 돌아올 때마다 받아 간다 */
function paintSet(v) { for (const [n, d] of [['dither', 'atkinson'], ['tone', 'normal']]) document.querySelector(`input[name=${n}][value=${v[n] || d}]`).checked = true; }
$('look').onchange = async () => {
  const pick = n => document.querySelector(`input[name=${n}]:checked`).value;
  $('sv').textContent = '저장하는 중';
  const r = await Booth.call('set', { set: { dither: pick('dither'), tone: pick('tone') } });
  $('sv').textContent = r.ok ? '저장했어요. 다음 촬영부터 적용돼요' : '저장하지 못했어요';
};
async function hints() {
  const p = Booth.norm($('pass').value), m = Booth.relay($('url').value).match(/\/s\/([\w-]+)\/exec$/);
  $('gid').value = p.length === 16 ? (await Booth.keys(p)).id : '';
  $('pad').value = m ? SITE + '#r=' + m[1] : '';
}
/* 연결하기 전에도 프린터만 먼저 시험할 수 있다. 그때는 이름과 로고 자리가 비어 있다 */
$('t1').onclick = async () => sheet(await Booth.demo('one', brand || { name: '' }));
$('t4').onclick = async () => sheet(await Booth.demo('four', brand || { name: '' }));
$('re').onclick = () => $('file').click();
$('file').onchange = async e => { for (const f of e.target.files) await reprint(f).catch(() => say('파일을 열지 못했어요')); e.target.value = ''; };
$('url').value = Booth.get('url');
$('url').oninput = $('pass').oninput = hints;
$('make').onclick = () => { $('pass').value = Booth.newPass(); made = true; hints(); };
/* 이 PC에서 처음 한 번 여는 글과, 바탕화면 바로가기에 넣는 글 */
const app = k => `cmd /c start "" ${/Edg\//.test(navigator.userAgent) ? 'msedge' : 'chrome'} --user-data-dir="%LOCALAPPDATA%\\booth" --no-first-run ${k}--app=${SITE}print.html`;
$('run').value = app(''); $('cut').value = app('--kiosk-printing '); $('pc').hidden = NEAR;
for (const i of ['gid', 'pad', 'run', 'cut']) $(i).onfocus = e => e.target.select();
$('save').onclick = async () => {
  const u = await address($('url').value), p = Booth.norm($('pass').value), no = t => { saved = false; $('cm').textContent = t; };
  if (!u) return no('연결 주소나 8자리 코드를 확인해 주세요');
  if (p.length !== 16 && (p || !held)) return no(`암호는 16자리예요. 지금은 ${p.length}자리예요`);
  $('cm').textContent = '연결하는 중';
  const ok = p ? await keep(p) : true;
  Booth.put('url', u); $('url').value = u; brand = null; saved = true;
  /* 직접 넣은 암호는 바로 지운다. 여기서 새로 만든 암호는 아이패드에 옮겨 적을 수 있게 창을 닫을 때까지만 보여 준다 */
  if (!made) { $('pass').value = ''; $('pass').placeholder = '저장돼 있어요'; }
  await hints(); if (!ok) say('저장하지 못했어요. 창을 다시 열면 암호를 또 넣어야 해요');
};
(async () => {
  try { held = await vault('readonly', s => s.get('k')) || null; } catch { }
  if (held) Booth.hold(held);
  const old = Booth.get('pass'); if (old) { if (!held) await keep(old); try { localStorage.removeItem('booth-pass'); } catch { } }
  if (held) $('pass').placeholder = '저장돼 있어요';
  hints(); loop();
})();
}
