/**
 * 回归：申论/综应分栏后，左材料与右侧答案必须**各自独立滚动** —— 2026-11-29
 *
 * 用户反馈：滑左侧材料时，右侧参考答案跟着一起走（因为当时两栏都跟随整页滚动）。
 *
 * 实现：>=740px 时给 .essay-split-left / .essay-split-right 各自
 *   max-height: max(320px, calc(100svh - 130px)) + overflow-y:auto + overscroll-behavior:contain。
 *
 * 断言：
 *   A. 1024×768 下两栏都能滚（scrollHeight > clientHeight）；
 *   B. 设左栏 scrollTop 后，右栏 scrollTop 与 window.scrollY 都不变；
 *   C. 设右栏 scrollTop 后，左栏 scrollTop 与 window.scrollY 都不变；
 *   D. 鼠标滚轮落在左栏：左栏滚、页面不滚（overscroll 不传链）；
 *   E. computed overscroll-behavior 为 contain、overflow-y 为 auto；
 *   F. 744×1000（iPad mini 竖屏）同样成立，且栏高不超过视口；
 *   G. 390×844（手机竖屏）回到普通堆叠，两栏不锁高（overflow visible / 高度不受限）；
 *   H. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-split-scroll-lock.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SL_DIR = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/申论总库';
const TMP = path.join(os.tmpdir(), 'essay-split-lock');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

function buildFixture() {
  const files = fs.readdirSync(SL_DIR).filter(f => /^申论_.*\.json$/.test(f)).sort();
  for (const f of files) {
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(SL_DIR, f), 'utf8')); } catch (e) { continue; }
    const paper = (data.papers || []).find(p => Array.isArray(p.fullData) && p.fullData.length >= 2 && (p.materials || []).length >= 2);
    if (!paper) continue;
    fs.mkdirSync(TMP, { recursive: true });
    const out = path.join(TMP, '申论独立滚动_1卷.json');
    fs.writeFileSync(out, JSON.stringify({ meta: data.meta, papers: [paper] }));
    return { file: out, name: paper.paperName, nq: paper.fullData.length, nm: paper.materials.length };
  }
  return null;
}

const state = p => p.evaluate(() => {
  const sp = document.querySelector('.essay-split');
  if (!sp) return { missing: true };
  const l = sp.querySelector('.essay-split-left'), r = sp.querySelector('.essay-split-right');
  const cl = getComputedStyle(l), cr = getComputedStyle(r);
  return {
    left: { sh: l.scrollHeight, ch: l.clientHeight, st: l.scrollTop },
    right: { sh: r.scrollHeight, ch: r.clientHeight, st: r.scrollTop },
    winY: window.scrollY,
    cssL: { oy: cl.overflowY, osb: cl.overscrollBehaviorY || cl.overscrollBehavior, mh: cl.maxHeight, h: Math.round(l.getBoundingClientRect().height) },
    cssR: { oy: cr.overflowY, osb: cr.overscrollBehaviorY || cr.overscrollBehavior, mh: cr.maxHeight, h: Math.round(r.getBoundingClientRect().height) },
    vh: window.innerHeight, vw: window.innerWidth,
    scrollW: document.documentElement.scrollWidth,
  };
});

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('申论总库里没找到可用的卷'); process.exit(2); }
  console.log('测试用卷：' + fx.name + '（' + fx.nq + '题 / ' + fx.nm + '材料）');

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1024, height: 768 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 120; i++) { await sleep(400); if (await p.evaluate(() => getZoneQuestions('sl', '__all__').length) > 0) break; }
  await p.evaluate(() => switchZone('sl'));
  await sleep(1500);
  /* [2026-11-30] 分区默认视图改为「题型专项练习」卡片；本测试验证的是列表视图，
     先显式切到列表视图再断言。 */
  await p.evaluate(() => essaySetView('list'));
  await sleep(1200);
  /* [UI 2026-12-21] 列表视图改为「试卷卡 + 紧凑题目行」，展开第一道题的 .essay-row 才能看到完整分栏题卡 */
  await p.evaluate(() => { const d = document.querySelector('.essay-paper-group'); if (d) d.open = true; const r = document.querySelector('.essay-row'); if (r) r.open = true; });
  await sleep(800);
  // 默认参考答案是折叠的，右栏内容会短于锁高（那样测不出「右栏可滚」），先全部展开
  await p.evaluate(() => {
    document.querySelectorAll('.essay-split-right details').forEach(d => { d.open = true; });
  });
  await sleep(600);

  // —— A 两栏可滚 ——
  let s = await state(p);
  if (s.missing) { console.error('没渲染出 .essay-split'); process.exit(2); }
  check('A1 1024 下左栏可滚（scrollHeight > clientHeight）', s.left.sh > s.left.ch + 20, s.left.sh + ' > ' + s.left.ch);
  check('A2 1024 下右栏可滚（scrollHeight > clientHeight）', s.right.sh > s.right.ch + 20, s.right.sh + ' > ' + s.right.ch);
  check('A3 两栏高度都不超过视口', s.cssL.h <= s.vh && s.cssR.h <= s.vh, s.cssL.h + ' / ' + s.cssR.h + ' / vh ' + s.vh);

  // —— B 左栏滚动不影响右栏 ——
  await p.evaluate(() => { document.querySelector('.essay-split-left').scrollTop = 160; });
  await sleep(400);
  s = await state(p);
  check('B1 左栏确实滚动了', s.left.st > 100, 'scrollTop=' + s.left.st);
  check('B2 左栏滚动后右栏 scrollTop 仍为 0', s.right.st === 0, 'right.st=' + s.right.st);
  check('B3 左栏滚动后页面未滚动', s.winY === 0, 'window.scrollY=' + s.winY);

  // —— C 右栏滚动不影响左栏 ——
  const leftBefore = s.left.st;
  await p.evaluate(() => { document.querySelector('.essay-split-right').scrollTop = 120; });
  await sleep(400);
  s = await state(p);
  check('C1 右栏确实滚动了', s.right.st > 80, 'scrollTop=' + s.right.st);
  check('C2 右栏滚动后左栏 scrollTop 未变', s.left.st === leftBefore, leftBefore + ' → ' + s.left.st);
  check('C3 右栏滚动后页面未滚动', s.winY === 0, 'window.scrollY=' + s.winY);

  // —— D 真实滚轮落在左栏 ——
  await p.evaluate(() => { document.querySelector('.essay-split-left').scrollTop = 0; document.querySelector('.essay-split-right').scrollTop = 0; window.scrollTo(0, 0); });
  await sleep(300);
  // 先把左栏滚进视口，否则鼠标坐标落在页面外，滚轮只滚整页
  await p.evaluate(() => document.querySelector('.essay-split-left').scrollIntoView({ block: 'start' }));
  await sleep(400);
  const box = await p.evaluate(() => {
    const r = document.querySelector('.essay-split-left').getBoundingClientRect();
    const y = Math.max(10, Math.min(r.top + 100, window.innerHeight - 60));
    return { x: Math.round(r.left + r.width / 2), y: Math.round(y), top: Math.round(r.top) };
  });
  const yBefore = await p.evaluate(() => window.scrollY);
  await p.mouse.move(box.x, box.y);
  await p.mouse.wheel(0, 300);
  await sleep(600);
  s = await state(p);
  check('D0 左栏已在视口内', box.top > -20 && box.top < s.vh - 100, 'top=' + box.top + ' y=' + box.y);
  check('D1 滚轮滚左栏：左栏内容滚动', s.left.st > 60, 'left.st=' + s.left.st);
  check('D2 滚轮滚左栏：页面没被带着滚', Math.abs(s.winY - yBefore) < 3, yBefore + ' → ' + s.winY);
  check('D3 滚轮滚左栏：右栏没被带着滚', s.right.st < 3, 'right.st=' + s.right.st);

  // —— E CSS 生效 ——
  check('E1 overflow-y 为 auto', s.cssL.oy === 'auto' && s.cssR.oy === 'auto', s.cssL.oy + ' / ' + s.cssR.oy);
  check('E2 overscroll-behavior 为 contain', s.cssL.osb === 'contain' && s.cssR.osb === 'contain', s.cssL.osb + ' / ' + s.cssR.osb);
  check('E3 max-height 已计算为像素值', /px$/.test(s.cssL.mh) && /px$/.test(s.cssR.mh), s.cssL.mh + ' / ' + s.cssR.mh);

  // —— F iPad mini 竖屏 744 ——
  await p.setViewportSize({ width: 744, height: 1000 });
  await sleep(700);
  s = await state(p);
  check('F1 744×1000 分栏且两栏都锁高', s.cssL.oy === 'auto' && s.cssR.oy === 'auto' && s.cssL.h <= s.vh, s.cssL.h + ' / vh ' + s.vh);
  check('F2 744×1000 无横向溢出', s.scrollW <= s.vw + 1, s.scrollW + ' / ' + s.vw);
  const f743 = await p.evaluate(() => {
    const l = document.querySelector('.essay-split-left'), r = document.querySelector('.essay-split-right');
    l.scrollTop = 100; r.scrollTop = 0;
    return { lst: l.scrollTop, rst: r.scrollTop, wy: window.scrollY };
  });
  await sleep(300);
  const f743b = await p.evaluate(() => ({ lst: document.querySelector('.essay-split-left').scrollTop, rst: document.querySelector('.essay-split-right').scrollTop }));
  check('F3 744 下左右互不影响', f743b.lst === f743.lst && f743b.rst === 0, f743b.lst + ' / ' + f743b.rst);

  // —— G 手机竖屏 390 恢复堆叠、不锁高 ——
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(700);
  s = await state(p);
  check('G1 390 下退回堆叠（overflow 非 auto）', s.cssL.oy !== 'auto' && s.cssR.oy !== 'auto', s.cssL.oy + ' / ' + s.cssR.oy);
  check('G2 390 下没有独立内滚（clientHeight≈scrollHeight）', Math.abs(s.left.ch - s.left.sh) < 4 && Math.abs(s.right.ch - s.right.sh) < 4,
    s.left.ch + '/' + s.left.sh + ' · ' + s.right.ch + '/' + s.right.sh);
  check('G3 390 无横向溢出', s.scrollW <= s.vw + 1, s.scrollW + ' / ' + s.vw);

  check('H1 无 JS 报错', errs.length === 0, errs.join(' | ') || 'none');

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
