// 筛选条吸顶（紧凑一行 + 点开面板）回归 · 2026-12-13
// 需求：向下滚动时筛选控制区固定在页面顶部，随时可改筛选条件；手机上不能吃掉太多可视区。
// 实现：0 高哨兵 + scroll/rAF 判定 + position:fixed（不用 sticky：body/.container 的
//       overflow-x:hidden 会让 sticky 的包含块退化成 overflow 祖先）。
// 判据：吸顶后条高 ≤ 60px（折叠态一行）、位置恒在视口顶部、摘要随筛选变化、展开/收起可用、
//       滚回原位自动解除、不压住顶部两个浮动圆钮、打印时恢复 static。
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' — ' + (detail || '')); }
}
function overlap(a, b) {
  if (!a || !b) return false;
  return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
}

function makeFixture() {
  const qs = [];
  for (let i = 0; i < 24; i++) {
    qs.push({
      id: 'dock-fix-' + i,
      type: 1,
      source: '2026年吸顶回归测试 第' + (i + 1) + '题',
      bigCategory: '常识判断', subCategory: '法律常识', leafCategory: '宪法',
      content: '<p>第' + (i + 1) + '题：为了把页面撑到足够长，这里写一段足够长的题干内容，用来验证筛选条吸顶后页面仍可正常滚动、题目仍可正常作答。（' + i + '）</p>',
      accessories: [{ options: ['选项甲内容', '选项乙内容', '选项丙内容', '选项丁内容'], type: 1 }],
      correctAnswer: { answer: 'A', type: 1 },
      keypoints: [],
      solution: '<p>正确答案为A。故选A。</p>'
    });
  }
  return { questions: qs };
}

