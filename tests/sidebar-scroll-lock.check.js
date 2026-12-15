/**
 * 侧栏打开时锁住背景滚动 回归测试（2026-12-16）
 *
 * 用户反馈：「点击侧栏展开后滑动侧栏，后面题目页面也会跟着滑」。
 * 修复（[SIDEBAR-SCROLLLOCK]）：
 *   1) body.sidebar-open：position:fixed + overflow:hidden，inline top=-scrollY 保持视觉不跳；
 *      关闭时移除并精确恢复 scrollY。
 *   2) #sidebar / #sidebar>div / #customSoundList overscroll-behavior:contain。
 *   3) 侧栏 touchmove / wheel 边界拦截：滑到顶/底或落在不可滚动区域时 preventDefault。
 *   4) 若 body 已被 tool-fs-open 锁住不重复接管；与工具全屏叠加后关闭侧栏仍能恢复位置。
 */
const { chromium, webkit, devices } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) { results.push({ name, ok }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : '')); }

const SEED = () => {
  try {
    const qs = [];
    for (let i = 0; i < 12; i++) qs.push({
      id: 'lock-q' + i, type: '单选题', category: '言语理解',
      content: '题干' + i + '。' + '测试文本内容。'.repeat(26),
      options: ['A. 甲', 'B. 乙', 'C. 丙', 'D. 丁'], answer: 'A', analysis: '解析'
    });
    localStorage.setItem('qz_files_v3', JSON.stringify({ gk: { f0: { fileName: 't.json', questions: qs, uploadedAt: Date.now() } } }));
  } catch (e) {}
};

