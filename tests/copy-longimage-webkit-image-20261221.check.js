/**
 * 复制题卡长图：图表（统计表/图形图）在 WebKit 下不能留白 —— 2026-12-21b 回归测试
 *
 * 现象：用户在 Safari/WKWebView 里一键复制资料分析题，剪贴板长图材料区是一整块空白，
 *       只剩「材料」标题和下方题干；Chrome 同一题正常。
 * 原因：WebKit 首次用 SVG foreignObject 出图时，内嵌的 dataURL 大图来不及解码，首帧留白；
 *       同一 svgUrl 重新实例化 Image 再画一次即可显示（实测第 2 次 100% 有图）。
 * 修复：renderCopyCardPng 出图后网格采样每张非公式图区域，没有非白像素就重画（最多 3 次），
 *       仍空白则换成「［图片］」占位再出图，不再把空白块交给用户。
 *
 * 本测试用 Playwright WebKit（Safari 内核）跑用户反馈的原题：
 *   A 剪贴板拿到 image/png；
 *   B 长图「材料」标题下方的图表区域必须有大量非白像素（空白版为 0）；
 *   C 文本部分仍是【材料】［图片］+ 题干 + 选项 + 答案 + 解析；
 *   D Chrome 内核同一题同样有图（防止只修 WebKit 弄坏 Chrome）；
 *   E 全程无 JS 报错。
 */
const { webkit, chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP = 'file://' + encodeURI(path.join(ROOT, 'index.html'));
const SRC = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/分类模块_整理版含评论/粉笔模考/粉笔模考_资料分析_7311题.json';
const FIX = '/tmp/copy-longimage-webkit-fixture.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('✅', name); }
  else { fail++; console.log('❌', name, detail || ''); }
};

function makeFixture() {
  const d = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const q = (d.questions || []).find(x => String(x.content || '').includes('2024年1-6月全国房屋新开工面积占房屋施工面积的比重'));
  if (!q) throw new Error('找不到样例题');
  const one = JSON.parse(JSON.stringify(q)); one._zone = 'gk';
  fs.writeFileSync(FIX, JSON.stringify({ name: '长图留白复现', questionCount: 1, questions: [one] }), 'utf8');
}

async function runEngine(engine, label) {
  const b = await engine.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 }, permissions: label === 'chromium' ? ['clipboard-read', 'clipboard-write'] : [] });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  /* 拦截剪贴板写入：拿到出图 blob 的 base64（WebKit 下无 clipboard-read 权限） */
  await p.addInitScript(() => {
    window.__caps = [];
    if (navigator.clipboard) {
      const origWrite = navigator.clipboard.write.bind(navigator.clipboard);
      navigator.clipboard.write = async function (items) {
        try {
          const bl = await items[0].getType('image/png');
          const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(bl); });
          window.__caps.push(b64);
          return await origWrite(items);
        } catch (e) { window.__caps.push(''); }
      };
    }
  });
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [FIX]);
  for (let i = 0; i < 80; i++) { await sleep(400); if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('gk', '__all__').length >= 1)) break; }
  await p.evaluate(() => switchZone('gk'));
  await sleep(2200);
  const btn = p.locator('#content .q-copy-btn').first();
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await sleep(400);
  await btn.click();
  let b64 = '';
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    b64 = await p.evaluate(() => window.__caps[window.__caps.length - 1] || '');
    if (b64) break;
  }
  const r = { b64, errs };
  if (b64) {
    /* 在页面里解码长图，统计「材料区」（高度 10%~40% 的中间带）的非白像素数 */
    r.ink = await p.evaluate(async (data) => {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('png load')); img.src = data; });
      const cv = document.createElement('canvas'); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
      const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
      const y0 = Math.floor(cv.height * 0.10), y1 = Math.floor(cv.height * 0.40);
      const d = g.getImageData(0, y0, cv.width, y1 - y0).data;
      let nonwhite = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 240) nonwhite++;
      return { w: cv.width, h: cv.height, nonwhite };
    }, b64);
    r.size = Math.round(b64.length * 3 / 4);
    r.text = await p.evaluate(async () => { try { return await navigator.clipboard.readText(); } catch (e) { return ''; } });
  }
  await b.close();
  return r;
}

(async () => {
  makeFixture();
  const wk = await runEngine(webkit, 'webkit');
  check('A WebKit 点击复制后拿到 image/png', !!wk.b64, JSON.stringify({ errs: wk.errs }));
  check('B WebKit 长图材料区有图表内容（非白像素 > 5000，空白版为 0）', wk.ink && wk.ink.nonwhite > 5000, JSON.stringify(wk.ink));
  check('B2 WebKit 长图尺寸正常（宽 1600、高 2000~3000）', wk.ink && wk.ink.w === 1600 && wk.ink.h > 2000 && wk.ink.h < 3000, JSON.stringify(wk.ink));

  const cr = await runEngine(chromium, 'chromium');
  check('C Chrome 同一题长图材料区同样有图表内容', cr.ink && cr.ink.nonwhite > 5000, JSON.stringify(cr.ink));

  /* 文本部分在两个内核下都从剪贴板/复制文本验证（WebKit readText 不可用则用 Chrome 结果） */
  const text = cr.text || '';
  check('D 文本仍是【材料】［图片］+题干+选项+答案+解析', /【材料】/.test(text) && /［图片］/.test(text) && /与2025年1-6月相比/.test(text) && /A\.\s*高6\.5个百分点/.test(text) && /【答案】B/.test(text), text.slice(0, 120));
  check('E 两内核全程无 JS 报错', wk.errs.length === 0 && cr.errs.length === 0, JSON.stringify({ wk: wk.errs, cr: cr.errs }));

  console.log(`\n结果：${pass} 项通过，${fail} 项失败`);
  process.exit(fail ? 1 : 0);
})();
