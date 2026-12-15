/**
 * 回归：图片放大层保存按钮——不支持/桌面回退路径「下载文件」—— 2026-12-16
 *   （手机相册路径见 img-zoom-save-album.check.js；本文件屏蔽 navigator.share 模拟不支持文件分享的浏览器）
 *
 * 需求：部分题带图（图形推理 / 申论综应思维导图等），点开放大后要能存到本地。
 * 断言：
 *   ① 放大层有「保存到本地」按钮（正式 SVG 图标，非 ⬇ 字符），出现在视口内且不与底部提示/右上角 ✕ 重叠
 *   ② 点按钮不会关闭放大层、不会切换放大倍数
 *   ③ data: 图片 → 下载 .png 文件，字节与原图完全一致；按钮变「✓ 已保存到本地」后自动还原
 *   ④ http 远程图片（CORS 允许）→ 下载 .png，字节一致
 *   ⑤ 浏览器拦截时按钮变提示、新窗口打开原图兜底，不报错；关闭再打开按钮文案还原
 *   ⑥ 无 JS 运行时报错
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/img-zoom-save.check.js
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
const TMP = path.join(os.tmpdir(), 'img-zoom-save-test');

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

const PNG = makePng(96, 64, [230, 80, 60]);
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
  const file = path.join(TMP, '行测_国考_图片保存测试20题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_国考_图片保存测试20题', questionCount: out.length, questions: out }));
  return file;
}

(async () => {
  /* 本地 HTTP 图床：带 CORS 头，返回同一张 PNG */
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
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, acceptDownloads: true });
  /* 屏蔽 Web Share：模拟不支持文件分享的浏览器/桌面 → 走 <a download> 回退 */
  await ctx.addInitScript(() => {
    try { Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); } catch (e) {}
    try { Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined }); } catch (e) {}
  });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [file]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 20) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  /* 点开题内 data: 图片 */
  await p.evaluate(() => {
    const im = document.querySelector('.q-content .local-fig');
    im.scrollIntoView({ block: 'center' });
    im.click();
  });
  await sleep(400);

  const btnInfo = await p.evaluate(() => {
    const ov = document.getElementById('imgZoom');
    const btn = ov.querySelector('.img-zoom-save');
    const tip = ov.querySelector('.img-zoom-tip');
    const x = ov.querySelector('.img-zoom-x');
    const r = btn.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    const xr = x.getBoundingClientRect();
    return {
      show: ov.classList.contains('show'),
      exists: !!btn,
      text: btn ? btn.textContent.trim() : '',
      hasSvg: !!(btn && btn.querySelector('svg.img-zoom-save-ic')),
      svgInBtn: !!(btn && btn.querySelector('.img-zoom-save-ic') && btn.querySelector('.img-zoom-save-ic').getBoundingClientRect().width >= 12),
      rawHtml: btn ? btn.innerHTML : '',
      rect: { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, h: r.height },
      tip: { t: tr.top, b: tr.bottom },
      x: { l: xr.left, r: xr.right, t: xr.top, b: xr.bottom },
      vw: innerWidth, vh: innerHeight,
      zoomed: _imgZoomZoomed,
    };
  });
  console.log('button:', JSON.stringify(btnInfo));
  check('① 放大层出现「保存到本地」按钮，文案无 ⬇ 字符', btnInfo.show && btnInfo.exists && /保存到本地/.test(btnInfo.text) && !/⬇/.test(btnInfo.rawHtml), btnInfo.text);
  check('① 按钮使用 SVG 正式图标（svg.img-zoom-save-ic，可见宽 ≥12px）', btnInfo.hasSvg && btnInfo.svgInBtn, 'svg=' + btnInfo.hasSvg + ' inBtn=' + btnInfo.svgInBtn);
  check('① 按钮在视口内、尺寸可点（高 ≥ 36px）且居中', btnInfo.rect.l >= 0 && btnInfo.rect.r <= btnInfo.vw && btnInfo.rect.t >= 0 && btnInfo.rect.b <= btnInfo.vh && btnInfo.rect.h >= 36 && Math.abs((btnInfo.rect.l + btnInfo.rect.r) / 2 - btnInfo.vw / 2) <= 2,
    JSON.stringify(btnInfo.rect));
  check('① 不与底部提示文字重叠（按钮在提示上方）', btnInfo.rect.b <= btnInfo.tip.t + 1, `btnBottom=${Math.round(btnInfo.rect.b)} tipTop=${Math.round(btnInfo.tip.t)}`);
  check('① 不与右上角 ✕ 重叠', btnInfo.rect.t >= btnInfo.x.b || btnInfo.rect.l >= btnInfo.x.r, `btnTop=${Math.round(btnInfo.rect.t)} xBottom=${Math.round(btnInfo.x.b)}`);

  /* 点保存 → 下载 data: 图 */
  const [dl1] = await Promise.all([
    p.waitForEvent('download', { timeout: 15000 }),
    p.locator('#imgZoom .img-zoom-save').click(),
  ]);
  await sleep(300);
  const name1 = dl1.suggestedFilename();
  const out1 = path.join(TMP, name1);
  await dl1.saveAs(out1);
  const got1 = fs.readFileSync(out1);
  const state1 = await p.evaluate(() => {
    const ov = document.getElementById('imgZoom');
    return { show: ov.classList.contains('show'), zoomed: _imgZoomZoomed, text: ov.querySelector('.img-zoom-save').textContent.trim(), cls: ov.querySelector('.img-zoom-save').className };
  });
  check('② 点保存不会关闭放大层 / 不会切换缩放', state1.show && state1.zoomed === false, JSON.stringify(state1));
  check('③ 下载文件名符合「刷题图片_日期_时间.png」', /^刷题图片_\d{8}_\d{6}\.png$/.test(name1), name1);
  check('③ 下载字节与原 PNG 完全一致（' + PNG.length + 'B）', got1.length === PNG.length && got1.equals(PNG), got1.length + 'B');
  check('③ 按钮显示「✓ 已保存到本地」并带 ok 样式', /已保存到本地/.test(state1.text) && /ok/.test(state1.cls), state1.text + ' / ' + state1.cls);
  await sleep(2000);
  const resetText = await p.evaluate(() => document.querySelector('#imgZoom .img-zoom-save').textContent.trim());
  check('③ 约 1.8s 后按钮文案自动还原', resetText === '保存到本地', resetText);

  /* 远程 http 图片（CORS *）→ 下载 */
  await p.evaluate(() => document.querySelector('#imgZoom .img-zoom-x').click());
  await sleep(250);
  await p.evaluate(() => {
    const im = document.querySelector('.q-content .remote-fig');
    im.scrollIntoView({ block: 'center' });
    im.click();
  });
  await sleep(700);
  const remoteSrc = await p.evaluate(() => _imgZoomSrc);
  const [dl2] = await Promise.all([
    p.waitForEvent('download', { timeout: 15000 }),
    p.locator('#imgZoom .img-zoom-save').click(),
  ]);
  const name2 = dl2.suggestedFilename();
  const out2 = path.join(TMP, name2);
  await dl2.saveAs(out2);
  const got2 = fs.readFileSync(out2);
  check('④ 远程图片地址已带 format=jpg 参数（走站内图片管线）', /\/remote\.png\?format=jpg$/.test(remoteSrc), remoteSrc);
  check('④ 远程图片同样下载 .png 且字节一致', /^刷题图片_\d{8}_\d{6}\.png$/.test(name2) && got2.length === PNG.length && got2.equals(PNG), name2 + ' / ' + got2.length + 'B');
  await sleep(1900);

  /* 兜底：fetch 被拦 + window.open 记录 */
  await p.evaluate(() => {
    window.__openedImg = '';
    window.__origOpen = window.open;
    window.__origFetch = window.fetch;
    window.open = function (u) { window.__openedImg = String(u); return { closed: false }; };
    window.fetch = function () { return Promise.reject(new Error('blocked')); };
  });
  await p.locator('#imgZoom .img-zoom-save').click();
  await sleep(500);
  const fb = await p.evaluate(() => {
    const ov = document.getElementById('imgZoom');
    const btn = ov.querySelector('.img-zoom-save');
    return { opened: window.__openedImg, text: btn.textContent.trim(), cls: btn.className, show: ov.classList.contains('show') };
  });
  check('⑤ 取不到字节时新窗口打开原图兜底并提示长按保存', fb.opened === remoteSrc && /已打开图片，长按保存/.test(fb.text) && /fail/.test(fb.cls) && fb.show, JSON.stringify(fb));
  await p.evaluate(() => {
    const ov = document.getElementById('imgZoom');
    ov.querySelector('.img-zoom-x').click();
    window.fetch = window.__origFetch;
    window.open = window.__origOpen;
  });
  await sleep(250);
  const closed = await p.evaluate(() => ({ show: document.getElementById('imgZoom').classList.contains('show'), src: _imgZoomSrc }));
  check('⑤ 关闭后遮罩隐藏、当前图地址清空', closed.show === false && closed.src === '', JSON.stringify(closed));
  await p.evaluate(() => document.querySelector('.q-content .local-fig').click());
  await sleep(400);
  const reopenText = await p.evaluate(() => ({
    text: document.querySelector('#imgZoom .img-zoom-save').textContent.trim(),
    cls: document.querySelector('#imgZoom .img-zoom-save').className,
    show: document.getElementById('imgZoom').classList.contains('show'),
  }));
  check('⑤ 重新打开后按钮恢复默认文案与样式', reopenText.show && reopenText.text === '保存到本地' && !/saving|ok|fail/.test(reopenText.cls), JSON.stringify(reopenText));

  check('⑥ 无 JS 运行时报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  server.close();
  console.log(fails === 0 ? `\nALL PASS (${checks.length})` : `\nFAILED ${fails}/${checks.length}`);
  process.exit(fails === 0 ? 0 : 1);
})();
