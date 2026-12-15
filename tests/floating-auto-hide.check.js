/**
 * 四个悬浮按钮自动隐藏 回归测试（2026-12-16）
 *
 * 用户要求：四角四个图标（对话记录/置顶/皮肤/AI 设置）日常隐藏；
 *   点击屏幕出现；置顶（↑）随滑动出现；其他三个只在点击屏幕时出现。
 *
 * 断言：
 *   A 默认全部隐藏（opacity 0 / pointer-events none / 不可点）
 *   B 点击屏幕：其他三个淡入（body.float-ui-show），未滚动时置顶不出现
 *   C 点击后 ~3.2s 无操作自动隐藏
 *   D 滚动：只出现置顶（↑），其他三个保持隐藏；停止滚动 ~1.5s 后置顶自动隐藏
 *   E 滚动后点击屏幕：四个一起出现（含置顶），点置顶可回到页首区域
 *   F 隐藏态点在按钮原位置：只呼出按钮，不穿透触发下面内容；显示态再点才打开面板
 *   G 已呼出状态下再次滚动：三个立即收起（只保留置顶）
 *   H 无 JS 报错
 */
const { chromium } = require('playwright');
const path = require('node:path');
const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
function check(name, ok, info) { results.push({ name, ok }); console.log((ok ? '  ok   ' : '  FAIL ') + name + (info !== undefined && !ok ? '  → ' + JSON.stringify(info) : '')); }

