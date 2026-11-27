// public/js/ui/commandButton.js — 策略指令（official act3「策略技能的主动使用」）。
//
// **外观与使用形式对齐官方**：
//   * 外观：一枚和效果栏磁贴同形制的小方块（class `effect effect--command`），右下角是剩余次数徽标 ——
//     它排在效果列里、紧跟在那条策略自己的效果磁贴下面，而不是另起一个"按钮条"。
//   * 使用：**按住拖动**。拖拽中画一条带箭头的弧线（目标合法 = 绿色高亮，非法/空处 = 暗淡），
//     悬到我方干员上会高亮该干员，松开即施放；松开在空处 = 取消。Esc / 窗口失焦 / pointercancel 都取消。
//   * 无目标的指令（NO_TARGET）与调度中心/地块类：点一下开官方同款的小弹窗选目标再确认。
//   * 悬停：一张卡片（指令名 / 效果正文 / 剩余次数 / 不可用原因 / 施放消耗），与官方 tooltip 一致。
//
// 传输层只有一条 `g.command`（四种目标形态共用），目标形态由服务端按策略自己的 targetType 判 ——
// 所以这里不做「哪条指令能点」，只做「怎么把目标交给它」。
//
// 没有指令的策略（act2 保留的 13 张 + 手写管理员三张）command 为 null，整个组件返回 null：
// 休整期界面与加指令系统之前逐字节一致。

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Button, Modal } from './components.js';
import { Img, GIcon, RichText } from './gameComponents.js';
import { effectIconUrl } from './assetUrls.js';
import { actions } from './gameActions.js';
import { createCommandDrag } from './commandDrag.js';
import { t } from '../../../shared/i18n.js';
import { data } from '../data.js';

/**
 * 官方 targetType → 这个组件要不要走拖拽。
 *
 * 业主 2026-11-14「电气化！拖拽不了」：原来只放行 COMMON_CHESS，于是 SHOP_SLOT / MAP_TILE 的指令
 * 按下圆形头像**毫无反应**（start() 直接 return false），只能靠弹窗——而弹窗里那个 useTarget() 当时还
 * 根本没定义，点了就抛 ReferenceError。
 *
 * 官方的「拖拽使用：选择调度中心的一件装备…」原文就写在指令描述里，所以三种形态都该能拖：
 *   COMMON_CHESS  拖到我方干员（战场 / 整备区）
 *   SHOP_SLOT     拖到调度中心里的一张卡（data-shop-slot）
 *   MAP_TILE      拖到己方战场的一块地（tileAtClientPoint）
 * NO_TARGET 没有目标可指，仍然只走点按。
 */
const DRAG_TYPES = new Set(['COMMON_CHESS', 'SHOP_SLOT', 'MAP_TILE']);

/** 指令在界面上的一句话状态。 */
export function commandStatusText(c) {
  if (!c) return '';
  if (!c.available) return c.reason || t('暂不可用');
  if (c.cost > 0) return t('消耗 {n}', { n: c.cost });
  return t('可用');
}

/** 「现在点什么」的提示语（按官方 targetType）。 */
export function targetHint(c) {
  switch (c?.targetType) {
    case 'COMMON_CHESS': return t('请指向 战场或整备区的干员');
    case 'SHOP_SLOT': return c.targetFilterType === 'EQUIP' ? t('请选择调度中心中的装备') : t('请选择调度中心中的干员');
    case 'MAP_TILE': return t('请选择己方战场地块');
    default: return '';
  }
}

/** 我方干员候选（战场 + 整备区），给弹窗的下拉与拖拽命中用。 */
export function commandCandidates(priv) {
  const seen = new Set();
  const out = [];
  for (const area of ['board', 'hand', 'temp']) {
    for (const p of Array.isArray(priv?.[area]) ? priv[area] : []) {
      if (!p || p.kind !== 'chess' || !Number.isInteger(p.uid) || seen.has(p.uid)) continue;
      seen.add(p.uid);
      out.push(p);
    }
  }
  return out;
}

