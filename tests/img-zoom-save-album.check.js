/**
 * 回归：图片放大层「保存到相册」—— 2026-12-16
 *
 * 需求：点按钮直接存进系统图库（照片/相册），不是下载一个文件；图标换成正式 SVG（不用 ⬇ 字符）。
 * 机制：手机 + Web Share 文件支持 → 打开放大层时后台预取字节，点按钮同步调 navigator.share({files})
 *       唤起系统分享面板（iOS 选「存储图像」写入照片）；桌面/不支持时回退 <a download>（另一份测试覆盖）。
 *
 * 断言：
 *   ① 手机 UA + canShare(文件) 时：按钮文案「保存到相册」+ SVG 图标、aria-label；打开放大层不发 share、自动预取字节
 *   ② 点保存 → navigator.share 被调用一次，files[0] 为「刷题图片_日期_时间.png」，字节与原 PNG 完全一致；
 *      调用发生在点击同步阶段（userActivation.isActive === true）；不触发任何文件下载；按钮「✓ 已存入相册」后还原
 *   ③ 用户取消（AbortError）→ 静默复位，不报错、不降级成下载
 *   ④ 手势失效（NotAllowedError）→ 提示「请再点一次保存」，缓存保留，再点一次同步唤起成功
 *   ⑤ 远程 http 图片同样走 share 且字节一致
 *   ⑥ 无 JS 报错
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/img-zoom-save-album.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');
const http = require('node:http');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'img-zoom-save-album-test');

let fails = 0;
const checks = [];
const check = (name, ok, extra) => {
  checks.push(ok);
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---- 生成一张 96×64 纯色 PNG（字节可精确比对） ---- */
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function makePng(w, h, rgb) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) { row[1 + x * 3] = rgb[0]; row[2 + x * 3] = rgb[1]; row[3 + x * 3] = rgb[2]; }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const PNG = makePng(96, 64, [40, 130, 220]);
const PNG_B64 = PNG.toString('base64');
const DATA_URL = 'data:image/png;base64,' + PNG_B64;