async function readDockState(p) {
  return p.evaluate(() => {
    const bar = document.getElementById('filterBar');
    const sp = document.getElementById('fbSpacer');
    const mask = document.getElementById('fbDockMask');
    const r = bar.getBoundingClientRect();
    const cs = getComputedStyle(bar);
    return {
      docked: document.body.classList.contains('fb-docked'),
      opened: document.body.classList.contains('fb-open'),
      // [FIX 2026-12-13b] 折叠态改由 body 判（fb-docked 且 非 fb-open）：条自身的 class 会被
      // renderModuleBar() 的 className='filter-bar' 清掉，不能再拿它当判据。
      collapsed: document.body.classList.contains('fb-docked') && !document.body.classList.contains('fb-open'),
      position: cs.position,
      top: Math.round(r.top),
      height: Math.round(r.height),
      left: Math.round(r.left),
      width: Math.round(r.width),
      summary: (document.getElementById('fbDockSummary') || {}).textContent || '',
      summaryClipped: (() => {
        const s = document.getElementById('fbDockSummary');
        return s ? s.scrollWidth > s.clientWidth + 1 : null;
      })(),
      spacerShown: sp ? getComputedStyle(sp).display !== 'none' : null,
      spacerH: sp ? Math.round(sp.getBoundingClientRect().height) : null,
      maskShown: mask ? getComputedStyle(mask).display !== 'none' : null,
      toggleText: (document.getElementById('fbDockToggle') || {}).textContent || '',
      contentW: Math.round(document.getElementById('content').getBoundingClientRect().width),
      sentinelTop: Math.round(document.getElementById('fbSentinel').getBoundingClientRect().top)
    };
  });
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dock-'));
  const fx = path.join(tmp, '筛选吸顶回归_24题.json');
  fs.writeFileSync(fx, JSON.stringify(makeFixture()));

  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.setDefaultTimeout(30000);
  await p.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'gk');
  await p.setInputFiles('#fileInput', [fx]);
  await sleep(3000);
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(400);

  // 1) 初始（未滚过）：不吸顶、条仍在文档流里
  const r0 = await readDockState(p);
  check('初始：未吸顶（body 无 fb-docked）', r0.docked === false, JSON.stringify(r0));
  check('初始：position 不是 fixed', r0.position !== 'fixed', JSON.stringify(r0));
  check('初始：占位元素隐藏', r0.spacerShown === false, JSON.stringify(r0));

  // 2) 向下滚过筛选条 → 吸顶
  const barBottom = await p.evaluate(() => {
    const r = document.getElementById('filterBar').getBoundingClientRect();
    return r.bottom + window.scrollY;
  });
  await p.evaluate(y => window.scrollTo(0, y + 380), barBottom);
  await sleep(500);
  const r1 = await readDockState(p);
  check('滚过筛选条：进入吸顶（body.fb-docked）', r1.docked === true, JSON.stringify(r1));
  check('滚过筛选条：position 变 fixed', r1.position === 'fixed', JSON.stringify(r1));
  check('吸顶：贴住视口顶部（top = 0）', Math.abs(r1.top) <= 1, JSON.stringify(r1));
  check('吸顶：折叠成一行（高度 ≤ 60px）', r1.height > 0 && r1.height <= 60, JSON.stringify(r1));
  check('吸顶：摘要非空', r1.summary.trim().length > 0, JSON.stringify(r1));
  check('吸顶：占位元素补上原高度（文档不塌）', r1.spacerShown === true && r1.spacerH >= 60, JSON.stringify(r1));
  check('吸顶：条宽 = 题目列宽', Math.abs(r1.width - r1.contentW) <= 2, JSON.stringify(r1));
  check('吸顶：默认不展开（无遮罩）', r1.opened === false && r1.maskShown === false, JSON.stringify(r1));

  // 3) 继续滚动：位置不跟着走
  await p.evaluate(() => window.scrollBy(0, 500));
  await sleep(500);
  const r2 = await readDockState(p);
  check('继续滚动：仍吸在顶部（top 不变）', Math.abs(r2.top) <= 1 && r2.docked === true, JSON.stringify(r2));
  check('继续滚动：仍是折叠一行（高度不变）', Math.abs(r2.height - r1.height) <= 1, JSON.stringify(r2));

  // 2b) 不能出现「空白真空区」（用户截图：条下面 200px 全是背景色）
  //     旧实现：条的顶边越过视口 1px 就吸顶，此刻题目列表还在下面整整一整块（约 230px）处
  //     ⇒ gap ≈ 166px。现实现：吸顶时机 = 条底边刚好落到折叠条下沿，切换那一点画面完全连续。
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(400);
  const geo = await p.evaluate(() => {
    const bar = document.getElementById('filterBar');
    const sen = document.getElementById('fbSentinel').getBoundingClientRect();
    const colH = parseFloat(getComputedStyle(bar).getPropertyValue('--fb-collapsed-h')) || 56;
    return {
      senDoc: sen.top + window.scrollY,
      barH: Math.round(bar.getBoundingClientRect().height) + 14,
      colH: colH
    };
  });
  // ① 条顶刚滚出视口的那一小段（旧实现正是在这里空出一大块）
  await p.evaluate(y => window.scrollTo(0, y), geo.senDoc + 8);
  await sleep(450);
  const rEarly = await p.evaluate(() => {
    const br = document.getElementById('filterBar').getBoundingClientRect();
    const c = document.getElementById('content').getBoundingClientRect();
    return {
      docked: document.body.classList.contains('fb-docked'),
      barH: Math.round(br.height),
      gap: Math.round(c.top - br.bottom)
    };
  });
  check('条顶刚滚出视口：条与题目之间没有真空区（gap ∈ [-10, 24]，旧实现 ≈166）',
    rEarly.gap >= -10 && rEarly.gap <= 24, JSON.stringify(rEarly));

  // ② 吸顶切换点：已折叠且画面连续
  await p.evaluate(y => window.scrollTo(0, y), geo.senDoc + geo.barH - geo.colH + 2);
  await sleep(450);
  const rGap = await p.evaluate(() => {
    const bar = document.getElementById('filterBar');
    const br = bar.getBoundingClientRect();
    const c = document.getElementById('content').getBoundingClientRect();
    return {
      docked: document.body.classList.contains('fb-docked'),
      barH: Math.round(br.height),
      barBottom: Math.round(br.bottom),
      contentTop: Math.round(c.top),
      gap: Math.round(c.top - br.bottom)
    };
  });
  check('切换点：已吸顶且仍是折叠一行', rGap.docked === true && rGap.barH <= 60, JSON.stringify(rGap));
  check('切换点：画面连续、不留缝隙（gap ∈ [-10, 24]）',
    rGap.gap >= -10 && rGap.gap <= 24, JSON.stringify(rGap));

  // 3a) 作答一道题后，吸顶条必须仍然折叠成一行
  //     旧实现：renderModuleBar() 里 legacyFilterBar.className='filter-bar' 会把条上的
  //     .fb-collapsed 清掉 ⇒ 顶部突然撑开成整个 3×3 面板（fixed、217px、无遮罩），
  //     题目被盖住，只能滚回页首才消失。现改由 body 上的 fb-open 判折叠。
  const optPos = await p.evaluate(() => {
    const list = Array.from(document.querySelectorAll('#content .q-options .option'));
    for (const el of list) {
      const r = el.getBoundingClientRect();
      if (r.top > 70 && r.bottom < window.innerHeight - 20 && r.width > 0) {
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      }
    }
    return null;
  });
  check('作答前置：视口内有可点选项', !!optPos, JSON.stringify(optPos));
  if (optPos) {
    await p.mouse.click(optPos.x, optPos.y);
    await sleep(900);
    const r2b = await readDockState(p);
    check('作答后：仍吸顶且仍是折叠一行（不会被撑成 3×3）',
      r2b.docked === true && r2b.collapsed === true && r2b.height <= 60, JSON.stringify(r2b));
    check('作答后：没有误展开（无遮罩）', r2b.maskShown === false, JSON.stringify(r2b));
  }

  // 4) 展开完整面板
  await p.click('#fbDockToggle');
  await sleep(400);
  const r3 = await p.evaluate(() => {
    const bar = document.getElementById('filterBar');
    const year = document.getElementById('yearFilter');
    const yr = year.getBoundingClientRect();
    const br = bar.getBoundingClientRect();
    return {
      opened: document.body.classList.contains('fb-open'),
      // [FIX 2026-12-13b] 折叠态改由 body 判（fb-docked 且 非 fb-open）：条自身的 class 会被
      // renderModuleBar() 的 className='filter-bar' 清掉，不能再拿它当判据。
      collapsed: document.body.classList.contains('fb-docked') && !document.body.classList.contains('fb-open'),
      height: Math.round(br.height),
      maskShown: getComputedStyle(document.getElementById('fbDockMask')).display !== 'none',
      yearVisible: getComputedStyle(year).display !== 'none' && yr.width > 0 && yr.top >= -1 && yr.bottom <= window.innerHeight + 1,
      toggleText: document.getElementById('fbDockToggle').textContent.trim(),
      top: Math.round(br.top)
    };
  });
  check('展开：body 加 fb-open 且不再折叠', r3.opened === true && r3.collapsed === false, JSON.stringify(r3));
  check('展开：出现遮罩', r3.maskShown === true, JSON.stringify(r3));
  check('展开：完整面板可见（高于折叠态）', r3.height > 100, JSON.stringify(r3));
  check('展开：年份下拉在视口内可点', r3.yearVisible === true, JSON.stringify(r3));
  check('展开：按钮文案变「收起」', r3.toggleText.indexOf('收起') >= 0, JSON.stringify(r3));
  check('展开：条仍贴顶部', Math.abs(r3.top) <= 1, JSON.stringify(r3));

  // 4a) 展开态里「排序 / 正确率区间」自绘面板必须能弹出且没被条裁掉
  await p.click('#sfMultiBtn');
  await sleep(400);
  const r3c = await p.evaluate(() => {
    const pn = document.getElementById('sfMultiPanel');
    const r = pn.getBoundingClientRect();
    const cs = getComputedStyle(pn);
    return {
      shown: cs.display !== 'none' && cs.visibility !== 'hidden' && r.height > 0,
      top: Math.round(r.top), bottom: Math.round(r.bottom), h: Math.round(r.height),
      inViewport: r.top >= -1 && r.bottom <= window.innerHeight + 1,
      barOverflow: getComputedStyle(document.getElementById('filterBar')).overflow
    };
  });
  check('展开：排序/区间面板能弹出且完整在视口内（没被 overflow 裁掉）',
    r3c.shown === true && r3c.inViewport === true, JSON.stringify(r3c));
  await p.click('#sfMultiBtn');   // 再点一次收掉面板（不用 Esc：Esc 会连吸顶条一起收）
  await sleep(300);

  // 4b) 展开态必须有明确的收起入口（不能只靠点遮罩 / Esc）
  await p.click('#fbDockToggle');
  await sleep(400);
  const r3b = await readDockState(p);
  check('展开再点「收起」：回到一行', r3b.opened === false && r3b.height <= 60, JSON.stringify(r3b));
  await p.click('#fbDockToggle');
  await sleep(400);

  // 5) 改筛选 → 收起 → 摘要跟着变
  await p.evaluate(() => {
    const el = document.getElementById('statusFilter');
    el.value = 'unanswered';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await sleep(900);
  await p.evaluate(() => document.getElementById('fbDockMask').click());
  await sleep(400);
  const r4 = await readDockState(p);
  check('收起：遮罩消失、回到一行', r4.maskShown === false && r4.height <= 60, JSON.stringify(r4));
  check('收起：摘要反映新条件（含「未做」）', r4.summary.indexOf('未做') >= 0, JSON.stringify(r4));

  // 6) 滚回顶部 → 自动解除吸顶
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(600);
  const r5 = await readDockState(p);
  check('滚回顶部：解除吸顶', r5.docked === false && r5.position !== 'fixed', JSON.stringify(r5));
  check('滚回顶部：占位元素复位隐藏', r5.spacerShown === false, JSON.stringify(r5));
  check('滚回顶部：折叠类名清掉', r5.collapsed === false, JSON.stringify(r5));

  // 7) 手机视口（390）：仍是一行、不压住顶部两个浮动圆钮、摘要不横向溢出
  await p.setViewportSize({ width: 390, height: 844 });
  await sleep(500);
  const barBottom2 = await p.evaluate(() => {
    const r = document.getElementById('filterBar').getBoundingClientRect();
    return r.bottom + window.scrollY;
  });
  await p.evaluate(y => window.scrollTo(0, y + 360), barBottom2);
  await sleep(600);
  const r6 = await readDockState(p);
  check('手机：吸顶且高度仍是紧凑一行（≤ 60px）', r6.docked === true && r6.height <= 60, JSON.stringify(r6));
  check('手机：摘要不横向溢出', r6.summaryClipped === false, JSON.stringify(r6));
  check('手机：条宽 = 题目列宽（390-24）', Math.abs(r6.width - r6.contentW) <= 2, JSON.stringify(r6));

  // 7b) 手机上的真空区（用户就是在手机上看到条下空出一大块）
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(400);
  const mGeo = await p.evaluate(() => {
    const bar = document.getElementById('filterBar');
    const sen = document.getElementById('fbSentinel').getBoundingClientRect();
    const colH = parseFloat(getComputedStyle(bar).getPropertyValue('--fb-collapsed-h')) || 56;
    return {
      senDoc: sen.top + window.scrollY,
      barH: Math.round(bar.getBoundingClientRect().height) + 14,
      colH: colH
    };
  });
  await p.evaluate(y => window.scrollTo(0, y), mGeo.senDoc + mGeo.barH - mGeo.colH + 2);
  await sleep(500);
  const r6b = await p.evaluate(() => {
    const br = document.getElementById('filterBar').getBoundingClientRect();
    const c = document.getElementById('content').getBoundingClientRect();
    return {
      docked: document.body.classList.contains('fb-docked'),
      barH: Math.round(br.height),
      gap: Math.round(c.top - br.bottom),
      colH: parseFloat(getComputedStyle(document.getElementById('filterBar')).getPropertyValue('--fb-collapsed-h')) || 56
    };
  });
  check('手机：吸顶后条高 = 折叠条过高（--fb-collapsed-h=56）',
    r6b.barH === r6b.colH, JSON.stringify(r6b));
  check('手机：切换点不留真空区（gap ∈ [-10, 24]）',
    r6b.gap >= -10 && r6b.gap <= 24, JSON.stringify(r6b));

  // 7c) 手机上「条顶刚滚出视口」那一小段（旧实现正是在这里空出 ≈166px）
  await p.evaluate(y => window.scrollTo(0, y), mGeo.senDoc + 8);
  await sleep(450);
  const r6c = await p.evaluate(() => {
    const br = document.getElementById('filterBar').getBoundingClientRect();
    const c = document.getElementById('content').getBoundingClientRect();
    return { docked: document.body.classList.contains('fb-docked'), gap: Math.round(c.top - br.bottom) };
  });
  check('手机：条顶刚滚出视口不留真空区（gap ∈ [-10, 24]）',
    r6c.gap >= -10 && r6c.gap <= 24, JSON.stringify(r6c));
  const overlapRes = await p.evaluate(() => {
    const s = document.getElementById('fbDockSummary').getBoundingClientRect();
    const t = document.getElementById('fbDockToggle').getBoundingClientRect();
    const d = document.getElementById('drawerToggle');
    const sb = document.getElementById('sidebarToggle');
    const pick = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
    return { summary: pick(document.getElementById('fbDockSummary')), toggle: pick(document.getElementById('fbDockToggle')), drawer: pick(d), sidebar: pick(sb) };
  });
  const sumRect = overlapRes.summary, togRect = overlapRes.toggle, drawerRect = overlapRes.drawer, sideRect = overlapRes.sidebar;
  const hitDrawer = overlap(sumRect, drawerRect) || overlap(togRect, drawerRect);
  const hitSide = overlap(sumRect, sideRect) || overlap(togRect, sideRect);
  check('手机：摘要/按钮不被左上圆钮压住', hitDrawer === false, JSON.stringify(overlapRes));
  check('手机：摘要/按钮不被右上圆钮压住', hitSide === false, JSON.stringify(overlapRes));
  const drawerVisible = await p.evaluate(() => {
    const el = document.getElementById('drawerToggle');
    return el ? getComputedStyle(el).display !== 'none' && getComputedStyle(el).opacity !== '0' : false;
  });
  check('手机：收起态下左上菜单按钮仍可见可点', drawerVisible === true, String(drawerVisible));

  // 8) 打印媒体：恢复 static，避免固定条压正文 / 跨页重复
  await p.emulateMedia({ media: 'print' });
  await sleep(200);
  const rPrint = await readDockState(p);
  check('打印：吸顶条恢复 static', rPrint.position === 'static', JSON.stringify(rPrint));
  await p.emulateMedia({ media: 'screen' });

  check('全程无 JS 报错', errs.length === 0, errs.join(' | '));
  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