/**
 * 指令磁贴 + 拖拽光束 + 选目标弹窗。
 * @param {{
 *   command: any, priv: any, pub: any, enabled?: boolean,
 *   view?: any, onTargetStart?: Function, gameData?: any,
 * }} props
 */
export function CommandButton({ command: c, priv, pub, enabled = true, view = null, onTargetStart, gameData = null }) {
  const [arrow, setArrow] = useState(null);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  // 官方形态：说明卡**默认收起**，点圆形头像旁的「查看」才展开（业主 2026-11-12 截图）
  const [showCard, setShowCard] = useState(false);
  const pending = useRef(false);
  const capture = useRef(null);
  const mounted = useRef(true);
  const live = useRef({});
  const drag = useRef(null);

  const gd = gameData;
  const isPrep = pub?.phase === 'PREP';
  const usable = c && !c.passive && isPrep;
  // SHOP_SLOT / MAP_TILE 靠 DOM 命中（data-shop-slot / data-row+data-col），不需要渲染 view；
  // 只有 COMMON_CHESS 必须走 view.pieceAtClientPoint。
  const needsView = c?.targetType === 'COMMON_CHESS';
  const canDrag = !!c && DRAG_TYPES.has(c.targetType) && enabled && isPrep && !!c.available && (!needsView || !!view);
  live.current = { command: c, priv, pub, gd, view, canDrag, onTargetStart, enabled, tileCol: null };

  if (!drag.current) {
    drag.current = createCommandDrag({
      context: () => {
        const L = live.current;
        return {
          enabled: L.canDrag && !pending.current,
          key: `${L.command?.effectId}:${L.pub?.round}`,
          // 目标形态随指令走：三种形态共用一条会话，命中值统一成整数（uid / 槽位下标 / 行）。
          kind: L.command?.targetType || 'COMMON_CHESS',
          targetAt: (x, y) => {
            const L2 = live.current;
            const kind = L2.command?.targetType || 'COMMON_CHESS';
            if (kind === 'SHOP_SLOT') return shopSlotAt(x, y, L2.command);
            if (kind === 'MAP_TILE') {
              // 地块要行 + 列两项：命中值统一成行号（与另两种形态共用会话），列挂在 live 上给 onCommit。
              const t = tileAt(L2.view, x, y);
              L2.tileCol = t ? t.col : null;
              return t ? t.row : null;
            }
            // COMMON_CHESS：命中交给渲染层，pieceAtClientPoint 自己处理遮挡、缩放与拖拽态。
            const view = L2.view;
            if (!view || typeof view.pieceAtClientPoint !== 'function') return null;
            const uid = view.pieceAtClientPoint(x, y);
            if (!Number.isInteger(uid)) return null;
            // 只认「我方干员，且还在场 / 在整备区」：指令的候选集合由这里收窄。
            return commandCandidates(L2.priv).some((p) => p.uid === uid) ? uid : null;
          },
        };
      },
      onChange: (state) => {
        // 目标高亮：干员形态点亮他身上那格；地块形态点亮那一格；商店形态没有格子可点（卡片自己会被 CSS 标出来）。
        const v = live.current.view;
        const kind = live.current.command?.targetType || 'COMMON_CHESS';
        if (v && typeof v.highlightTiles === 'function') {
          let tiles = null;
          if (state?.uid != null) {
            if (kind === 'COMMON_CHESS') tiles = targetTiles(live.current.priv, state.uid);
            else if (kind === 'MAP_TILE') tiles = [{ row: state.uid, col: state.col }];
          }
          v.highlightTiles(tiles, 'target');
        }
        if (mounted.current) setArrow(state);
      },
      onCommit: (hit) => {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        void Promise.resolve(actions.command(commandTargetOf(live.current.command, hit))).finally(() => {
          pending.current = false;
          if (mounted.current) setBusy(false);
        });
      },
      onEnd: () => {
        const held = capture.current;
        capture.current = null;
        try { held?.el?.releasePointerCapture?.(held.id); } catch { /* already released */ }
        const v = live.current.view;
        if (v && typeof v.highlightTiles === 'function') v.highlightTiles(null, 'target');
      },
    });
  }

  // 指针事件：会话期间吃掉全局事件，Esc / 失焦 / 页面隐藏都取消（与官方一致）。
  useEffect(() => {
    mounted.current = true;
    const stop = (e) => { if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation(); };
    const point = (e) => ({ pointerId: e.pointerId, x: e.clientX, y: e.clientY });
    const down = (e) => { if (drag.current?.isActive()) stop(e); };
    const move = (e) => { if (drag.current?.isActive()) { stop(e); drag.current.move(point(e)); } };
    const up = (e) => { if (drag.current?.isActive()) { stop(e); drag.current.finish(point(e)); } };
    const cancelled = (e) => {
      if (!drag.current?.isActive()) return;
      stop(e);
      if (capture.current?.id === e.pointerId) drag.current.cancel();
    };
    const onKey = (e) => {
      if (!drag.current?.isActive() || e.ctrlKey || e.metaKey || e.altKey) return;
      stop(e);
      if (e.key === 'Escape') drag.current.cancel();
    };
    const cancel = () => drag.current?.cancel();
    const visibility = () => { if (document.hidden) cancel(); };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', cancelled, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', cancel);
    window.addEventListener('resize', cancel);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      mounted.current = false;
      cancel();
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', cancelled, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('resize', cancel);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  // 指令 / 回合变了：让会话自己重新认定（失效就结束）。
  useEffect(() => { drag.current?.reconcile(); }, [c, pub?.round, priv]);
  // 离开休整期或未就绪：关掉弹窗。
  useEffect(() => { if (open && (!isPrep || !enabled)) setOpen(false); }, [open, isPrep, enabled]);

  if (!usable) return null;

  /**
   * 把「命中值」翻译成 g.command 的字段（服务端 targetOf 认 uid / slot / row+col）。
   * @param {any} command @param {number|null} hit
   */
  const commandTargetOf = (command, hit) => {
    if (hit == null) return {};
    // MAP_TILE 从弹窗来时是 {row,col}，从拖拽来时是行号（列在 session 上）。
    if (command?.targetType === 'MAP_TILE' && typeof hit === 'object') return { row: hit.row, col: hit.col };
    switch (command?.targetType) {
      case 'SHOP_SLOT': return { slot: hit };
      case 'MAP_TILE': return { row: hit, col: Number.isInteger(live.current.tileCol) ? live.current.tileCol : 0 };
      default: return { uid: hit };
    }
  };

  const start = (e) => {
    if (e.button !== 0 || e.isPrimary === false || !canDrag || pending.current) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    if (!drag.current.start({ pointerId: e.pointerId, x: e.clientX, y: e.clientY, origin: { x: r.left + r.width / 2, y: r.top + r.height / 2 } })) return;
    capture.current = { el, id: e.pointerId };
    try { el.setPointerCapture(e.pointerId); } catch { /* 全局监听仍然接管 */ }
    live.current.onTargetStart?.();
  };

  /**
   * 弹窗里的「使用」：按 targetType 组出目标再发 g.command。
   *
   * 原来这里引用了一个**从未定义**的 useTarget，于是 SHOP_SLOT / MAP_TILE / NO_TARGET 三种指令
   * 只要走弹窗（也就是唯一剩下的路）一按就抛 ReferenceError —— 业主 2026-11-14 看到的「拖拽不了」
   * 背后其实是同一条断链：拖拽只放行 COMMON_CHESS，弹窗那条路又直接崩。
   *
   * 目标来源：
   *   NO_TARGET    什么都不发（服务端 targetOf 返回 {}）
   *   COMMON_CHESS 弹窗里的下拉（state.target = uid）
   *   SHOP_SLOT    弹窗里的下拉（state.target = 槽位下标）
   *   MAP_TILE     弹窗里的下拉（state.target = "row,col"）
   */
  const useTarget = () => {
    if (!c?.available || pending.current) return;
    const body = commandTargetOf(c, parseTargetValue(c, target));
    if (c.targetType === 'MAP_TILE' && body.row == null) return;
    if (c.targetType !== 'NO_TARGET' && body.uid == null && body.slot == null && body.row == null) return;
    pending.current = true;
    setBusy(true);
    void Promise.resolve(actions.command(body)).finally(() => {
      pending.current = false;
      if (mounted.current) { setBusy(false); setOpen(false); }
    });
  };

  /**
   * NO_TARGET 的点按施放：目标就是 {}（服务端 targetOf 对 NO_TARGET 返回 {}）。
   *
   * 为什么单独一条而不是复用 useTarget：useTarget 要读弹窗里的下拉值（state.target），
   * 而 NO_TARGET 的 targetPicker 返回 null、弹窗里没有下拉，走那边只能拿到空值再被 257 行挡掉。
   * 这里就是最直接的一条 g.command，和 B 版 bandCommand.js 的 send({}) 同一条路径。
   */
  const fireEmpty = () => {
    if (!c?.available || pending.current) return;
    pending.current = true;
    setBusy(true);
    void Promise.resolve(actions.command({})).finally(() => {
      pending.current = false;
      if (mounted.current) setBusy(false);
    });
  };

  const eff = Array.isArray(priv?.effects) ? priv.effects.find((x) => x?.id === c.effectId) : null;
  const icon = effectIconUrl(gd?.m ?? null, eff ?? { id: c.effectId, iconKind: 'band', iconId: c.effectId });
  const goal = arrow?.uid != null ? commandCandidates(priv).find((p) => p.uid === arrow.uid) : null;
  const goalName = goal ? (gd?.chess?.(goal.id)?.name || goal.id) : '';

  // ---- 官方形态：右侧一枚**圆形干员头像**（策略发起人），左侧一张**常显的说明卡**（名称 + 拖拽说明 + 次数）----
  // 业主 2026-11-12 截图：穆尔赛思那张——圆形头像在右下，左侧黑色卡片写着技能名与「拖拽使用：…」+「（每场模拟限1次）」。
  // 圆形头像 = 策略发起人的官方图（data/assets.json 的 bands 表，key 是 bandId）
  const bandsMap = (typeof data !== 'undefined' ? data.get?.('assets') : null)?.bands ?? null;
  const bandAvatar = bandsMap?.[c.bandId || priv?.bandId] || null;
  const uses = c.remaining != null
    ? (c.skillAvailType === 'ALL_LIMIT' ? t('本场剩余 {n} 次', { n: c.remaining }) : t('本回合剩余 {n} 次', { n: c.remaining }))
    : null;
  const card = html`<div class=${`cmd__card${c.available ? '' : ' is-off'}`}>
    <div class="cmd__name">${c.bandName || c.name}</div>
    <div class="cmd__desc"><${RichText} as="span" text=${stripTitle(c.desc, c.name)} /></div>
    ${uses ? html`<div class="cmd__uses">（${uses}）</div>` : null}
    ${c.available ? null : html`<div class="cmd__why">${c.reason}</div>`}
    ${c.cost ? html`<div class="cmd__cost">${t('消耗 {n}', { n: c.cost })}</div>` : null}
  </div>`;
  return html`${html`<div class=${`cmd${arrow ? ' is-targeting' : ''}`}>
    ${showCard ? card : null}
    <button type="button" class=${`cmd__peek${showCard ? ' is-open' : ''}`}
      aria-label=${showCard ? t('收起说明') : t('查看说明')}
      aria-expanded=${String(showCard)}
      onClick=${(e) => { e.preventDefault(); e.stopPropagation(); setShowCard((v) => !v); }}>
      <${GIcon} name="search" />
    </button>
    <button type="button" class=${`cmd__orb${arrow ? ' is-targeting' : ''}${c.available ? '' : ' is-off'}`}
      aria-label=${canDrag ? t('按住拖向我方干员，松开使用') : c.name}
      aria-disabled=${String(!c.available)}
      onPointerDown=${start}
      onLostPointerCapture=${(e) => { if (capture.current?.id === e.pointerId) drag.current.cancel(); }}
      onContextMenu=${(e) => e.preventDefault()}
      onClick=${(e) => {
        e.preventDefault(); e.stopPropagation();
        if (pending.current || !c.available) return;
        // NO_TARGET 没有目标可指，start() 也不会开拖拽会话（DRAG_TYPES 不含它）：
        // 鼠标点一下就得直接施放，否则这条指令在鼠标下永远点不动（业主 2026-11-15「天空盒点不了」）。
        // 可拖拽的三种形态仍只认键盘激活（e.detail === 0）—— 拖拽结束那次 click 不能顺手弹出窗口。
        if (c.targetType === 'NO_TARGET') { fireEmpty(); return; }
        if (e.detail === 0) setOpen(true);
      }}>
      <${Img} src=${bandAvatar || icon} fallback=${html`<${GIcon} name="sword" />`} />
      ${c.remaining != null ? html`<b class="cmd__badge num">${c.remaining}</b>` : null}
    </button>
  </div>`}
  ${arrow ? html`${arrowBeam(arrow, goalName)}` : null}
  ${open ? html`<${Modal} open=${true} title=${c.name} micro="COMMAND" width="min(460px,92vw)" onClose=${() => !busy && setOpen(false)}
    actions=${html`<${Button} disabled=${busy} onClick=${() => setOpen(false)}>${t('取消')}<//><${Button} variant="primary" disabled=${busy || !c.available || (c.targetType === 'COMMON_CHESS' && !target)} onClick=${() => useTarget()}>${busy ? t('执行中…') : t('使用')}<//>`}>
    <p class="cmdmodal__desc">${c.desc}</p>
    ${c.remaining != null ? html`<p class="cmdmodal__meta">${uses}</p>` : null}
    ${c.available ? null : html`<p class="cmdmodal__why" role="status">${c.reason}</p>`}
    <p class="cmdmodal__hint">${targetHint(c)}</p>
    ${targetPicker(c, priv, target, setTarget) ? html`<div class="cmdmodal__pick">
      ${targetPicker(c, priv, target, setTarget)}
    </div>` : null}
  <//>` : null}`;
}

/**
 * 去掉效果文本开头那行「【技能名】」：说明卡的标题行已经写了名字，留着就是重复一行
 * （官方截图里也只有一次）。
 */
function stripTitle(desc, name) {
  if (typeof desc !== 'string' || !name) return desc;
  return desc.replace(new RegExp('^【' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\/** 拖拽光束：一条带箭头的弧线（官方那道的形状）。 */') + '】\\s*'), '');
}

/** 拖拽光束：一条带弧度的箭头（官方那道的形状）。 */
function arrowBeam(arrow, goalName) {
  const dx = arrow.x - arrow.origin.x;
  const dy = arrow.y - arrow.origin.y;
  const dist = Math.hypot(dx, dy);
  const arc = Math.min(38, dist * 0.085);
  const cx = (arrow.origin.x + arrow.x) / 2;
  const cy = (arrow.origin.y + arrow.y) / 2 - arc;
  const path = `M ${arrow.origin.x} ${arrow.origin.y} Q ${cx} ${cy} ${arrow.x} ${arrow.y}`;
  const has = arrow.uid != null;
  return html`<div class=${`cmdbeam${has ? ' has-target' : ''}`} aria-hidden="true">
    <svg width="100%" height="100%"><defs>
      <linearGradient id="cmd-beam-stroke" gradientUnits="userSpaceOnUse" x1=${arrow.origin.x} y1=${arrow.origin.y} x2=${arrow.x} y2=${arrow.y}>
        <stop offset="0" stop-color="currentColor" stop-opacity=".26" />
        <stop offset=".48" stop-color="currentColor" stop-opacity=".76" />
        <stop offset="1" stop-color="currentColor" />
      </linearGradient>
      <marker id="cmd-beam-head" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="16" viewBox="0 0 20 16" refX="18" refY="8" orient="auto">
        <path class="cmdbeam__head" d="M2 2 L18 8 L2 14 L6 8 Z" />
      </marker>
    </defs>
      ${dist > 12 ? html`<path class="cmdbeam__halo" d=${path} /><path class="cmdbeam__shadow" d=${path} /><path class="cmdbeam__line" d=${path} marker-end="url(#cmd-beam-head)" />` : null}
      <circle class="cmdbeam__origin" cx=${arrow.origin.x} cy=${arrow.origin.y} r="5" />
      <circle class="cmdbeam__origin-dot" cx=${arrow.origin.x} cy=${arrow.origin.y} r="1.7" />
    </svg>
    <span class="cmdbeam__hint"><i></i>${has ? t('松开对「{name}」使用', { name: goalName }) : t('拖向目标 · 松开空处取消')}</span>
  </div>`;
}


/**
 * 弹窗下拉的值 → 目标值。COMMON_CHESS 是 uid、SHOP_SLOT 是槽位下标、MAP_TILE 是 "row,col"。
 * @param {any} command @param {string} value
 */
function parseTargetValue(command, value) {
  if (value == null || value === '') return null;
  const text = String(value);
  if (command?.targetType === 'MAP_TILE') {
    const [row, col] = text.split(',').map(Number);
    return Number.isInteger(row) && Number.isInteger(col) ? { row, col } : null;
  }
  const n = Number(text);
  return Number.isInteger(n) ? n : null;
}


/**
 * 弹窗里的目标选择器（官方同款下拉）：只有需要目标的指令才有。
 *   COMMON_CHESS  我方干员（战场 / 整备区），值是 uid
 *   SHOP_SLOT     调度中心里符合过滤的卡，值是槽位下标
 *   MAP_TILE      己方战场上的合法地块，值是 "row,col"
 * @returns {any} html 或 null
 */
function targetPicker(c, priv, value, onChange) {
  const type = c?.targetType;
  if (!type || type === 'NO_TARGET') return null;
  let options = [];
  if (type === 'COMMON_CHESS') {
    options = commandCandidates(priv).map((p) => ({ value: String(p.uid), label: p.name || p.id }));
  } else if (type === 'SHOP_SLOT') {
    const want = c.targetFilterType === 'EQUIP' ? 'item' : 'chess';
    const slots = Array.isArray(priv?.shop?.slots) ? priv.shop.slots : [];
    options = slots
      .map((sl, i) => ({ sl, i }))
      .filter(({ sl }) => sl && !sl.sold && sl.kind === want)
      .map(({ sl, i }) => ({ value: String(i), label: labelOfShopSlot(sl) }));
  } else if (type === 'MAP_TILE') {
    const map = priv?.deployMap ?? null;
    const keys = map && typeof map.keys === 'function' ? [...map.keys()] : (map && typeof map === 'object' ? Object.keys(map) : []);
    options = keys.map((k) => ({ value: String(k), label: String(k) }));
  }
  if (!options.length) return html`<p class="cmdmodal__nopick">${targetHint(c)}</p>`;
  return html`<label class="cmdmodal__field"><span>${targetHint(c)}</span>
    <select value=${value} onChange=${(e) => onChange(e.currentTarget.value)}>
      <option value="">${t('请选择')}</option>
      ${options.map((o) => html`<option value=${o.value} key=${o.value}>${o.label}</option>`)}
    </select>
  </label>`;
}

/** 调度中心一张卡在弹窗下拉里的名字。 */
function labelOfShopSlot(slot) {
  if (!slot) return '';
  const rec = slot.kind === 'item' ? data.lookup('items', slot.id) : data.lookup('chess', slot.id);
  return rec?.name || slot.id || '';
}

/** 一名干员在场上的格子（高亮用）。 */
function targetTiles(priv, uid) {
  const p = commandCandidates(priv).find((x) => x.uid === uid);
  if (!p || p.row == null) return null;
  return [{ row: p.row, col: p.col }];
}

/**
 * 调度中心里 (x, y) 落在哪个槽上 —— 读卡片根元素的 `data-shop-slot`。
 *
 * 为什么用 DOM 命中而不是遍历 shop.slots + 反算坐标：卡片的排布随调度中心等级、列数与折叠状态变
 * （shopColumns），DOM 才是唯一知道「这张卡现在画在哪」的地方；而且装备栏与干员栏在视觉上分两列。
 * @param {number} x @param {number} y @param {any} command 当前指令（用它判 EQUIP / 干员过滤）
 * @returns {number|null} 槽位下标
 */
function shopSlotAt(x, y, command) {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return null;
  const el = document.elementFromPoint(x, y);
  const card = el && typeof el.closest === 'function' ? el.closest('[data-shop-slot]') : null;
  if (!card) return null;
  const idx = Number(card.getAttribute('data-shop-slot'));
  if (!Number.isInteger(idx) || idx < 0) return null;
  // 过滤：装备类指令只认装备槽，干员类只认干员槽。卡片自己带 data-shop-kind（见 shopBar 的 ChessCard / ItemCard）。
  const want = command?.targetFilterType === 'EQUIP' ? 'item' : (command?.targetType === 'SHOP_SLOT' ? 'chess' : null);
  const got = card.getAttribute('data-shop-kind');
  if (want && got && got !== want) return null;
  return idx;
}

/**
 * 己方战场上 (x, y) 落在哪一格 —— 给 MAP_TILE 指令用。
 * @param {any} view 渲染视图 @returns {{ row: number, col: number } | null}
 */
function tileAt(view, x, y) {
  // DOM 兜底最可靠：fallback 渲染的每一块地都是 [data-row][data-col]，
  // render 引擎那一支也有同样的标记（见 render/app.js 的地块节点）。先问它，再退回几何。
  if (typeof document !== 'undefined' && typeof document.elementFromPoint === 'function') {
    // 落点可能被干员 / 特效盖住（.ff-piece__art 之类），它们**不是** .ff-tile 的后代 ——
    // 所以先找普通祖先，找不到就从上往下扫所有格子，做一次矩形包含。
    let el = document.elementFromPoint(x, y);
    const cell = el && typeof el.closest === 'function' ? el.closest('[data-row][data-col]') : null;
    if (!cell) {
      for (const t of document.querySelectorAll('.ff-tile[data-row][data-col]')) {
        const r = t.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          const row = Number(t.getAttribute('data-row'));
          const col = Number(t.getAttribute('data-col'));
          if (Number.isInteger(row) && Number.isInteger(col)) return { row, col };
        }
      }
    }
    if (cell) {
      const row = Number(cell.getAttribute('data-row'));
      const col = Number(cell.getAttribute('data-col'));
      if (Number.isInteger(row) && Number.isInteger(col)) return { row, col };
    }
  }
  if (!view) return null;
  // 渲染层若给了精确的地块命中就用它（它知道透视、缩放与遮挡）。
  if (typeof view.tileAtClientPoint === 'function') {
    const t = view.tileAtClientPoint(x, y);
    return t && Number.isInteger(t.row) && Number.isInteger(t.col) ? { row: t.row, col: t.col } : null;
  }
  // 退路：逐格反查 tileScreen 的几何 —— 只在没有精确命中 API 的视图上走（fallbackField 就是这一支）。
  // 用 ts.poly 的四角做**精确**判定：tileScreen 已经把 .ff-board 的偏移算进去了，直接用矩形包含即可，
  // 比 "|dx| <= s/2" 那种中心近似可靠（中心近似在最后一列 / 最后一行会漏）。
  if (typeof view.tileScreen !== 'function') return null;
  for (let row = 0; row <= 20; row++) {
    for (let col = 0; col <= 13; col++) {
      const ts = view.tileScreen(row, col);
      if (!ts) continue;
      if (Array.isArray(ts.poly) && ts.poly.length === 4) {
        const xs = ts.poly.map((q) => q[0]);
        const ys = ts.poly.map((q) => q[1]);
        if (x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys)) return { row, col };
      } else if (Math.abs(x - ts.x) <= ts.s / 2 && Math.abs(y - ts.y) <= ts.s / 2) {
        return { row, col };
      }
    }
  }
  return null;
}