(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'floating-'));
  const qs = [];
  for (let i = 0; i < 36; i++) qs.push({
    id: 'fh-q' + i, type: '单选题', category: '言语理解',
    content: '题干' + i + '。' + '这是一段用来撑开页面高度的测试文本内容。'.repeat(24),
    options: ['A. 选项甲', 'B. 选项乙', 'C. 选项丙', 'D. 选项丁'], answer: 'A', analysis: '测试解析'
  });
  const fx = path.join(tmp, 'floating_fixture.json');
  fs.writeFileSync(fx, JSON.stringify({ name: 'floating_fixture', questionCount: qs.length, questions: qs }), 'utf8');

  const browser = await chromium.launch({ channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
  await p.goto(APP, { waitUntil: 'load', timeout: 90000 });
  await sleep(1500);
  await p.selectOption('#zoneSelect', 'gk');
  await p.setInputFiles('#fileInput', [fx]);
  for (let i = 0; i < 60; i++) {
    await sleep(400);
    const n = await p.evaluate(() => (typeof getZoneQuestions === 'function' ? getZoneQuestions('gk', '__all__').length : 0));
    if (n >= 36) break;
  }
  await sleep(1200);
  // 确认题目已渲染、页面可滚动超过 300px
  const ready = await p.evaluate(() => ({
    qs: document.querySelectorAll('#content .question').length,
    maxY: document.documentElement.scrollHeight - innerHeight,
  }));
  check('P0 前置：题目已导入渲染且页面可滚动 >300px', ready.qs > 0 && ready.maxY > 300, ready);

  const snap = () => p.evaluate(() => {
    const get = sel => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { op: cs.opacity, pe: cs.pointerEvents, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), cls: el.className }; };
    return {
      show: document.body.classList.contains('float-ui-show'),
      skin: get('#skinToggleBtn'), ai: get('#aiSettingsBtn'), chat: get('.chat-history-btn'), top: get('#backToTop'),
      y: Math.round(window.scrollY),
      aiPanel: document.getElementById('aiPanel').classList.contains('show'),
    };
  });

  // 找一个不在交互控件上的安全点击点（点在正文空白处）
  const safePoint = await p.evaluate(() => {
    for (let y = 140; y < 760; y += 30) {
      for (let x = 60; x < 330; x += 30) {
        const el = document.elementFromPoint(x, y);
        if (!el) continue;
        if (el.closest('button, a, input, select, textarea, label, .question-option, .opt')) continue;
        if (el.closest('#sidebar, #aiPanel, #skinPanel, #scrollDiagPanel, .chat-history-panel')) continue;
        return { x, y };
      }
    }
    return { x: 195, y: 400 };
  });

  // A 默认全隐藏
  const a = await snap();
  check('A1 默认：三个常规悬浮按钮 opacity 0 且不可点击', a.skin && a.ai && a.chat && a.skin.op === '0' && a.ai.op === '0' && a.chat.op === '0' && a.ai.pe === 'none', a);
  check('A2 默认：置顶按钮隐藏（无 visible，opacity 0）', a.top && !/visible/.test(a.top.cls) && a.top.op === '0' && a.top.pe === 'none', a.top);
  check('A3 默认：无 float-ui-show 类', a.show === false, a.show);

  // B 点击屏幕 → 出现（同时验证普通内容上的点击仍能送达）
  await p.evaluate(() => { window.__fhClicks = 0; document.addEventListener('click', () => { window.__fhClicks++; }); });
  await p.touchscreen.tap(safePoint.x, safePoint.y);
  await sleep(380);
  const b = await snap();
  const contentClick = await p.evaluate(() => window.__fhClicks);
  check('B1 点击屏幕后 body 加 float-ui-show，三个按钮淡入可点', b.show === true && b.skin.op === '1' && b.ai.op === '1' && b.chat.op === '1' && b.ai.pe === 'auto', b);
  check('B2 未滚动时置顶按钮不出现', !/visible/.test(b.top.cls) && b.top.op === '0', b.top);
  check('B3 点正文呼出按钮时，内容本身点击不被拦截', contentClick >= 1, contentClick);

  // C 自动隐藏
  await sleep(3500);
  const c = await snap();
  check('C1 点击约 3.2s 无操作后自动隐藏', c.show === false && c.skin.op === '0' && c.ai.op === '0' && c.chat.op === '0' && c.ai.pe === 'none', c);

  // D 滚动 → 只出现置顶
  await p.evaluate(() => window.scrollTo(0, 900));
  await sleep(380);
  const d = await snap();
  check('D1 滚动时只出现置顶（visible + opacity 1），其他三个保持隐藏',
    d.y > 300 && /visible/.test(d.top.cls) && d.top.op === '1' && d.top.pe === 'auto' && d.show === false && d.skin.op === '0' && d.ai.op === '0' && d.chat.op === '0', d);
  await sleep(1900);
  const d2 = await snap();
  check('D2 停止滚动约 1.5s 后置顶自动隐藏', !/visible/.test(d2.top.cls) && d2.top.op === '0' && d2.top.pe === 'none', d2.top);

  // E 滚动到较深处后点击屏幕 → 四个一起出现；点置顶回到本页第一题位置
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await sleep(380);
  const yBefore = await p.evaluate(() => Math.round(window.scrollY));
  await p.touchscreen.tap(safePoint.x, safePoint.y);
  await sleep(380);
  const e = await snap();
  check('E1 滚动后点击屏幕：四个按钮全部出现（含置顶）',
    yBefore > 400 && e.show === true && e.skin.op === '1' && e.ai.op === '1' && e.chat.op === '1' && /visible/.test(e.top.cls) && e.top.op === '1', { yBefore, e });
  await p.mouse.click(e.top.x, e.top.y);
  await sleep(900);
  const e2 = await p.evaluate(() => Math.round(window.scrollY));
  check('E2 点击置顶按钮后页面回到本页第一题位置（scrollY 明显减小）', e2 < yBefore - 200, { yBefore, e2 });

  // F 隐藏态点按钮原位置：只呼出、不穿透打开面板；显示态再点才打开
  await p.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await p.evaluate(() => window.__floatAutoHide && window.__floatAutoHide.hide());
  await sleep(350);
  const f0 = await snap();
  check('F0 强制隐藏后按钮确实不可见', f0.show === false && f0.ai.op === '0' && f0.aiPanel === false, f0);
  await p.touchscreen.tap(f0.ai.x, f0.ai.y);
  await sleep(380);
  const f1 = await snap();
  check('F1 隐藏态点 AI 按钮位置：只呼出按钮，不打开 AI 设置面板', f1.show === true && f1.ai.op === '1' && f1.aiPanel === false, f1);
  await p.touchscreen.tap(f1.ai.x, f1.ai.y);
  await sleep(380);
  const f2 = await snap();
  check('F2 显示态再点 AI 按钮：正常打开 AI 设置面板', f2.aiPanel === true, { aiPanel: f2.aiPanel, show: f2.show });
  await p.evaluate(() => { const pnl = document.getElementById('aiPanel'); if (pnl) pnl.classList.remove('show'); });

  // G 已呼出后滚动：三个立即收起，只保留置顶
  await p.evaluate(() => window.scrollTo(0, 700));
  await sleep(380);
  await p.touchscreen.tap(safePoint.x, safePoint.y);
  await sleep(350);
  const g0 = await snap();
  await p.evaluate(() => window.scrollTo(0, 780));
  await sleep(380);
  const g1 = await snap();
  check('G1 点击呼出后再滚动：三个按钮立即收起，只显示置顶', g0.show === true && g0.skin.op === '1' && g1.show === false && g1.skin.op === '0' && g1.ai.op === '0' && g1.chat.op === '0' && /visible/.test(g1.top.cls) && g1.top.op === '1', { g0, g1 });
  await p.evaluate(() => window.__floatAutoHide && window.__floatAutoHide.hide());

  check('H1 全程无 JS 报错', errs.length === 0, errs);

  await browser.close();
  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map(x => x.name).join(' | ') : 'ALL PASS') + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
