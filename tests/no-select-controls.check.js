/**
 * 回归：功能按钮禁止「长按选中 / 复制」 —— 2026-12-09g
 *
 * 用户诉求（2026-12-09）：
 *   手指按住功能按钮稍久，按钮文案被拉进选区，出现蓝色高亮块 + iOS Copy 菜单，
 *   按钮还点不动；横向拖动时选区会跨越多行按钮。「功能按钮 禁止出现选中复制」。
 *
 * 口径（本次实现）：
 *   ① 可点控件及其容器一律 user-select:none + -webkit-touch-callout:none；
 *   ② 题干 / 解析正文必须仍可选（复制按钮依赖、用户要能选字），
 *      正确率输入框仍要能点进光标选中数字。
 *
 * 断言：
 *   A1 筛选栏容器 .filter-bar 禁选
 *   A2 筛选栏子控件（年份 select / 来源 readonly input / 排序多选按钮 / 清除筛选按钮）禁选
 *   A3 分区标签 .zone-tab 禁选
 *   A4 抽屉项 .drawer-item 禁选
 *   A5 工具栏 .btn（导出 PDF / 导出备份…）禁选
 *   A6 上传区原生 button（上传 / 文件）禁选（含内联样式的那两个）
 *   A7 正确率 label 容器禁选，但内部的 number 输入框仍是 text（可选中数字改值）
 *   B1 自绘面板（.qf-panel / .qf-opt / .sf-multi-panel / .sf-opt）禁选
 *   C1 题干容器 .q-content 不是 none（正文仍可选）
 *   F1 题头行 .q-title / 正确率徽章 .q-ratio / 徽章组 .q-title-stats 全部禁选
 *   F2 题头里的出处 .q-source 也禁选（2026-12-10k 撤销此前的「出处可复制」例外）
 *   D1 真拖拽：在「导出 PDF」按钮上按下并横拖，选区里不出现按钮文案
 *   D1c 真拖拽：在题头出处上横拖，选区里不出现出处文案
 *   D2 真拖拽：在题干块上横拖，选区确实拿到题干文字（正控，证明没封过头）
 *   G1 题卡容器 .question 禁选（2026-12-10n）
 *   G2 卡内题干 .q-content 仍是 text
 *   G3 判定行 .q-verdict 禁选
 *   G4 真拖拽跨卡：从第 1 题题干拖到第 2 题题干，选区不带入第 2 题（不出现贯穿长条）
 *   G5 同上，选区仍包含第 1 题正文
 *   E1 全程无 JS 报错
 *
 * 跑法：
 *   NODE_PATH=~/.npm/_npx/411d535eabdf86de/node_modules node tests/no-select-controls.check.js
 */
const { chromium } = require('playwright');
const path = require('node:path');

