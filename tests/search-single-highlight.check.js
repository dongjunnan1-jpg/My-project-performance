/* 验证：搜索关键词时，一道题内只高亮第一处命中，其余不再插入 <mark>
   依据 [CHANGE 2026-12-03] highlightSearchMatches 的 opts.firstOnly
   夹具：3 道题，第 1 题题干含 4 次「老年人」、选项含 2 次；第 2 题含 2 次；第 3 题不含 */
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

function mkQuestion(i, hits) {
  // hits = 题干中「老年人」出现的次数；hits=0 时该题完全不出现关键词
  let stem = '第' + i + '题测试：';
  if (hits > 0) {
    for (let k = 0; k < hits; k++) stem += '老年人是重要群体' + k + '；';
    stem += '据此可以推出以下哪项？';
    return {
      id: 'off-hl-' + i,
      content: stem,
      options: [
        '有的老年人确实没有得到照顾' + i,
        '并非有的老年人没得到照顾' + i,
        '多数老年人都得到了照顾' + i,
        '所有老年人都没得到照顾' + i
      ],
      answer: 'A',
      analysis: '解析' + i
    };
  }
  // 对照组：题干与选项均不含关键词，用于验证「不高亮」
  return {
    id: 'off-hl-' + i,
    content: '第' + i + '题对照：某地开展了社区服务调研，据此可以推出以下哪项？',
    options: ['甲项说法成立' + i, '乙项说法成立' + i, '丙项说法成立' + i, '丁项说法成立' + i],
    answer: 'A',
    analysis: '对照解析' + i
  };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hl-'));
  const fixture = path.join(tmp, '行测高亮单处测试_3题.json');
  fs.writeFileSync(fixture, JSON.stringify({
    questions: [mkQuestion(1, 4), mkQuestion(2, 2), mkQuestion(3, 0)]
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

  // 只筛出本夹具的三道题，避免真实题库干扰统计
  await page.evaluate(() => {
    filterState.search = '';
    filterState.file = '__all__';
    renderQuestions();
  });
  await sleep(800);

  console.log('\n【0】搜索前：3 道夹具题都在、且无任何高亮');
  const r0 = await page.evaluate(() => ({
    n: document.querySelectorAll('#content .question.visible').length,
    marks: document.querySelectorAll('#content mark.search-highlight').length
  }));
  check('0.1 三道题全部渲染', r0.n === 3, r0.n);
  check('0.2 未搜索时无高亮', r0.marks === 0, r0.marks);

  console.log('\n【1】搜索「老年人」');
  await page.fill('#searchBox', '老年人');
  await page.click('#searchBtn');
  await sleep(1500);

  const r1 = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('#content .question.visible'))
      .filter(el => (el.textContent || '').indexOf('高亮单处测试') >= 0 || (el.textContent || '').indexOf('老年人是重要群体') >= 0);
    const perQ = els.map(el => ({
      marks: el.querySelectorAll('mark.search-highlight').length,
      totalOccur: (el.textContent.match(/老年人/g) || []).length,
      // 高亮是否落在题干（.q-content）而不是选项
      inStem: !!el.querySelector('.q-content mark.search-highlight')
    }));
    return {
      questions: perQ,
      perAllMarks: Array.from(document.querySelectorAll('#content .question.visible'))
        .map(el => el.querySelectorAll('mark.search-highlight').length),
      allMarks: document.querySelectorAll('#content mark.search-highlight').length,
      counter: document.getElementById('searchNavCounter').textContent,
      floatCounter: document.getElementById('searchFloatCounter').textContent,
      matchesCache: (typeof searchMatches !== 'undefined' ? searchMatches.length : -1)
    };
  });
  console.log('  命中题数=' + r1.questions.length + '，逐题=' + JSON.stringify(r1.questions));
  console.log('  全页每题高亮数=' + JSON.stringify(r1.perAllMarks) +
    '，高亮总数=' + r1.allMarks + '，顶部=' + r1.counter + '，浮动=' + r1.floatCounter);

  check('1.1 命中的两道题各只有 1 处高亮',
    r1.questions.length === 2 && r1.questions.every(q => q.marks === 1), JSON.stringify(r1.questions));
  check('1.2 原文本里确实有多个关键词（夹具有效）',
    r1.questions.some(q => q.totalOccur >= 4), JSON.stringify(r1.questions.map(q => q.totalOccur)));
  check('1.3 高亮落在题干首处而非选项', r1.questions.every(q => q.inStem === true), JSON.stringify(r1.questions));
  check('1.4 每道题最多 1 处高亮（关键不变量）',
    r1.perAllMarks.every(n => n <= 1), JSON.stringify(r1.perAllMarks));
  check('1.5 搜索态只渲染命中题（对照题不出现）', r1.perAllMarks.length === 2, JSON.stringify(r1.perAllMarks));
  check('1.6 高亮总数 2（原本会出现 6 处）', r1.allMarks === 2, r1.allMarks);
  check('1.7 匹配缓存与高亮数一致', r1.matchesCache === r1.allMarks, r1.matchesCache + ' vs ' + r1.allMarks);
  check('1.8 计数文案为 1 / 2', r1.counter.indexOf('1 / 2') >= 0 && r1.floatCounter === '1 / 2',
    r1.counter + ' | ' + r1.floatCounter);

  console.log('\n【2】点「下一个」应跳到第 2 题的高亮');
  await page.locator('#searchFloatNext').click();
  await sleep(700);
  const r2 = await page.evaluate(() => {
    const cur = document.querySelector('#content mark.search-highlight-current');
    const idx = cur ? Array.from(document.querySelectorAll('#content mark.search-highlight')).indexOf(cur) : -1;
    return { idx, counter: document.getElementById('searchFloatCounter').textContent,
      totalMarks: document.querySelectorAll('#content mark.search-highlight').length };
  });
  check('2.1 当前项切到第 2 个', r2.idx === 1, JSON.stringify(r2));
  check('2.2 计数变为 2 / 2', r2.counter === '2 / 2', r2.counter);
  check('2.3 切换不会新增高亮', r2.totalMarks === 2, r2.totalMarks);

  console.log('\n【3】改搜索词后旧高亮不残留');
  await page.fill('#searchBox', '照顾');
  await page.click('#searchBtn');
  await sleep(1500);
  const r3 = await page.evaluate(() => ({
    marks: document.querySelectorAll('#content mark.search-highlight').length,
    perQ: Array.from(document.querySelectorAll('#content .question.visible'))
      .filter(el => (el.textContent || '').indexOf('照顾') >= 0)
      .map(el => el.querySelectorAll('mark.search-highlight').length)
  }));
  console.log('  照顾：' + JSON.stringify(r3));
  check('3.1 换词后每题最多 1 处', r3.perQ.every(n => n <= 1), JSON.stringify(r3.perQ));

  console.log('\n【4】清空搜索后高亮归零');
  await page.fill('#searchBox', '');
  await sleep(1200);
  const r4 = await page.evaluate(() => ({
    marks: document.querySelectorAll('#content mark.search-highlight').length,
    cache: (typeof searchMatches !== 'undefined' ? searchMatches.length : -1)
  }));
  check('4.1 无残留高亮', r4.marks === 0, r4.marks);
  check('4.2 匹配缓存清空', r4.cache === 0, r4.cache);

  console.log('\n【5】无 JS 运行时错误');
  check('5.1 无 pageerror', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | '));

  console.log('\n========== ' + pass + ' 通过 / ' + fail + ' 失败 ==========');
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})();
