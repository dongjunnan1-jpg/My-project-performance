/**
 * 悬浮按钮自动隐藏 回归测试（2026-12-16 v2）
 *
 * 用户要求（v2 调整）：
 *   · 置顶（↑）一直存在，不隐藏；
 *   · 其余三个（对话记录 💬 / 皮肤 🎨 / AI 设置 ⚙️）日常隐藏，
 *     只有点击它自己所在的固定位置才显示它自己；点击屏幕其他位置不再显示。
 *
 * 断言：
 *   A 默认：三个常规按钮隐藏；置顶常驻可见
 *   B 点击屏幕其他位置：三个仍保持隐藏，内容点击正常送达，置顶仍可见
 *   C 隐藏态点 AI 按钮位置：只显示 AI 自己；不打开面板、不穿透；再点才打开面板
 *   D 显示后 ~3.2s 自动隐藏
 *   E 隐藏态点皮肤按钮位置：只显示皮肤自己，其他两个保持隐藏
 *   F 隐藏态点对话记录按钮位置：只显示对话记录自己
 *   G 滚动 + 等待：置顶始终可见，点击可回到本页第一题位置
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
  const ready = await p.evaluate(() => ({
    qs: document.querySelectorAll('#content .question').length,
    maxY: document.documentElement.scrollHeight - innerHeight,
  }));
  check('P0 前置：题目已导入渲染且页面可滚动 >300px', ready.qs > 0 && ready.maxY > 300, ready);

  const snap = () => p.evaluate(() => {
    const get = sel => { const el = document.querySelector(sel); if (!el) return null; const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return { op: cs.opacity, pe: cs.pointerEvents, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), cls: String(el.className) }; };
    return {
      skin: get('#skinToggleBtn'), ai: get('#aiSettingsBtn'), chat: get('.chat-history-btn'), top: get('#backToTop'),
      y: Math.round(window.scrollY),
      aiPanel: document.getElementById('aiPanel').classList.contains('show'),
      skinPanel: (function(){ const s = document.getElementById('skinPanel'); return !!(s && getComputedStyle(s).display !== 'none'); })(),
    };
  });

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

  // A 默认状态
  const a = await snap();
  check('A1 默认：三个常规按钮 opacity 0 且不可点击',
    a.skin.op === '0' && a.ai.op === '0' && a.chat.op === '0' && a.skin.pe === 'none' && a.ai.pe === 'none' && a.chat.pe === 'none', { skin: a.skin, ai: a.ai, chat: a.chat });
  check('A2 默认：置顶按钮常驻可见（visible + opacity 1 + 可点）',
    /visible/.test(a.top.cls) && a.top.op === '1' && a.top.pe === 'auto', a.top);

  // B 点击屏幕其他位置：不显示三个按钮，内容点击正常送达，置顶仍在
  await p.evaluate(() => { window.__fhClicks = 0; document.addEventListener('click', () => { window.__fhClicks++; }); });
  await p.touchscreen.tap(safePoint.x, safePoint.y);
  await sleep(400);
  const b = await snap();
  const contentClick = await p.evaluate(() => window.__fhClicks);
  check('B1 点击屏幕其他位置：三个按钮仍全部隐藏', b.skin.op === '0' && b.ai.op === '0' && b.chat.op === '0', { skin: b.skin.op, ai: b.ai.op, chat: b.chat.op });
  check('B2 点击正文不被拦截', contentClick >= 1, contentClick);
  check('B3 置顶仍可见', /visible/.test(b.top.cls) && b.top.op === '1', b.top);

  // C 隐藏态点 AI 按钮固定位置：只显示 AI 自己
  await p.evaluate(() => window.__floatAutoHide && window.__floatAutoHide.hide());
  await sleep(350);
  const c0 = await snap();
  check('C0 强制隐藏后 AI 不可见且面板未开', c0.ai.op === '0' && c0.aiPanel === false, c0.ai);
  await p.touchscreen.tap(c0.ai.x, c0.ai.y);
  await sleep(400);
  const c1 = await snap();
  check('C1 隐藏态点 AI 位置：只显示 AI 自己，其他两个保持隐藏',
    c1.ai.op === '1' && c1.ai.pe === 'auto' && c1.skin.op === '0' && c1.chat.op === '0', { ai: c1.ai, skin: c1.skin.op, chat: c1.chat.op });
  check('C2 首点不穿透：AI 面板未打开', c1.aiPanel === false, c1.aiPanel);
  await p.touchscreen.tap(c1.ai.x, c1.ai.y);
  await sleep(400);
  const c3 = await snap();
  check('C3 显示态再点 AI：正常打开 AI 设置面板', c3.aiPanel === true, c3.aiPanel);
  await p.evaluate(() => { const pnl = document.getElementById('aiPanel'); if (pnl) pnl.classList.remove('show'); });

  // D 自动隐藏
  await p.evaluate(() => window.__floatAutoHide && window.__floatAutoHide.hide());
  await sleep(200);
  const d0 = await snap();
  await p.touchscreen.tap(d0.skin.x, d0.skin.y);
  await sleep(450);
  const d1 = await snap();
  check('D1 点皮肤按钮位置后皮肤按钮已显示', d1.skin.op === '1', d1.skin);
  await sleep(3500);
  const d2 = await snap();
  check('D2 约 3.2s 无操作后自动隐藏', d2.skin.op === '0' && d2.skin.pe === 'none' && d2.ai.op === '0' && d2.chat.op === '0', { skin: d2.skin, ai: d2.ai, chat: d2.chat });

  // E 皮肤按钮位置独立显示
  await p.evaluate(() => window.__floatAutoHide && window.__floatAutoHide.hide());
  await sleep(300);
  const e0 = await snap();
  await p.touchscreen.tap(e0.skin.x, e0.skin.y);
  await sleep(400);
  const e1 = await snap();
  check('E1 隐藏态点皮肤位置：只显示皮肤自己',
    e1.skin.op === '1' && e1.ai.op === '0' && e1.chat.op === '0', { skin: e1.skin.op, ai: e1.ai.op, chat: e1.chat.op });

  // F 对话记录按钮位置独立显示
  await p.evaluate(() => window.__floatAutoHide && window.__floatAutoHide.hide());
  await sleep(300);
  const f0 = await snap();
  await p.touchscreen.tap(f0.chat.x, f0.chat.y);
  await sleep(400);
  const f1 = await snap();
  check('F1 隐藏态点对话记录位置：只显示对话记录自己',
    f1.chat.op === '1' && f1.ai.op === '0' && f1.skin.op === '0', { chat: f1.chat.op, ai: f1.ai.op, skin: f1.skin.op });

  // G 置顶常驻 + 点击回顶
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await sleep(500);
  const g1 = await snap();
  await sleep(2000);
  const g2 = await snap();
  check('G1 滚动后置顶仍可见（不随滚动出现/消失）',
    g1.y > 400 && /visible/.test(g1.top.cls) && g1.top.op === '1' && /visible/.test(g2.top.cls) && g2.top.op === '1', { g1: { y: g1.y, top: g1.top }, g2: { y: g2.y, top: g2.top } });
  const yBefore = g2.y;
  await p.mouse.click(g2.top.x, g2.top.y);
  await sleep(900);
  const g3 = await p.evaluate(() => Math.round(window.scrollY));
  check('G2 点击置顶按钮回到本页第一题位置（scrollY 明显减小）', g3 < yBefore - 200, { yBefore, g3 });

  check('H1 全程无 JS 报错', errs.length === 0, errs);

  await browser.close();
  const failed = results.filter(r => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.map(x => x.name).join(' | ') : 'ALL PASS') + '  (' + results.length + ' checks)');
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
