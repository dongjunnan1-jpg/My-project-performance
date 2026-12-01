/**
 * 回归：导出备份范围选择（B1 2026-12-01）
 * 需求：导出备份可「全库导出 / 仅当前分区 / 自选分区」，不影响导入与其他功能。
 * 实现要点（均为静态断言）：
 *   1. exportBackup() 只做范围选择弹窗，实际导出交给 exportBackupCore(zones)
 *   2. 核心函数所有遍历（正文加载/数据收集/释放）都基于 zones，不再硬编码 ZONE_IDS
 *   3. 部分导出时对话/AI简化解析/申论笔记按分区过滤
 *   4. 备份对象加 exportZones 字段（仅记录），导入端不依赖该字段 → 旧备份导入兼容
 *   5. 导入逻辑（importBackupFromObject）未被改动
 */
const fs = require('node:fs');
const path = require('node:path');
let pass = 0, fail = 0;
function check(name, cond, detail) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' — ' + (detail || '')); }
}

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

// 提取 exportBackup 选择器 + exportBackupCore 函数片段
const startMark = '[B1 2026-12-01] 导出备份范围选择';
const start = html.indexOf(startMark);
const end = html.indexOf('function importBackup(input)');
check('找到范围选择器与核心函数片段', start !== -1 && end !== -1 && end > start);
if (start === -1 || end === -1) { console.log(`\n${fail} 项失败，终止`); process.exit(1); }
const frag = html.slice(start, end);

// 1. 弹窗选项
check('exportBackup() 为范围选择入口（不再直接导出）',
  /function exportBackup\(\)\{\s*\n\s*const zoneNameOf/.test(frag));
check('提供三种模式：全库 / 当前分区 / 自选',
  /value="all"/.test(frag) && /value="cur"/.test(frag) && /value="pick"/.test(frag));
check('自选分区用 .bk-zone-pick 复选框列出所有分区',
  /bk-zone-pick/.test(frag) && /ZONE_IDS\.map\(z =>/.test(frag));
check('自选为空时阻止导出', /请至少勾选一个分区/.test(frag));
check('确认后调用 exportBackupCore(list)', /exportBackupCore\(list\)/.test(frag));

// 2. 核心函数基于 zones
check('签名改为 exportBackupCore(zones) 且防空数组',
  /async function exportBackupCore\(zones\)\{\s*\n\s*if\(!Array\.isArray\(zones\)\s*\|\|\s*!zones\.length\)/.test(frag));
check('正文加载只遍历所选分区',
  /for\(let _bz=0; _bz<zones\.length; _bz\+\+\)\{\s*\n\s*const z = zones\[_bz\];/.test(frag));
check('数据收集全部基于 zones（不再硬编码 ZONE_IDS）',
  !/(forEach\(function\(z\)\{ wrongSetData|forEach\(function\(z\)\{ favoritesData|forEach\(function\(z\)\{ dataByZone)/.test(frag.replace(/zones\.forEach/g, '')) &&
  /(const dataByZone = \{\}; zones\.forEach)/.test(frag) &&
  /(wrongSetData = \{\}; zones\.forEach)/.test(frag) &&
  /(favoritesData = \{\}; zones\.forEach)/.test(frag));
check('错题集生成遍历 zones', /都标记\n\s*zones\.forEach\(function\(zone\)\{/.test(frag));
check('收藏/次数/心得遍历 zones',
  /zones\.forEach\(zone => \{\s*\n\s*\/\/ 构建 qid 到 key 的映射/.test(frag) &&
  /只导出做过的题的做题次数\s*\n\s*zones\.forEach/.test(frag) &&
  /按 _qid 作为键[）)][\s\S]{0,120}zones\.forEach/.test(frag));
check('作答时间遍历 zones', /for\(const zone of zones\)\{/.test(frag));
check('导出完成只释放所选分区正文', /释放所选分区正文[\s\S]{0,120}zones\.forEach\(function\(z\)\{ releaseZoneBodies\(z\); \}\)/.test(frag));

// 3. 部分导出的过滤
check('核心函数内有 __partial 判定', /const __partial = zones\.length !== ZONE_IDS\.length;/.test(frag));
check('对话记录按 fileId→zone 过滤',
  /const __fileZone = \{\};/.test(frag) && /function __keyZoneOk\(key\)\{/.test(frag) &&
  /__keyZoneOk\(key\)\)\{ delete chatHistory\[key\]/.test(frag));
check('AI 简化解析循环按范围跳过', /if\(__partial && !__keyZoneOk\(aiKey\)\) continue;/.test(frag));
check('申论/综应笔记按 sl_note_/zy_note_ 前缀过滤',
  /sl_note_/.test(frag) && /zy_note_/.test(frag) && /delete essayNotesExport\[k\]/.test(frag));

// 4. 备份对象与确认文案
check('备份对象记录 exportZones 字段', /exportZones: zones\.slice\(\),/.test(frag));
check('确认框与成功提示带范围标签', /【\$\{scopeLabel\}】将导出/.test(frag) && /范围【\$\{scopeLabel\}】/.test(frag));
check('范围标签支持分区名列表', /zones\.map\(function\(z\)\{ return zoneName\(z\)/.test(frag));

// 5. 导入端未被改动（兼容旧备份 + 不依赖 exportZones）
const importFrag = html.slice(end, html.indexOf('showImportProgress', end) + 40000);
check('importBackupFromObject 未引用 exportZones（旧备份兼容）',
  !/exportZones/.test(importFrag));
check('导入仍按 qid 匹配（partial 备份自然跳过未装分区）',
  /const match = qidMap\[qid\];/.test(importFrag));

// 6. 片段语法自检：从注释行行首截取，保证片段从合法 JS 开始
try {
  const lineStart = html.lastIndexOf('\n', start) + 1;
  new Function(html.slice(lineStart, end));
  check('片段 JS 语法可解析', true);
} catch (e) {
  check('片段 JS 语法可解析', false, e.message);
}

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
