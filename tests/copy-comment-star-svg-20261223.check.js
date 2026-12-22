/**
 * 回归：复制长图里评论区「★ 点赞数」变成巨型橙色五角星（2026-12-23）
 *
 * 用户截图反馈：点一键复制，长图解析下方「考生讨论」第一条评论卡被一个占满整宽的
 *   巨大橙色五角星撑开（看起来像评论区的图）。
 * 根因：评论区并入 solution，其元信息是 `<b>★130</b>`。复制流程把 solution innerHTML
 *   克隆进隐藏 host（.cpy-card，不再是 .q-solution）；全局图标统一脚本的
 *   MutationObserver 在异步取图期间把它当成 UI 文本，`★` 被替换成
 *   `<svg class="ui-ico" data-ico="star-fill">`（无 width/height）。长图导出只带
 *   COPY_CARD_CSS，没有页面 `.ui-ico{width:1.06em}` 约束，SVG 按 viewBox 撑满卡片宽度。
 * 修复：① `.cpy-card` 加入 `_UI_IcoBlockedSel`，复制长图整体按内容区禁止图标化；
 *   ② COPY_CARD_CSS 给 `.cpy-card svg.ui-ico` 固定 1.06em 尺寸兜底。
 *
 * 断言：
 *   A 点击复制后剪贴板拿到 image/png；
 *   B 导出序列化的卡片里没有 <svg>（尤其没有 data-ico="star-fill"）；
 *   C 评论第一条保留原始文本「★130」；
 *   D 长图中星标橙色实心像素 < 2 万（修复前 117 万；修复后约 0.25 万），尺寸正常；
 *   E 全程无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/copy-comment-star-svg-20261223.check.js
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const APP = 'file://' + encodeURI(path.join(ROOT, 'index.html'));
const SRC = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/分类模块_整理版含评论/行测真题/行测真题_常识判断_7233题.json';
const FIX = '/tmp/copy-comment-star-fixture.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
  if (cond) { pass++; console.log('✅', name); }
  else { fail++; console.log('❌', name, detail || ''); }
};

function makeFixture() {
  const d = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const src = (d.questions || []).find(x => String(x.id) === '2021826');
  if (!src) throw new Error('找不到样例题 2021826');
  const one = JSON.parse(JSON.stringify(src));
  one._zone = 'gk';
  if (!/考生讨论/.test(one.solution || '')) throw new Error('例题缺少考生讨论');
  fs.writeFileSync(FIX, JSON.stringify({ name: '复制评论区星标回归', questionCount: 1, questions: [one] }), 'utf8');
}

(async () => {
  makeFixture();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));

  await p.addInitScript(() => {
    window.__caps = [];
    window.__ser = [];
    const origSer = XMLSerializer.prototype.serializeToString;
    XMLSerializer.prototype.serializeToString = function (n) {
      const s = origSer.call(this, n);
      try { if (String(s).includes('cpy-card')) window.__ser.push(String(s)); } catch (e) {}
      return s;
    };
    if (navigator.clipboard) {
      navigator.clipboard.write = async function (items) {
        try {
          const bl = await items[0].getType('image/png');
          const b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(bl); });
          window.__caps.push(b64);
        } catch (e) { window.__caps.push(''); }
      };
    }
  });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [FIX]);
  for (let i = 0; i < 80; i++) {
    await sleep(400);
    if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('gk', '__all__').length >= 1)) break;
  }
  await p.evaluate(() => switchZone('gk'));
  await sleep(2000);
  const btn = p.locator('#content .q-copy-btn').first();
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await sleep(300);
  await btn.click();

  let b64 = '';
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    b64 = await p.evaluate(() => window.__caps[window.__caps.length - 1] || '');
    if (b64) break;
  }

  const r = await p.evaluate(async (data) => {
    const s = window.__ser[window.__ser.length - 1] || '';
    const out = {
      hasSvg: /<svg/i.test(s),
      starSvg: /data-ico="star-fill"/.test(s),
      starText: /★130/.test(s),
      serCount: window.__ser.length
    };
    if (data) {
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('png load')); img.src = data; });
      const cv = document.createElement('canvas');
      cv.width = img.naturalWidth; cv.height = img.naturalHeight;
      const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
      const dd = g.getImageData(0, 0, cv.width, cv.height).data;
      let orange = 0;
      for (let i = 0; i < dd.length; i += 4) {
        const rr = dd[i], gg = dd[i + 1], bb = dd[i + 2];
        if (rr > 120 && rr < 205 && gg > 50 && gg < 115 && bb < 45) orange++;
      }
      out.w = cv.width; out.h = cv.height; out.orange = orange;
    }
    return out;
  }, b64);

  check('A 点击复制后拿到 image/png', !!b64, JSON.stringify({ errs, r }));
  check('B 复制长图卡片序列化后无任何 <svg>（无 star-fill 图标）', r.serCount >= 1 && !r.hasSvg && !r.starSvg, JSON.stringify(r));
  check('C 评论第一条保留原始文本「★130」', r.starText === true, JSON.stringify(r));
  check('D 长图无巨型五角星（橙色实心像素 < 20000，宽 1600、高 < 6000）',
    r.orange !== undefined && r.orange < 20000 && r.w === 1600 && r.h > 1000 && r.h < 6000, JSON.stringify(r));
  check('E 全程无 JS 报错', errs.length === 0, JSON.stringify(errs));

  await b.close();
  console.log(`\n结果：${pass} 项通过，${fail} 项失败`);
  process.exit(fail ? 1 : 0);
})();
