{
const $ = i => document.getElementById(i), { KIND, wait } = Booth;
const trial = window.BOOTH_TRIAL; /* 연결 없이 화면만 보는 시험판 */
const FIRST = 5, NEXT = 5, IDLE = 60;
let kind = 'one', shots = [], picked = [], stream = null, busy = false, run = 0, idle = 0, bits = null, brand = null, set = {};

function show(id) {
  for (const s of ['start', 'pick', 'shoot', 'choose', 'review', 'done', 'fail', 'setup']) $(s).hidden = s !== id;
  Booth.refit(); clearTimeout(idle);
  if (['pick', 'shoot', 'choose', 'review', 'done', 'fail'].includes(id)) idle = setTimeout(goHome, IDLE * 1000);
}
function stopCam() { stream?.getTracks().forEach(t => t.stop()); stream = null; $('cam').srcObject = null; }
/* 찍은 사진은 이 창의 메모리에만 있고, 처음 화면으로 갈 때마다 덮어써서 지운다 */
function wipe() { shots.forEach(s => s.fill(0)); shots = []; picked = []; document.querySelectorAll('#grid canvas').forEach(c => Booth.view(null, c)); bits?.o.fill(0); bits = null; Booth.view(null, $('rc')); Booth.view(null, $('dc')); $('qr').hidden = true; $('qc').width = $('qc').width; }
function goHome() { run++; busy = false; stopCam(); wipe(); $('count').hidden = true; show(brand ? 'start' : 'setup'); if (brand && !trial) Booth.brand().then(r => { if (r.ok && r.set) set = r.set; }); }
function fail(h, p) { stopCam(); wipe(); busy = false; $('fh').textContent = h; $('fp').textContent = p; show('fail'); }

async function openCam() {
  if (stream?.active) return true;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } } });
    const v = $('cam'); v.srcObject = stream; await v.play().catch(() => { });
    for (let i = 0; i < 50 && !v.videoWidth; i++) await wait(100);
    return !!v.videoWidth;
  } catch { return false; }
}
async function begin(k) {
  if (busy) return; busy = true; kind = k; wipe(); const me = run;
  const T = KIND[k].take || 1; $('step').textContent = `1 / ${T}`; $('step').hidden = T < 2;
  $('snap').hidden = $('back').hidden = false; show('shoot');
  const ok = await openCam(); if (me !== run) { stopCam(); return; }
  busy = false;
  if (!ok) fail('카메라를 켤 수 없어요', '카메라 사용을 허용한 뒤 다시 열어 주세요.');
}
/* 보이는 틀과 같은 비율로 잘라 담는다. 저장본은 좌우를 뒤집지 않는다 */
function grab(w, h) {
  const v = $('cam'), W = v.videoWidth, H = v.videoHeight, r = w / h;
  let sw = W, sh = W / r; if (sh > H) { sh = H; sw = H * r; }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high';
  x.drawImage(v, (W - sw) / 2, (H - sh) / 2, sw, sh, 0, 0, w, h);
  const o = Booth.dots(x.getImageData(0, 0, w, h).data, w, h, set);
  c.width = c.height = 0;
  return o;
}
async function snap() {
  if (busy || !stream) return; busy = true; clearTimeout(idle); const me = run, K = KIND[kind], T = K.take || 1;
  $('snap').hidden = $('back').hidden = true; shots = [];
  for (let s = 0; s < T; s++) {
    $('step').textContent = `${s + 1} / ${T}`;
    $('count').hidden = false;
    for (let t = s ? NEXT : FIRST; t > 0; t--) { $('count').textContent = t; await wait(1000); if (me !== run) return; }
    $('count').hidden = true;
    const f = $('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
    shots.push(grab(K.w, K.h)); await wait(600); if (me !== run) return;
  }
  stopCam(); busy = false;
  if (T > K.n) return choose();
  develop(shots);
}
/* 여섯 장 가운데 네 장 고르기. 누른 차례대로 영수증에 들어간다 */
function choose() {
  const K = KIND[kind]; picked = []; show('choose');
  document.querySelectorAll('#grid button').forEach((b, i) => {
    Booth.view({ w: K.w, h: K.h, o: shots[i] }, b.querySelector('canvas'));
    b.onclick = () => { const at = picked.indexOf(i); if (at >= 0) picked.splice(at, 1); else if (picked.length < K.n) picked.push(i); mark(); };
  });
  mark();
}
function mark() {
  clearTimeout(idle); idle = setTimeout(goHome, IDLE * 1000);
  const n = KIND[kind].n;
  document.querySelectorAll('#grid button').forEach((b, i) => {
    const at = picked.indexOf(i); b.setAttribute('aria-pressed', at >= 0); b.querySelector('b').textContent = at >= 0 ? at + 1 : '';
    b.disabled = at < 0 && picked.length === n;
  });
  $('left').textContent = `${picked.length} / ${n}`; $('ok').disabled = picked.length !== n;
}
async function develop(list) {
  if (busy) return; busy = true; const me = run;
  const b = await Booth.compose(kind, list, brand); if (me !== run) return;
  bits = b; const f = $('feed'); f.classList.remove('go'); show('review'); Booth.view(bits, $('rc')); void f.offsetWidth; f.classList.add('go'); busy = false;
}
function drawQR(text) {
  qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), c = $('qc'), x = c.getContext('2d'), m = 8, pad = 3; c.width = c.height = (n + pad * 2) * m;
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#000';
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) x.fillRect((j + pad) * m, (i + pad) * m, m, m);
  $('qr').hidden = false;
}
async function send(again) {
  if (busy || !bits) return; busy = true; const me = run;
  $('more').disabled = true; $('dp').textContent = '출력 중이에요. 프린터에서 사진을 가져가세요.';
  show('done'); if (!again) Booth.view(bits, $('dc'));
  let r;
  if (trial) { $('dp').textContent = '시험판이라 실제로 출력되지는 않아요.'; await wait(800); r = { ok: true, ready: true }; }
  else try { r = await Booth.call('send', { box: await Booth.seal({ ...bits, again }, Booth.get('pass')) }); } catch { r = { ok: false }; }
  if (me !== run) return;
  if (!r.ok) return fail('출력하지 못했어요', '인터넷 연결을 확인하고 다시 찍어 주세요.');
  if (!r.ready) return fail('프린터 PC가 꺼져 있어요', '사서 선생님께 알려 주세요.');
  if (!again) {
    const link = trial ? '도서관 사진기 시험판 QR입니다. 프린터와 연결한 뒤에는 이 QR로 사진을 받을 수 있습니다.' : await Booth.share(bits).catch(() => '');
    if (me !== run) return;
    if (link) drawQR(link);
  }
  await wait(again ? 3000 : 1500); if (me !== run) return;
  busy = false; $('more').disabled = false;
  clearTimeout(idle); idle = setTimeout(goHome, IDLE * 1000);
}