function buildFixture(remoteUrl) {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const pool = src.questions.filter(q => q.type === 1);
  if (pool.length < 20) return null;
  const out = pool.slice(0, 20).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国考（副省）行测';
    if (i === 0) {
      c.content = String(c.content || '')
        + "<p>示意图：</p>"
        + `<img class="local-fig" width="240" height="160" src="${DATA_URL}">`
        + `<img class="remote-fig" width="240" height="160" src="${remoteUrl}">`;
    }
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_国考_相册保存测试20题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_国考_相册保存测试20题', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  const server = http.createServer((req, res) => {
    if (/remote\.png/.test(req.url || '')) {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(PNG);
      return;
    }
    res.writeHead(404); res.end('no');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const remoteUrl = `http://127.0.0.1:${port}/remote.png`;

  const file = buildFixture(remoteUrl);
  if (!file) { console.error('缺少源题库：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  });
  /* 注入 Web Share 桩：记录每次分享（文件名/类型/字节 URL/调用时是否仍有用户手势激活），按 __shareMode 模拟结果 */
  await ctx.addInitScript(() => {
    window.__shares = [];
    window.__shareMode = 'ok';
    const shareImpl = function (data) {
      let f = data && data.files && data.files[0];
      const rec = {
        count: data && data.files ? data.files.length : 0,
        name: f ? f.name : '',
        type: f ? f.type : '',
        size: f ? f.size : 0,
        url: f ? URL.createObjectURL(f) : '',
        active: !!(navigator.userActivation && navigator.userActivation.isActive),
        title: data && data.title || '',
      };
      window.__shares.push(rec);
      const mode = window.__shareMode;
      if (mode === 'abort') return Promise.reject(new DOMException('Share canceled', 'AbortError'));
      if (mode === 'notallowed') return Promise.reject(new DOMException('Requires user gesture', 'NotAllowedError'));
      return Promise.resolve();
    };
    try { Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: shareImpl }); }
    catch (e) { navigator.share = shareImpl; }
    try {
      Object.defineProperty(navigator, 'canShare', {
        configurable: true, writable: true,
        value: function (d) { return !!(d && d.files && d.files.length === 1); },
      });
    } catch (e) { navigator.canShare = function (d) { return !!(d && d.files && d.files.length === 1); }; }
  });

  const p = await ctx.newPage();
  const errs = [];
  let downloads = 0;
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
  p.on('download', () => { downloads++; });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 20) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  /* 确认环境被识别为相册分享模式 */
  const env = await p.evaluate(() => ({ mobile: imgZoomIsMobile(), canShare: imgZoomCanShareFiles(), album: imgZoomUseAlbumShare() }));
  check('① 手机环境被识别为「保存到相册」模式', env.mobile && env.canShare && env.album, JSON.stringify(env));

  /* 打开 data: 图 */
  await p.evaluate(() => {
    const im = document.querySelector('.q-content .local-fig');
    im.scrollIntoView({ block: 'center' });
    im.click();
  });
  await sleep(250);
  const bi = await p.evaluate(() => {
    const ov = document.getElementById('imgZoom');
    const btn = ov.querySelector('.img-zoom-save');
    const r = btn.getBoundingClientRect();
    const ic = btn.querySelector('svg.img-zoom-save-ic');
    const ir = ic ? ic.getBoundingClientRect() : null;
    return {
      show: ov.classList.contains('show'),
      text: btn.querySelector('.img-zoom-save-txt') ? btn.querySelector('.img-zoom-save-txt').textContent.trim() : btn.textContent.trim(),
      raw: btn.textContent,
      html: btn.innerHTML,
      aria: btn.getAttribute('aria-label') || '',
      hasSvg: !!ic,
      icW: ir ? ir.width : 0,
      icH: ir ? ir.height : 0,
      gap: getComputedStyle(btn).columnGap || getComputedStyle(btn).gap,
      btnH: r.height,
      sharesBeforeClick: window.__shares.length,
      pending: !!_imgZoomBlobPending,
    };
  });
  check('① 按钮文案「保存到相册」，aria-label 同步', bi.show && bi.text === '保存到相册' && /保存图片到相册/.test(bi.aria), bi.text + ' / ' + bi.aria);
  check('① 图标为正式 SVG（svg.img-zoom-save-ic，18×18），无 ⬇ 字符', bi.hasSvg && bi.icW >= 16 && bi.icH >= 16 && !/⬇/.test(bi.raw) && !/⬇/.test(bi.html), `svg=${bi.hasSvg} ${bi.icW}×${bi.icH} gap=${bi.gap}`);
  check('① 按钮高度仍为 42px 可点、打开时未自动唤起分享', bi.btnH >= 40 && bi.sharesBeforeClick === 0, `h=${bi.btnH} shares=${bi.sharesBeforeClick}`);

  /* 等预取完成（打开放大层即后台取字节） */
  let prefetched = false;
  for (let i = 0; i < 30; i++) {
    await sleep(100);
    prefetched = await p.evaluate(() => !!(_imgZoomBlob && _imgZoomBlobSrc === _imgZoomSrc));
    if (prefetched) break;
  }
  check('① 打开放大层后台预取图片字节完成（不占点击手势）', prefetched);

  /* ② 点保存：同步唤起系统分享，不下载文件 */
  await p.locator('#imgZoom .img-zoom-save').click();
  await sleep(350);
  const s1 = await p.evaluate(async () => {
    const ov = document.getElementById('imgZoom');
    const btn = ov.querySelector('.img-zoom-save');
    const rec = window.__shares[0] || null;
    let b64 = '';
    if (rec && rec.url) {
      const buf = new Uint8Array(await (await fetch(rec.url)).arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      b64 = btoa(bin);
    }
    return {
      n: window.__shares.length,
      rec: rec ? { name: rec.name, type: rec.type, size: rec.size, active: rec.active, count: rec.count, title: rec.title } : null,
      b64,
      text: btn.querySelector('.img-zoom-save-txt').textContent.trim(),
      cls: btn.className,
      show: ov.classList.contains('show'),
      zoomed: _imgZoomZoomed,
    };
  });
  check('② 点保存唤起 navigator.share 一次（只带 1 个文件）', s1.n === 1 && s1.rec && s1.rec.count === 1, JSON.stringify(s1.rec));
  check('② 分享文件名为「刷题图片_日期_时间.png」、类型 image/png', !!s1.rec && /^刷题图片_\d{8}_\d{6}\.png$/.test(s1.rec.name) && s1.rec.type === 'image/png', s1.rec && (s1.rec.name + ' / ' + s1.rec.type));
  const got1 = Buffer.from(s1.b64, 'base64');
  check('② 分享文件字节与原 PNG 完全一致（' + PNG.length + 'B）', got1.length === PNG.length && got1.equals(PNG), got1.length + 'B');
  check('② 在点击同步阶段调用 share（userActivation.isActive=true，iOS 可唤起）', !!s1.rec && s1.rec.active === true, 'active=' + (s1.rec && s1.rec.active));
  check('② 未触发任何文件下载（direct to album 而非文件）', downloads === 0, 'downloads=' + downloads);
  check('② 分享后按钮显示「✓ 已存入相册」带 ok 样式，放大层未关闭未缩放', /已存入相册/.test(s1.text) && /ok/.test(s1.cls) && s1.show && s1.zoomed === false, s1.text + ' / ' + s1.cls);
  await sleep(1900);
  const reset = await p.evaluate(() => {
    const btn = document.querySelector('#imgZoom .img-zoom-save');
    return { text: btn.querySelector('.img-zoom-save-txt').textContent.trim(), cls: btn.className };
  });
  check('② 约 1.8s 后按钮文案与样式自动还原「保存到相册」', reset.text === '保存到相册' && !/saving|ok|fail/.test(reset.cls), JSON.stringify(reset));

  /* ③ 用户取消分享：静默复位，不降级下载 */
  await p.evaluate(() => { window.__shareMode = 'abort'; });
  await p.locator('#imgZoom .img-zoom-save').click();
  await sleep(350);
  const s2 = await p.evaluate(() => {
    const btn = document.querySelector('#imgZoom .img-zoom-save');
    return { n: window.__shares.length, text: btn.querySelector('.img-zoom-save-txt').textContent.trim(), cls: btn.className, saving: _imgZoomSaving, show: document.getElementById('imgZoom').classList.contains('show') };
  });
  check('③ 取消分享（AbortError）→ 静默复位按钮，不下载、不报错', s2.n === 2 && s2.text === '保存到相册' && !/saving|ok|fail/.test(s2.cls) && s2.saving === false && downloads === 0 && s2.show, JSON.stringify(s2));

  /* ④ 手势失效：提示再点一次，缓存保留，再点成功 */
  await p.evaluate(() => { window.__shareMode = 'notallowed'; });
  await p.locator('#imgZoom .img-zoom-save').click();
  await sleep(350);
  const s3 = await p.evaluate(() => {
    const btn = document.querySelector('#imgZoom .img-zoom-save');
    return { n: window.__shares.length, text: btn.querySelector('.img-zoom-save-txt').textContent.trim(), cls: btn.className };
  });
  check('④ NotAllowedError（手势失效）→ 提示「请再点一次保存」且不降级下载', s3.n === 3 && /请再点一次保存/.test(s3.text) && /fail/.test(s3.cls) && downloads === 0, JSON.stringify(s3));
  await sleep(1900);
  await p.evaluate(() => { window.__shareMode = 'ok'; });
  await p.locator('#imgZoom .img-zoom-save').click();
  await sleep(350);
  const s4 = await p.evaluate(() => {
    const btn = document.querySelector('#imgZoom .img-zoom-save');
    const rec = window.__shares[window.__shares.length - 1];
    return { n: window.__shares.length, text: btn.querySelector('.img-zoom-save-txt').textContent.trim(), cls: btn.className, active: rec && rec.active, name: rec && rec.name };
  });
  check('④ 再点一次：用已缓存字节同步唤起分享成功', s4.n === 4 && /已存入相册/.test(s4.text) && /ok/.test(s4.cls) && s4.active === true && /^刷题图片_\d{8}_\d{6}\.png$/.test(s4.name || ''), JSON.stringify(s4));
  await sleep(1900);

  /* ⑤ 远程 http 图片（CORS *）→ 同样走 share，字节一致 */
  await p.evaluate(() => document.querySelector('#imgZoom .img-zoom-x').click());
  await sleep(250);
  await p.evaluate(() => {
    const im = document.querySelector('.q-content .remote-fig');
    im.scrollIntoView({ block: 'center' });
    im.click();
  });
  let prefetched2 = false;
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    prefetched2 = await p.evaluate(() => !!(_imgZoomBlob && _imgZoomBlobSrc === _imgZoomSrc && _imgZoomSrc.indexOf('remote.png') >= 0));
    if (prefetched2) break;
  }
  await p.evaluate(() => document.querySelector('#imgZoom .img-zoom-save').click());
  await sleep(400);
  const s5 = await p.evaluate(async () => {
    const rec = window.__shares[window.__shares.length - 1];
    let b64 = '';
    if (rec && rec.url) {
      const buf = new Uint8Array(await (await fetch(rec.url)).arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
      b64 = btoa(bin);
    }
    return {
      n: window.__shares.length,
      prefetched: !!(_imgZoomBlob && _imgZoomBlobSrc === _imgZoomSrc),
      src: _imgZoomSrc,
      name: rec && rec.name, type: rec && rec.type, active: rec && rec.active, b64,
      text: document.querySelector('#imgZoom .img-zoom-save-txt').textContent.trim(),
      cls: document.querySelector('#imgZoom .img-zoom-save').className,
    };
  });
  const got2 = Buffer.from(s5.b64, 'base64');
  check('⑤ 远程图片同样走 share（未降级成下载）', prefetched2 && s5.n === 5 && downloads === 0 && s5.active === true, JSON.stringify({ n: s5.n, prefetched2, active: s5.active }));
  check('⑤ 远程图片分享字节一致（.png、原字节）', /^刷题图片_\d{8}_\d{6}\.png$/.test(s5.name || '') && s5.type === 'image/png' && got2.length === PNG.length && got2.equals(PNG), `${s5.name} / ${got2.length}B`);
  check('⑤ 远程图片按钮显示「✓ 已存入相册」', /已存入相册/.test(s5.text) && /ok/.test(s5.cls), s5.text + ' / ' + s5.cls);

  /* 关闭再打开：状态复位、缓存清空后重新预取 */
  await sleep(1900);
  await p.evaluate(() => document.querySelector('#imgZoom .img-zoom-x').click());
  await sleep(250);
  const closed = await p.evaluate(() => ({ show: document.getElementById('imgZoom').classList.contains('show'), blob: !!_imgZoomBlob, src: _imgZoomBlobSrc }));
  check('⑤ 关闭后放大层隐藏、字节缓存清空', closed.show === false && closed.blob === false && closed.src === '', JSON.stringify(closed));

  check('⑥ 无 JS 运行时报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  server.close();
  console.log(fails === 0 ? `\nALL PASS (${checks.length})` : `\nFAILED ${fails}/${checks.length}`);
  process.exit(fails === 0 ? 0 : 1);
})();
