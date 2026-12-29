'use strict';
const $ = id => document.getElementById(id), base = location.pathname;
/** Shrinks the photo on the phone: faster upload and gentler on a small server. */
async function shrink(file) {
  try {
    const b = await createImageBitmap(file, { imageOrientation: 'from-image' }), k = Math.min(1, 2000 / Math.max(b.width, b.height));
    const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close();
    return (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.86))) || file;
  } catch { return file; }
}
$('f').addEventListener('change', async () => {
  const files = [...$('f').files]; $('f').disabled = true; let ok = 0, bad = '';
  for (const f of files) {
    $('s').textContent = `Nahrávám ${ok + 1} z ${files.length}…`;
    const body = await shrink(f);
    let r;
    for (let i = 0; i < 5; i++) { r = await fetch(base, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body }).catch(() => null); if (!r || r.status !== 429) break; await new Promise(x => setTimeout(x, 1500)); }
    if (!r || !r.ok) { bad = (r && (await r.json().catch(() => ({}))).error) || 'Nahrání se nepovedlo, zkontrolujte připojení.'; break; }
    ok++;
  }
  $('s').textContent = [ok ? `Nahráno: ${ok}. Fotky jsou na webu.` : '', bad].filter(Boolean).join(' ');
  $('f').value = ''; $('f').disabled = false;
});
fetch(base + '/info').then(r => r.json()).then(j => { if (j.name) { $('t').textContent = j.name; $('s').textContent = 'Fotky se hned objeví na webu.'; $('box').hidden = false; } else $('s').textContent = j.error; }).catch(() => ($('s').textContent = 'Stránku se nepodařilo načíst.'));
