/**
 * 回归：禁选口径 = 整页兜底 + 正文白名单（2026-12-14b）
 *
 * 背景：此前的禁选是「白名单逐个列控件」（[UI 20261209g]），结果不断漏：
 *   抽屉头像/名字、右侧复盘统计、分页信息、搜索结果计数、各模块工具条读数、
 *   弹窗文案……长按都会被圈成蓝色并弹 iOS 的 Copy / Look Up / Translate。
 * 用户诉求：这些统统禁选，但「题干必须仍能选中」。
 *
 * 口径（本次实现）：
 *   body 默认 user-select:none（并关掉 -webkit-touch-callout）；
 *   只有正文容器（与项目自身划词白名单 mlZoneAllowed 的 BLOCK 一致）与
 *   input / textarea / contenteditable 还原 text，并把 callout 还原 default
 *   （申论「长按选中 → 系统复制菜单 → 写入笔记」依赖它）。
 *
 * 断言：
 *   静态 S1  body 有 user-select:none
 *   静态 S2  正文白名单覆盖 .q-content/.q-material/.q-solution/.essay-material/
 *            .essay-answer/.essay-analysis/.mian-shi-answer
 *   静态 S3  input / textarea / contenteditable 在白名单里
 *   静态 S4  白名单把 -webkit-touch-callout 还原成 default
 *   静态 S5  与 mlZoneAllowed 的 BLOCK 逐类名一致（新增正文块不会漏）
 *   静态 S6  题头出处仍是 !important none（不被白名单放大）
 *   动态 A1  .q-content → text（题干可选）
 *   动态 A2  .question → none（卡片兜底）
 *   动态 A3  .q-title → none（题头整行）
 *   动态 A4  抽屉 .drawer-name → none
 *   动态 A5  右侧复盘统计 #sidebarAnswered → none
 *   动态 A6  分页信息 #pageMeta → none
 *   动态 A7  搜索计数 #searchNavCounter → none
 *   动态 A8  每日目标输入框仍能改值（没被封过头）
 *   动态 A9  全页枚举：可见、含直接文本、非正文、非输入 → 仍有可选者数量 = 0
 *   动态 B1  真拖拽 .q-content：选区非空且含预设题干文字（正控）
 *   动态 B2  真拖拽 .q-title：选区不含题号数字（负控）
 *   动态 E1  全程无 JS 报错
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/select-global-whitelist.check.js
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

let fails = 0;
const check = (name, ok, extra) => {
  console.log((ok ? '  ✅ ' : '  ❌ ') + name + (extra !== undefined ? '  → ' + extra : ''));
  if (!ok) fails++;
};

async function styleOf(page, sel) {
  return page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      select: cs.userSelect || cs.webkitUserSelect,
      callout: cs.getPropertyValue('-webkit-touch-callout')
    };
  }, sel);
}

function bodyRule() {
  // 抓「body { ... }」那条含 user-select 的规则
  const m = HTML.match(/body\s*\{[^}]*user-select:\s*none[^}]*\}/);
  return m ? m[0] : '';
}

function whitelistRule() {
  // 抓白名单块：以 .q-content, .q-content * 开头、到 user-select: text + callout default 结束
  const start = HTML.indexOf('.q-content, .q-content *,');
  if (start < 0) return '';
  const end = HTML.indexOf('}', HTML.indexOf('-webkit-touch-callout: default', start));
  return end > start ? HTML.slice(start, end + 1) : '';
}

(async () => {
  console.log('\n【S】静态规则');

  const bRule = bodyRule();
  check('S1 body 默认禁选（整页兜底）', /user-select:\s*none/.test(bRule) && /-webkit-touch-callout:\s*none/.test(bRule),
    bRule ? 'len=' + bRule.length : 'not found');

  const wl = whitelistRule();
  const need = ['.q-content', '.q-material', '.q-solution', '.essay-material', '.essay-answer', '.essay-analysis', '.mian-shi-answer'];
  const missing = need.filter(c => wl.indexOf(c) < 0);
  check('S2 正文白名单覆盖七类公考正文容器', missing.length === 0, missing.length ? '缺 ' + missing.join(',') : 'ok');

  check('S3 输入框在白名单（input / textarea / contenteditable）',
    /\binput\b/.test(wl) && /\btextarea\b/.test(wl) && wl.indexOf('contenteditable') >= 0,
    'len=' + wl.length);

  check('S4 白名单还原 -webkit-touch-callout:default（保住申论长按写笔记）',
    /-webkit-touch-callout:\s*default/.test(wl), wl.slice(-120));

  // S5：与 mlZoneAllowed 的 BLOCK 逐类名对齐
  const blockM = HTML.match(/var BLOCK\s*=\s*'([^']+)'/);
  const blockClasses = blockM ? blockM[1].split(',').map(s => s.trim()).filter(Boolean) : [];
  const notInWl = blockClasses.filter(c => wl.indexOf(c) < 0);
  check('S5 正文白名单 ⊇ 划词白名单（mlZoneAllowed BLOCK）', blockClasses.length > 0 && notInWl.length === 0,
    blockClasses.length ? (notInWl.length ? '缺 ' + notInWl.join(',') : blockClasses.join(' / ')) : 'BLOCK not found');

  check('S6 题头出处仍是 !important none',
    /\.q-title \.q-source[\s\S]{0,200}?user-select:\s*none\s*!important/.test(HTML), '');

  const otherBodies = ['.news-reader-article', '.ml-content', '.en-article-original-text', '.cy-recite-answer', '.mian-shi-answer'];
  const missing2 = otherBodies.filter(c => wl.indexOf(c) < 0);
  check('S7 其他模块正文也在白名单（素材库/新闻/英语/成语）', missing2.length === 0,
    missing2.length ? '缺 ' + missing2.join(',') : otherBodies.join(' / '));

  console.log('\n【A】动态检查（真实页面）');
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#filterBar', { timeout: 15000 });
  await page.waitForTimeout(800);

  // 注入一段正文与一张卡，验证规则本身（空库时题卡不渲染）
  // 注：.question 在当前空库状态下 computed display 为 none（项目自身的占位规则），
  //    拖拽用例因此另建一个可直接可见的宿主，规则判定仍按 .q-content / .q-title 走。
  await page.evaluate(() => {
    const card = document.createElement('div');
    card.className = 'question';
    card.id = 'tstQuestion';
    document.body.appendChild(card);

    const host = document.createElement('div');
    host.id = 'tstHost';
    // fixed + 高层级：避免被吸顶条 / 底部固定条遮挡，拖拽点能真正落在正文上
    host.style.cssText = 'position:fixed;top:120px;left:8px;z-index:99999;display:block;width:340px;padding:8px;background:#fff;';
    host.innerHTML = '<div class="q-title" id="tstTitle">第 7 题 <span class="q-source">2026年广西区考第30题</span></div>'
      + '<div class="q-content" id="tstContent" style="font-size:14px;">题干样本：某高校安排赵钱孙李周吴六名学生参加调研，需分成三组。</div>';
    document.body.appendChild(host);
  });

  const a1 = await styleOf(page, '#tstContent');
  check('A1 题干 .q-content → text（可选）', !!a1 && a1.select === 'text', a1 ? a1.select : 'not found');
  const a2 = await styleOf(page, '#tstQuestion');
  check('A2 题卡 .question → none', !!a2 && a2.select === 'none', a2 ? a2.select : 'not found');
  const a3 = await styleOf(page, '#tstTitle');
  check('A3 题头 .q-title → none', !!a3 && a3.select === 'none', a3 ? a3.select : 'not found');

  // 抽屉：打开后测头像与名字
  await page.click('#drawerToggle');
  await page.waitForTimeout(400);
  const a4 = await styleOf(page, '.drawer-name');
  check('A4 抽屉名字 .drawer-name → none', !!a4 && a4.select === 'none', a4 ? a4.select : 'not found');

  const a5 = await styleOf(page, '#sidebarAnswered');
  check('A5 右侧复盘统计 #sidebarAnswered → none', !!a5 && a5.select === 'none', a5 ? a5.select : 'not found');

  const a6 = await styleOf(page, '#pageMeta');
  check('A6 分页信息 #pageMeta → none', !!a6 && a6.select === 'none', a6 ? a6.select : 'not found');

  const a7 = await styleOf(page, '#searchNavCounter');
  check('A7 搜索计数 #searchNavCounter → none', !!a7 && a7.select === 'none', a7 ? a7.select : 'not found');

  await page.evaluate(() => { const d = document.getElementById('appDrawer'); if (d) d.classList.remove('open', 'show'); });
  await page.fill('#dailyGoalInput', '241');
  const goal = await page.inputValue('#dailyGoalInput');
  check('A8 每日目标输入框仍能改值', goal === '241', 'value=' + goal);

  // A9：全页枚举 —— 除正文与输入框外，不应再有可选文本
  const leftovers = await page.evaluate(() => {
    const BODY = '.q-content, .q-content *, .q-material, .q-material *, .q-solution, .q-solution *,'
      + '.essay-material, .essay-material *, .essay-answer, .essay-answer *, .essay-analysis, .essay-analysis *,'
      + '.mian-shi-answer, .mian-shi-answer *, .q-note-item-content, .q-note-item-content *';
    const out = [];
    document.querySelectorAll('body *').forEach(el => {
      if (el.closest(BODY)) return;
      if (el.matches('input, textarea, [contenteditable="true"]')) return;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.opacity === '0') return;
      if ((cs.userSelect || cs.webkitUserSelect) === 'none') return;
      const own = Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('').trim();
      if (!own) return;
      out.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '')) + ' «' + own.slice(0, 24) + '»');
    });
    return out;
  });
  check('A9 全页枚举：没有「非正文仍可选」的残留', leftovers.length === 0,
    leftovers.length ? leftovers.slice(0, 6).join(' | ') : '0 项');

  // B1/B2：真拖拽（先把注入块滚进视口，再按 rect 取坐标）
  const rectOf = sel => page.evaluate(s => {
    const el = document.querySelector(s);
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height, vis: getComputedStyle(el).display };
  }, sel);
  const cRect = await rectOf('#tstContent');
  const cBox = { x: cRect.x, y: cRect.y, width: cRect.w, height: cRect.h };
  console.log('    (题干 rect: ' + JSON.stringify(cRect) + ')');
  await page.mouse.move(cBox.x + 4, cBox.y + 8);
  await page.mouse.down();
  await page.mouse.move(cBox.x + cBox.width - 6, cBox.y + 24, { steps: 12 });
  const selC = await page.evaluate(() => String(window.getSelection() || ''));
  await page.mouse.up();
  check('B1 拖拽题干：选区非空且含预设文字（正控）', selC.includes('题干样本') || selC.includes('某高校'), JSON.stringify(selC.slice(0, 30)));

  await page.evaluate(() => { const s = window.getSelection(); if (s) s.removeAllRanges(); });
  const tRect = await rectOf('#tstTitle');
  const tBox = { x: tRect.x, y: tRect.y, width: tRect.w, height: tRect.h };
  await page.mouse.move(tBox.x + 2, tBox.y + tBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(tBox.x + tBox.width - 2, tBox.y + tBox.height / 2, { steps: 12 });
  const selT = await page.evaluate(() => String(window.getSelection() || ''));
  await page.mouse.up();
  check('B2 拖拽题头：选区不含题号（负控）', !/第\s*7\s*题/.test(selT), JSON.stringify(selT.slice(0, 30)));

  // A10：申论材料块（.essay-material）仍可选 —— 申论「长按选中→复制写入笔记」依赖它
  //     这里用 Range 直接选中块内文本（等价于用户拖选），避开 fixed 注入层里的行间隙坐标误差。
  await page.evaluate(() => {
    const host = document.getElementById('tstHost');
    const box = document.createElement('div');
    box.innerHTML = '<section class="q-material essay-material" id="tstEssay"><strong>材料1</strong>'
      + '<div>申论材料样本：基层治理要坚持共建共治共享，把群众的操心事烦心事办实。</div></section>';
    host.appendChild(box);
  });
  const essaySel = await page.evaluate(() => {
    const inner = document.querySelector('#tstEssay div');
    if (!inner) return { text: '', select: 'no-node' };
    const r = document.createRange();
    r.selectNodeContents(inner);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    return { text: String(s.toString()), select: getComputedStyle(inner).userSelect };
  });
  check('A10 申论材料 .essay-material 仍可选（长按写笔记依赖）',
    essaySel.select === 'text' && /基层治理/.test(essaySel.text),
    essaySel.select + ' / ' + JSON.stringify(essaySel.text.slice(0, 20)));

  check('E1 全程无 JS 报错', errors.length === 0, errors.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + (fails ? '❌ 失败 ' + fails + ' 项' : '✅ 全部通过'));
  process.exit(fails ? 1 : 0);
})();
