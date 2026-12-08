/*
 * 回归：官方没分类 → 落盘「未分类」，禁止空键 —— 2026-12-08 用户规则
 *
 * 规则原文：「以后官方如果没有分类，就是显示未分类……只按官方的来。」
 *
 * 依据：空值（undefined / ''）经 JSON.stringify 会丢键，前端 backfillFileCategories()
 *   拿文件名兜底成 subType，二级面板长出伪分类「2027年度全部试卷 (14题)」。
 *
 * 本测试守三件事（离线可跑，不联网、不写库）：
 *   S. 两个回写脚本的源码里必须存在「isUnc → 未分类」兜底段（防回退）；
 *   D. 官方口径文档必须写明空值禁令（§3.1）；
 *   B. 笔试类题库（粉笔模考区库 + 3 个该季合集副本）二级/三级零缺失。
 *
 * 跑法：
 *   node tests/official-nocat-writes-uncategorized.check.js
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log('ok   ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? '  → ' + extra : '')); }
}

const SKILL = path.join(os.homedir(), '.workbuddy/skills/fenbi-tiku-skill');
const SCRIPTS = path.join(SKILL, 'scripts');
const REF = path.join(SKILL, 'reference');
const TK = path.join(os.homedir(), 'Library/Mobile Documents/com~apple~CloudDocs/题库');

/* ---------- S. 脚本兜底段 ---------- */
function fallbackHits(file) {
  const src = fs.readFileSync(path.join(SCRIPTS, file), 'utf8');
  return {
    big: /if\s*\(\s*isUnc\((?:after\.)?big\)\s*\)\s*(?:after\.)?big\s*=\s*'未分类'/.test(src),
    sub: /if\s*\(\s*isUnc\((?:after\.)?sub\)\s*\)\s*(?:after\.)?sub\s*=\s*'未分类'/.test(src),
    leaf: /if\s*\(\s*isUnc\((?:after\.)?leaf\)\s*\)\s*(?:after\.)?leaf\s*=\s*'未分类'/.test(src)
  };
}

for (const f of ['post-classify-official.mjs', 'apply-recycle-category.mjs']) {
  const p = path.join(SCRIPTS, f);
  if (!fs.existsSync(p)) { check('S0 ' + f + ' 存在', false, p); continue; }
  const h = fallbackHits(f);
  check('S1 ' + f + '：一级空了落「未分类」', h.big);
  check('S2 ' + f + '：二级空了落「未分类」', h.sub);
  check('S3 ' + f + '：三级空了落「未分类」', h.leaf);
}

/* ---------- D. 文档口径 ---------- */
const doc = path.join(REF, '新抓题-官方树定分类必做.md');
if (fs.existsSync(doc)) {
  const txt = fs.readFileSync(doc, 'utf8');
  check('D0 口径文档含「空值禁令」小节', /3\.1 空值禁令/.test(txt));
  check('D1 文档明确「不许留空、不许缺键」', /不许留空/.test(txt) && /不许缺键/.test(txt));
} else {
  check('D0 口径文档存在', false, doc);
  check('D1 文档明确「不许留空、不许缺键」', false, 'missing');
}

/* ---------- B. 题库数据零缺失 ---------- */
const rels = [
  '总库/粉笔模考/粉笔模考_2027年度全部试卷.json',
  '总库/粉笔模考/_已并入/20261206/xingce_省考模拟_2027上半年省考第一季行测模考大赛_合集_2026-12-06.json',
  '附件/待入库/_已入库/20261207/xingce_省考模拟_2027上半年省考第一季行测模考大赛_合集_2026-12-06.json',
  '附件/待入库/_已入库/20261207/xingce_省考模拟_2027上半年省考第一季行测模考大赛_合集_2026-12-07.json'
];
function qlist(d) {
  if (d && Array.isArray(d.questions)) return d.questions;
  return Array.isArray(d) ? d : [];
}
const totals = { files: 0, q: 0, miss2: 0, miss3: 0 };
for (const rel of rels) {
  const p = path.join(TK, rel);
  if (!fs.existsSync(p)) { check('B ' + rel + ' 可读', false, p); continue; }
  let d;
  try { d = JSON.parse(fs.readFileSync(p, 'utf8')); }
  catch (e) { check('B ' + rel + ' 可解析', false, e.message); continue; }
  const qs = qlist(d);
  const m2 = qs.filter(q => !q.subCategory).length;
  const m3 = qs.filter(q => !q.leafCategory).length;
  totals.files++; totals.q += qs.length; totals.miss2 += m2; totals.miss3 += m3;
  check('B ' + rel.split('/').pop().slice(0, 34) + '：二级零缺失', m2 === 0, m2 + ' 题缺二级');
  check('B ' + rel.split('/').pop().slice(0, 34) + '：三级零缺失', m3 === 0, m3 + ' 题缺三级');
}
console.log('\n汇总：' + totals.files + ' 文件 · ' + totals.q + ' 题 · 缺二级 ' + totals.miss2 + ' · 缺三级 ' + totals.miss3);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
