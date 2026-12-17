/**
 * 回归：「导出 PDF」2026-12-15 三项改动
 *   ① 排版页整体居中：桌面定宽 820px 居中；窄屏/注入超长串、宽表、宽图也不横向溢出（内容不会跑到左边）；
 *      viewport 加 minimum-scale=1（iOS 预览器不再缩到 1 以下留下右侧空白）。
 *   ② A4 每页题量提升：收紧字号/行距/页边距/解析块与图片高度上限（@page 10mm 9mm 10mm、正文 9pt/1.45、
 *      解析 8.2pt/1.42；2026-12-17b 题图统一 width:auto+height:auto 等比缩放，
 *      主图横版盒 140×85mm、方/竖表 .pdf-fig-tall 盒 140×155mm、选项图 max-height 30mm）；30 题样本打印页数 ≤ 13。
 *   ③ 连续导出不再被弹窗拦截：在「生成 PDF」点击同步阶段预开窗口并复用同一窗口，
 *      第二次导出写入同一窗口、不触发下载兜底；popup 被拦时才下载 HTML。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/export-pdf-compact-center.check.js
 */
const { chromium } = require('playwright');
const { execSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/2800题_官方分类版/2800题_合并.json';
const TMP = path.join(os.tmpdir(), 'export-pdf-compact-test');
const sleep = ms => new Promise(r => setTimeout(r, ms));

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const by = {};
  src.questions.forEach(q => { (by[q.bigCategory] = by[q.bigCategory] || []).push(q); });
  const pool = [];
  [['常识判断', 10], ['言语理解与表达', 10], ['数量关系', 5], ['资料分析', 5]].forEach(([mod, n]) => {
    const cand = (by[mod] || []).filter(q => q.solution && String(q.solution).trim().length > 10);
    pool.push(...cand.slice(0, n));
  });
  if (pool.length < 30) return null;
  const out = pool.slice(0, 30).map((q, i) => {
    const c = JSON.parse(JSON.stringify(q));
    c.source = '2024年国家公务员录用考试《行测》（副省）第' + (i + 1) + '题';
    return c;
  });
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '行测_混合30题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '行测_混合30题', questionCount: out.length, questions: out }));
  return file;
}

