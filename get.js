{
const $ = i => document.getElementById(i);
let file = null;
/* 휴대폰에서 보기 좋게 흰 여백을 두고 두 배로 키운 그림을 만든다. 점은 그대로 둔다 */
async function picture(bits) {
  const a = document.createElement('canvas'); Booth.paint(bits, a);
  const c = document.createElement('canvas'), m = 56; c.width = bits.w * 2 + m * 2; c.height = bits.h * 2 + m * 2;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingEnabled = false; x.drawImage(a, m, m, bits.w * 2, bits.h * 2);
  return new Promise(r => c.toBlob(r, 'image/png'));
}
async function main() {
  const r = await Booth.take(location.hash);
  if (r.error) {
    $('h').textContent = r.error === 'net' ? '인터넷 연결을 확인해 주세요' : '사진이 사라졌어요';
    $('p').textContent = r.error === 'net' ? '연결한 뒤 이 화면을 새로 고쳐 주세요.' : '10분이 지난 사진은 받을 수 없어요.';
    return;
  }
  const d = new Date(), n = v => String(v).padStart(2, '0');
  file = new File([await picture(r.bits)], `${String(d.getFullYear()).slice(2)}${n(d.getMonth() + 1)}${n(d.getDate())}_도서관사진기_영수증.png`, { type: 'image/png' });
  $('im').src = URL.createObjectURL(file); $('paper').hidden = $('save').hidden = false;
  $('h').textContent = '사진이 도착했어요'; $('p').textContent = '저장이 안 되면 사진을 길게 눌러 주세요.';
}
$('save').onclick = async () => {
  if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = $('im').src; a.download = file.name; a.click();
};
main();
}
