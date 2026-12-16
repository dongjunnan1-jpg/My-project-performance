/**
 * 回归：每日鼓励语去内框 + 文字色跟随卡片 + 多档多句文案（2026-12-17c）
 *
 * 背景：
 *   用户截图反馈（波尔多紫皮肤）① 外层 pp-card 已经有框，鼓励语外面又套了一层金色框
 *   → 取消；② 文案描述过于单一 → 每档 4–5 句、按「日期+档位+题数」稳定轮换；
 *   ③ 字体颜色按设计规范（Apple UI：content first / one accent / chrome neutral）
 *   改为跟随卡片原生文字色（白 / 暗夜 var(--text)），不再硬编码金黄与 text-shadow。
 *
 * 断言：
 *   A 无内框：background / border / border-radius / padding / text-shadow 全为 0/none
 *   B 文字色 = 卡片主文字色，非旧黄；宽度通栏；换行完整不溢出
 *   C 多皮肤下颜色一跟随卡片（default / dark / eye / bordeaux / shenburen / klein / tiffany / prussian）
 *   D 文案多样：5 档各 ≥4 条模板；15 天轮换各档 ≥3 句不同；同日同题数稳定；数字事实正确；无 emoji
 *   Z 全程无 JS 报错
 */
const { chromium } = require('playwright');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) {
  results.push({ name, ok });
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  -> ' + JSON.stringify(info) : ''));
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e && e.message || e)));
  await p.goto(APP, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForFunction(() => typeof renderProgressPanel === 'function' && typeof dailyBoostMessage === 'function', { timeout: 60000 });
  await p.waitForFunction(() => !document.documentElement.classList.contains('qz-booting'), { timeout: 30000 }).catch(() => {});
  await sleep(1600);

  // 复现用户截图：波尔多紫皮肤 + 今日 29 题（目标 5 → 5.8 倍）
  await p.evaluate(() => {
    applySkin('bordeaux');
    window.__origDaily = { date: daily.date, count: daily.count, goal: daily.goal };
    daily.date = todayStr(); daily.count = 29; daily.goal = 5;
    renderProgressPanel();
  });
  await sleep(200);

  const st = await p.evaluate(() => {
    const el = document.getElementById('dailyStatus');
    const card = document.querySelector('#progressPanel .pp-card:first-child');
    const cs = getComputedStyle(el);
    const ccs = getComputedStyle(card);
    const countCs = getComputedStyle(document.getElementById('dailyCount'));
    const er = el.getBoundingClientRect(), cr = card.getBoundingClientRect();
    return {
      text: el.textContent.trim(),
      hasCls: el.classList.contains('daily-boost'),
      bg: cs.backgroundColor, bgImg: cs.backgroundImage,
      bTop: cs.borderTopWidth, bLeft: cs.borderLeftWidth, bBottom: cs.borderBottomWidth, bRight: cs.borderRightWidth,
      bStyle: cs.borderTopStyle, radius: cs.borderTopLeftRadius,
      padTop: cs.paddingTop, padLeft: cs.paddingLeft, padRight: cs.paddingRight, padBottom: cs.paddingBottom,
      textShadow: cs.textShadow,
      color: cs.color, cardColor: ccs.color, countColor: countCs.color,
      display: cs.display, w: Math.round(er.width), cw: Math.round(cr.width),
      widthFrac: Math.round(er.width / cr.width * 100),
      insideCard: er.left >= cr.left - 1 && er.right <= cr.right + 1 && er.bottom <= cr.bottom + 1,
      overflowX: el.scrollWidth > el.clientWidth + 1,
      fontSize: cs.fontSize, lineHeight: cs.lineHeight,
    };
  });

  check('A1 鼓励语已加 daily-boost 且文案出现（29 题 → 含 5.8 倍）', st.hasCls && /29 题/.test(st.text) && /5\.8 倍/.test(st.text), st.text);
  check('A2 无内框：background 透明、无 background-image', st.bg === 'rgba(0, 0, 0, 0)' && st.bgImg === 'none', [st.bg, st.bgImg]);
  check('A3 无边框：四边 border-width 0px、无圆角、无 padding', st.bTop === '0px' && st.bLeft === '0px' && st.bBottom === '0px' && st.bRight === '0px' && st.radius === '0px' && st.padTop === '0px' && st.padLeft === '0px' && st.padRight === '0px' && st.padBottom === '0px', st);
  check('A4 无文字阴影（text-shadow: none）', st.textShadow === 'none', st.textShadow);
  check('B1 文字色 = 卡片主文字色（非旧金黄 #fde68a）', st.color === st.cardColor && st.color === st.countColor && st.color !== 'rgb(253, 230, 138)' && st.color !== 'rgb(250, 204, 21)', [st.color, st.cardColor]);
  check('B2 波尔多紫皮肤下文字为白色、对比度足够（与 header --deep #4a0a4e ≥ 4.5:1）', st.color === 'rgb(255, 255, 255)' && (() => {
    const lum = a => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(a[0]) + 0.7152 * f(a[1]) + 0.0722 * f(a[2]); };
    const L1 = lum([255, 255, 255]);
    // 卡片为 rgba(255,255,255,.16) 叠在 #4a0a4e 上 → 合成色
    const comp = [Math.round(255 * .16 + 0x4a * .84), Math.round(255 * .16 + 0x0a * .84), Math.round(255 * .16 + 0x4e * .84)];
    const L2 = lum(comp);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    return ratio >= 4.5;
  })(), st.color);
  check('B3 通栏块（占卡片 ≥ 90%，display:block）且文字完整落在卡片内、不横向溢出', st.display === 'block' && st.widthFrac >= 90 && st.insideCard && !st.overflowX, { d: st.display, widthFrac: st.widthFrac, inside: st.insideCard, over: st.overflowX });
  check('B4 次级层级：14px 字号（小于标签 16 / 数字 26）', st.fontSize === '14px', st.fontSize);

  // C 多皮肤：文字色始终跟随卡片主文字色
  const skins = await p.evaluate(async () => {
    const out = {};
    for (const sk of ['default', 'dark', 'eye', 'bordeaux', 'shenburen', 'klein', 'tiffany', 'prussian']) {
      applySkin(sk);
      await new Promise(r => setTimeout(r, 60));
      const el = document.getElementById('dailyStatus');
      const card = document.querySelector('#progressPanel .pp-card:first-child');
      const ds = getComputedStyle(el), cs = getComputedStyle(card);
      out[sk] = {
        color: ds.color, card: cs.color, bg: ds.backgroundColor, img: ds.backgroundImage, border: ds.borderTopWidth,
        oldYellow: ds.color === 'rgb(253, 230, 138)' || ds.color === 'rgb(250, 204, 21)'
      };
    }
    applySkin('bordeaux');
    return out;
  });
  for (const sk of Object.keys(skins)) {
    const v = skins[sk];
    check('C 皮肤 ' + sk + '：文字色 = 卡片色、无内框、非旧黄', v.color === v.card && v.bg === 'rgba(0, 0, 0, 0)' && v.img === 'none' && v.border === '0px' && !v.oldYellow, v);
  }

  // D 文案多样性
  const d = await p.evaluate(() => {
    const orig = window.todayStr;
    const out = {};
    // 模板库规模
    out.tpl = Object.keys(DAILY_BOOST_TEMPLATES).map(k => [k, DAILY_BOOST_TEMPLATES[k].length]);
    out.total = out.tpl.reduce((a, b) => a + b[1], 0);
    out.minEach = Math.min(...out.tpl.map(x => x[1]));
    // 同一天同一题数稳定
    const a = dailyBoostMessage(29);
    let stable = true;
    for (let i = 0; i < 6; i++) if (dailyBoostMessage(29) !== a) stable = false;
    out.stable = stable;
    // 15 天轮换：逐档收集 distinct（tier 用 c 固定：5/6/10/15/3）
    const cases = [5, 6, 10, 15, 3];
    out.tiers = {};
    for (const c of cases) {
      const set = new Set();
      for (let day = 1; day <= 15; day++) {
        window.todayStr = () => '2026-12-' + String(day).padStart(2, '0');
        set.add(dailyBoostMessage(c));
      }
      out.tiers[c] = { distinct: set.size, samples: [...set].slice(0, 2) };
    }
    window.todayStr = orig;
    // 事实正确性 + 无 emoji
    window.todayStr = () => '2026-12-17';
    out.facts = {};
    for (const c of [5, 6, 10, 15, 20, 3]) {
      const t = dailyBoostMessage(c);
      out.facts[c] = { text: t, hasC: t.includes(c + ' 题'), hasZ: /1\.2 倍|1\.4 倍|2 倍|3 倍|4 倍/.test(t), emoji: /[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/u.test(t), html: /[<>]/.test(t) };
    }
    window.todayStr = orig;
    return out;
  });
  check('D1 文案库 5 档、共 ≥20 条、每档 ≥4 条', d.total >= 20 && d.minEach >= 4 && d.tpl.length === 5, d.tpl);
  check('D2 同日同题数文案稳定（连调 7 次同句）', d.stable, d.stable);
  check('D3 15 天轮换：5 档各出现 ≥3 句不同文案（不再只有一句）', [5, 6, 10, 15, 3].every(c => d.tiers[c].distinct >= 3), d.tiers);
  check('D4 事实正确：5/6/10/15/20 题都含题数；6→1.2 倍、15→3 倍、20→4 倍、3→无倍', d.facts[5].hasC && d.facts[6].hasC && /1\.2 倍/.test(d.facts[6].text) && d.facts[10].hasC && /2 倍/.test(d.facts[10].text) && d.facts[15].hasC && /3 倍/.test(d.facts[15].text) && d.facts[20].hasC && /4 倍/.test(d.facts[20].text) && d.facts[3].hasC && !/\d(\.\d)? 倍/.test(d.facts[3].text), d.facts);
  check('D5 文案无 emoji 图标、无 HTML 标签', Object.values(d.facts).every(f => !f.emoji && !f.html), Object.values(d.facts).map(f => f.text));

  check('Z1 全程无 JS 报错', errs.length === 0, errs.slice(0, 3));

  // 截图：波尔多紫 29 题（复现用户截图）+ 10 题 2 倍 + 6 题 1.2 倍
  for (const [count, name] of [[29, '29题-5.8倍'], [10, '10题-2倍'], [6, '6题-1.2倍']]) {
    await p.evaluate((c) => { daily.date = todayStr(); daily.count = c; daily.goal = 5; renderProgressPanel(); }, count);
    await sleep(120);
    await p.locator('#progressPanel .pp-card:first-child').screenshot({ path: 'docs/20261217-鼓励语-波尔多紫-' + name + '.png' });
  }
  await p.evaluate(() => {
    if (window.__origDaily) { daily.date = window.__origDaily.date; daily.count = window.__origDaily.count; daily.goal = window.__origDaily.goal; renderProgressPanel(); }
  });

  await browser.close();
  const failed = results.filter(r => !r.ok).length;
  console.log('\n' + (failed ? 'FAILED ' + failed + '/' + results.length : 'ALL PASS  (' + results.length + ' checks)'));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('SCRIPT ERROR:', e); process.exit(2); });