async function openExport(page) {
  await page.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await page.waitForSelector('#pdfOptGo', { timeout: 8000 });
  const [popup] = await Promise.all([
    page.waitForEvent('popup', { timeout: 25000 }),
    page.click('#pdfOptGo')
  ]);
  await popup.waitForSelector('.doc', { timeout: 20000 });
  return popup;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 90; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 30) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1000);

  let popupCount = 0;
  p.on('popup', () => popupCount++);
  let alertTexts = [];
  p.on('dialog', async d => { alertTexts.push(d.message()); await d.dismiss(); });

  // 第一次导出
  const popup = await openExport(p);
  check('① 第一次导出在点击时打开排版页窗口', popupCount === 1, popupCount);

  const meta = await popup.evaluate(() => {
    const m = document.querySelector('meta[name=viewport]');
    const css = document.querySelector('style').textContent;
    return { vp: m ? m.content : '', css };
  });
  check('① viewport 带 minimum-scale=1（禁止缩到 1 以下留白偏左）', /minimum-scale=1/.test(meta.vp), meta.vp);
  check('② @page 边距收紧为 10mm 9mm 10mm', /@page\s*\{\s*size:\s*A4;\s*margin:\s*10mm 9mm 10mm;/.test(meta.css));
  check('② 正文 9pt/1.45、解析 8.2pt/1.42、题图双盒 140×85mm / 140×155mm / 选项 30mm',
    /font-size:9pt;line-height:1\.45/.test(meta.css) && /font-size:8\.2pt;line-height:1\.42/.test(meta.css)
      && /\.qbody img\{max-width:min\(100%,140mm\);max-height:85mm;\}/.test(meta.css)
      && /\.qbody img\.pdf-fig-tall\{max-width:min\(100%,140mm\);max-height:155mm;display:block;margin:1mm auto;\}/.test(meta.css)
      && /\.opts img\{max-height:30mm;\}/.test(meta.css));

  // 桌面宽屏：.doc 820 居中
  await popup.setViewportSize({ width: 1400, height: 900 });
  await sleep(250);
  const desk = await popup.evaluate(() => {
    const r = document.querySelector('.doc').getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width, vw: innerWidth, sw: document.documentElement.scrollWidth };
  });
  check('① 桌面宽屏：.doc 定宽 820px 且左右居中',
    Math.round(desk.width) === 820 && Math.abs(desk.left - (desk.vw - desk.right)) <= 1,
    JSON.stringify(desk));
  check('① 桌面宽屏：无横向滚动', desk.sw === desk.vw, desk.sw + ' vs ' + desk.vw);

  // 手机窄屏：居中且极端内容不撑宽页面
  await popup.setViewportSize({ width: 390, height: 844 });
  await sleep(250);
  const mob = await popup.evaluate(() => {
    const q = document.querySelector('.q .qbody');
    const d = document.createElement('div');
    d.innerHTML = '<p>https://example.com/' + 'a'.repeat(180) + '</p>'
      + '<table><tr><td>' + 'B'.repeat(120) + '</td><td>222</td></tr></table>'
      + '<img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" width="1200" height="300" style="width:1200px">';
    q.appendChild(d);
    const de = document.documentElement, vw = innerWidth;
    const r = document.querySelector('.doc').getBoundingClientRect();
    return { vw, sw: de.scrollWidth, docL: r.left, docR: r.right, docW: r.width,
      sym: Math.abs(r.left - (vw - r.right)) <= 1, optLi: (() => {
        const td = document.querySelector('.q .opts li'); return td ? getComputedStyle(td).minWidth : 'n/a'; })() };
  });
  check('① 手机 390px：内容铺满且左右对称居中', mob.sw === 390 && mob.sym && Math.abs(mob.docW - 390) <= 1,
    JSON.stringify(mob));
  check('① 注入超长 URL / 宽表 / 宽图后仍不横向溢出', mob.sw === 390, 'scrollWidth=' + mob.sw);

  // ③ 第二次点「导出 PDF」：复用同一窗口，不弹新窗、不触发下载
  const popupCountBefore = popupCount;
  let downloads = 0;
  p.on('download', () => downloads++);
  await p.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p.waitForSelector('#pdfOptGo', { timeout: 8000 });
  await p.click('#pdfOptGo');
  await sleep(2500);
  const reused = await popup.evaluate(() => ({
    q: document.querySelectorAll('.q').length,
    doc: !!document.querySelector('.doc'),
    title: document.title
  })).catch(() => null);
  check('③ 第二次导出复用同一窗口（不新开 popup）', popupCount === popupCountBefore, popupCount + ' vs ' + popupCountBefore);
  check('③ 第二次导出没有退化成本地下载', downloads === 0 && !alertTexts.some(t => /拦截/.test(t)), JSON.stringify({ downloads, alertTexts }));
  check('③ 复用窗口内已写入新排版页（30 题）', !!reused && reused.doc && reused.q === 30, JSON.stringify(reused));

  // ② 打印分页数：同一份文档 → A4 PDF
  const html = await popup.content();
  const neutral = html.replace(/window\.print\(\)/g, 'void 0');
  const p2 = await b.newPage();
  await p2.setContent(neutral, { waitUntil: 'load' });
  await sleep(500);
  const pdfPath = path.join(TMP, 'compact-30.pdf');
  await p2.pdf({ path: pdfPath, format: 'A4', printBackground: true });
  await p2.close();
  let pages = -1;
  try {
    const info = execSync('pdfinfo "' + pdfPath + '"', { encoding: 'utf8' });
    const m = info.match(/Pages:\s+(\d+)/);
    if (m) pages = +m[1];
  } catch (e) {}
  check('② 30 题 A4 打印页数 ≤ 13 页（题图放大后，旧版约 15–16 页）', pages > 0 && pages <= 13, 'pages=' + pages + ' avg=' + (pages > 0 ? (30 / pages).toFixed(1) : '?'));

  await popup.close();
  await sleep(300);

  // ③b 真正被拦截（window.open 返回 null）时仍走下载 HTML 兜底
  let dlName = null;
  p.on('download', d => { dlName = d.suggestedFilename(); });
  const ctx3 = await b.newContext();
  const p3 = await ctx3.newPage();
  p3.on('download', d => { dlName = d.suggestedFilename(); });
  await p3.addInitScript(() => { window.open = () => null; });
  await p3.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p3.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 90; i++) { await sleep(400); if (await p3.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 30) break; }
  await p3.evaluate(() => switchZone('gk'));
  await sleep(1000);
  const alertP3 = [];
  p3.on('dialog', async d => { alertP3.push(d.message()); await d.dismiss(); });
  await p3.locator('#controls button', { hasText: '导出 PDF' }).first().click();
  await p3.waitForSelector('#pdfOptGo', { timeout: 8000 });
  await p3.click('#pdfOptGo');
  await sleep(2200);
  check('③ 弹窗被真拦截时：下载排版页 HTML 兜底仍生效', !!dlName && /\.html$/.test(dlName), String(dlName));
  check('③ 兜底提示说明已改为下载排版页', alertP3.some(t => /拦截了新窗口.*下载排版页/.test(t)), JSON.stringify(alertP3));
  await ctx3.close();

  check('⑨ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
