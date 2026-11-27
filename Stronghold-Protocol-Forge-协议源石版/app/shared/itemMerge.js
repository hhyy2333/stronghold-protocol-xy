// shared/itemMerge.js — 装备合成的**两条**配方规则（纯函数，prep 侧与界面共用一份）。
//
// 官方 act3（V3_1）把「合成」拆成了两件事：
//   1. 同名合流（itemMergeRecipe）：n 件**同名**普通件 → 一件精锐件。`upgradeNum` 件起合（缺省 2），
//      `upgradeChessId || goldenId` 是成品，普通件必须 `mergeable`。本作一直按这条走
//      （server/match/player/acquire.js 的 _itemMergeable / _mergeItem）。
//   2. 异名融合（itemFusionRecipe）：两件**不同**的装备 → 一件成品，由记录上的 `canFuse` / `fuseWith` /
//      `fuseResult` 声明（五对，见 tools/act3-items.mjs 表头）。它和同名合流**互不相干**：融合件的两半通常都
//      `mergeable: false`（它们没有精锐件），成品 `isGolden: true`、`mergeable: false`（不再参与任何合成）。
//
// 为什么单独一个文件：`是否可合成` 这件事必须**只有一个判据**。服务端拿它决定买下/装上/放入时的合成时机，
// 界面拿它决定卡面要不要写「可与 X 合成」—— 两处各写一遍，就会在「精锐件 / 缺字段 / 单向声明」这些边界上分叉。
//
// 两条规则都做**防御性**判定：数据里写坏的（指向自己、指向不存在的件、成品不是装备、单向 canFuse）一律当作
// 「没有这条配方」，而不是抛错 —— 合成本身是奖励路径，宁可不合，不能把玩家的两件装备吃掉。

/**
 * 同名合流配方。
 * @param {string} itemId 具体装备 id（`_a` / `_b` 都行）
 * @param {(id: string) => any} getItem items 表的读取函数
 * @param {number} [defaultCount] 记录没写 `upgradeNum` 时的件数（本作是 economy.itemMergeCount）
 * @returns {{ count: number, upgradeId: string } | null}
 */
export function itemMergeRecipe(itemId, getItem, defaultCount = 2) {
  const rec = getItem?.(itemId);
  if (!rec || rec.isGolden || rec.itemType !== 'EQUIP' || !rec.mergeable) return null;
  const count = Number.isInteger(rec.upgradeNum) ? rec.upgradeNum : defaultCount;
  if (!(count > 1 && count < 100)) return null;
  const upgradeId = rec.upgradeChessId || rec.goldenId;
  if (!upgradeId || upgradeId === itemId || getItem(upgradeId)?.itemType !== 'EQUIP') return null;
  return { count, upgradeId };
}

/**
 * 异名融合配方。
 * @param {string} itemId 手里这一件的 id
 * @param {(id: string) => any} getItem items 表的读取函数
 * @param {string|null} [partnerId] 只接受这一件搭档时传（`null` = 由记录自己说了算）
 * @returns {{ partnerId: string, resultId: string } | null}
 */
export function itemFusionRecipe(itemId, getItem, partnerId = null) {
  const rec = getItem?.(itemId);
  if (!rec?.canFuse || rec.itemType !== 'EQUIP') return null;
  const otherId = rec.fuseWith;
  const resultId = rec.fuseResult;
  if (typeof otherId !== 'string' || otherId === itemId || (partnerId != null && partnerId !== otherId)) return null;
  const other = getItem(otherId);
  if (!other || other.itemType !== 'EQUIP' || !resultId || resultId === itemId || resultId === otherId) return null;
  if (getItem(resultId)?.itemType !== 'EQUIP') return null;
  // 两件都声明了 canFuse 时必须互指同一对、同一个成品；只声明了一件则按单向算（官方五对都是双向的）
  if (other.canFuse && (other.fuseWith !== itemId || other.fuseResult !== resultId)) return null;
  return { partnerId: otherId, resultId };
}

/** 这件装备是不是任何一条配方的原料（界面用：卡面要不要写「可合成」）。 */
export function isMergeIngredient(rec, getItem) {
  return !!rec && (!!itemMergeRecipe(rec.id, getItem) || !!itemFusionRecipe(rec.id, getItem));
}
