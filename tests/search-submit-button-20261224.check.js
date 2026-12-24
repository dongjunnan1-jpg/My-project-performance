/* 验证：搜索题目改为「输入完点搜索按钮 / 按回车」才执行，输入过程中不自动搜索
   用户需求（2026-12-24）：打一个字就自动搜会搜到不想要的中间结果；输完想要的词后点搜索按钮才搜。
   断言：
   A 按钮存在、与输入框同行等高、各宽度无横向溢出
   B 输入过程中（1 个字 / 整词 / 停顿 700ms）filterState.search 不变、题目列表不重渲染、不高亮
   C 点「搜索」才生效（命中题数 / 高亮 / 计数 / 浮动导航 / 1 / N）
   D 已搜过后回车 = 下一个 / Shift+Enter = 上一个；改词后回车 = 先按新词搜索
   E 清空（✕ 按钮 / 手动删空）立即恢复全部题目，不用再点搜索
   F 中文输入法组合中不误触发、不误搜
   G 搜索后按钮仍在原位、无横向溢出、无 JS 报错
*/
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

function mkQ(i, stem) {
  return {
    id: 'sb-' + i,
    content: stem,
    options: ['甲项说法成立' + i, '乙项说法成立' + i, '丙项说法成立' + i, '丁项说法成立' + i],
    answer: 'A',
    analysis: '解析' + i
  };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'search-submit-'));
  const fixture = path.join(tmp, '行测搜索按钮测试_3题.json');
  fs.writeFileSync(fixture, JSON.stringify({
    name: '行测搜索按钮测试',
    questions: [
      mkQ(1, '第1题：关于共享发展理念，以下说法正确的是？'),
      mkQ(2, '第2题：共享单车给城市治理带来什么变化？'),
      mkQ(3, '第3题：关于社区照顾服务，以下说法正确的是？')
    ]
  }, null, 2));

  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const jsErrors = [];
  page.on('pageerror', e => jsErrors.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);

  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await page.selectOption('#zoneSelect', 'gk');
  await sleep(600);
  await page.setInputFiles('#fileInput', [fixture]);
  await sleep(2800);
  await page.evaluate(() => {
    filterState.search = '';
    filterState.file = '__all__';
    currentPage = 1;
    renderQuestions();
  });
  await sleep(900);

  const snap = () => page.evaluate(() => ({
    search: filterState.search,
    visible: document.querySelectorAll('#content .question.visible').length,
    marks: document.querySelectorAll('#content mark.search-highlight').length,
    counter: document.getElementById('searchNavCounter').textContent,
    navDisplay: getComputedStyle(document.getElementById('searchNav')).display,
    floatDisplay: getComputedStyle(document.getElementById('searchFloatNav')).display,
    boxValue: document.getElementById('searchBox').value
  }));

  const s0 = await snap();
  check('0.1 夹具 3 道题全部渲染、初始未搜索', s0.visible === 3 && s0.search === '' && s0.marks === 0, JSON.stringify(s0));

  /* ---------------- A 按钮与布局（手机 390） ---------------- */
  console.log('\n【A】搜索按钮与布局');
  const layoutMobile = await page.evaluate(() => {
    const btn = document.getElementById('searchBtn');
    const box = document.getElementById('searchBox');
    if (!btn) return { exists: false };
    const br = btn.getBoundingClientRect(), xr = box.getBoundingClientRect();
    const cs = getComputedStyle(btn);
    return {
      exists: true, text: btn.textContent.trim(),
      display: cs.display, vis: cs.visibility,
      btnH: Math.round(br.height), boxH: Math.round(xr.height),
      topGap: Math.round(Math.abs((br.top + br.height / 2) - (xr.top + xr.height / 2))),
      btnLeft: Math.round(br.left), boxRight: Math.round(xr.right),
      btnRight: Math.round(br.right), boxLeft: Math.round(xr.left),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      parentRow: btn.parentElement && btn.parentElement.classList.contains('search-row')
    };
  });
  check('A1 搜索按钮存在、文案为「搜索」', layoutMobile.exists && layoutMobile.text === '搜索', JSON.stringify(layoutMobile));
  check('A2 按钮可见且位于搜索行内', layoutMobile.display !== 'none' && layoutMobile.vis === 'visible' && layoutMobile.parentRow === true, JSON.stringify(layoutMobile));
  check('A3 手机端输入框与按钮同一行（垂直居中差 ≤2px）', layoutMobile.topGap <= 2 && layoutMobile.btnLeft >= layoutMobile.boxRight - 1, JSON.stringify(layoutMobile));
  check('A4 手机端按钮与输入框等高', Math.abs(layoutMobile.btnH - layoutMobile.boxH) <= 1, layoutMobile.btnH + ' vs ' + layoutMobile.boxH);
  check('A5 390 宽无横向溢出', layoutMobile.overflow <= 1, layoutMobile.overflow);

  /* ---------------- B 输入过程不自动搜索 ---------------- */
  console.log('\n【B】输入过程不自动搜索');
  await page.click('#searchBox');
  await page.keyboard.type('共', { delay: 40 });
  await sleep(800);
  const b1 = await snap();
  check('B1 只输 1 个字并停顿 800ms：不搜索（搜索词仍为空、3 题仍在）',
    b1.search === '' && b1.visible === 3, JSON.stringify(b1));
  check('B2 无高亮、不显示搜索计数', b1.marks === 0 && b1.navDisplay === 'none', JSON.stringify(b1));

  await page.keyboard.type('享', { delay: 40 });
  await sleep(800);
  const b3 = await snap();
  check('B3 继续输完整词「共享」后停顿：仍不自动搜索',
    b3.search === '' && b3.visible === 3 && b3.boxValue === '共享', JSON.stringify(b3));
  check('B4 输入框有草稿词但列表/计数保持原样', b3.navDisplay === 'none' && b3.marks === 0, JSON.stringify(b3));

  /* ---------------- C 点搜索按钮才搜索 ---------------- */
  console.log('\n【C】点「搜索」按钮才生效');
  await page.click('#searchBtn');
  await sleep(1200);
  const c1 = await snap();
  check('C1 点搜索后按当前词「共享」生效（2 题命中）', c1.search === '共享' && c1.visible === 2, JSON.stringify(c1));
  check('C2 命中题各高亮 1 处（共 2 处）', c1.marks === 2, c1.marks);
  check('C3 顶部计数显示 1 / 2、浮动导航出现', c1.navDisplay !== 'none' && c1.floatDisplay === 'flex' && c1.counter.indexOf('1 / 2') >= 0, JSON.stringify(c1));
  const c1Txt = await page.evaluate(() => Array.from(document.querySelectorAll('#content .question.visible')).map(e => e.textContent).join('|'));
  check('C4 命中题正是「共享」两道，不含对照题', c1Txt.includes('共享发展') && c1Txt.includes('共享单车') && !c1Txt.includes('社区照顾'));

  /* ---------------- D 回车：已搜过切下一个 / 改词先搜 ---------------- */
  console.log('\n【D】回车行为');
  await page.focus('#searchBox');
  await page.keyboard.press('Enter');
  await sleep(400);
  const d1 = await snap();
  check('D1 已搜过再按回车 = 下一个匹配（计数 2 / 2）', d1.search === '共享' && d1.counter.indexOf('2 / 2') >= 0 && d1.visible === 2, JSON.stringify(d1));
  await page.keyboard.press('Shift+Enter');
  await sleep(400);
  const d2 = await snap();
  check('D2 Shift+Enter = 上一个匹配（计数回 1 / 2）', d2.counter.indexOf('1 / 2') >= 0, JSON.stringify(d2));

  await page.fill('#searchBox', '照顾');
  await sleep(800);
  const d3 = await snap();
  check('D3 改成新词但不操作：仍显示旧搜索结果（未自动搜）', d3.search === '共享' && d3.visible === 2 && d3.boxValue === '照顾', JSON.stringify(d3));
  await page.focus('#searchBox');
  await page.keyboard.press('Enter');
  await sleep(1200);
  const d4 = await snap();
  check('D4 改词后回车 = 先按新词搜索（「照顾」命中 1 题）', d4.search === '照顾' && d4.visible === 1 && d4.marks === 1, JSON.stringify(d4));
  const d4Txt = await page.evaluate(() => document.querySelector('#content .question.visible').textContent);
  check('D5 命中题为社区照顾题', d4Txt.includes('社区照顾'), d4Txt.slice(0, 40));

  /* ---------------- E 清空立即恢复 ---------------- */
  console.log('\n【E】清空立即恢复');
  await page.locator('#searchClearBtn').click();
  await sleep(700);
  const e1 = await snap();
  check('E1 点 ✕ 清除后立即恢复 3 题（无需再点搜索）', e1.search === '' && e1.boxValue === '' && e1.visible === 3, JSON.stringify(e1));
  check('E2 高亮清零、顶部计数与浮动导航隐藏', e1.marks === 0 && e1.navDisplay === 'none' && e1.floatDisplay === 'none', JSON.stringify(e1));

  await page.fill('#searchBox', '共享');
  await page.click('#searchBtn');
  await sleep(1000);
  const e3 = await snap();
  check('E3 再次搜索「共享」生效（2 题）', e3.search === '共享' && e3.visible === 2, JSON.stringify(e3));
  await page.fill('#searchBox', '');
  await sleep(800);
  const e4 = await snap();
  check('E4 手动删空输入框也立即恢复全部题目', e4.search === '' && e4.visible === 3 && e4.marks === 0 && e4.navDisplay === 'none', JSON.stringify(e4));

  /* ---------------- F 中文输入法组合 ---------------- */
  console.log('\n【F】输入法组合保护');
  await page.evaluate(() => {
    const sb = document.getElementById('searchBox');
    sb.focus();
    sb.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    sb.value = '社区';
    sb.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await sleep(700);
  const f1 = await snap();
  check('F1 拼音组合阶段（compositionstart 后 input）不触发搜索', f1.search === '' && f1.visible === 3, JSON.stringify(f1));

  await page.evaluate(() => {
    const sb = document.getElementById('searchBox');
    sb.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await sleep(500);
  const f2 = await snap();
  check('F2 拼音组合阶段按回车不误触发搜索', f2.search === '' && f2.visible === 3, JSON.stringify(f2));

  await page.evaluate(() => {
    const sb = document.getElementById('searchBox');
    sb.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  });
  await sleep(700);
  const f3 = await snap();
  check('F3 compositionend 后也不自动搜索（等用户点按钮/回车）', f3.search === '' && f3.visible === 3 && f3.boxValue === '社区', JSON.stringify(f3));

  await page.click('#searchBtn');
  await sleep(1100);
  const f4 = await snap();
  check('F4 组合结束后点搜索按钮生效（「社区」命中 1 题）', f4.search === '社区' && f4.visible === 1 && f4.marks === 1, JSON.stringify(f4));

  /* ---------------- G 搜索后布局：手机 390 / 窄屏 320 / 桌面 1280 ---------------- */
  console.log('\n【G】布局回归');
  const g390 = await page.evaluate(() => {
    const btn = document.getElementById('searchBtn').getBoundingClientRect();
    const nav = document.getElementById('searchNav').getBoundingClientRect();
    const counter = document.getElementById('searchNavCounter');
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      btnVisible: btn.width > 0 && btn.right <= window.innerWidth + 1,
      navVisible: !!counter && getComputedStyle(document.getElementById('searchNav')).display !== 'none',
      navBelowBtn: nav.top >= btn.bottom - 1,
      navInViewport: nav.right <= window.innerWidth + 1
    };
  });
  check('G1 390 宽有搜索结果时无横向溢出、按钮在视口内', g390.overflow <= 1 && g390.btnVisible === true, JSON.stringify(g390));
  check('G2 390 宽搜索计数换到第二行且完整可见', g390.navVisible && g390.navBelowBtn && g390.navInViewport, JSON.stringify(g390));

  await page.setViewportSize({ width: 320, height: 720 });
  await sleep(600);
  const g320 = await page.evaluate(() => {
    const btn = document.getElementById('searchBtn').getBoundingClientRect();
    const box = document.getElementById('searchBox').getBoundingClientRect();
    const nav = document.getElementById('searchNav').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      btnW: Math.round(btn.width), btnRight: Math.round(btn.right),
      boxW: Math.round(box.width),
      navRight: Math.round(nav.right), innerW: window.innerWidth,
      btnVisible: btn.width > 0 && btn.right <= window.innerWidth + 1,
      boxUsable: box.width >= 150
    };
  });
  check('G3 320 宽无横向溢出，输入框仍有可用宽度（≥150px）且按钮可见', g320.overflow <= 1 && g320.btnVisible && g320.boxUsable, JSON.stringify(g320));
  check('G4 320 宽搜索计数不超出视口', g320.navRight <= g320.innerW + 1, JSON.stringify(g320));

  await page.setViewportSize({ width: 1280, height: 900 });
  await sleep(700);
  const g1280 = await page.evaluate(() => {
    const btn = document.getElementById('searchBtn').getBoundingClientRect();
    const box = document.getElementById('searchBox').getBoundingClientRect();
    const nav = document.getElementById('searchNav').getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      btnH: Math.round(btn.height), boxH: Math.round(box.height),
      topGap: Math.round(Math.abs((btn.top + btn.height / 2) - (box.top + box.height / 2))),
      btnLeft: Math.round(btn.left), boxRight: Math.round(box.right),
      navLeft: Math.round(nav.left), btnRight: Math.round(btn.right),
      btnVisible: btn.width > 0 && btn.right <= window.innerWidth + 1,
      navVisible: getComputedStyle(document.getElementById('searchNav')).display !== 'none'
    };
  });
  check('G5 桌面 1280：按钮与输入框同行等高（48px）', g1280.topGap <= 2 && Math.abs(g1280.btnH - g1280.boxH) <= 1 && g1280.btnH === 48, JSON.stringify(g1280));
  check('G6 桌面 1280：按钮在输入框右侧、与计数不重叠且都在视口内', g1280.btnLeft >= g1280.boxRight - 1 && g1280.btnRight <= g1280.navLeft + 1 && g1280.btnVisible && g1280.navVisible, JSON.stringify(g1280));
  check('G7 桌面 1280 无横向溢出', g1280.overflow <= 1, g1280.overflow);

  /* 重新点搜索确认桌面下仍生效 */
  await page.click('#searchBtn');
  await sleep(1000);
  const g8 = await snap();
  check('G8 桌面点搜索按钮仍正常生效', g8.search === '社区' && g8.visible === 1, JSON.stringify(g8));

  console.log('\n【H】无 JS 报错');
  check('H1 全程无 pageerror', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | '));

  console.log('\n========== ' + pass + ' 通过 / ' + fail + ' 失败 ==========');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
