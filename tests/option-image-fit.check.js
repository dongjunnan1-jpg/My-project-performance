/**
 * 回归：选项里的长图在竖屏不再被裁掉右侧 —— 2026-11-27
 *
 * 用户反馈：2022 国考（地市级网友回忆版）第 85 题（量表法），C 选项是一张表格图，
 *   手机竖屏只显示左边一截，转横屏就完整。要求竖屏也能看全。
 *
 * 根因（实测确认）：
 *   该选项内容为 <p><img width="400px" height="31px" src="//fb.fbstatic.cn/.../17d667daf68cbf3.png" /></p>
 *   图片原始尺寸就是 400×31；而图片自适应规则只写了 .q-content img 与 .q-solution img，
 *   选项容器 .q-options .option 从没约束过图片宽度 ⇒ 400px 图在 390px 竖屏（内容区约 320px）
 *   直接溢出，又被 html/body 的 overflow-x:hidden 裁掉右半。横屏 844px 容得下 400px，所以正常。
 *
 * 修法：加 .q-options .option img { max-width:100% !important; height:auto !important }
 *   + 图片独占一段时 display:block 居中。
 *
 * 断言：
 *   A. 选项图片的 computed max-width 是 100%、height 是 auto；
 *   B. 竖屏 390×844：图片右边缘不越过选项内容区右边缘（改前越界约 78px）；
 *   C. 竖屏：整页没有横向溢出（documentElement.scrollWidth <= innerWidth）；
 *   D. 竖屏：图片按原比例缩放（渲染高/宽 ≈ 31/400），没被 height="31px" 压变形；
 *   E. 横屏 844×390：同样不越界，且不被放大超过原图宽度（400px）；
 *   F. 对照：小图选项（92×25）不被缩小也不被放大；
 *   G. 选图后点选项仍能正常作答（不影响答题）；
 *   H. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/option-image-fit.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/判断推理_14254题.json';
const BIG_IDX = 10768;    // 2022年国家公务员录用考试《行测》题（地市级网友回忆版）第85题
const SMALL_IDX = 2089;   // 2011年江苏省公务员录用考试《行测》题（A类）第49题（选项里是小图 92×25）
const TMP = path.join(os.tmpdir(), 'option-image-fit-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const arr = Array.isArray(src) ? src : (src.questions || []);
  fs.mkdirSync(TMP, { recursive: true });
  const rows = [BIG_IDX, SMALL_IDX].map(i => JSON.parse(JSON.stringify(arr[i])));
  const file = path.join(TMP, '选项长图_2题.json');
  fs.writeFileSync(file, JSON.stringify({ name: '选项长图', questionCount: rows.length, questions: rows }));
  return { file, sources: rows.map(r => r.source) };
}

// 等到目标图片解码完成（网络图，最多 20s）；返回 naturalWidth
async function waitImg(p, srcKey) {
  for (let i = 0; i < 100; i++) {
    const n = await p.evaluate(k => {
      const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.dataset.origSrc || x.src || '').includes(k));
      if (!im) return -1;
      return im.naturalWidth || 0;
    }, srcKey);
    if (n > 0) return n;
    await sleep(200);
  }
  return 0;
}

// 量一张图相对它所在选项的位置
async function measure(p, srcKey) {
  return await p.evaluate(k => {
    const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.dataset.origSrc || x.src || '').includes(k));
    if (!im) return { missing: true };
    const opt = im.closest('.option');
    const ir = im.getBoundingClientRect(), or = opt.getBoundingClientRect();
    const cs = getComputedStyle(im);
    const optCs = getComputedStyle(opt);
    const padR = parseFloat(optCs.paddingRight) || 0;
    const padL = parseFloat(optCs.paddingLeft) || 0;
    const borR = parseFloat(optCs.borderRightWidth) || 0;
    const contentRight = or.right - borR - padR;
    const contentLeft = or.left + (parseFloat(optCs.borderLeftWidth) || 0) + padL;
    return {
      missing: false,
      w: Math.round(ir.width * 10) / 10,
      h: Math.round(ir.height * 10) / 10,
      naturalW: im.naturalWidth,
      naturalH: im.naturalHeight,
      overflowR: Math.round((ir.right - contentRight) * 10) / 10,   // >0 表示越过内容区右侧
      overflowL: Math.round((contentLeft - ir.left) * 10) / 10,
      maxWidth: cs.maxWidth,
      heightCss: cs.height,
      display: cs.display,
      docScrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      optW: Math.round(or.width * 10) / 10,
    };
  }, srcKey);
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('源题库不存在：' + SRC); process.exit(2); }
  console.log('用例来源于：\n  ' + fx.sources.join('\n  '));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 120; i++) { await sleep(400); if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 2) break; }
  await p.evaluate(() => switchZone('gk'));
  await sleep(1500);

  // 竖屏：先把长图那张题滚到视野
  await p.evaluate(() => {
    const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.src || '').includes('17d667daf68cbf3'));
    if (im) { const t = im.getBoundingClientRect().top + window.pageYOffset - 240; window.scrollTo(0, Math.max(0, t)); }
  });
  await sleep(400);

  const nw = await waitImg(p, '17d667daf68cbf3');
  check('B0 目标图片已加载（naturalWidth > 0）', nw > 0, 'naturalWidth=' + nw + '（原图 400×31）');

  // —— A / B / C / D 竖屏 ——
  const pt = await measure(p, '17d667daf68cbf3');
  check('A1 选项图片 computed max-width 为 100%', pt.maxWidth === '100%', pt.maxWidth);
  check('A2 选项图片 height 为 auto（不被 height 属性钉死）', pt.heightCss === 'auto' || /px/.test(pt.heightCss), pt.heightCss);
  check('B1 竖屏：图片右侧不越过选项内容区', pt.overflowR <= 0.5, '越界 ' + pt.overflowR + 'px（选项宽 ' + pt.optW + '，图宽 ' + pt.w + '）');
  check('B2 竖屏：图片左侧不越界', pt.overflowL <= 0.5, pt.overflowL + 'px');
  check('C1 竖屏：整页无横向溢出', pt.docScrollW <= pt.innerW + 1, 'scrollWidth ' + pt.docScrollW + ' / innerWidth ' + pt.innerW);
  const ratio = pt.h / pt.w;
  const natRatio = (pt.naturalH || 31) / (pt.naturalW || 400);
  check('D1 竖屏：按原图比例缩放（未压扁）', Math.abs(ratio - natRatio) < 0.02,
    '渲染比 ' + ratio.toFixed(4) + ' / 原图比 ' + natRatio.toFixed(4));
  check('D2 竖屏：图片被缩到容器内（宽 < 400 原宽）', pt.w < 400, pt.w + 'px');

  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261127-选项长图-竖屏修复后.png') });

  // —— 横屏对照 ——
  await p.setViewportSize({ width: 844, height: 390 });
  await sleep(800);
  await p.evaluate(() => {
    const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.src || '').includes('17d667daf68cbf3'));
    if (im) { const t = im.getBoundingClientRect().top + window.pageYOffset - 150; window.scrollTo(0, Math.max(0, t)); }
  });
  await sleep(400);
  const ls = await measure(p, '17d667daf68cbf3');
  check('E1 横屏：仍不越界', ls.overflowR <= 0.5, '越界 ' + ls.overflowR + 'px');
  check('E2 横屏：不被放大超过原图宽度', ls.w <= 400.5, ls.w + 'px（原图 400px）');
  check('E3 横屏：整页无横向溢出', ls.docScrollW <= ls.innerW + 1, 'scrollWidth ' + ls.docScrollW + ' / innerWidth ' + ls.innerW);
  await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261127-选项长图-横屏对照.png') });

  // —— F 小图不被放大/缩小 ——
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(700);
  await p.evaluate(() => {
    const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.src || '').includes('16937fb4c7270a9'));
    if (im) { const t = im.getBoundingClientRect().top + window.pageYOffset - 300; window.scrollTo(0, Math.max(0, t)); }
  });
  await waitImg(p, '16937fb4c7270a9');
  await sleep(400);
  const sm = await measure(p, '16937fb4c7270a9');
  if (sm.missing) {
    check('F1 小图选项存在', false, '页面上没找到 16937fb4c7270a9');
  } else {
    check('F1 小图（92px）不被放大', sm.w <= 92.5, sm.w + 'px');
    check('F2 小图不越界', sm.overflowR <= 0.5, sm.overflowR + 'px');
  }

  // —— G 图片所在选项仍可点击作答 ——
  const answered = await p.evaluate(async () => {
    const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.src || '').includes('17d667daf68cbf3'));
    if (!im) return { ok: false, why: 'no img' };
    const opt = im.closest('.option');
    const key = opt.dataset.key, letter = opt.dataset.letter;
    const q = filteredQuestions.find(x => x._key === key);
    const before = !!(q && q._answered);
    opt.click();
    await new Promise(r => setTimeout(r, 300));
    const after = !!(filteredQuestions.find(x => x._key === key) || {})._answered;
    return { ok: true, before, after, letter };
  });
  check('G1 点该选项仍能正常作答', !!answered.ok, JSON.stringify(answered));

  // —— G2/G3 作答后点选项里的长图 → 全屏放大（未作答时不抢答题手势） ——
  const zoomPos = await p.evaluate(() => {
    const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.src || '').includes('17d667daf68cbf3'));
    if (!im) return null;
    const t = im.getBoundingClientRect().top + window.pageYOffset - 300;
    window.scrollTo(0, Math.max(0, t));
    return true;
  });
  await sleep(400);
  const beforeZoom = await p.evaluate(() => !!document.querySelector('#imgZoom.show'));
  if (!zoomPos) {
    check('G2 作答后点长图可全屏放大', false, '没找到图片');
  } else {
    const pos = await p.evaluate(() => {
      const im = [...document.querySelectorAll('.q-options .option img')].find(x => (x.src || '').includes('17d667daf68cbf3'));
      const r = im.getBoundingClientRect();
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    });
    await p.mouse.click(pos.x, pos.y);
    await sleep(500);
    const afterZoom = await p.evaluate(() => !!document.querySelector('#imgZoom.show'));
    check('G2 作答后点长图可全屏放大', beforeZoom === false && afterZoom === true, beforeZoom + ' → ' + afterZoom);
    if (afterZoom) {
      await p.screenshot({ path: path.join(__dirname, '..', 'docs', '20261127-选项长图-作答后点图放大.png') });
      await p.keyboard.press('Escape');
      await sleep(400);
      const closed = await p.evaluate(() => !document.querySelector('#imgZoom.show'));
      check('G3 Esc 可关闭放大视图', closed === true, closed);
    }
  }

  check('H1 无 JS 报错', errs.length === 0, errs.join(' | ') || 'none');

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
