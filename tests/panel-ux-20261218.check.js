/**
 * 回归：筛选面板交互修复（2026-12-18b~e）
 *
 * 背景（用户评审确认的问题清单）：
 *   ① 多选面板（年份/地区/来源）没有「完成」按钮，单选面板有；手机无 Esc 时无从收起；
 *   ② 筛选条吸顶折叠后筛选格 display:none，开着的面板被挪到屏幕外（top=-783/-1049）却仍算 open，
 *      展开筛选条后第一次点格子只把隐藏面板关掉，看着像「点不动」；
 *   ③ 排序面板分「排序」「正确率区间」两组却点一项就收起，要同时设两项必须重开面板；
 *   ④ 来源搜索历史在输入停顿 500ms 就落库，实测「四」+「四川」会把前缀也记进历史；
 *   ⑤ 触发器没有 aria-expanded / aria-controls；历史胶囊 28px、清除按钮 21px 偏小；
 *   ⑥ 状态面板「默认」勾选框用 ☑/☐ 字符（违反「界面图标一律 SVG」规范）。
 *
 * 修复口径（不改筛选逻辑本身，只改交互）：
 *   - 年份/地区/来源/排序面板底部加「完成」：只收起面板，不改任何筛选值；
 *   - 排序面板选完不自动收起，由「完成」/再点按钮/Esc 收起；
 *   - 吸顶（applyDock true）与收起展开条（setOpen false）时调 qfCloseAllPanels()；
 *   - 来源历史只在明确确认时落库（回车 / 点选结果 / 关闭面板 / 点历史胶囊且仍命中）；
 *   - 触发器补 aria-expanded / aria-controls / aria-haspopup；
 *   - 历史胶囊 36px 高、清除按钮 ≥32px 高；「默认」勾选框改 SVG；窄屏排序短标签改文字。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/panel-ux-20261218.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const os = require('node:os');
const APP = 'file://' + encodeURI(require('node:path').join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/资料分析_6410题.json';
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
  if (picks.length < 60) return null;
  const f = `${os.tmpdir()}/行测_面板交互修复测试.json`;
  fs.writeFileSync(f, JSON.stringify({ name: '面板交互修复', questionCount: picks.length, questions: picks }));
  return f;
}

(async () => {
  const fixture = buildFixture();
  if (!fixture) { console.error('源题库不存在或来源不足：' + SRC); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({ viewport: { width: 1100, height: 900 } });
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

  const openIds = () => p.evaluate(() =>
    [...document.querySelectorAll('.qf-panel.open, .sf-multi-panel.open')].map(e => e.id));
  const clickBox = async sel => {
    const bb = await p.locator(sel).boundingBox();
    if (!bb) return false;
    await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await sleep(380);
    return true;
  };

  /* ① 年份面板：底部「完成」+ 触发器 ARIA */
  await clickBox('#yearFilter');
  let st = await p.evaluate(() => {
    const pn = document.getElementById('qfPanel');
    const y = document.getElementById('yearFilter');
    return {
      open: pn.classList.contains('open'),
      done: !!pn.querySelector('.qf-foot .qf-done'),
      aria: y.getAttribute('aria-expanded'),
      controls: y.getAttribute('aria-controls'),
      haspopup: y.getAttribute('aria-haspopup')
    };
  });
  check('① 年份面板打开：含「完成」按钮，触发器 aria-expanded=true / aria-controls=qfPanel',
    st.open && st.done && st.aria === 'true' && st.controls === 'qfPanel' && st.haspopup === 'listbox', JSON.stringify(st));
  await p.evaluate(() => document.querySelector('#qfPanel .qf-done').click());
  await sleep(300);
  st = await p.evaluate(() => ({
    open: document.getElementById('qfPanel').classList.contains('open'),
    aria: document.getElementById('yearFilter').getAttribute('aria-expanded'),
    year: filterState.year
  }));
  check('①b 点「完成」收起面板、aria-expanded=false、筛选值不变',
    !st.open && st.aria === 'false' && st.year === 'all', JSON.stringify(st));

  /* ② 吸顶折叠：面板必须一起收起；展开条后点格子一次就能打开，收起条时面板也收起 */
  await p.evaluate(() => window.scrollTo(0, 0)); await sleep(300);
  await clickBox('#yearFilter'); await sleep(400);
  check('② 吸顶前：年份面板已打开', (await openIds()).includes('qfPanel'));
  await p.evaluate(() => window.scrollTo(0, 1600)); await sleep(800);
  st = await p.evaluate(() => ({
    cls: document.body.className,
    open: [...document.querySelectorAll('.qf-panel.open, .sf-multi-panel.open')].map(e => e.id),
    yearDisplay: getComputedStyle(document.getElementById('yearFilter')).display
  }));
  check('②b 滚到吸顶折叠：面板全部收起（无屏幕外 open 面板），筛选格已隐藏',
    st.cls.includes('fb-docked') && st.open.length === 0 && st.yearDisplay === 'none', JSON.stringify(st));
  await p.evaluate(() => document.getElementById('fbDockToggle').click()); await sleep(450);
  await clickBox('#sourceFilter');
  st = await p.evaluate(() => {
    const pn = document.getElementById('qfSourcePanel');
    const r = pn.getBoundingClientRect();
    return { open: pn.classList.contains('open'), top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight };
  });
  check('②c 展开吸顶条后：一次点击即打开来源面板且完整在视口内',
    st.open && st.top >= 0 && st.bottom <= st.vh + 1, JSON.stringify(st));
  await p.evaluate(() => document.getElementById('fbDockToggle').click()); await sleep(450);
  st = await p.evaluate(() => ({
    open: [...document.querySelectorAll('.qf-panel.open, .sf-multi-panel.open')].map(e => e.id),
    cls: document.body.className
  }));
  check('②d 再点「收起」吸顶条：开着的来源面板一并收起（不留在屏幕外）',
    st.open.length === 0 && st.cls.includes('fb-docked') && !st.cls.includes('fb-open'), JSON.stringify(st));
  await p.evaluate(() => window.scrollTo(0, 0)); await sleep(600);

  /* ③ 排序面板：两组连续可选，「完成」收起 */
  await p.evaluate(() => { try { clearFilters(); } catch (e) {} }); await sleep(400);
  await clickBox('#sfMultiBtn');
  await p.evaluate(() => document.querySelector('#sfMultiPanel .sf-opt[data-group="sort"][data-value="ratioDesc"]').click());
  await sleep(450);
  st = await p.evaluate(() => ({
    open: !!document.querySelector('#sfMultiPanel.open'),
    sortBy: filterState.sortBy,
    aria: document.getElementById('sfMultiBtn').getAttribute('aria-expanded')
  }));
  check('③ 选排序后写入 filterState 且面板保持打开（aria-expanded 仍为 true）',
    st.open && st.sortBy === 'ratioDesc' && st.aria === 'true', JSON.stringify(st));
  await p.evaluate(() => document.querySelector('#sfMultiPanel .sf-opt[data-group="range"][data-value="range61_80"]').click());
  await sleep(450);
  st = await p.evaluate(() => ({
    open: !!document.querySelector('#sfMultiPanel.open'),
    sortBy: filterState.sortBy, range: filterState.ratioRange,
    done: !!document.querySelector('#sfMultiPanel .sf-multi-done')
  }));
  check('③b 不重开面板即可再选区间：两项同时生效、面板仍打开、含「完成」按钮',
    st.open && st.sortBy === 'ratioDesc' && st.range === 'range61_80' && st.done, JSON.stringify(st));
  await p.evaluate(() => document.getElementById('sfMultiDone').click());
  await sleep(350);
  st = await p.evaluate(() => ({
    open: !!document.querySelector('#sfMultiPanel.open'),
    aria: document.getElementById('sfMultiBtn').getAttribute('aria-expanded'),
    sortBy: filterState.sortBy, range: filterState.ratioRange
  }));
  check('③c 点「完成」收起排序面板，aria-expanded=false，两项筛选值保留',
    !st.open && st.aria === 'false' && st.sortBy === 'ratioDesc' && st.range === 'range61_80', JSON.stringify(st));
  await p.evaluate(() => { try { clearFilters(); } catch (e) {} }); await sleep(400);

  /* ④ 来源面板：「完成」、历史只在确认后落库、触控尺寸 */
  await p.evaluate(() => { try { localStorage.removeItem('src_search_history_v1'); } catch (e) {} });
  await clickBox('#sourceFilter');
  st = await p.evaluate(() => ({
    open: !!document.querySelector('#qfSourcePanel.open'),
    done: !!document.querySelector('#qfSourcePanel .qf-foot .qf-done'),
    aria: document.getElementById('sourceFilter').getAttribute('aria-expanded')
  }));
  check('④ 来源面板打开：含「完成」按钮，触发器 aria-expanded=true',
    st.open && st.done && st.aria === 'true', JSON.stringify(st));
  await p.fill('#qfSourcePanel .qf-search-input', '四'); await sleep(800);
  const h1 = await p.evaluate(() => localStorage.getItem('src_search_history_v1'));
  await p.fill('#qfSourcePanel .qf-search-input', '四川'); await sleep(800);
  const h2 = await p.evaluate(() => localStorage.getItem('src_search_history_v1'));
  check('④b 输入「四」→「四川」并各停顿 0.8 秒：均不落库（无前缀污染）', h1 === null && h2 === null, `${h1} / ${h2}`);
  await p.keyboard.press('Enter'); await sleep(300);
  const h3 = await p.evaluate(() => localStorage.getItem('src_search_history_v1'));
  check('④c 回车确认后只记完成词：["四川"]', h3 === '["四川"]', String(h3));
  await p.evaluate(() => document.querySelector('#qfSourcePanel .qf-done').click()); await sleep(300);
  st = await p.evaluate(() => ({
    open: !!document.querySelector('#qfSourcePanel.open'),
    aria: document.getElementById('sourceFilter').getAttribute('aria-expanded')
  }));
  check('④d 点「完成」收起来源面板，aria-expanded=false', !st.open && st.aria === 'false', JSON.stringify(st));
  await clickBox('#sourceFilter');
  st = await p.evaluate(() => {
    const chip = document.querySelector('#qfSourcePanel .qf-shchip');
    const clr = document.querySelector('#qfSourcePanel .qf-shclear');
    const cr = chip ? chip.getBoundingClientRect() : null;
    const lr = clr ? clr.getBoundingClientRect() : null;
    return {
      chips: [...document.querySelectorAll('#qfSourcePanel .qf-shchip')].map(c => c.getAttribute('data-kw')),
      chipH: cr ? Math.round(cr.height) : 0,
      clrH: lr ? Math.round(lr.height) : 0
    };
  });
  check('④e 重开面板：历史胶囊显示「四川」，胶囊高 ≥36px、清除按钮高 ≥32px',
    st.chips.join(',') === '四川' && st.chipH >= 36 && st.clrH >= 32, JSON.stringify(st));
  await p.keyboard.press('Escape'); await sleep(250);

  /* ⑤ 状态面板「默认」勾选框改用 SVG，不再出现 ☑/☐ 字符 */
  await clickBox('#statusFilter');
  st = await p.evaluate(() => {
    const pn = document.getElementById('statusFilterPanel');
    const ck = pn.querySelector('.qf-def-ck');
    return {
      open: pn.classList.contains('open'),
      hasSvg: !!(ck && ck.querySelector('svg')),
      noGlyph: !/[☑☐]/.test(pn.textContent || '')
    };
  });
  check('⑤ 状态面板「默认」勾选框为 SVG，面板文本无 ☑/☐ 字符',
    st.open && st.hasSvg && st.noGlyph, JSON.stringify(st));

  /* ⑤b [FIX 2026-12-19f] 单选面板（模块/话题/细分/状态/省份）收起方式统一：
     头部不再有「关闭」，底部与多选/排序面板同一位置同为「完成」；点它只收起、不改筛选值 */
  const uni = await p.evaluate(() => {
    const pn = document.getElementById('statusFilterPanel');
    const headBtns = [...pn.querySelectorAll('.qf-head button')].map(b => b.textContent.trim());
    const done = pn.querySelector('.qf-foot .qf-done');
    const sel = document.getElementById('statusFilter');
    return { headBtns, hasDone: !!done, doneText: done ? done.textContent.trim() : '',
      noClose: !headBtns.some(t => /关闭/.test(t)), val: sel.value };
  });
  check('⑤b 单选面板头部无「关闭」、底部有「完成」（与年份/来源/排序一致）',
    uni.noClose && uni.hasDone && uni.doneText === '完成', JSON.stringify(uni));
  await p.evaluate(() => { const d = document.querySelector('#statusFilterPanel .qf-foot .qf-done'); if (d) d.click(); });
  await sleep(300);
  const uni2 = await p.evaluate(() => ({
    open: !!document.querySelector('#statusFilterPanel.open'),
    val: document.getElementById('statusFilter').value,
    aria: document.getElementById('statusFilter').getAttribute('aria-expanded')
  }));
  check('⑤c 点单选面板「完成」收起面板，筛选值与 aria-expanded 正确',
    !uni2.open && uni2.val === uni.val && uni2.aria === 'false', JSON.stringify(uni2));

  check('⑥ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
