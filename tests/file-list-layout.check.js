/*
 * 回归：已上传文件列表的版式
 *
 * 背景：该区域原为「横向滚动的文件标签」，文件多时无法一屏扫视，需反复左右拖动。
 * 2026-12-03 改为「一文件一行的纵向列表」：整行宽度、文件名可换行、元信息次一级。
 *
 * 本文件锁住四条容易被后续改版破坏的性质：
 *   ① 容器为纵向排列，不存在横向滚动（scrollWidth <= clientWidth）；
 *   ② 每一行都占满容器可用宽度（>= 容器宽度的 95%），而不是 220px 的横向卡片；
 *   ③ 各行顶边严格递增 —— 是上下堆叠而非左右并排；
 *   ④ 切换 / 删除按钮 / 长文件名 三个既有交互未因版式改动而失效。
 *
 * 夹具：6 个文件名偏长的「行测」JSON，每份 2 题；题干带唯一指纹，避开去重命中。
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const APP = 'file://' + encodeURI(path.join(process.cwd(), 'index.html'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

const FILE_NAMES = [
  '行测_资料分析_2024年国考精选真题合辑_第一册.json',
  '行测_判断推理_图形推理专项突破_第二册.json',
  '行测_言语理解_逻辑填空高频成语_第三册.json',
  '行测_数量关系_数学运算强化训练_第四册.json',
  '行测_常识判断_时政热点汇编_第五册.json',
  '行测_资料分析_增长率专题精讲_第六册.json'
];

function mkQuestions(tag) {
  return [1, 2].map(i => ({
    id: 'off-fl-' + tag + '-' + i,
    content: '文件版式测试 ' + tag + ' 第' + i + '题：下列说法正确的是？唯一标识 fl-' + tag + '-' + i + '。',
    options: ['选项甲' + tag + i, '选项乙' + tag + i, '选项丙' + tag + i, '选项丁' + tag + i],
    answer: 'A',
    analysis: '解析 ' + tag + '-' + i
  }));
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fl-'));
  const files = FILE_NAMES.map((name, i) => {
    const p = path.join(tmp, name);
    fs.writeFileSync(p, JSON.stringify({ questions: mkQuestions('t' + i) }));
    return p;
  });

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const jsErrors = [];
  page.on('pageerror', e => jsErrors.push(String(e)));
  page.on('dialog', async d => { try { await d.accept(); } catch (e) {} });
  page.setDefaultTimeout(30000);

  await page.goto(APP, { waitUntil: 'load', timeout: 120000 });
  await sleep(1800);
  await page.selectOption('#zoneSelect', 'gk');
  await sleep(600);

  await page.setInputFiles('#fileInput', files);
  await sleep(6000);

  const imported = await page.evaluate(() => (index.gk || []).length);
  check('前置：6 个文件全部导入', imported === 6, imported + ' 个');

  // 文件列表默认收起，用「文件」开关展开
  await page.evaluate(() => document.getElementById('fileToggleBtn').click());
  await sleep(700);

  const m = await page.evaluate(() => {
    const box = document.querySelector('.file-list');
    const tabs = document.querySelector('.file-tabs');
    const rows = Array.from(document.querySelectorAll('.file-tab'));
    const cs = getComputedStyle(tabs);
    const innerWidth = tabs.clientWidth;
    return {
      displayed: box ? getComputedStyle(box).display : 'none',
      flexDir: cs.flexDirection,
      wrap: cs.flexWrap,
      overflowX: cs.overflowX,
      scrollWidth: tabs.scrollWidth,
      clientWidth: tabs.clientWidth,
      innerWidth: innerWidth,
      rowCount: rows.length,
      rows: rows.map(r => {
        const b = r.getBoundingClientRect();
        const del = r.querySelector('.ft-del');
        const delB = del ? del.getBoundingClientRect() : null;
        const firstSpan = r.querySelector('span');
        return {
          text: (firstSpan ? firstSpan.textContent : '').trim(),
          left: Math.round(b.left),
          top: Math.round(b.top),
          width: Math.round(b.width),
          height: Math.round(b.height),
          delLeft: delB ? Math.round(delB.left) : -1,
          delTop: delB ? Math.round(delB.top) : -1,
          delInsideRight: delB ? (delB.right <= b.right + 1) : false,
          overflowX: r.scrollWidth - r.clientWidth
        };
      })
    };
  });

  console.log('  容器：flexDirection=' + m.flexDir + ' wrap=' + m.wrap + ' overflowX=' + m.overflowX);
  console.log('  宽度：scrollWidth=' + m.scrollWidth + ' clientWidth=' + m.clientWidth);
  console.log('  行数=' + m.rowCount + '，各行宽度=' + JSON.stringify(m.rows.map(r => r.width))
    + '，各行 top=' + JSON.stringify(m.rows.map(r => r.top)));

  check('①1 列表已展开', m.displayed === 'block', m.displayed);
  check('①2 容器为纵向排列', m.flexDir === 'column', m.flexDir);
  check('①3 容器不再允许横向滚动（overflowX=visible）', m.overflowX === 'visible', m.overflowX);
  check('①4 无横向溢出：scrollWidth 未超过 clientWidth', m.scrollWidth <= m.clientWidth + 1,
    m.scrollWidth + ' vs ' + m.clientWidth);

  check('②1 行数 = 6 个文件 + 1 个「全部文件」', m.rowCount === 7, m.rowCount);
  const narrow = m.rows.filter(r => r.width < m.innerWidth * 0.95);
  check('②2 每行都占满可用宽度（>= 95% 容器宽）', narrow.length === 0,
    JSON.stringify(narrow.map(r => r.width)) + ' / 容器 ' + m.innerWidth);

  const tops = m.rows.map(r => r.top);
  const lefts = m.rows.map(r => r.left);
  const strictlyDown = tops.every((t, i) => i === 0 || t > tops[i - 1]);
  const sameLeft = new Set(lefts).size === 1;
  check('③1 各行顶边严格递增（上下堆叠）', strictlyDown, JSON.stringify(tops));
  check('③2 各行左边对齐（同一起点）', sameLeft, JSON.stringify(lefts));
  check('③3 行高足够容纳两行文字（>= 44px）', m.rows.every(r => r.height >= 44),
    JSON.stringify(m.rows.map(r => r.height)));

  check('④1 长文件名未撑破行宽', m.rows.every(r => r.overflowX <= 1),
    JSON.stringify(m.rows.map(r => r.overflowX)));
  // 「全部文件」是合并视图、不是真实文件，本来就不该有删除按钮；只校验真实文件行。
  const fileRows = m.rows.slice(1);
  check('④2 真实文件行都有删除按钮，且都落在行内右侧未越界',
    m.rows[0].delLeft < 0 && fileRows.length === 6
    && fileRows.every(r => r.delLeft > 0 && r.delInsideRight),
    JSON.stringify(m.rows.map(r => [r.delLeft, r.delInsideRight])));

  // 交互：点第 2 行（第一个真实文件）应切换 active
  await page.evaluate(() => {
    const rows = document.querySelectorAll('.file-tab');
    rows[1].click();
  });
  await sleep(1500);
  const afterSwitch = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('.file-tab'));
    const act = rows.findIndex(r => r.classList.contains('active'));
    return { act, activeFile, fileCount: rows.length };
  });
  check('④3 点击某一行可切换为当前文件', afterSwitch.act === 1, JSON.stringify(afterSwitch));
  check('④4 切换后行数不变（未误触删除）', afterSwitch.fileCount === 7, afterSwitch.fileCount);

  // 交互：删除当前行之前先切回「全部文件」，避免删除正在查看的文件
  await page.evaluate(() => {
    const rows = document.querySelectorAll('.file-tab');
    rows[0].click();
  });
  await sleep(1200);
  await page.evaluate(() => {
    const rows = document.querySelectorAll('.file-tab');
    const btn = rows[rows.length - 1].querySelector('.ft-del');
    btn.click();
  });
  await sleep(600);
  // removeFile 走的是自绘确认框（showConfirm），不是原生 confirm
  const confirmShown = await page.evaluate(() => {
    const ov = document.getElementById('confirmOverlay');
    return !!ov && ov.classList.contains('show');
  });
  await page.evaluate(() => { const y = document.getElementById('confirmYes'); if (y) y.click(); });
  await sleep(2200);
  const afterDel = await page.evaluate(() => ({
    rows: document.querySelectorAll('.file-tab').length,
    files: (index.gk || []).length
  }));
  check('④5 行内删除按钮会先弹确认框', confirmShown === true, String(confirmShown));
  check('④6 确认后删掉对应文件（行数 7→6、文件数 6→5）',
    afterDel.rows === 6 && afterDel.files === 5, JSON.stringify(afterDel));

  check('⑤1 全程无 JS 报错', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | '));

  console.log('\n# pass ' + pass + ' / fail ' + fail);
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})().catch(e => { console.error('FAIL:', e.message); process.exit(1); });