const APP = 'file://' + encodeURI(path.join(__dirname, '..', 'index.html'));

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
      callout: cs.getPropertyValue('-webkit-touch-callout'),
      // 父级是否禁选（用于「容器禁选、子元素继承」的判定）
      parentSelect: el.parentElement ? (getComputedStyle(el.parentElement).userSelect || '') : ''
    };
  }, sel);
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));

  await page.goto(APP, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#filterBar', { timeout: 15000 });
  await page.waitForTimeout(600);

  // 注入样本：自绘面板项 + 题干正文（页面空库时题卡不渲染，用注入件验规则）
  await page.evaluate(() => {
    const mk = (cls, html) => { const d = document.createElement('div'); d.className = cls; d.innerHTML = html; document.body.appendChild(d); return d; };
    const panel = mk('qf-panel', '<div class="qf-shead"><input type="search" class="qf-search-input"></div><div class="qf-opt" data-v="110000">北京</div>');
    panel.id = 'tstQfPanel';
    const sf = mk('sf-multi-panel', '<div class="sf-opt">默认顺序</div>');
    sf.id = 'tstSfPanel';
    const t = mk('q-title', '第 1 题 <span class="q-fav">☆</span><button type="button" class="q-speak-btn q-voice-btn">🔊</button>'
      + '<span class="q-title-stats"><span class="q-ratio">📊 69.06%</span><span class="q-diff">中</span></span>'
      + '<span class="q-source">2026年广西区考公务员录用考试《行测》题（网友回忆版）第30题</span>');
    t.id = 'tstQTitle';
    t.style.width = '340px';
    const q = mk('q-content', '题干样本文字：某高校安排赵、钱、孙、李、周、吴六名学生参加调研。');
    q.id = 'tstQContent';
    q.style.width = '320px';
    q.style.fontSize = '14px';
  });

  console.log('\n【A】功能控件禁选（user-select:none）');
  const targets = [
    ['A1 筛选栏容器', '.filter-bar'],
    ['A2a 年份下拉', '#yearFilter'],
    ['A2b 来源输入框', '#sourceFilter'],
    ['A2c 排序多选按钮', '#sfMultiBtn'],
    ['A2d 清除筛选按钮', '#filterBar button[onclick*="clearFilters"]'],
    ['A3 分区标签', '.zone-tab'],
    ['A4 抽屉项', '.drawer-item'],
    ['A5 导出 PDF 按钮', 'button[onclick="exportPdf()"]'],
    ['A6a 上传按钮', '#uploadButton'],
    ['A6b 文件按钮', '#fileToggleBtn'],
    ['A7a 正确率容器', '.filter-bar .ratio-label'],
    // [UI 20261214] 顶部横幅 + 分区统计：长按会弹 iOS Copy/Translate，纯读数无需复制
    ['A8a 进度面板容器', '#progressPanel'],
    ['A8b 今日刷题卡片', '#progressPanel .pp-card'],
    ['A8c 考试倒计时数值', '#examCountdown'],
    ['A8d 分区标签容器', '#zoneTabs'],
    ['A8e 分区统计条', '#zoneStats'],
    ['A8f 分区统计数字', '#zoneStats #zoneTotal'],
    ['A8g 顶部标题', '.header h1']
  ];
  for (const [name, sel] of targets) {
    const st = await styleOf(page, sel);
    check(name + ' → none', !!st && st.select === 'none',
      st ? `select=${st.select}, callout=${JSON.stringify(st.callout)}` : 'selector not found');
  }

  // -webkit-touch-callout 在 Chrome 的 computed style 里读不到（只有 Safari 暴露），
  // 改为源级断言：全局块里确实声明了它。
  const hasCalloutDecl = await page.evaluate(() => {
    const css = Array.from(document.querySelectorAll('style')).map(s => s.textContent).join('\n');
    const i = css.indexOf('[UI 20261209g]');
    if (i < 0) return false;
    const block = css.slice(i, css.indexOf('/*', i + 30) > 0 ? css.indexOf('/*', i + 30) : i + 2000);
    return /-webkit-touch-callout:\s*none/.test(block);
  });
  check('A0 全局块声明 -webkit-touch-callout:none', hasCalloutDecl);

  console.log('\n【A7b】例外：正确率输入框仍可选');
  const ratioSt = await styleOf(page, '#minRatioInput');
  check('A7b #minRatioInput → text', !!ratioSt && ratioSt.select === 'text',
    ratioSt ? `select=${ratioSt.select}, parent=${ratioSt.parentSelect}` : 'not found');
  await page.click('#minRatioInput');
  await page.keyboard.type('45');
  const ratioVal = await page.inputValue('#minRatioInput');
  check('A7c 正确率输入框可输入', ratioVal === '45', 'value=' + ratioVal);

  console.log('\n【A8h】例外：顶部横幅里的输入框仍可选');
  const goalSt = await styleOf(page, '#dailyGoalInput');
  check('A8h #dailyGoalInput 不是 none（容器禁选也不能把输入框一起封死）',
    !!goalSt && goalSt.select !== 'none',
    goalSt ? 'select=' + goalSt.select + ', parent=' + goalSt.parentSelect : 'not found');
  await page.fill('#dailyGoalInput', '241');
  const goalVal = await page.inputValue('#dailyGoalInput');
  check('A8i 每日目标输入框仍可改值', goalVal === '241', 'value=' + goalVal);

  console.log('\n【B】自绘面板禁选');
  for (const [name, sel] of [['B1 地区面板', '#tstQfPanel'], ['B2 地区选项', '#tstQfPanel .qf-opt'],
    ['B3 排序面板', '#tstSfPanel'], ['B4 排序选项', '#tstSfPanel .sf-opt']]) {
    const st = await styleOf(page, sel);
    check(name + ' → none', !!st && st.select === 'none', st ? 'select=' + st.select : 'not found');
  }

  const qfSearch = await styleOf(page, '#tstQfPanel .qf-search-input');
  check('B5 地区面板搜索框仍可选', !!qfSearch && qfSearch.select === 'text',
    qfSearch ? 'select=' + qfSearch.select : 'not found');

  console.log('\n【C】正文保持可选');
  const qSt = await styleOf(page, '#tstQContent');
  check('C1 题干 .q-content 不是 none', !!qSt && qSt.select !== 'none', qSt ? 'select=' + qSt.select : 'not found');

  console.log('\n【F】题头行（题号/收藏/正确率徽章）禁选');
  for (const [name, sel] of [['F1a 题头行', '#tstQTitle'], ['F1b 正确率徽章', '#tstQTitle .q-ratio'],
    ['F1c 徽章组', '#tstQTitle .q-title-stats'], ['F1d 收藏星', '#tstQTitle .q-fav'],
    ['F1e 朗读按钮', '#tstQTitle .q-speak-btn']]) {
    const st = await styleOf(page, sel);
    check(name + ' → none', !!st && st.select === 'none', st ? 'select=' + st.select : 'not found');
  }
  const srcSt = await styleOf(page, '#tstQTitle .q-source');
  check('F2 题头出处 .q-source → none', !!srcSt && srcSt.select === 'none',
    srcSt ? 'select=' + srcSt.select : 'not found');

  console.log('\n【D】真拖拽行为');
  // D1：在筛选栏「排序」按钮上按下并横拖，选区不得包含按钮文案
  const btnBox = await page.locator('#sfMultiBtn').boundingBox();
  if (btnBox) {
    const y = btnBox.y + btnBox.height / 2;
    const x0 = btnBox.x + 6;
    await page.mouse.move(x0, y);
    await page.mouse.down();
    await page.mouse.move(Math.min(x0 + 40, btnBox.x + btnBox.width - 4), y, { steps: 8 });
    const selText = await page.evaluate(() => String(window.getSelection() || ''));
    await page.mouse.up();
    check('D1 拖拽按钮不选中按钮文案', !/默认顺序|排序/.test(selText), JSON.stringify(selText.slice(0, 40)));
    await page.waitForTimeout(250);
    // 拖拽可能顺带触发点击，收起可能弹出的排序面板
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  } else {
    check('D1 拖拽按钮不选中按钮文案', false, '排序按钮不可见');
  }

  // D1b：题头徽章上横拖，选区不得包含「69.06%」/「第 1 题」
  const ratioBox = await page.locator('#tstQTitle .q-ratio').boundingBox();
  if (ratioBox) {
    const ry = ratioBox.y + ratioBox.height / 2;
    await page.mouse.move(ratioBox.x + 2, ry);
    await page.mouse.down();
    await page.mouse.move(ratioBox.x + ratioBox.width - 2, ry, { steps: 8 });
    const selText3 = await page.evaluate(() => String(window.getSelection() || ''));
    await page.mouse.up();
    check('D1b 拖拽题头徽章不选中徽章文案', !/69\.06|第\s*1\s*题/.test(selText3),
      JSON.stringify(selText3.slice(0, 40)));
  } else {
    check('D1b 拖拽题头徽章不选中徽章文案', false, '题头徽章不可见');
  }

  // D1c：题头出处上横拖，选区不得包含出处文案（2026-12-10k 出处已改为禁选）
  const srcBox = await page.locator('#tstQTitle .q-source').boundingBox();
  if (srcBox) {
    const sy = srcBox.y + Math.min(8, srcBox.height / 2);
    await page.mouse.move(srcBox.x + 2, sy);
    await page.mouse.down();
    await page.mouse.move(srcBox.x + Math.min(srcBox.width - 2, 140), sy, { steps: 10 });
    const selText4 = await page.evaluate(() => String(window.getSelection() || ''));
    await page.mouse.up();
    check('D1c 拖拽题头出处不选中出处文案', !/广西|网友回忆版|第\s*30\s*题/.test(selText4),
      JSON.stringify(selText4.slice(0, 40)));
  } else {
    check('D1c 拖拽题头出处不选中出处文案', false, '题头出处不可见');
  }

  // D1d：顶部横幅「今日刷题」卡片上横拖，选区不得带出「今日刷题 / 240 / RESET」
  const ppBox = await page.locator('#progressPanel .pp-card').first().boundingBox();
  if (ppBox) {
    const py = ppBox.y + ppBox.height / 2;
    await page.mouse.move(ppBox.x + 4, py);
    await page.mouse.down();
    await page.mouse.move(ppBox.x + ppBox.width - 4, py, { steps: 10 });
    const selPp = await page.evaluate(() => String(window.getSelection() || ''));
    await page.mouse.up();
    check('D1d 拖拽顶部横幅不选中卡片文案', !/今日刷题|240|RESET/i.test(selPp),
      JSON.stringify(selPp.slice(0, 40)));
  } else {
    check('D1d 拖拽顶部横幅不选中卡片文案', false, '今日刷题卡片不可见');
  }

  // D1e：分区统计条上横拖，选区不得带出「总 N 题 / 已做」
  const zsBox = await page.locator('#zoneStats').boundingBox();
  if (zsBox) {
    const zy = zsBox.y + zsBox.height / 2;
    await page.mouse.move(zsBox.x + 4, zy);
    await page.mouse.down();
    await page.mouse.move(zsBox.x + zsBox.width - 4, zy, { steps: 10 });
    const selZs = await page.evaluate(() => String(window.getSelection() || ''));
    await page.mouse.up();
    check('D1e 拖拽分区统计条不选中文案', !/总\s*\d+\s*题|已做|正确率/.test(selZs),
      JSON.stringify(selZs.slice(0, 40)));
  } else {
    check('D1e 拖拽分区统计条不选中文案', false, '分区统计条不可见');
  }

  // D2：正控 —— 题干块上拖拽应能选中文字
  const qBox = await page.locator('#tstQContent').boundingBox();
  if (qBox) {
    const y = qBox.y + 8;
    await page.mouse.move(qBox.x + 4, y);
    await page.mouse.down();
    await page.mouse.move(qBox.x + qBox.width - 6, y + 16, { steps: 10 });
    await page.mouse.up();
    const selText2 = await page.evaluate(() => String(window.getSelection() || ''));
    check('D2 题干可拖拽选中', selText2.length > 4, JSON.stringify(selText2.slice(0, 30)));
  } else {
    check('D2 题干可拖拽选中', false, '注入题干块不可见');
  }

  console.log('\n【G】跨卡拖拽不出现贯穿长条（2026-12-10n）');
  // 造两张真题卡：卡内除正文块外全部禁选，拖到卡外时选区被夹回起手正文块
  await page.evaluate(() => {
    const mkCard = (id, contentText, marker) => {
      const card = document.createElement('article');
      card.className = 'question';
      card.id = id;
      card.style.display = 'block';
      card.style.padding = '16px';
      card.innerHTML = '<div class="q-title">第 1 题 <span class="q-source">测试出处</span></div>'
        + '<div class="q-content">' + contentText + '</div>'
        + '<div class="q-options"><div class="option">A. 选项甲</div><div class="option">B. 选项乙</div></div>'
        + '<div class="q-verdict"><span class="q-answer">✅ 正确答案：A</span><span data-marker="' + marker + '">判定行</span></div>';
      document.body.appendChild(card);
      return card;
    };
    mkCard('tstCard1', '第一题题干：在科技迭代加速的背景下，随着半导体工艺从微米级向纳米级演进，传统电子产品逐渐失去优势。', 'm1');
    mkCard('tstCard2', '第二题题干：宜宾通过发展智能终端和信息技术服务业，在数字经济领域形成了新的增长点。', 'm2');
  });
  const cardSt = await styleOf(page, '#tstCard1');
  check('G1 题卡容器 .question → none', !!cardSt && cardSt.select === 'none', cardSt ? 'select=' + cardSt.select : 'not found');
  const c1St = await styleOf(page, '#tstCard1 .q-content');
  check('G2 卡内题干 .q-content → text', !!c1St && c1St.select === 'text', c1St ? 'select=' + c1St.select : 'not found');
  const vSt = await styleOf(page, '#tstCard1 .q-verdict');
  check('G3 判定行 .q-verdict → none', !!vSt && vSt.select === 'none', vSt ? 'select=' + vSt.select : 'not found');

  const box1 = await page.locator('#tstCard1 .q-content').boundingBox();
  const box2 = await page.locator('#tstCard2 .q-content').boundingBox();
  if (box1 && box2) {
    await page.mouse.move(box1.x + 6, box1.y + 8);
    await page.mouse.down();
    await page.mouse.move(box2.x + 30, box2.y + 8, { steps: 20 });
    await page.mouse.up();
    const crossText = await page.evaluate(() => String(window.getSelection() || ''));
    check('G4 跨卡拖拽不带入下一题', !/宜宾|数字经济/.test(crossText), JSON.stringify(crossText.slice(-30)));
    check('G5 跨卡拖拽仍选中本题正文', /科技迭代加速/.test(crossText), 'len=' + crossText.length);
    await page.evaluate(() => window.getSelection().removeAllRanges());
  } else {
    check('G4 跨卡拖拽不带入下一题', false, '注入题卡不可见');
    check('G5 跨卡拖拽仍选中本题正文', false, '注入题卡不可见');
  }

  console.log('\n【E】无 JS 报错');
  check('E1 无 pageerror', errors.length === 0, errors.slice(0, 2).join(' | '));

  await browser.close();
  console.log('\n' + (fails ? `❌ 失败 ${fails} 项` : '✅ 全部通过'));
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
