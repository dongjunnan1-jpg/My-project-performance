/*
 * 回归：暗夜模式下申论分区「白底白字 / 白底浅灰字」—— 2026-12-06
 *
 * 用户报障（iPad，申论分区，暗夜皮肤）：卡片上的字没跟着皮肤走，看不清。
 *
 * 三个同源缺陷（都是「底色写死浅色 + 文字跟着暗夜变量变浅」）：
 *   ① 申论/综应「题型视图」卡片 .etype-card 用 var(--card)，而 --card 在暗夜主题里
 *      从未重新定义（仍是 :root 的 #ffffff）⇒ 白底；.etype-name 用 var(--text)=#e6edf5
 *      ⇒ 白底浅字，实测对比度 1.18:1，标题基本看不见。
 *   ② 分区标签 .zone-tab 底色写死 #fff，.z-count 用 var(--text-muted)=#a8b6c8
 *      ⇒ 2.06:1。
 *   ③ 申论试卷行的小字（年份·话题 / 第 N 题）内联 var(--secondary)=#718096，
 *      落在 #2d3748 卡片上 2.99:1。
 *
 * 断言：
 *   A. 暗夜：题型卡片不是浅底，标题对比度 ≥ 4.5；
 *   B. 暗夜：分区标签不是浅底，「N 题」对比度 ≥ 4.5；
 *   C. 暗夜：试卷行小字对比度 ≥ 4.5；
 *   D. 浅色（默认皮肤）未被误伤：卡片与分区标签仍是浅底深字；
 *   E. 无 JS 报错。
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/dark-essay-card-contrast.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

function buildFixture() {
  const paper = {
    paperName: '2024年国家公务员录用考试《申论》（副省级）',
    _year: 2024,
    topic: '社会治理',
    paperDate: '2023-11-26',
    materials: [{ id: 'm1', content: '<p>材料一正文：基层治理要坚持问题导向。</p>' }],
    fullData: [
      {
        content: '<p>问题一：请概括基层治理中存在的主要问题。（10分）</p>',
        solutionAccessories: [
          { label: 'reference', content: '<p>参考答案：责任落实不到位。</p>' },
          { label: 'demonstrate', content: '<p>解析：按主体分层拆解。</p>' }
        ]
      },
      {
        content: '<p>问题二：请提出对策建议。（20分）</p>',
        solutionAccessories: [
          { label: 'reference', content: '<p>参考答案：完善机制。</p>' },
          { label: 'demonstrate', content: '<p>解析：对策要具体。</p>' }
        ]
      }
    ]
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dark-essay-'));
  const file = path.join(dir, '申论_暗夜对比度_1卷.json');
  fs.writeFileSync(file, JSON.stringify({ papers: [paper] }));
  return file;
}

/* 页面内：算某选择器第一个可见元素「文字 vs 有效背景」的对比度 */
const measure = (page, sel) => page.evaluate(sel => {
  const parse = c => {
    const m = String(c).match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const a = m[1].split(',').map(x => parseFloat(x));
    return { r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1 };
  };
  const lum = c => {
    const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const effBg = el => {
    let n = el;
    while (n && n.nodeType === 1) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.05) return c;
      n = n.parentElement;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const els = Array.from(document.querySelectorAll(sel)).filter(el => {
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && getComputedStyle(el).display !== 'none';
  });
  if (!els.length) return null;
  const el = els[0];
  const cs = getComputedStyle(el);
  const fg = parse(cs.color), bg = effBg(el);
  const l1 = lum(fg), l2 = lum(bg);
  return {
    count: els.length,
    fg: cs.color,
    bg: 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')',
    bgLum: Number(l2.toFixed(3)),
    ratio: Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2)),
    text: (el.textContent || '').trim().slice(0, 20)
  };
}, sel);

(async () => {
  const fixture = buildFixture();
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1024, height: 1366 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);

  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await page.selectOption('#zoneSelect', 'auto');
  await page.setInputFiles('#fileInput', [fixture]);
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    const n = await page.evaluate(() => { try { return getEssayQuestions().length; } catch (e) { return 0; } });
    if (n >= 2) break;
  }
  await page.evaluate(() => switchZone('sl'));
  await sleep(2000);

  /* ---------- 浅色基线（先量，避免被暗夜规则影响） ---------- */
  await page.evaluate(() => { try { applySkin('default'); } catch (e) {} });
  await sleep(600);
  const lightCard = await measure(page, '#content .etype-card');
  const lightZone = await measure(page, '.zone-tab');
  check('L1 浅色：题型卡片存在', !!lightCard, JSON.stringify(lightCard));
  check('L2 浅色：题型卡片仍是浅底（亮度 > 0.8）', lightCard && lightCard.bgLum > 0.8, lightCard && lightCard.bg);
  check('L3 浅色：分区标签仍是浅底', lightZone && lightZone.bgLum > 0.8, lightZone && lightZone.bg);

  /* ---------- 切暗夜 ---------- */
  await page.evaluate(() => { try { applySkin('dark'); } catch (e) {} });
  await sleep(800);
  check('D0 皮肤类已切到 dark', await page.evaluate(() => document.body.classList.contains('skin-dark')));

  const card = await measure(page, '#content .etype-card');
  const name = await measure(page, '#content .etype-card .etype-name');
  const sub = await measure(page, '#content .etype-card .etype-sub');
  const zone = await measure(page, '.zone-tab');
  const zcount = await measure(page, '.zone-tab .z-count');

  check('A1 暗夜：题型卡片不再是浅底', card && card.bgLum < 0.2, card && card.bg);
  check('A2 暗夜：卡片标题对比度 ≥ 4.5（原来 1.18）', name && name.ratio >= 4.5, name && (name.ratio + ' fg=' + name.fg + ' bg=' + name.bg));
  check('A3 暗夜：卡片副标题（已练 N 题）对比度 ≥ 4.5', sub && sub.ratio >= 4.5, sub && (sub.ratio + ' fg=' + sub.fg));
  check('B1 暗夜：分区标签不再是浅底', zone && zone.bgLum < 0.2, zone && zone.bg);
  check('B2 暗夜：分区标签「N 题」对比度 ≥ 4.5（原来 2.06）', zcount && zcount.ratio >= 4.5, zcount && (zcount.ratio + ' fg=' + zcount.fg + ' bg=' + zcount.bg));

  /* ---------- 列表视图：试卷行小字 ---------- */
  const toggle = await page.$('#slViewToggle');
  check('C0 找到「列表视图」切换按钮', !!toggle);
  if (toggle) { await toggle.click(); await sleep(1800); }
  const meta = await measure(page, '#content .essay-meta');
  check('C1 暗夜：试卷行小字对比度 ≥ 4.5（原来 2.99）', meta && meta.ratio >= 4.5, meta && (meta.ratio + ' fg=' + meta.fg + ' bg=' + meta.bg + ' | ' + meta.text));

  check('E1 无 JS 报错', errs.length === 0, errs.join(' | '));

  console.log('\n' + (fail === 0 ? '✅ 全部通过 ' + pass + ' 项' : '❌ 失败 ' + fail + ' / ' + (pass + fail) + ' 项'));
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})();
