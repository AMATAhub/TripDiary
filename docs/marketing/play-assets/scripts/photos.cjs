// Synthetic travel photos: original canvas illustrations (no real photos) + EXIF (time, offset, GPS) taken from
// the app's own debug helper window.__ttotteona.testPhotosFrom. Page must be open with ?debug=1.
async function drawScenes(page, scenes) {
  const raw = await page.evaluate(async (list) => {
    const W = 640, H = 480;
    const out = [];
    const rnd = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const [i, scene] of list.entries()) {
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d');
      const r = rnd(i * 97 + 13);
      const sky = g.createLinearGradient(0, 0, 0, H * 0.7);
      const skies = { morning: ['#9fd3f2', '#e6f3fb'], noon: ['#6fb7e6', '#d4ecf8'], evening: ['#f3a571', '#fbe2b8'], dusk: ['#5a6aa8', '#f2b48a'] };
      const [s0, s1] = skies[scene.sky];
      sky.addColorStop(0, s0); sky.addColorStop(1, s1);
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      // sun
      g.fillStyle = scene.sky === 'evening' || scene.sky === 'dusk' ? 'rgba(255,214,150,0.95)' : 'rgba(255,246,214,0.95)';
      g.beginPath(); g.arc(W * (0.2 + r() * 0.6), H * (0.16 + r() * 0.1), 34, 0, Math.PI * 2); g.fill();
      // hills
      const hill = (y, color, amp) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 20) g.lineTo(x, y + Math.sin(x / 90 + r() * 0.4 + y) * amp); g.lineTo(W, H); g.fill(); };
      hill(H * 0.52, '#9db8a4', 18); hill(H * 0.6, '#7f9e86', 14);
      const maple = (n, y0, y1) => { for (let k = 0; k < n; k += 1) { g.fillStyle = ['#e0622f', '#f08a3c', '#c9412d', '#f4b13e'][k % 4]; g.beginPath(); g.arc(r() * W, y0 + r() * (y1 - y0), 18 + r() * 26, 0, Math.PI * 2); g.fill(); } };
      if (scene.kind === 'pagoda') {
        maple(26, H * 0.55, H * 0.95);
        const cx = W * 0.62; let y = H * 0.78;
        for (let t = 0; t < 3; t += 1) { const w = 150 - t * 34; g.fillStyle = '#c8432f'; g.fillRect(cx - w * 0.32, y - 56, w * 0.64, 56); g.fillStyle = '#3b3340'; g.beginPath(); g.moveTo(cx - w * 0.62, y - 50); g.lineTo(cx + w * 0.62, y - 50); g.lineTo(cx + w * 0.4, y - 74); g.lineTo(cx - w * 0.4, y - 74); g.fill(); y -= 70; }
        g.fillStyle = '#3b3340'; g.fillRect(cx - 3, y - 40, 6, 40);
      } else if (scene.kind === 'maple') {
        hill(H * 0.7, '#6d8c74', 10); maple(60, H * 0.3, H * 1.0);
      } else if (scene.kind === 'street') {
        g.fillStyle = '#d9c7a8'; g.beginPath(); g.moveTo(W * 0.38, H); g.lineTo(W * 0.48, H * 0.55); g.lineTo(W * 0.56, H * 0.55); g.lineTo(W * 0.72, H); g.fill();
        for (const side of [-1, 1]) for (let k = 0; k < 4; k += 1) { const x = side < 0 ? 40 + k * 55 : W - 140 - k * 50; const top = H * (0.38 + k * 0.05); g.fillStyle = ['#6b4e3d', '#7d5a44', '#5d4537', '#86644c'][k]; g.fillRect(x, top, 100, H - top); g.fillStyle = '#2f2a33'; g.beginPath(); g.moveTo(x - 12, top + 4); g.lineTo(x + 112, top + 4); g.lineTo(x + 92, top - 22); g.lineTo(x + 8, top - 22); g.fill(); g.fillStyle = '#f6e7c9'; g.fillRect(x + 20, top + 40, 26, 34); }
        maple(10, H * 0.25, H * 0.45);
      } else if (scene.kind === 'market') {
        g.fillStyle = '#efe3cf'; g.fillRect(0, H * 0.45, W, H * 0.55);
        for (let k = 0; k < 6; k += 1) { const x = k * 110 - 10; g.fillStyle = k % 2 ? '#d9534f' : '#f2a541'; g.fillRect(x, H * 0.45, 100, 40); for (let s = 0; s < 5; s += 1) { g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(x + s * 20, H * 0.45, 10, 40); } for (let f = 0; f < 6; f += 1) { g.fillStyle = ['#e85d3a', '#8bc34a', '#f9c74f', '#c0392b'][f % 4]; g.beginPath(); g.arc(x + 15 + (f % 3) * 32, H * 0.72 + Math.floor(f / 3) * 30, 12, 0, Math.PI * 2); g.fill(); } }
      } else if (scene.kind === 'lantern') {
        g.fillStyle = '#3d3346'; g.fillRect(0, H * 0.5, W, H * 0.5);
        for (let k = 0; k < 7; k += 1) { const x = 50 + k * 90, y = H * 0.42 + (k % 2) * 20; g.strokeStyle = '#2b2430'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y - 30); g.stroke(); g.fillStyle = '#f7c26b'; g.beginPath(); g.ellipse(x, y, 22, 32, 0, 0, Math.PI * 2); g.fill(); g.fillStyle = '#d0452f'; g.fillRect(x - 22, y - 34, 44, 6); g.fillRect(x - 22, y + 28, 44, 6); }
      } else if (scene.kind === 'torii') {
        g.fillStyle = '#5f7f5f'; g.fillRect(0, H * 0.5, W, H * 0.5);
        for (let k = 5; k >= 0; k -= 1) { const sc = 1 - k * 0.13, cx = W / 2 + (scene.shift || 0) * k * 10, w = 360 * sc, h = 300 * sc, base = H * 0.98 - k * 26; g.fillStyle = k % 2 ? '#d9481f' : '#e85a2a'; g.fillRect(cx - w / 2 + 20 * sc, base - h, 26 * sc, h); g.fillRect(cx + w / 2 - 46 * sc, base - h, 26 * sc, h); g.fillRect(cx - w / 2 - 10 * sc, base - h + 30 * sc, w + 20 * sc, 18 * sc); g.fillStyle = '#2d2a30'; g.fillRect(cx - w / 2 - 24 * sc, base - h - 6 * sc, w + 48 * sc, 16 * sc); }
      } else if (scene.kind === 'bamboo') {
        g.fillStyle = '#cfe3b8'; g.fillRect(0, 0, W, H);
        for (let k = 0; k < 26; k += 1) { const x = r() * W, w = 10 + r() * 16; g.fillStyle = ['#5f9e4c', '#4c8a3d', '#79b35d', '#3f7a33'][k % 4]; g.fillRect(x, 0, w, H); g.fillStyle = 'rgba(255,255,255,0.25)'; for (let y = 40 + r() * 60; y < H; y += 70 + r() * 30) g.fillRect(x, y, w, 3); }
        g.fillStyle = '#c9b48f'; g.beginPath(); g.moveTo(W * 0.4, H); g.lineTo(W * 0.48, H * 0.6); g.lineTo(W * 0.54, H * 0.6); g.lineTo(W * 0.66, H); g.fill();
      }
      const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.88));
      out.push([...new Uint8Array(await blob.arrayBuffer())]);
    }
    return out;
  }, scenes);
  return raw.map((b) => Buffer.from(b));
}

