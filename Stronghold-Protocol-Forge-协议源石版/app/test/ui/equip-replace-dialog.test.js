// ui/equipReplace.js 的「替换装备」对话框必须画得出来。
//
// 回归（业主 2026-11-12「装备同构异形体，莱塔尼亚小鼓出现错误」，截图上是全局错误层「界面发生错误 / Failed to
// execute 'createElementNS' on 'Document': The qualified name provided is empty.」）：模板里曾有一行
//     < 美元 花括号 里面是 JS 注释加一个空串 / 右花括号 >
// 想当注释用。它**不是注释**：htm 的「< + 美元 + 花括号」是「动态标签名」，那一行的标签名就是空串，Preact 10.29
// 建节点时走 document.createElementNS(ns, '') ⇒ 浏览器抛上面那句，整块界面被全局错误层接住（装备满格时会弹这个
// 对话框，所以「装备 变形同构体 + 莱塔尼亚小鼓」必崩）。
//
// 这个用例把同一件事钉在 Node 里：装一个和 Chrome 行为一样的 document（createElementNS 遇空名字就抛），把**真正的**
// EquipReplaceDialog 渲染一遍。模板里再出现空标签名，它就红。
import test from 'node:test';
import assert from 'node:assert/strict';

/** A node good enough for Preact's DOM diff (attributes / style / children / events). */
class ShimNode {
  constructor(tag, type = 1) {
    this.nodeName = String(tag).toUpperCase();
    this.localName = String(tag);
    this.nodeType = type;
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = [];
    this.style = { setProperty() {}, removeProperty() {}, cssText: '' };
    this.dataset = {};
    this.l = {};
    this.className = '';
    this.textContent = '';
    this.data = '';
  }
  get firstChild() { return this.childNodes[0] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i < 0 ? null : this.parentNode.childNodes[i + 1] || null;
  }
  appendChild(n) { return this.insertBefore(n, null); }
  insertBefore(n, ref) {
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n);
    n.parentNode = this;
    return n;
  }
  replaceChild(n, old) {
    const i = this.childNodes.indexOf(old);
    if (i >= 0) { this.childNodes[i] = n; n.parentNode = this; }
    return old;
  }
  removeChild(n) {
    const i = this.childNodes.indexOf(n);
    if (i >= 0) this.childNodes.splice(i, 1);
    n.parentNode = null;
    return n;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(k, v) {
    const key = String(k);
    this.attributes.push({ name: key, value: String(v) });
    if (key === 'class') this.className = String(v);
  }
  getAttribute(k) { const a = this.attributes.find((x) => x.name === k); return a ? a.value : null; }
  removeAttribute(k) { this.attributes = this.attributes.filter((x) => x.name !== k); }
  hasAttribute(k) { return this.attributes.some((x) => x.name === k); }
  addEventListener() {}
  removeEventListener() {}
  focus() {}
  blur() {}
  click() {}
  getBoundingClientRect() { return { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 }; }
  getClientRects() { return [this.getBoundingClientRect()]; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return null; }
  contains() { return false; }
  scrollTo() {}
}

/** The globals Preact + the design system touch; createElementNS throws exactly as Chrome does on an empty name. */
function installDom() {
  const body = new ShimNode('body');
  globalThis.document = {
    documentElement: body,
    body,
    head: new ShimNode('head'),
    nodeType: 9,
    createElement: (tag) => new ShimNode(tag),
    createElementNS: (_ns, tag) => {
      if (!tag) throw new Error("Failed to execute 'createElementNS' on 'Document': The qualified name provided is empty.");
      return new ShimNode(tag);
    },
    createTextNode: (t) => { const n = new ShimNode('#text', 3); n.data = String(t); return n; },
    createComment: () => new ShimNode('#comment', 8),
    createDocumentFragment: () => new ShimNode('#fragment', 11),
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, getElementById() { return null; },
  };
  globalThis.Node = ShimNode;
  globalThis.HTMLElement = ShimNode;
  globalThis.SVGElement = ShimNode;
  globalThis.window = globalThis;
  globalThis.location = { href: 'http://localhost/', origin: 'http://localhost', search: '', pathname: '/' };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};
  // No-op frame: the assertions are about the synchronous first paint, and a queued effect would only leave timers behind.
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '', fontSize: '100px', width: '0px', height: '0px' });
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  globalThis.Image = class { constructor() { this.onload = null; this.onerror = null; } set src(_v) {} };
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => '' });
}

/** Every character under the node, in document order. */
function textOf(n) {
  if (n == null) return '';
  if (n.nodeType === 3) return n.data;
  return (n.childNodes || []).map(textOf).join('');
}

installDom();
const { render, h } = await import('../../public/vendor/preact.module.js');
const { EquipReplaceDialog, replaceRequest } = await import('../../public/js/ui/equipReplace.js');

/** 变形同构体 + 莱塔尼亚小鼓 的装备满格现场（业主截图那一幕）：两格已满、第三件进来 ⇒ 弹替换对话框。 */
const REQUEST = {
  targetUid: 12,
  targetId: 'chess_char_4_72_a',
  targetName: '测试干员',
  targetRec: null,
  golden: false,
  item: { uid: 903, id: 'chess_item_4_16_e_a', name: '莱塔尼亚小鼓' },
  options: [
    { uid: 901, id: 'chess_item_6_05_e_a', name: '变形同构体' },
    { uid: 902, id: 'chess_item_1_01_e_a', name: '维式重锤' },
  ],
  used: 2,
  cap: 2,
};

test('替换装备对话框能渲染：模板里没有空的标签名（createElementNS 收到空串）', () => {
  const host = new ShimNode('div');
  render(h(EquipReplaceDialog, { request: REQUEST, onConfirm: () => {}, onCancel: () => {} }), host);
  const text = textOf(host).replace(/\s+/g, ' ');
  assert.match(text, /装备栏已满（2\/2）/, '对话框正文（含 used/cap）画出来了');
  assert.match(text, /莱塔尼亚小鼓/, '进来的是那件装备');
  assert.match(text, /变形同构体/, '被替换的选项里有变形同构体');
  render(null, host);
});

test('replaceRequest 把「已满」的分子/分母按这名干员自己的上限算好（暴躁铁皮 = 4）', () => {
  const rec = (id) => ({ id });
  const pieces = new Map([
    [903, { piece: { kind: 'item', uid: 903, id: 'chess_item_4_16_e_a' } }],
    [12, {
      piece: {
        kind: 'chess', uid: 12, id: 'chess_char_618_acrbot',
        items: [{ uid: 901, id: 'chess_item_6_05_e_a' }, { uid: 902, id: 'chess_item_1_01_e_a' }],
      },
    }],
  ]);
  const ctx = { pieces, equipCap: 2, capOf: () => 4, getItem: rec };
  const req = replaceRequest(ctx, { t: 'g.equip', confirmReplace: true, fields: { itemUid: 903, targetUid: 12 } }, () => null, rec);
  assert.equal(req.used, 2);
  assert.equal(req.cap, 4, '暴躁铁皮的 4 格，不是数据里那个 2');
});
