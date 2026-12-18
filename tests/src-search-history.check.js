/**
 * 回归：「全部来源」面板 搜索历史（最近 3 条）+ Apple 风格搜索框（2026-12-18）
 *
 * 需求（用户原话）：全部来源里的搜索，搜索成功后的关键词要留历史记录（最多最近 3 次），
 *   清除筛选后仍保留，下次打开面板时在搜索区显示这些历史记录；UI 基于苹果风格设计。
 *
 * 实现：
 *   · localStorage['src_search_history_v1'] = JSON 数组（最新在前，上限 3，大小写不敏感去重，
 *     重复搜索会把该词提到最前）；「搜索成功」= 关键词至少命中 1 个有题来源（collect().length>0），
 *     输入停顿 500ms / 回车 / 点选结果 / 关闭面板时落库，0 命中不记录；
 *   · #qfSourcePanel 头部：.qf-sfield（放大镜 SVG + 胶囊搜索框）+ .qf-shist
 *     （标题行「最近搜索 / 清除」+ .qf-shchips 胶囊，时钟 SVG + 关键词，最多 3 个）；
 *   · 仅当搜索框为空时显示历史，输入关键字即收起，清空输入框重新显示；点胶囊回填并立即筛选；
 *     点「清除」清空历史；
 *   · 「清除筛选」（clearFilters）只重置 filterState，不清历史。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/src-search-history.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const SRC = process.env.SRC_FILE
  || '/Users/helium/Library/Mobile Documents/com~apple~CloudDocs/题库/总库/行测总库/资料分析_6410题.json';
const TMP = path.join(os.tmpdir(), 'src-search-history');
const KEY = 'src_search_history_v1';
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
  fs.mkdirSync(TMP, { recursive: true });
  const file = path.join(TMP, '多来源.json');
  fs.writeFileSync(file, JSON.stringify({ name: '多来源', questionCount: picks.length, questions: picks }));
  return { file, count: picks.length };
}

(async () => {
  const fx = buildFixture();
  if (!fx) { console.error('源题库不存在或来源太少：' + SRC); process.exit(2); }
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', async d => { await d.dismiss(); });

  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1200);
  await p.setInputFiles('#fileInput', [fx.file]);
  for (let i = 0; i < 90; i++) {
    await sleep(400);
    if (await p.evaluate(() => getZoneQuestions('gk', '__all__').length) >= 40) break;
  }
  await p.evaluate(() => { try { localStorage.removeItem('src_search_history_v1'); } catch (e) {} });
  await p.evaluate(() => switchZone('gk'));
  await sleep(800);

  const openPanel = async () => {
    const bb = await p.locator('#sourceFilter').boundingBox();
    await p.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
    await sleep(300);
  };
  const closePanel = async () => { await p.keyboard.press('Escape'); await sleep(220); };
  const typeKw = async (kw) => { await p.fill('#qfSourcePanel .qf-search-input', kw); await sleep(700); };
  const state = () => p.evaluate(() => {
    const panel = document.getElementById('qfSourcePanel');
    const hist = panel.querySelector('.qf-shist');
    const inp = panel.querySelector('.qf-search-input');
    const cs = getComputedStyle(inp);
    return {
      open: panel.classList.contains('open'),
      val: inp.value,
      histOn: hist.classList.contains('on'),
      chips: [...hist.querySelectorAll('.qf-shchip')].map(c => c.getAttribute('data-kw')),
      title: (hist.querySelector('.qf-shist-t span') || {}).textContent || '',
      clearBtn: !!hist.querySelector('.qf-shclear'),
      ico: panel.querySelectorAll('.qf-sfield .qf-sico').length,
      radius: cs.borderRadius,
      stored: localStorage.getItem('src_search_history_v1'),
      rows: document.querySelectorAll('#qfSourcePanel .qf-opt[data-v]:not([data-v=""])').length,
    };
  });

  // ① 初始：无历史不显示历史区；搜索框为 Apple 胶囊风格 + 放大镜 SVG
  await openPanel();
  let st = await state();
  check('① 首次打开：无历史时历史区不显示', st.open && !st.histOn && st.chips.length === 0, JSON.stringify(st.chips));
  check('①b 搜索框 Apple 风格：圆角胶囊 + 左侧放大镜 SVG', st.ico === 1 && parseFloat(st.radius) >= 10, 'radius=' + st.radius + ' ico=' + st.ico);

  // ② 输入有命中的关键词：输入期间历史区收起；仅停顿不落库（[FIX 2026-12-18c] 防前缀污染）
  await typeKw('四川');
  st = await state();
  check('② 命中关键词 1 个：搜索框有结果且输入时不显示历史', st.rows > 0 && !st.histOn, 'rows=' + st.rows);
  check('②b 仅停顿未确认时不落库（未输完的前缀不会进历史）', st.stored === null, String(st.stored));
  await p.keyboard.press('Enter');
  await sleep(250);
  st = await state();
  check('②c 回车确认后写入 localStorage（最近在前）', st.stored === '["四川"]', st.stored);

  // ③ 关闭重开：搜索框清空，历史胶囊出现（标题「最近搜索」+ 清除按钮 + 时钟图标胶囊）
  await closePanel();
  await openPanel();
  st = await state();
  check('③ 重开面板：历史区显示「四川」胶囊', st.histOn && st.chips.join(',') === '四川' && st.title === '最近搜索' && st.clearBtn && st.val === '',
    JSON.stringify(st.chips));
  check('③b 历史胶囊含 SVG 时钟图标且数量 ≤3', await p.evaluate(() => {
    const c = document.querySelector('#qfSourcePanel .qf-shchip');
    return !!c && c.querySelectorAll('svg').length === 1 && document.querySelectorAll('#qfSourcePanel .qf-shchip').length <= 3;
  }));

  // ④ 清除筛选后历史仍在（clearFilters 不影响历史）
  await p.evaluate(() => { try { clearFilters(); } catch (e) {} });
  await sleep(400);
  st = await state();
  check('④ 清除筛选后历史仍保留（不随 filterState 重置）', st.chips.join(',') === '四川' && st.stored === '["四川"]', st.stored);

  // ⑤ 连续成功搜索 4 个词 + 1 个无结果词：只留最近 3 个成功的；无结果不记录
  for (const kw of ['重庆', '北京', 'zzzz不存在', '广东']) {
    await typeKw(kw);
    const s2 = await state();
    if (kw === 'zzzz不存在') check('⑤ 无命中关键词不写入历史', s2.rows === 0 && !JSON.parse(s2.stored).includes(kw), 'rows=0 stored=' + s2.stored);
    await closePanel();
    await openPanel();
  }
  st = await state();
  check('⑤b 最多只保留最近 3 个成功关键词（广东/北京/重庆，先进先出）', st.chips.join(',') === '广东,北京,重庆', JSON.stringify(st.chips));

  // ⑥ 点历史胶囊：回填搜索框并立即筛选（有结果）
  await p.locator('#qfSourcePanel .qf-shchip', { hasText: '北京' }).first().click();
  await sleep(350);
  st = await state();
  check('⑥ 点历史胶囊回填关键词并立即筛选', st.val === '北京' && st.rows > 0 && !st.histOn, 'val=' + st.val + ' rows=' + st.rows);

  // ⑦ 重复搜索已在历史中的词 → 去重并提到最前，仍 3 条
  await typeKw('重庆');
  await closePanel();
  await openPanel();
  st = await state();
  check('⑦ 重复关键词去重并置顶（重庆,北京,广东 各 1 条）', st.chips.join(',') === '重庆,北京,广东' && st.chips.length === 3, JSON.stringify(st.chips));

  // ⑧ 清空输入框 → 历史重新出现
  await p.fill('#qfSourcePanel .qf-search-input', '');
  await sleep(250);
  st = await state();
  check('⑧ 清空搜索框后历史重新显示', st.histOn && st.chips.length === 3, JSON.stringify(st.chips));

  // ⑨ 「清除」按钮清空历史
  await p.locator('#qfSourcePanel .qf-shclear').click();
  await sleep(250);
  st = await state();
  check('⑨ 点「清除」清空历史并隐藏历史区', !st.histOn && st.chips.length === 0 && st.stored === '[]', st.stored);

  // ⑩ 持久化：关闭面板（不搜索）→ 历史在 localStorage 中保留为上次成功记录
  await p.locator('#qfSourcePanel .qf-opt[data-v=""]').first().click();
  await sleep(250);
  await closePanel();
  await openPanel();
  await typeKw('山东');
  await closePanel();
  const persisted = await p.evaluate(k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, KEY);
  check('⑩ 刷新前历史已持久化到 localStorage', persisted === '["山东"]', persisted);

  check('⑪ 全程无 JS 报错', errs.length === 0, errs.slice(0, 3).join(' | '));

  await b.close();
  console.log(fails === 0 ? '\n全部通过' : '\n失败 ' + fails + ' 项');
  process.exit(fails === 0 ? 0 : 1);
})();