async function openAndSetup(browser, ctxOpts, tag, withWheel) {
  console.log('\n== ' + tag);
  const b = await browser.launch();
  const ctx = await b.newContext(ctxOpts);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.addInitScript(SEED);
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(3600);
  // 把页面滚到可滚位置
  await p.evaluate(() => window.scrollTo(0, 150));
  await sleep(250);
  const before = await p.evaluate(() => {
    const el = document.getElementById('content');
    return { y: window.scrollY, top: Math.round(el.getBoundingClientRect().top), docScrollable: document.documentElement.scrollHeight > innerHeight };
  });
  check('① 前置：页面已滚到 y>0', before.y > 0, before);
  // 展开侧栏
  await p.evaluate(() => document.getElementById('sidebarToggle').click());
  await sleep(550);
  const opened = await p.evaluate(() => {
    const el = document.getElementById('content');
    const ca = document.getElementById('sidebar').children[1];
    return {
      open: isSidebarOpen,
      cls: document.body.className,
      pos: getComputedStyle(document.body).position,
      ov: getComputedStyle(document.body).overflow,
      top: document.body.style.top,
      winY: window.scrollY,
      contentTop: Math.round(el.getBoundingClientRect().top),
      sbOverscroll: getComputedStyle(document.getElementById('sidebar')).overscrollBehaviorY,
      caOverscroll: getComputedStyle(ca).overscrollBehaviorY,
      caScrollable: ca.scrollHeight > ca.clientHeight + 1,
    };
  });
  check('② 侧栏展开后 body 加锁：fixed + overflow hidden', opened.open && /\bsidebar-open\b/.test(opened.cls) && opened.pos === 'fixed' && opened.ov === 'hidden', opened);
  check('③ 背景视觉位置不跳（body top=-scrollY，题目区 top 不变）', opened.top === '-' + before.y + 'px' && opened.contentTop === before.top, { before, opened });
  check('④ 侧栏与内容区 overscroll-behavior:contain 生效', opened.sbOverscroll === 'contain' && opened.caOverscroll === 'contain', opened);
  check('⑤ 侧栏内容可滚动', opened.caScrollable, opened);

  if (withWheel) {
    // 真实滚轮在侧栏中部滚动：只滚侧栏，背景不动
    const box = await p.evaluate(() => { const r = document.getElementById('sidebar').getBoundingClientRect(); return { x: r.x + r.width / 2, y: 320 }; });
    await p.mouse.move(box.x, box.y);
    await p.mouse.wheel(0, 500);
    await sleep(450);
    const mid = await p.evaluate(() => {
      const ca = document.getElementById('sidebar').children[1];
      const el = document.getElementById('content');
      return { winY: window.scrollY, sbTop: ca.scrollTop, contentTop: Math.round(el.getBoundingClientRect().top), top: document.body.style.top };
    });
    check('⑥ 滚轮在侧栏中部：侧栏滚动、背景完全不动', mid.sbTop > 0 && mid.winY === 0 && mid.contentTop === before.top && mid.top === '-' + before.y + 'px', mid);

    // 侧栏滑到底后继续滚：不穿透到背景
    await p.evaluate(() => { const ca = document.getElementById('sidebar').children[1]; ca.scrollTop = ca.scrollHeight; });
    await sleep(150);
    await p.mouse.move(box.x, box.y);
    for (let i = 0; i < 5; i++) { await p.mouse.wheel(0, 500); await sleep(120); }
    await sleep(350);
    const bottom = await p.evaluate(() => {
      const el = document.getElementById('content');
      return { winY: window.scrollY, contentTop: Math.round(el.getBoundingClientRect().top), top: document.body.style.top };
    });
    check('⑦ 侧栏到底继续滚：背景仍不动（无滚动穿透）', bottom.winY === 0 && bottom.contentTop === before.top && bottom.top === '-' + before.y + 'px', bottom);

    // 边界事件拦截逻辑
    const guard = await p.evaluate(() => {
      const ca = document.getElementById('sidebar').children[1];
      const target = document.querySelector('#sidebarTimerCard') || ca;
      ca.scrollTop = ca.scrollHeight;
      const evBottom = new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true });
      target.dispatchEvent(evBottom);
      ca.scrollTop = 0;
      const evTopUp = new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true });
      target.dispatchEvent(evTopUp);
      const evInside = new WheelEvent('wheel', { deltaY: 300, bubbles: true, cancelable: true });
      target.dispatchEvent(evInside);
      // 触摸：顶部继续下拉 → 拦截；向上滑 → 放行
      function mk(type, y) {
        const t = new Touch({ identifier: 1, target, clientX: 160, clientY: y, pageX: 160, pageY: y });
        return new TouchEvent(type, { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] });
      }
      ca.scrollTop = 0;
      target.dispatchEvent(mk('touchstart', 200));
      const tmDown = mk('touchmove', 240);
      target.dispatchEvent(tmDown);
      const tmUp = mk('touchmove', 180);
      target.dispatchEvent(tmUp);
      return {
        bottomWheelPrevented: evBottom.defaultPrevented,
        topWheelPrevented: evTopUp.defaultPrevented,
        insideWheelAllowed: !evInside.defaultPrevented,
        touchPullDownPrevented: tmDown.defaultPrevented,
        touchScrollAllowed: !tmUp.defaultPrevented,
      };
    });
    check('⑧ 滚轮边界拦截：到底/到顶阻止，可滚区间放行', guard.bottomWheelPrevented && guard.topWheelPrevented && guard.insideWheelAllowed, guard);
    check('⑨ 触摸边界拦截：顶部继续下拉阻止，可滚方向放行', guard.touchPullDownPrevented && guard.touchScrollAllowed, guard);
  }

  // 关闭侧栏：恢复正常滚动与原位置
  await p.evaluate(() => document.getElementById('sidebarClose').click());
  await sleep(450);
  const closed = await p.evaluate(() => {
    const el = document.getElementById('content');
    return {
      open: isSidebarOpen,
      cls: document.body.className,
      pos: getComputedStyle(document.body).position,
      top: document.body.style.top,
      y: window.scrollY,
      contentTop: Math.round(el.getBoundingClientRect().top),
    };
  });
  check('⑩ 关闭侧栏后解锁：class/top 清除、恢复原 scrollY 且视觉位置不变',
    !closed.open && !/\bsidebar-open\b/.test(closed.cls) && closed.pos === 'static' && closed.top === '' &&
    closed.y === before.y && closed.contentTop === before.top, { before, closed });

  if (withWheel) {
    // 与工具全屏叠加：侧栏开着打开工具再关工具，最后关侧栏仍恢复原位置
    await p.evaluate(() => document.getElementById('sidebarToggle').click());
    await sleep(450);
    await p.evaluate(() => { const b = document.querySelector('#sidebar .sidebar-tool-btn'); if (b) b.click(); });
    await sleep(600);
    const toolOpen = await p.evaluate(() => ({ cls: document.body.className, top: document.body.style.top, y: window.scrollY }));
    await p.evaluate(() => { if (typeof window.closeToolFullscreen === 'function') window.closeToolFullscreen(); });
    await sleep(400);
    await p.evaluate(() => document.getElementById('sidebarClose').click());
    await sleep(450);
    const back = await p.evaluate(() => ({ y: window.scrollY, cls: document.body.className, top: document.body.style.top, contentTop: Math.round(document.getElementById('content').getBoundingClientRect().top) }));
    check('⑪ 侧栏内打开工具再返回并关侧栏：仍恢复原滚动位置', /sidebar-open/.test(toolOpen.cls) && toolOpen.top === '-' + before.y + 'px' && back.y === before.y && back.top === '' && back.contentTop === before.top, { toolOpen, back, before });
  }

  check('⑫ 全程无 JS 报错', errs.length === 0, errs);
  await b.close();
}

(async () => {
  await openAndSetup(chromium, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, 'Chrome 390×844', true);
  await openAndSetup(webkit, { ...devices['iPhone 14 Pro'] }, 'WebKit iPhone 14 Pro', false);
  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map(f => f.name).join(' | ') : '全部通过') + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