async function exifFiles(page, specs) {
  const raw = await page.evaluate(async (list) => {
    const files = await window.__ttotteona.testPhotosFrom(list.map(([fileName, takenAt, offset, lat, lng]) => ({ fileName, label: fileName, takenAt, offset, gps: lat !== undefined ? { lat, lng } : undefined })));
    return Promise.all(files.map(async (f) => ({ name: f.name, bytes: [...new Uint8Array(await f.arrayBuffer())] })));
  }, specs);
  return raw.map((f) => ({ name: f.name, buffer: Buffer.from(f.bytes) }));
}

function app1Of(buf) {
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff || buf[3] !== 0xe1) throw new Error('no APP1 after SOI');
  const len = buf.readUInt16BE(4);
  return buf.subarray(2, 4 + len);
}

/** specs: [fileName, takenAt, offset, lat?, lng?, sceneKind, sky, shift?] */
async function makePhotos(page, specs) {
  const scenes = specs.map((s) => ({ kind: s[5], sky: s[6], shift: s[7] }));
  const [art, exif] = await Promise.all([drawScenes(page, scenes), exifFiles(page, specs.map((s) => s.slice(0, 5)))]);
  return exif.map((f, i) => {
    const seg = app1Of(f.buffer);
    const img = art[i];
    return { name: f.name, mimeType: 'image/jpeg', buffer: Buffer.concat([img.subarray(0, 2), seg, img.subarray(2)]) };
  });
}
module.exports = { makePhotos };
