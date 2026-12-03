/* 验证 [FEATURE 2026-12-03]「清除筛选」默认落点
   1) 状态下拉里有「设为默认（未做）」动作项
   2) 选中后：状态切到未做、持久化 localStorage、选项文字变为「默认：未做 ✓」
   3) 之后点「清除筛选」不回全部状态，而是回到只显示未做
   4) 再选一次可取消默认，清除筛选恢复全部状态
   5) 刷新页面后默认值仍在
   夹具：3 道单选题，答对 1 题 → 未做 2、已做 1 */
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
function mkQ(i) {
  return {
    id: 'off-cd-' + i,
    content: '第' + i + '题清除默认测试：下列说法正确的是？唯一指纹 clear-default-' + i + '。',
    options: ['甲项说法成立' + i, '乙项说法成立' + i, '丙项说法成立' + i, '丁项说法成立' + i],
    answer: 'A',
    analysis: '解析' + i
  };
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-'));
  const fixture = path.join(tmp, '行测清除默认测试_3题.json');
  fs.writeFileSync(fixture, JSON.stringify({ questions: [mkQ(1), mkQ(2), mkQ(3)] }, null, 2));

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

  // 清掉可能残留的默认设置，保证从「未设置」开始
  await page.evaluate(() => { try { localStorage.removeItem('qz_clear_status_v1'); } catch (e) {} });
  await page.evaluate(() => { clearFilters(); });
  await sleep(1000);

  console.log('\n【1】动作项存在，且初始为「未设置」');
  const r1 = await page.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    const opt = Array.from(sel.options).find(o => o.value === '__clear_default__');
    return {
      exists: !!opt,
      label: opt ? opt.textContent : '',
      stored: localStorage.getItem('qz_clear_status_v1'),
      idx: opt ? Array.from(sel.options).indexOf(opt) : -1,
      prevValue: opt ? sel.options[Array.from(sel.options).indexOf(opt) - 1].value : ''
    };
  });
  console.log('  ' + JSON.stringify(r1));
  check('1.1 下拉里有 __clear_default__ 动作项', r1.exists === true);
  check('1.2 它紧跟在「只显示未做」之后', r1.idx > 0 && r1.prevValue === 'unanswered', r1.prevValue);
  check('1.3 未设置时文字为「设为默认」', r1.label.indexOf('设为默认') >= 0, r1.label);
  check('1.4 初始无持久化记录', r1.stored === null, r1.stored);

  console.log('\n【2】答对 1 题，制造「未做 2 / 已做 1」');
  await page.locator('#content .question.visible .option').first().click();
  await sleep(1200);
  const r2 = await page.evaluate(() => {
    clearFilters();
    const c = getStatusFacetCounts();
    return { total: getFiltered(true).length, unanswered: c.unanswered, answered: c.answered,
      status: filterState.status };
  });
  console.log('  ' + JSON.stringify(r2));
  check('2.1 夹具共 3 题', r2.total === 3, r2.total);
  check('2.2 未做 2 / 已做 1', r2.unanswered === 2 && r2.answered === 1,
    r2.unanswered + ' / ' + r2.answered);

  console.log('\n【3】选中「设为默认」');
  await page.selectOption('#statusFilter', '__clear_default__');
  await sleep(1200);
  const r3 = await page.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    const opt = Array.from(sel.options).find(o => o.value === '__clear_default__');
    return {
      status: filterState.status,
      selectValue: sel.value,
      stored: localStorage.getItem('qz_clear_status_v1'),
      label: opt ? opt.textContent : '',
      shown: getFiltered(true).length
    };
  });
  console.log('  ' + JSON.stringify(r3));
  check('3.1 状态立即切到 unanswered', r3.status === 'unanswered', r3.status);
  check('3.2 下拉显示值同步为 unanswered（动作项不占位）', r3.selectValue === 'unanswered', r3.selectValue);
  check('3.3 已写入 localStorage = unanswered', r3.stored === 'unanswered', r3.stored);
  check('3.4 选项文字变为「默认：未做 ✓」',
    r3.label.indexOf('默认') >= 0 && r3.label.indexOf('✓') >= 0, r3.label);
  check('3.5 列表只剩未做的 2 题', r3.shown === 2, r3.shown);

  console.log('\n【4】手动切回「全部状态」后再点「清除筛选」');
  await page.selectOption('#statusFilter', 'all');
  await sleep(900);
  const beforeClear = await page.evaluate(() => ({ status: filterState.status, n: getFiltered(true).length }));
  check('4.1 手动切全部状态后显示 3 题', beforeClear.status === 'all' && beforeClear.n === 3,
    JSON.stringify(beforeClear));

  await page.evaluate(() => clearFilters());
  await sleep(1100);
  const r4 = await page.evaluate(() => ({
    status: filterState.status,
    selectValue: document.getElementById('statusFilter').value,
    n: getFiltered(true).length,
    search: filterState.search,
    module: filterState.module
  }));
  console.log('  ' + JSON.stringify(r4));
  check('4.2 清除筛选后状态回到 unanswered（不是 all）', r4.status === 'unanswered', r4.status);
  check('4.3 下拉与状态一致', r4.selectValue === 'unanswered', r4.selectValue);
  check('4.4 清除后只显示未做的 2 题', r4.n === 2, r4.n);
  check('4.5 其余筛选仍被正常清空', r4.search === '' && r4.module === 'all',
    'search=' + r4.search + ' module=' + r4.module);

  console.log('\n【5】再选一次动作项 = 取消默认');
  await page.selectOption('#statusFilter', '__clear_default__');
  await sleep(1200);
  const r5 = await page.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    const opt = Array.from(sel.options).find(o => o.value === '__clear_default__');
    return {
      status: filterState.status,
      selectValue: sel.value,
      stored: localStorage.getItem('qz_clear_status_v1'),
      label: opt ? opt.textContent : '',
      shown: getFiltered(true).length
    };
  });
  console.log('  ' + JSON.stringify(r5));
  check('5.1 取消后状态回到 all', r5.status === 'all', r5.status);
  check('5.2 localStorage 改为 all', r5.stored === 'all', r5.stored);
  check('5.3 选项文字恢复「设为默认」', r5.label.indexOf('设为默认') >= 0, r5.label);
  check('5.4 取消后显示全部 3 题', r5.shown === 3, r5.shown);

  console.log('\n【6】清除筛选恢复原行为（回到全部状态）');
  await page.evaluate(() => clearFilters());
  await sleep(1000);
  const r6 = await page.evaluate(() => ({ status: filterState.status, n: getFiltered(true).length }));
  check('6.1 清除后状态为 all', r6.status === 'all', r6.status);
  check('6.2 清除后显示 3 题', r6.n === 3, r6.n);

  console.log('\n【7】刷新页面：设置持久化');
  await page.selectOption('#statusFilter', '__clear_default__');
  await sleep(1100);
  await page.reload({ waitUntil: 'load' });
  await sleep(2200);
  await page.evaluate(() => switchZone('gk'));
  await sleep(1200);
  const r7 = await page.evaluate(() => {
    const sel = document.getElementById('statusFilter');
    const opt = Array.from(sel.options).find(o => o.value === '__clear_default__');
    return { stored: localStorage.getItem('qz_clear_status_v1'), label: opt ? opt.textContent : '',
      status: filterState.status };
  });
  console.log('  ' + JSON.stringify(r7));
  check('7.1 刷新后 localStorage 仍为 unanswered', r7.stored === 'unanswered', r7.stored);
  check('7.2 刷新后选项文字仍标「默认」', r7.label.indexOf('默认') >= 0, r7.label);

  await page.evaluate(() => clearFilters());
  await sleep(1000);
  const r7b = await page.evaluate(() => ({ status: filterState.status, n: getFiltered(true).length }));
  check('7.3 刷新后清除筛选仍落在未做', r7b.status === 'unanswered', r7b.status);
  check('7.4 刷新后未做题数为 2', r7b.n === 2, r7b.n);

  console.log('\n【8】无 JS 运行时错误');
  check('8.1 无 pageerror', jsErrors.length === 0, jsErrors.slice(0, 3).join(' | '));

  console.log('\n========== ' + pass + ' 通过 / ' + fail + ' 失败 ==========');
  await browser.close();
  process.exit(fail === 0 ? 0 : 1);
})();
