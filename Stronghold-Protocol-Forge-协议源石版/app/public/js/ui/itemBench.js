// ui/itemBench.js — act3 的【装备专用整备区】（业主 2026-11-11「act3的装备有个专门的装备放置区，不再与干员共用一个
// 存放区」）。
//
// 官方教程 guide_auto_chess_mode_training_2_r1_buy 指着 key_auto_chess_hand_equip_tile 说「这里是**装备专用**的整备区，
// 我们获得的所有装备都会首先放置在这里」，与指着 key_auto_chess_hand_char_tile 的「干员待命场地」是两块地方：干员住
// hand / temp，装备住 itemBench / itemTemp（服务端 PlayerState / player/views.js privateView.itemBench / itemTemp）。
// 客户端那一半在这里：可见格 GEO.ITEM_SIZE 个、排在 GEO.ITEM_ROW 那一行，itemTemp 里的件**不上桌**，只在整备区旁挂一个
// 「+N」角标（件数；t('还有 {n} 件装备在储备中') 说明它是什么）。
//
// 纯函数（itemBenchRow / itemBenchView / itemBenchBadge）由 test/ui/item-bench.test.js 在 Node 里跑；组件 ItemBenchBadge
// 只是把它们摆到棋盘上（useTileScreen 跟住镜头，和 ui/underframe.js TempRowNotice 同一套做法）。
import { GEO } from '../../../shared/constants.js';
import { html } from './components.js';
import { t } from '../../../shared/i18n.js';
import { useTileScreen } from './facingWheel.js';

/** Where the equipment bench sits on the board (the row and how many visible slots): GEO.ITEM_ROW / GEO.ITEM_SIZE. */
export function itemBenchRow() {
  return { row: GEO.ITEM_ROW, size: GEO.ITEM_SIZE };
}

/**
 * The equipment bench as the private view describes it: one entry per VISIBLE slot (piece or null) and how many pieces
 * wait in the hidden overflow queue (itemTemp — they move into a free slot by themselves, server PlayerState.recompute
 * `_fillItemBenchFromTemp`, so the badge is a count, not a list).
 * @param {any} priv m.private (itemBench / itemTemp)
 * @returns {{ slots: Array<{ idx: number, piece: any|null }>, filled: number, overflow: number }}
 */
export function itemBenchView(priv) {
  const bench = Array.isArray(priv?.itemBench) ? priv.itemBench : [];
  const slots = [];
  for (let i = 0; i < GEO.ITEM_SIZE; i++) {
    const piece = bench[i];
    slots.push({ idx: i, piece: piece && typeof piece === 'object' ? piece : null });
  }
  const temp = Array.isArray(priv?.itemTemp) ? priv.itemTemp : [];
  let overflow = 0;
  for (const p of temp) if (p && typeof p === 'object') overflow += 1;
  return { slots, filled: slots.filter((s) => s.piece).length, overflow };
}

/** The corner badge's text: '+N' when N pieces wait in the overflow queue, '' when none does. */
export function itemBenchBadge(n) {
  return Number.isFinite(n) && n > 0 ? `+${Math.floor(n)}` : '';
}

/**
 * The badge over the equipment bench: a small caption on the row's left end (what this strip IS, so nobody reads it as
 * part of the operator bench) and a 「+N」 pill on its right end while itemTemp holds pieces.
 * @param {{ view: any, model?: ReturnType<typeof itemBenchView>, label?: boolean }} props
 */
export function ItemBenchBadge({ view, model = null, label = true }) {
  const m = model || itemBenchView(null);
  const first = useTileScreen(view, GEO.ITEM_ROW, GEO.ITEM_C0);
  const last = useTileScreen(view, GEO.ITEM_ROW, GEO.ITEM_C0 + GEO.ITEM_SIZE - 1);
  if (!first || !last) return null;
  let rem = 100;
  try { rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 100; } catch { /* default */ }
  const s = Number.isFinite(last.s) && last.s > 0 ? last.s : rem * 0.4;
  const midY = (first.y ?? 0) + (Number.isFinite(first.s) ? first.s : s) / 2;
  const gap = Math.max(6, s * 0.18);
  const badge = itemBenchBadge(m.overflow);
  const title = t('还有 {n} 件装备在储备中', { n: m.overflow });
  // 标题贴在整备区行的左端上方（放到行左侧会被左下角的聊天面板压住 —— 首轮真机截图里就是这么丢的）
  const labelStyle = `left:${Math.round(first.x ?? 0)}px;top:${Math.round((first.y ?? 0) - s * 0.72)}px`;
  const badgeStyle = `left:${Math.round((last.x ?? 0) + gap)}px;top:${Math.round(midY)}px`;
  return html`<div class="itembench" data-testid="item-bench">
    ${label ? html`<span class="itembench__label" style=${labelStyle}>${t('装备整备区')}</span>` : null}
    ${badge ? html`<span class="itembench__badge" title=${title} aria-label=${title} style=${badgeStyle}>${badge}</span>` : null}
  </div>`;
}