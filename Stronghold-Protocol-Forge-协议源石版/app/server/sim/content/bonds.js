// server/sim/content/bonds.js — the 23 bonds (盟约), battle side + prep side (DESIGN §7, research 02).
//
// Entry point imported by content/index.js. The work is split into two submodules that each export
// install(battle) / registerMeta(registry):
//   bonds/core.js    8 core bonds  炎 萨尔贡 维多利亚 谢拉格 拉特兰 阿戈尔 叙拉古 卡西米尔
//   bonds/addon.js   15 add-on bonds 精准 迅捷 灵巧 奥术 坚守 助力 远见 奇迹 投资人 突袭 不屈 调和 协防干员 独行 绝技
//   bonds/dataDriven.js  引擎没有逐条实现的盟约（工坊新增的那些）的通用加成，只看记录上的 `genericBuffs` 开关
//   bonds/iberia.js      【伊比利亚】—— 自制核心盟约（第 24 条），持续伤害 + 二档减速 + 概率弹射
//   bonds/doc.js         官方 act3 核心盟约 —— 【聚合】docShip（攻击范围内的我方单位回复生命 / 元素损伤，3 人档庇护）
//   bonds/act3.js        官方 act3 的两条核心盟约 —— 【乌萨斯】ursusShip + 【莱塔尼亚】lethaniaShip
//                        （bonds/ursus.js + bonds/lethania.js；属性随层数、击倒叠层、伤害转化流失、阻挡期法术伤害、
//                        击倒召唤小节/乐部、乐部光环）
//   bonds/arcane.js      官方 act3 的【奥术】arcaneShip（附加法术伤害 + 3 人档全体敌人累计减抗 + 范围内隐匿失效）；
//                        这一条**不在** addon/battle.js 里了 —— act2 那套（法术易伤 buff）已整体作废，见下
// plus support/meta.js (shared prep→battle `contentInfo`). Parts are loaded with guarded dynamic imports and run in
// isolation: one failing part never disables the others (the first error is re-thrown afterwards so
// content/index.js records it in battle.errors / the server log).
// Membership (own bonds, 变形同构体 grants, 调和 enjoying active core bonds) lives in support/index.js.

async function load(path) {
  try {
    return await import(path);
  } catch (e) {
    console.error(`[content] failed to load ${path}: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`);
    return {};
  }
}

const [core, addon, dataDriven, iberia, act3, doc, arcane, kjerag2, supportMeta] = await Promise.all([
  load('./bonds/core.js'), load('./bonds/addon.js'), load('./bonds/dataDriven.js'), load('./bonds/iberia.js'), load('./bonds/act3.js'), load('./bonds/doc.js'), load('./bonds/arcane.js'), load('./bonds/kjerag2.js'), load('./support/meta.js'),
]);
// 顺序：奥术排在内置 addon 之后 —— addon/battle.js 已不再实现它（act3 是独立模块），两者不会并存。
// 谢拉格的 act3 版（kjerag2）排在 core 之后：core 的 installKjerag 会按 effectId 跳过它（见 core.js install），
// 两者互斥，顺序只影响 meta 注册时谁先挂 handler（kjerag2 的 registerMeta 会保留 core 已注册的钩子）。
const PARTS = Object.freeze([['bonds/core', core], ['bonds/addon', addon], ['bonds/dataDriven', dataDriven], ['bonds/iberia', iberia], ['bonds/act3', act3], ['bonds/doc', doc], ['bonds/arcane', arcane], ['bonds/kjerag2', kjerag2]]);

function runAll(fnName, arg, pre = null) {
  let first = null;
  if (pre) { try { pre(arg); } catch (e) { first = first ?? e; } }
  for (const [name, mod] of PARTS) {
    if (typeof mod[fnName] !== 'function') continue;
    try { mod[fnName](arg); } catch (e) {
      if (!first) { first = e; try { e.message = `${name}.${fnName}: ${e.message}`; } catch { /* frozen */ } }
    }
  }
  if (first) throw first;
}

export function install(battle) { runAll('install', battle); }

export function registerMeta(registry) {
  runAll('registerMeta', registry, typeof supportMeta.registerSupportMeta === 'function' ? supportMeta.registerSupportMeta : null);
}
