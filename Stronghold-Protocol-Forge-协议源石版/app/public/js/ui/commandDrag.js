// public/js/ui/commandDrag.js — 策略指令的「按住拖向干员」会话（official act3 的拖拽施放形态）。
//
// 官方形态：指令图标在效果栏里，**按住**它拖向一名我方干员，拖动中画一条带箭头的绿色光束，
// 悬到合法目标上光束变色 + 目标高亮，松开即施放；松开在空处 = 取消。
//
// 本模块只做会话状态机（纯逻辑，不碰 DOM 事件）：谁开始、移到哪、命中谁、结束/取消。
// 指针事件的绑定理所当然留在组件里（它要 pointer capture，而 capture 是元素级的）。
//
// 与官方实现（r3 的 regimenTargetDrag.js）同一套契约：一个 pointer 独占一次会话；
// 命中测试由调用方给（只有它知道哪些 uid 合法）；上下文一旦不可用（换回合 / 换指令 / 不在休整期）就自行结束。

/**
 * @param {{
 *   context: () => ({ enabled: boolean, key: string, targetAt: (x, y) => number|null } | null),
 *   onChange?: (state: any|null) => void,
 *   onCommit?: (uid: number, state: any) => void,
 *   onEnd?: (state: any, reason: string) => void,
 * }} opts
 */
export function createCommandDrag({ context, onChange, onCommit, onEnd } = {}) {
  let session = null;

  const readContext = () => (typeof context === 'function' ? context() : null);
  const isPoint = (v) => Number.isFinite(v?.x) && Number.isFinite(v?.y);
  const snapshot = (s) => ({ pointerId: s.pointerId, origin: s.origin, x: s.x, y: s.y, uid: s.uid });
  /** 会话仍然有效：上下文还在、还是同一条指令。 */
  const usable = (s, c) => !!c?.enabled && c.key === s.key;
  // 命中：COMMON_CHESS 给干员 uid，SHOP_SLOT 给槽位下标，MAP_TILE 给行（组件自己判格）——
  // 统一成一个整数，三种形态共用同一条会话机。
  const hitAt = (c, x, y) => {
    const v = typeof c?.targetAt === 'function' ? c.targetAt(x, y) : null;
    return Number.isInteger(v) ? v : null;
  };
  const publish = () => onChange?.(session ? snapshot(session) : null);

  function end(reason) {
    if (!session) return null;
    const ended = snapshot(session);
    session = null;
    publish();
    onEnd?.(ended, reason);
    return ended;
  }

  /** 开始一次会话（pointerdown 命中指令图标）。 */
  function start(input) {
    if (session || input?.pointerId == null || !isPoint(input)) return false;
    const c = readContext();
    if (!c?.enabled) return false;
    session = {
      pointerId: input.pointerId,
      origin: input.origin && typeof input.origin === 'object' ? { ...input.origin } : { x: input.x, y: input.y },
      x: input.x, y: input.y,
      uid: hitAt(c, input.x, input.y),
      key: c.key,
    };
    publish();
    return true;
  }

  function move(input) {
    if (!session || input?.pointerId !== session.pointerId) return false;
    const c = readContext();
    if (!usable(session, c)) { end('context'); return false; }
    if (!isPoint(input)) return false;
    session.x = input.x;
    session.y = input.y;
    session.uid = hitAt(c, input.x, input.y);
    publish();
    return true;
  }

  /** 松开：命中合法目标就施放，否则按取消处理。 */
  function finish(input) {
    if (!session || input?.pointerId !== session.pointerId) return false;
    const c = readContext();
    if (!usable(session, c)) { end('context'); return false; }
    if (!isPoint(input)) { end('cancel'); return false; }
    session.x = input.x;
    session.y = input.y;
    session.uid = hitAt(c, input.x, input.y);
    const ended = end('finish');
    if (ended.uid == null) return false;
    onCommit?.(ended.uid, ended);
    return true;
  }

  function cancel(reason = 'cancel') { return !!end(reason); }
  const isActive = () => !!session;
  const current = () => (session ? snapshot(session) : null);

  /** 上下文变了（换指令 / 换回合 / 目标集合变化）：重新算一次命中，失效就结束。 */
  function reconcile() {
    if (!session) return false;
    const c = readContext();
    if (!usable(session, c)) { end('context'); return false; }
    session.uid = hitAt(c, session.x, session.y);
    publish();
    return true;
  }

  // 对外 API。`session` 是 commandButton 一直在调的名字（它取会话快照来读列号 / 判形态）；
  // 这里同时留 `current` 作别名，避免别处按旧名调用。
  return { start, move, finish, cancel, reconcile, isActive, session: current, current,
    /** 用会话此刻的上下文做一次命中测试（组件在 SHOP_SLOT / MAP_TILE 形态下自己判目标时用）。 */
    hitAt: (x, y) => hitAt(readContext(), x, y) };
}
