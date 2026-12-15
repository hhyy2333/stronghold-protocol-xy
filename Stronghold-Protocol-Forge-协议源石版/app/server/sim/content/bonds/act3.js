// server/sim/content/bonds/act3.js — 官方 act3（本赛季「卫戍协议·规程」）两条核心盟约的战斗逻辑入口。
//
// 官方数据表里这两条是一起上线的（bondInfoDict 的 ursusShip / lethaniaShip，identifier 8 / 10，
// phaseType PEOPLE_COUNT、bondPhaseCountList [3, 6]），所以放一个入口里一起装：
//   bonds/ursus.js     【乌萨斯】 属性随层数 + 击倒叠临时层数 + 伤害转化生命流失 + 阻挡期每秒法术伤害
//   bonds/lethania.js  【莱塔尼亚】成员与召唤物属性随层数 + 击倒召唤小节/乐部 + 乐部光环 + 上限
//
// 一条盟约抛异常不影响另一条（与 content/bonds.js 的 PARTS 隔离同一条纪律：这里逐条 catch，
// 第一条错误留到最后抛出，让 content/index.js 记进 battle.errors）。

import * as ursus from './ursus.js';
import * as lethania from './lethania.js';

const PARTS = Object.freeze([['bonds/ursus', ursus], ['bonds/lethania', lethania]]);

/** 装上 act3 的两条盟约（content/bonds.js 的 PARTS 调用一次，整场战斗一次）。 */
export function install(battle) {
  let first = null;
  for (const [name, mod] of PARTS) {
    if (typeof mod.install !== 'function') continue;
    try {
      mod.install(battle);
    } catch (e) {
      if (!first) {
        first = e;
        try { e.message = name + '.install: ' + e.message; } catch { /* frozen */ }
      }
    }
  }
  if (first) throw first;
}
