/**
 * 回归：申论/综应当前页改成「左材料 · 右题目+答案+笔记」左右分栏 —— 2026-11-29
 *
 * 用户诉求：左侧放资料（材料），右侧放题目、参考答案/解析、以及填答案的笔记框。
 *
 * 实现：renderShenLunPaper 把材料拼成 .essay-split-left，题目/答案/解析/笔记框拼成
 *   .essay-split-right，外面套 .essay-split。CSS 只在 >=820px 时用 grid 两列，
 *   窄屏 display:block 仍是「材料在上、题目在下」的旧顺序（竖屏两栏各 170px 读不了材料）。
 *
 * 断言：
 *   A. 1280×900（电脑）：grid 两列、同一行、左右等宽、左栏只有材料；
 *   B. 右栏含题目 / 参考答案 / 解析 / 笔记框；
 *   C. 844×390（手机横屏）：同样是两列且不横向溢出；
 *   D. 390×844（手机竖屏）：退回上下堆叠，材料在题目之前，无横向溢出；
 *   E. 700（<740）堆叠、744（iPad mini 竖屏，>=740）分栏，断点生效；
 *   F. 参考答案 details 仍能展开；
 *   G. 笔记框仍能输入并更新字数（包裹后 data-key 绑定没断）；
 *   H. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/essay-split-layout.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SL_DIR = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/申论总库';
const TMP = path.join(os.tmpdir(), 'essay-split-test');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 从申论总库里挑第一份「fullData 是数组、≥2 题、≥2 材料」的卷，产出一卷的 fixture
function buildFixture() {
  const files = fs.readdirSync(SL_DIR).filter(f => /^申论_.*\.json$/.test(f)).sort();
  for (const f of files) {
    let data;
    try { data = JSON.parse(fs.readFileSync(path.join(SL_DIR, f), 'utf8')); } catch (e) { continue; }
    const paper = (data.papers || []).find(p => Array.isArray(p.fullData) && p.fullData.length >= 2 && (p.materials || []).length >= 2);
    if (!paper) continue;
    fs.mkdirSync(TMP, { recursive: true });
    const out = path.join(TMP, '申论分栏_1卷.json');
    fs.writeFileSync(out, JSON.stringify({ meta: data.meta, papers: [paper] }));
    return { file: out, name: paper.paperName, nq: paper.fullData.length, nm: paper.materials.length };
  }
  return null;
}

const geo = p => p.evaluate(() => {
  const sp = document.querySelector('.essay-split');
  if (!sp) return { missing: true };
  const l = sp.querySelector('.essay-split-left'), r = sp.querySelector('.essay-split-right');
  const lr = l.getBoundingClientRect(), rr = r.getBoundingClientRect();
  return {
    display: getComputedStyle(sp).display,
    leftW: Math.round(lr.width), rightW: Math.round(rr.width),
    sameRow: Math.abs(lr.top - rr.top) < 2,
    stacked: rr.top >= lr.bottom - 1,
    gap: Math.round(rr.left - lr.right),
    scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth,
    mats: l.querySelectorAll('.q-material').length,
    leftHasContent: !!l.querySelector('.q-content'),
    rightHasContent: !!r.querySelector('.q-content'),
    rightHasAnswer: !!r.querySelector('.essay-answer'),
    rightHasNote: !!r.querySelector('.essay-note-box'),
  };
});

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('申论总库里没找到可用的卷'); process.exit(2); }
  console.log('测试用卷：' + fx.name + '（' + fx.nq + '题 / ' + fx.nm + '材料）');

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 120; i++) { await sleep(400); if (await p.evaluate(() => getZoneQuestions('sl', '__all__').length) > 0) break; }
  await p.evaluate(() => switchZone('sl'));
  await sleep(1500);
  /* [2026-11-30] 分区默认视图改为「题型专项练习」卡片；本测试验证的是列表视图的
     左右分栏布局，先显式切到列表视图再断言。 */
  await p.evaluate(() => essaySetView('list'));
  await sleep(1200);
  /* [UI 2026-12-21] 列表视图改为「试卷卡 + 紧凑题目行」，展开第一道题的 .essay-row 才能看到完整分栏题卡 */
  await p.evaluate(() => { const d = document.querySelector('.essay-paper-group'); if (d) d.open = true; const r = document.querySelector('.essay-row'); if (r) r.open = true; });
  await sleep(700);

  // —— A / B 电脑 1280 ——
  const desk = await geo(p);
  check('A0 页面渲染出 .essay-split', !desk.missing, JSON.stringify(desk).slice(0, 80));
  check('A1 1280px 下是 grid 两列', desk.display === 'grid', desk.display);
  check('A2 两栏在同一行（并排）', desk.sameRow === true, 'leftW=' + desk.leftW + ' rightW=' + desk.rightW);
  check('A3 两栏等宽（差 ≤4px）', Math.abs(desk.leftW - desk.rightW) <= 4, desk.leftW + ' / ' + desk.rightW);
  check('A4 两栏间距 12~24px', desk.gap >= 12 && desk.gap <= 24, desk.gap + 'px');
  check('B1 左栏有材料、且不含题干', desk.mats >= 1 && desk.leftHasContent === false, '材料 ' + desk.mats + ' 段');
  check('B2 右栏有题干', desk.rightHasContent === true, desk.rightHasContent);
  check('B3 右栏有参考答案', desk.rightHasAnswer === true, desk.rightHasAnswer);
  check('B4 右栏有笔记框', desk.rightHasNote === true, desk.rightHasNote);

  // —— C 手机横屏 844 ——
  await p.setViewportSize({ width: 844, height: 390 });
  await sleep(700);
  const land = await geo(p);
  check('C1 844px（横屏）仍是两列', land.display === 'grid' && land.sameRow === true, land.display + ' / 同排 ' + land.sameRow);
  check('C2 844px 无横向溢出', land.scrollW <= land.innerW + 1, land.scrollW + ' / ' + land.innerW);

  // —— D 手机竖屏 390 ——
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(700);
  const port = await geo(p);
  check('D1 390px（竖屏）退回上下堆叠', port.display === 'block' && port.stacked === true, port.display + ' / 堆叠 ' + port.stacked);
  check('D2 390px 材料宽度占满（不被压成半栏）', port.leftW >= port.rightW - 1 && port.leftW > 250, port.leftW + ' / ' + port.rightW);
  check('D3 390px 无横向溢出', port.scrollW <= port.innerW + 1, port.scrollW + ' / ' + port.innerW);

  // —— E 断点 740（iPad mini 竖屏 744 必须分栏） ——
  await p.setViewportSize({ width: 700, height: 900 });
  await sleep(600);
  const b700 = await geo(p);
  await p.setViewportSize({ width: 744, height: 1000 });
  await sleep(600);
  const b744 = await geo(p);
  check('E1 700px（<740）堆叠', b700.display === 'block', b700.display);
  check('E2 744px（iPad mini 竖屏）分栏', b744.display === 'grid', b744.display);
  check('E3 744px 两栏各 >300px', b744.leftW > 300 && b744.rightW > 300, b744.leftW + ' / ' + b744.rightW);

  // —— E4 iPad 768 / 1024 ——
  await p.setViewportSize({ width: 768, height: 1024 });
  await sleep(600);
  const ipadP = await geo(p);
  await p.setViewportSize({ width: 1024, height: 768 });
  await sleep(600);
  const ipadL = await geo(p);
  check('E4 768×1024（iPad 竖屏）分栏', ipadP.display === 'grid' && ipadP.sameRow === true, ipadP.display);
  check('E5 1024×768（iPad 横屏）分栏且不溢出', ipadL.display === 'grid' && ipadL.scrollW <= ipadL.innerW + 1, ipadL.display + ' / ' + ipadL.scrollW);

  // —— F 参考答案能展开 ——
  const opened = await p.evaluate(() => {
    const d = document.querySelector('.essay-answer');
    if (!d) return null;
    const before = d.open;
    d.querySelector('summary').click();
    return { before, after: d.open, textLen: (d.querySelector('div') || {}).textContent ? d.querySelector('div').textContent.trim().length : 0 };
  });
  check('F1 参考答案 details 点开有效', !!opened && opened.after !== opened.before && opened.textLen > 20,
    opened ? (opened.before + '→' + opened.after + '，正文 ' + opened.textLen + ' 字') : 'no details');

  // —— G 笔记框可输入并更新字数 ——
  const note = await p.evaluate(() => {
    const t = document.querySelector('.essay-note-box .essay-note-input');
    if (!t) return { missing: true };
    const box = t.closest('.essay-note-box');
    t.value = '测试：先列问题，再提对策，对策分条。';
    t.dispatchEvent(new Event('input', { bubbles: true }));
    const cnt = box.querySelector('.essay-note-count');
    return { missing: false, count: cnt ? cnt.textContent.trim() : null, stored: (function () { try { return !!localStorage.getItem(t.dataset.key); } catch (e) { return null; } })() };
  });
  check('G1 笔记能输入且字数更新', !note.missing && /[1-9]\d*\s*字/.test(String(note.count)), note.count);

  check('H1 无 JS 报错', errs.length === 0, errs.join(' | ') || 'none');

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