const path = s => /^[MLCZHV0-9 .\-]*$/.test(s || '') ? s || '' : '';
async function dress() {
  brand.a = path(brand.a); brand.b = path(brand.b);
  $('name').textContent = brand.name; $('logo').setAttribute('viewBox', `0 0 ${+brand.w || 1} ${+brand.h || 1}`);
  $('la').setAttribute('d', brand.a); $('lb').setAttribute('d', brand.b);
  const one = await Booth.demo('one', brand), four = await Booth.demo('four', brand);
  Booth.view(one, $('d1')); Booth.view(one, $('p1')); Booth.view(four, $('p4'));
}
async function boot() {
  const r = trial ? { ok: true, brand: trial } : await Booth.brand();
  if (r.ok) { brand = r.brand; set = r.set || {}; await dress(); show('start'); return true; }
  const near = location.hash.match(/^#r=([\w-]+)$/);
  $('url').value = Booth.get('url') || (near ? `https://script.google.com/macros/s/${near[1]}/exec` : '');
  $('sm').textContent = r.error === 'setup' ? '' : r.error === 'id' ? '암호가 맞지 않아요.' : '연결하지 못했어요. 주소와 인터넷을 확인해 주세요.';
  show('setup'); return false;
}

$('start').onclick = () => { show('pick'); try { navigator.wakeLock?.request('screen').catch(() => { }); } catch { } };
$('one').onclick = () => begin('one'); $('four').onclick = () => begin('four');
$('snap').onclick = snap; $('back').onclick = $('home').onclick = goHome;
$('again').onclick = $('redo').onclick = () => begin(kind); $('ok').onclick = () => develop(picked.map(i => shots[i])); $('print').onclick = () => send(false); $('more').onclick = () => send(true); $('end').onclick = goHome;
$('save').onclick = async () => {
  const u = $('url').value.trim(), p = Booth.norm($('pass').value);
  if (!Booth.RELAY.test(u)) { $('sm').textContent = '연결 주소를 다시 확인해 주세요.'; return; }
  if (p.length !== 16) { $('sm').textContent = '암호 16자리를 모두 넣어 주세요.'; return; }
  $('sm').textContent = '연결하는 중이에요.';
  if (!Booth.put('url', u) || !Booth.put('pass', p)) { $('sm').textContent = '저장하지 못했어요. 일반 창에서 열어 주세요.'; return; }
  if (await boot()) $('pass').value = '';
};
document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.hidden && brand) goHome(); });
/* 날짜가 바뀌면 견본 영수증도 새로 그린다 */
let day = new Date().toDateString();
setInterval(() => { const t = new Date().toDateString(); if (t !== day && brand && !$('start').hidden) { day = t; dress(); } }, 60000);
boot();
}
