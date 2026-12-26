{
const $ = i => document.getElementById(i), { wait } = Booth;
let chain = Promise.resolve(), count = 0, brand = null;
const say = t => { if ($('state').textContent !== t) $('state').textContent = t; };

/* 이 PC에는 파일을 남기지 않는다. 인쇄가 끝난 영수증만 관리자의 드라이브로 보낸다 */
function sheet(bits, keep) {
  chain = chain.then(async () => {
    const raw = Booth.get('raw') === '1' ? Booth.b64(Booth.pack(bits)) : '';
    const c = document.createElement('canvas'); Booth.paint(bits, c); bits.o.fill(0);
    const blob = await new Promise(r => c.toBlob(r, 'image/png')), src = URL.createObjectURL(blob), im = $('sheet');
    c.width = c.height = 0;
    try {
      if (raw) { await direct(raw, bits.h); if (keep) await store(blob, bits.kind); return; }
      im.src = src; await im.decode();
      $('pg').textContent = `@page{size:80mm ${Math.ceil(bits.h / 180 * 25.4) + 4}mm;margin:0}`;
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
      const r = await (await fetch('http://localhost:8123/print', { method: 'POST', body: JSON.stringify({ w: 512, h, data }), credentials: 'omit' })).json();
      if (r.ok) return; say('프린터를 확인해 주세요');
    } catch { say('바로 보내기 프로그램을 켜 주세요'); }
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
      if (r.ok) { brand = r.brand; $('t1').disabled = $('t4').disabled = $('look').disabled = false; paintSet(r.set || {}); }
      else { say(r.error === 'setup' ? '연결 설정이 필요해요' : r.error === 'id' ? '연결 암호가 맞지 않아요' : '연결하지 못했어요. 주소와 인터넷을 확인해 주세요'); if (r.error !== 'net') $('set').open = true; await wait(3000); continue; }
    }
    const r = await Booth.call('next');
    if (!r.ok) { say(r.error === 'id' ? '연결 암호가 맞지 않아요' : '인터넷 연결을 확인해 주세요'); await wait(3000); continue; }
    say('연결됨 · 사진을 기다리는 중');
    if (r.box) {
      say('인쇄 중');
      try { const b = await Booth.unseal(r.box, Booth.get('pass')); await sheet(b, !b.again); count++; $('log').textContent = `이 창을 연 뒤 ${count}장 인쇄`; }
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
  const p = Booth.norm($('pass').value), m = $('url').value.trim().match(/\/s\/([\w-]+)\/exec$/);
  $('gid').value = p.length === 16 ? (await Booth.keys(p)).id : '';
  $('pad').value = m ? new URL('./', location.href).href + '#r=' + m[1] : '';
}
$('t1').onclick = async () => sheet(await Booth.demo('one', brand));
$('t4').onclick = async () => sheet(await Booth.demo('four', brand));
$('raw').checked = Booth.get('raw') === '1'; $('raw').onchange = e => Booth.put('raw', e.target.checked ? '1' : '');
$('re').onclick = () => $('file').click();
$('file').onchange = async e => { for (const f of e.target.files) await reprint(f).catch(() => say('파일을 열지 못했어요')); e.target.value = ''; };
$('url').value = Booth.get('url'); $('pass').value = Booth.get('pass').replace(/(.{4})(?=.)/g, '$1-');
$('url').oninput = $('pass').oninput = hints;
$('make').onclick = () => { $('pass').value = Booth.newPass(); hints(); };
for (const i of ['gid', 'pad']) $(i).onfocus = e => e.target.select();
$('save').onclick = () => {
  const u = $('url').value.trim(), p = Booth.norm($('pass').value);
  if (p.length !== 16) return say('암호 16자리를 확인해 주세요');
  if (!Booth.RELAY.test(u)) return say('연결 주소를 확인해 주세요');
  Booth.put('url', u); Booth.put('pass', p); brand = null; hints(); say('저장했어요');
};
hints(); loop();
}
