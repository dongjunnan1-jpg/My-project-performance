/**
 * 回归 2026-12-20：全部来源搜索框打字（软键盘弹起）时，面板不再自动上提。
 *
 * 用户口径：点「全部来源」→ 点搜索框打字，键盘弹出时面板不要往上提。
 * 期望：
 *   A 390×844、筛选栏在屏幕中部，打开来源面板记录位置；
 *   B 聚焦搜索框 + 视口逐级压矮（844→500→460→360，模拟键盘）：面板 top/left/height
 *     与打开时完全一致，不向上提、不贴键盘顶、高度上限不缩；
 *   C 键盘打开期间输入关键词，结果正常筛选，面板仍不动；
 *   D 键盘打开期间若页面被带动滚动 40px，面板仍保持原位；
 *   E 视口恢复 844：面板按当前触发格重新落位，高度保持打开时高度；
 *   F 全程无 JS 报错。
 *
 * 跑法：NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/panel-no-lift-keyboard-20261220.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const APP = 'file://' + encodeURI(require('node:path').join(__dirname, '..', 'index.html'));
const SRC = '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/资料分析_6410题.json';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

function buildFixture() {
  if (!fs.existsSync(SRC)) return null;
  const d = JSON.parse(fs.readFileSync(SRC, 'utf8'));
  const cnt = {}, picks = [];
  for (const q of d.questions || []) {
    const exam = String(q.source || '').replace(/第\d+题.*$/, '');
    if (!exam) continue;
    if ((cnt[exam] = (cnt[exam] || 0)) < 2) {
      cnt[exam]++;
      const c = JSON.parse(JSON.stringify(q));
      c._zone = 'gk';
      if (!c.bigCategory) c.bigCategory = '资料分析';
      picks.push(c);
    }
  }
  if (picks.length < 40) return null;
  const f = `${os.tmpdir()}/行测_面板不上提回归.json`;
  fs.writeFileSync(f, JSON.stringify({ name: '面板不上提回归', questionCount: picks.length, questions: picks }));
  return f;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或题目不足：' + SRC); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 90; i++) {
    await sleep(400);
    if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('gk', '__all__').length >= 40)) break;
  }
  await p.evaluate(() => { try { localStorage.removeItem('src_search_history_v1'); } catch (e) {} switchZone('gk'); });
  await sleep(1200);

  const read = () => p.evaluate(() => {
    const pn = document.getElementById('qfSourcePanel'), s = document.getElementById('sourceFilter');
    const pr = pn.getBoundingClientRect(), sr = s.getBoundingClientRect();
    const inp = pn.querySelector('.qf-shead input');
    return {
      open: pn.classList.contains('open'), sy: Math.round(scrollY),
      pL: Math.round(pr.left), pT: Math.round(pr.top), pB: Math.round(pr.bottom), pH: Math.round(pr.height),
      maxH: Math.round(parseFloat(pn.style.maxHeight) || 0),
      lockH: Math.round(pn.__qfLockH || 0), lockVh: Math.round(pn.__qfLockVh || 0),
      keepTop: pn.__qfKeepTop, inpVal: inp.value,
      sT: Math.round(sr.top), sB: Math.round(sr.bottom), vh: innerHeight,
      visibleItems: pn.querySelectorAll('.qf-opt').length,
      listH: Math.round((pn.querySelector('.qf-slist') || pn).getBoundingClientRect().height)
    };
  });

  /* 定位到筛选栏处于屏幕中部、非吸顶 */
  await p.evaluate(() => window.scrollTo(0, 0)); await sleep(600);
  const docTop = await p.evaluate(() => document.getElementById('filterBar').getBoundingClientRect().top + scrollY);
  await p.evaluate(v => window.scrollTo(0, v), Math.round(docTop + 30 - 520)); await sleep(600);
  const docked = await p.evaluate(() => document.body.classList.contains('fb-docked'));
  check('前置：筛选栏位于屏幕中部且未吸顶', !docked, 'docked=' + docked);

  const bb = await p.locator('#sourceFilter').boundingBox();
  await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2); await sleep(600);
  const a0 = await read();
  check('A 打开来源面板：正常展开（高 ' + a0.pH + '，top ' + a0.pT + '）',
    a0.open && a0.pH >= 300 && a0.pT >= 12, JSON.stringify(a0));

  /* B 聚焦 + 模拟键盘逐级压矮 */
  await p.evaluate(() => document.querySelector('#qfSourcePanel .qf-shead input').focus()); await sleep(150);
  const steps = [500, 460, 360];
  const rows = [];
  for (const h of steps) {
    await p.setViewportSize({ width: 390, height: h }); await sleep(500);
    const m = await read(); rows.push({ h, pT: m.pT, pL: m.pL, pH: m.pH, pB: m.pB, maxH: m.maxH });
  }
  const last = rows[rows.length - 1];
  check('B 键盘逐级压矮（844→500→460→360）：面板位置与高度全程不变（不上提）',
    rows.every(r => r.pT === a0.pT && r.pL === a0.pL && r.pH === a0.pH && r.maxH === a0.maxH),
    JSON.stringify({ 打开时: { pT: a0.pT, pL: a0.pL, pH: a0.pH, maxH: a0.maxH }, rows }));

  /* C 打字筛选，面板不动 */
  await p.keyboard.type('四', { delay: 60 }); await sleep(500);
  const c1 = await read();
  check('C 键盘打开时输入关键词：面板位置不变（pT ' + c1.pT + '）且结果有刷新',
    c1.open && c1.pT === a0.pT && c1.pL === a0.pL && c1.pH === a0.pH && c1.inpVal === '四' && c1.visibleItems > 0,
    JSON.stringify({ a0: { pT: a0.pT, pL: a0.pL, pH: a0.pH }, c1 }));

  /* D 聚焦期间页面被带动滚动：面板不跟着动 */
  await p.evaluate(() => window.scrollBy(0, 40)); await sleep(450);
  const d1 = await read();
  check('D 聚焦期间页面滚 40px：面板仍固定在原位（pT ' + d1.pT + '，滚动 ' + (d1.sy - c1.sy) + 'px）',
    d1.open && d1.pT === a0.pT && d1.pL === a0.pL && d1.sy === c1.sy + 40,
    JSON.stringify({ pT: d1.pT, sy: d1.sy, prevSy: c1.sy }));

  /* E 键盘收起（视口恢复）：回到打开时落位 */
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(600);
  const e1 = await read();
  /* 键盘期间页面多滚了 40px，恢复后按当前触发格落位（下方放不下则翻到上方） */
  const expE = e1.sB + 6 + e1.pH <= e1.vh - 12 ? e1.sB + 6 : Math.max(12, e1.sT - e1.pH - 6);
  check('E 视口恢复 844：面板按当前触发格重新落位（pT 期望 ' + expE + '，高度 ' + e1.pH + '，锁定视口刷新 844）',
    e1.open && Math.abs(e1.pT - expE) <= 2 && e1.pH === a0.pH && e1.lockVh === 844,
    JSON.stringify({ a0: { pT: a0.pT, pH: a0.pH }, e1 }));

  check('F 页面无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(fails === 0 ? '\n全部通过' : `\n失败 ${fails} 项`);
  await b.close();
  process.exit(fails ? 1 : 0);
})();
