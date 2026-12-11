// The smallest DOM that can run the graph page's own script.
//
// The page is one self-contained document: markup, stylesheet and script. What the
// tests need to know is what a click does, so this module builds the elements the
// script asks for by id, runs that script in a vm context, and hands back the same
// registry: no parser, no layout, no painting - a canvas context that accepts every
// call and a getBoundingClientRect that always answers the same box. Anything the
// page touches that is not here is a thing the page does not do.

import vm from 'node:vm';

const HTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

function paintingContext() {
  const calls = [];
  const note = (name) => (...args) => { calls.push([name, ...args]); };
  return {
    calls,
    beginPath: note('beginPath'),
    closePath: note('closePath'),
    moveTo: note('moveTo'),
    lineTo: note('lineTo'),
    quadraticCurveTo: note('quadraticCurveTo'),
    arc: note('arc'),
    fill: note('fill'),
    fillRect: note('fillRect'),
    stroke: note('stroke'),
    fillText: note('fillText'),
    setTransform: note('setTransform'),
    setLineDash: note('setLineDash'),
    measureText(text) { return { width: String(text).length * 6 }; },
  };
}

function classListOf(node) {
  const read = () => new Set(String(node.attrs.class || '').split(/\s+/).filter(Boolean));
  const write = (set) => { node.attrs.class = Array.from(set).join(' '); };
  return {
    add(...names) { const set = read(); for (const name of names) set.add(name); write(set); },
    remove(...names) { const set = read(); for (const name of names) set.delete(name); write(set); },
    contains(name) { return read().has(name); },
    toggle(name, force) {
      const set = read();
      const on = force === undefined ? !set.has(name) : Boolean(force);
      if (on) set.add(name); else set.delete(name);
      write(set);
      return on;
    },
  };
}

function makeElement(tag, namespace) {
  const box = { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 };
  const node = {
    tagName: String(tag).toUpperCase(),
    namespaceURI: namespace || HTML_NS,
    attrs: {},
    dataset: {},
    style: {},
    childNodes: [],
    handlers: {},
    hidden: false,
    width: 0,
    height: 0,
    clientWidth: 1200,
    clientHeight: 800,
    value: '',
    appendChild(child) {
      node.childNodes.push(child);
      child.parentNode = node;
      return child;
    },
    removeChild(child) {
      const at = node.childNodes.indexOf(child);
      if (at < 0) throw new Error(`removeChild: ${child.tagName} is not a child`);
      node.childNodes.splice(at, 1);
      child.parentNode = null;
      return child;
    },
    setAttribute(name, value) {
      const text = String(value);
      node.attrs[name] = text;
      if (name.startsWith('data-')) {
        node.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = text;
      }
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(node.attrs, name) ? node.attrs[name] : null;
    },
    addEventListener(type, fn) {
      (node.handlers[type] || (node.handlers[type] = [])).push(fn);
    },
    removeEventListener() {},
    // A click straight to the listeners the page registered, with the parts of an
    // event it reads; an error in a listener is an error in the test, not a swallowed one.
    dispatch(type, event) {
      const base = { currentTarget: node, target: node, stopPropagation() {}, preventDefault() {} };
      for (const fn of node.handlers[type] || []) fn(Object.assign(base, event));
    },
    getContext() {
      return node.ctx || (node.ctx = paintingContext());
    },
    getBoundingClientRect() { return box; },
    setPointerCapture() {},
    closest() { return null; },
  };
  node.classList = classListOf(node);
  Object.defineProperty(node, 'firstChild', { get: () => node.childNodes[0] || null });
  Object.defineProperty(node, 'children', { get: () => node.childNodes.slice() });
  Object.defineProperty(node, 'className', {
    get: () => node.attrs.class || '',
    set: (value) => { node.attrs.class = String(value); },
  });
  Object.defineProperty(node, 'textContent', {
    get: () => (node.childNodes.length
      ? node.childNodes.map((child) => child.textContent).join('')
      : node.text),
    set: (value) => { node.childNodes.length = 0; node.text = String(value); },
  });
  return node;
}

// Load a rendered page: its embedded data feeds the script exactly as the browser
// would feed it, and the page's own script is the code under test.
export function loadPage(html) {
  const data = html.match(/<script type="application\/json" id="data">([\s\S]*?)<\/script>/);
  if (!data) throw new Error('the page carries no data block');
  const script = html.slice(html.lastIndexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'));
  if (!script.includes('function select(')) throw new Error('the page carries no script');

  const registry = new Map();
  const add = (id, tag = 'div', namespace) => {
    const node = makeElement(tag, namespace);
    registry.set(id, node);
    return node;
  };

  const svg = add('svg', 'svg', SVG_NS);
  const vp = add('vp', 'g', SVG_NS);
  const defs = add('defs', 'defs', SVG_NS);
  svg.appendChild(defs);
  svg.appendChild(vp);
  add('gl', 'canvas');
  for (const id of ['stage', 'tip', 'panel', 'note', 'caption', 'blank', 'ptitle', 'ppath', 'pce', 'pca', 'pout', 'pin', 'pmore', 'report']) {
    add(id);
  }
  for (const id of ['back', 'onlyBad', 'fit', 'reset', 'reportTab']) add(id, 'button');
  add('q', 'input');
  add('data', 'script').textContent = data[1];

  const tabs = ['areas', 'modules', 'modfiles', 'tangle', 'files', 'cycles'].map((view) => {
    const tab = makeElement('button');
    tab.setAttribute('data-view', view);
    return tab;
  });

  const document = {
    documentElement: svg,
    getElementById(id) { return registry.get(id) || null; },
    createElement(tag) { return makeElement(tag, HTML_NS); },
    createElementNS(namespace, tag) { return makeElement(tag, namespace); },
    createTextNode(text) {
      const node = makeElement('#text', HTML_NS);
      node.textContent = text;
      return node;
    },
    querySelectorAll(selector) { return selector === '[data-view]' ? tabs.slice() : []; },
    addEventListener() {},
  };
  const window = { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };

  vm.runInNewContext(script, { document, window, console }, { filename: 'graph.html' });

  return {
    document,
    window,
    clickTab(view) {
      const tab = tabs.find((candidate) => candidate.getAttribute('data-view') === view);
      if (!tab) throw new Error(`no tab for ${view}`);
      tab.dispatch('click');
    },
    clickNode(id) {
      const found = [];
      const walk = (node) => {
        if (node.attrs && node.attrs['data-id'] === String(id)) found.push(node);
        node.childNodes.forEach(walk);
      };
      walk(vp);
      if (found.length !== 1) throw new Error(`expected one node for id ${id}, found ${found.length}`);
      found[0].dispatch('click');
    },
  };
}
