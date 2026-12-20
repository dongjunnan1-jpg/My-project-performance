/**
 * 回归：筛选面板高度锁只在「面板内输入框聚焦 + 视口高度骤降 >40px」时生效
 * 2026-12-19 修复：原先只比高度差，视口永久变矮 >40px 后 kbShrink 一直为真，
 * 面板 overflow 时被贴到视口底边（vh-12-h）而不跟触发格；844→800 实测盖住筛选格。
 *
 * 断言：
 *   A 全新手机会话（390×844）：打开年份面板贴格子下方；滚动 40px 面板随格子重贴；
 *   B 视口高度 844→800 / 800→760（无输入框聚焦，宽度不变）：再开面板按「翻到格子上方」
 *     公式落位（max(12, tT-h-6)），不贴底；__qfLockVh 同步刷新为新高度；
 *   C 键盘场景：来源面板内搜索框聚焦 + 视口高度 844→560：面板冻结在键盘前位置与高度，
 *     不上提、不贴底（2026-12-20 用户要求）；高度恢复 844 后按格子重算，锁定值复位。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/panel-lock-keyboard-20261219.check.js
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
  const f = `${os.tmpdir()}/行测_面板高度锁回归.json`;
  fs.writeFileSync(f, JSON.stringify({ name: '面板高度锁回归', questionCount: picks.length, questions: picks }));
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
  p.on('dialog', async d => { await d.dismiss(); });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 90; i++) {
    await sleep(400);
    if (await p.evaluate(() => typeof getZoneQuestions === 'function' && getZoneQuestions('gk', '__all__').length >= 40)) break;
  }
  await p.evaluate(() => { try { localStorage.removeItem('src_search_history_v1'); } catch (e) {} switchZone('gk'); });
  await sleep(1200);

  const read = (panelId, triggerId) => p.evaluate(([pid, tid]) => {
    const pn = document.getElementById(pid), t = document.getElementById(tid);
    const pr = pn.getBoundingClientRect(), tr = t.getBoundingClientRect();
    return {
      open: pn.classList.contains('open'), sy: Math.round(scrollY),
      tL: Math.round(tr.left), tT: Math.round(tr.top), tB: Math.round(tr.bottom),
      pL: Math.round(pr.left), pT: Math.round(pr.top), pB: Math.round(pr.bottom), pH: Math.round(pr.height),
      maxH: parseFloat(pn.style.maxHeight) || 0,
      lockH: Math.round(pn.__qfLockH || 0), lockVh: Math.round(pn.__qfLockVh || 0),
      vw: innerWidth, vh: innerHeight
    };
  }, [panelId, triggerId]);
  const closeAll = async () => { await p.evaluate(() => qfCloseAllPanels()); await sleep(200); };
  const tap = async sel => {
    const bb = await p.locator(sel).boundingBox();
    if (!bb) return false;
    await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await sleep(560);
    return true;
  };
  /* 未翻上时应贴格子下方：tB+6；放不下翻上方：max(12, tT - pH - 6) */
  const anchorTop = m => (m.tB + 6 + m.pH <= m.vh - 12 ? m.tB + 6 : Math.max(12, m.tT - m.pH - 6));

  /* A 全新手机会话：贴格 + 滚动跟随 */
  await p.evaluate(() => window.scrollTo(0, 400)); await sleep(600);
  await tap('#yearFilter');
  const a0 = await read('qfPanel', 'yearFilter');
  check('A 手机 390×844 首开年份面板：按规则贴触发格（pT 期望 ' + anchorTop(a0) + '，下方放不下则翻上方）',
    a0.open && Math.abs(a0.pT - anchorTop(a0)) <= 1,
    JSON.stringify(a0));
  await p.evaluate(() => window.scrollBy(0, 40)); await sleep(500);
  const a1 = await read('qfPanel', 'yearFilter');
  check('A2 滚 40px：面板不收起并随格子重贴（tB ' + a0.tB + '→' + a1.tB + '，pT ' + a0.pT + '→' + a1.pT + '）',
    a1.open && Math.abs(a1.tB - a0.tB) >= 30 && Math.abs(a1.pT - anchorTop(a1)) <= 1,
    JSON.stringify({ a0: { tB: a0.tB, pT: a0.pT }, a1: { tB: a1.tB, pT: a1.pT, pH: a1.pH, vh: a1.vh, exp: anchorTop(a1) } }));
  await closeAll();

  /* B 视口永久变矮（无聚焦）：不再走 kbShrink，翻上落点 + 锁定值刷新 */
  await p.evaluate(() => window.scrollTo(0, 400)); await sleep(500);
  await p.setViewportSize({ width: 390, height: 800 }); await sleep(600);
  await tap('#yearFilter');
  const b1 = await read('qfPanel', 'yearFilter');
  check('B 844→800 无聚焦再开：贴格子下方（pT 期望 ' + anchorTop(b1) + '）且锁定高度刷新为 800（旧逻辑残留 844）',
    b1.open && Math.abs(b1.pT - anchorTop(b1)) <= 1 && b1.lockVh === 800,
    JSON.stringify(b1));
  await closeAll();
  await p.setViewportSize({ width: 390, height: 760 }); await sleep(600);
  await tap('#yearFilter');
  const b2 = await read('qfPanel', 'yearFilter');
  check('B2 800→760 再开：同样按格子落位，锁定值刷新为 760（pT 期望 ' + anchorTop(b2) + '）',
    b2.open && Math.abs(b2.pT - anchorTop(b2)) <= 1 && b2.lockVh === 760 && b2.pT !== b2.vh - 12 - b2.pH,
    JSON.stringify(b2));
  await closeAll();

  /* C 键盘场景：来源搜索框聚焦 + 视口骤降 → 沿用旧高度上限、贴可视底边 */
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(600);
  await p.evaluate(() => window.scrollTo(0, 1400)); await sleep(600);
  const docked = await p.evaluate(() => document.body.classList.contains('fb-docked') && !document.body.classList.contains('fb-open'));
  if (docked) { await p.evaluate(() => document.getElementById('fbDockToggle').click()); await sleep(450); }
  await tap('#sourceFilter');
  const c0 = await read('qfSourcePanel', 'sourceFilter');
  await p.evaluate(() => document.querySelector('#qfSourcePanel .qf-shead input').focus());
  await sleep(120);
  await p.setViewportSize({ width: 390, height: 560 }); await sleep(600);
  const c1 = await read('qfSourcePanel', 'sourceFilter');
  check('C 键盘模拟（聚焦搜索框 + 844→560）：面板冻结在键盘前位置（pT/pB/pH 与 c0 一致）、高度上限不缩（' + c0.maxH + '）、不再上提',
    c1.open && c1.pT === c0.pT && c1.pB === c0.pB && c1.pH === c0.pH &&
    c1.lockH === c0.lockH && c1.maxH === c0.maxH && c1.lockVh === 844,
    JSON.stringify({ c0: { lockH: c0.lockH, maxH: c0.maxH, pT: c0.pT, pB: c0.pB, pH: c0.pH }, c1 }));
  await p.setViewportSize({ width: 390, height: 844 }); await sleep(600);
  const c2 = await read('qfSourcePanel', 'sourceFilter');
  check('C2 高度恢复 844：锁定值刷新回 844，面板回到格子下方（pT 期望 ' + anchorTop(c2) + '）',
    c2.open && c2.lockVh === 844 && Math.abs(c2.pT - anchorTop(c2)) <= 1,
    JSON.stringify(c2));

  check('页面无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(fails === 0 ? '\n全部通过' : `\n失败 ${fails} 项`);
  await b.close();
  process.exit(fails ? 1 : 0);
})();
