import test from 'node:test';
import assert from 'node:assert/strict';
import { installClinicCopyButtons, installClinicScrollspy } from '../lib/clinic-navigation.ts';

function makeElement(attrs = {}, extra = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const classes = new Set();
  const el = {
    attrs: attrMap,
    classes,
    textContent: '',
    innerText: undefined,
    nextElementSibling: null,
    offsetWidth: 48,
    getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
    setAttribute(name, value) { attrMap.set(name, String(value)); },
    removeAttribute(name) { attrMap.delete(name); },
    hasAttribute(name) { return attrMap.has(name); },
    classList: {
      toggle(name, force) {
        if (force === undefined) {
          if (classes.has(name)) { classes.delete(name); return false; }
          classes.add(name); return true;
        }
        if (force) classes.add(name); else classes.delete(name);
        return Boolean(force);
      },
      contains(name) { return classes.has(name); },
    },
    matches() { return false; },
    closest(selector) { return selector === 'button[command^="--copy"]' && attrMap.get('command')?.startsWith('--copy') ? el : null; },
    ...extra,
  };
  return el;
}

test('scrollspy uses native scroll-target-group and syncs aria-current on scrollend', () => {
  const linkCare = makeElement({ href: '#care' });
  const linkFaqs = makeElement({ href: '#faqs' });
  let currentTarget = linkCare;
  const listeners = new Map();

  const view = {
    CSS: { supports: (rule) => rule === 'scroll-target-group: auto' },
  };
  const doc = {
    defaultView: view,
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); },
  };
  const root = {
    ownerDocument: doc,
    querySelectorAll: () => [linkCare, linkFaqs],
    querySelector: (selector) => (selector === '.nav-links a:target-current' ? currentTarget : null),
  };

  const cleanup = installClinicScrollspy(root);
  assert.equal(linkCare.getAttribute('aria-current'), 'true');
  assert.equal(linkFaqs.getAttribute('aria-current'), 'false');

  currentTarget = linkFaqs;
  listeners.get('scrollend')();
  assert.equal(linkCare.getAttribute('aria-current'), 'false');
  assert.equal(linkFaqs.getAttribute('aria-current'), 'true');

  cleanup();
  assert.equal(listeners.size, 0);
});

test('scrollspy falls back to IntersectionObserver when scroll-target-group is unsupported', () => {
  const linkCare = makeElement({ href: '#care' });
  const linkFaqs = makeElement({ href: '#faqs' });
  const sectionCare = makeElement({ id: 'care' });
  const sectionFaqs = makeElement({ id: 'faqs' });
  const sectionsById = new Map([['care', sectionCare], ['faqs', sectionFaqs]]);
  const observers = [];

  class Observer {
    constructor(cb, options) {
      this.cb = cb;
      this.options = options;
      this.observed = [];
      this.disconnected = false;
      observers.push(this);
    }
    observe(target) { this.observed.push(target); }
    disconnect() { this.disconnected = true; }
  }

  const view = {
    CSS: { supports: () => false },
    IntersectionObserver: Observer,
  };
  const doc = {
    defaultView: view,
    getElementById: (id) => sectionsById.get(id) ?? null,
    addEventListener() {},
    removeEventListener() {},
  };
  const root = {
    ownerDocument: doc,
    querySelectorAll: () => [linkCare, linkFaqs],
  };

  const cleanup = installClinicScrollspy(root);
  assert.equal(observers.length, 1);
  assert.deepEqual(observers[0].observed, [sectionCare, sectionFaqs]);
  assert.equal(observers[0].options.rootMargin, '-50% 0px -50% 0px');

  observers[0].cb([{ isIntersecting: true, target: sectionFaqs }]);
  assert.equal(linkCare.classList.contains('target-current'), false);
  assert.equal(linkFaqs.classList.contains('target-current'), true);
  assert.equal(linkCare.getAttribute('aria-current'), 'false');
  assert.equal(linkFaqs.getAttribute('aria-current'), 'true');

  cleanup();
  assert.equal(observers[0].disconnected, true);
});

test('copy button uses capture-phase command event when CommandEvent is supported', async () => {
  const copied = [];
  const tip = makeElement({ role: 'status' });
  const button = makeElement({ command: '--copy', commandfor: 'clinic-address-text' }, { nextElementSibling: tip });
  const target = makeElement({ id: 'clinic-address-text' }, { innerText: '  Alagbaka Extension 2, Akure  ' });
  const listeners = [];

  const view = {
    CommandEvent: function CommandEvent() {},
    navigator: { clipboard: { writeText: async (text) => { copied.push(text); } } },
    requestAnimationFrame: (cb) => cb(),
  };
  const doc = {
    defaultView: view,
    addEventListener(type, fn, capture) { listeners.push({ type, fn, capture }); },
    removeEventListener(type, fn, capture) {
      const idx = listeners.findIndex((item) => item.type === type && item.fn === fn && item.capture === capture);
      if (idx >= 0) listeners.splice(idx, 1);
    },
  };
  const root = {
    ownerDocument: doc,
    contains: (node) => node === button,
  };

  const cleanup = installClinicCopyButtons(root, 50);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].type, 'command');
  assert.equal(listeners[0].capture, true);

  listeners[0].fn({ command: '--copy', source: button, target });
  await Promise.resolve();
  assert.deepEqual(copied, ['Alagbaka Extension 2, Akure']);
  assert.equal(button.hasAttribute('data-copied'), true);
  assert.equal(tip.textContent, 'Copied');

  // Repeat click appends a non-breaking space so VoiceOver re-announces the status.
  listeners[0].fn({ command: '--copy', source: button, target });
  await Promise.resolve();
  assert.equal(tip.textContent, 'Copied\u00A0');

  cleanup();
  assert.equal(listeners.length, 0);
});

test('copy button falls back to click delegation and reports clipboard failure cleanly', async () => {
  const tip = makeElement({ role: 'status' });
  const button = makeElement({ command: '--copy', commandfor: 'clinic-address-text' }, { nextElementSibling: tip });
  const target = makeElement({ id: 'clinic-address-text' }, { innerText: 'Akure Clinic' });
  const listeners = [];

  const view = {
    navigator: { clipboard: { writeText: async () => { throw new Error('denied'); } } },
    requestAnimationFrame: (cb) => cb(),
  };
  const doc = {
    defaultView: view,
    getElementById: (id) => (id === 'clinic-address-text' ? target : null),
    addEventListener(type, fn) { listeners.push({ type, fn }); },
    removeEventListener(type, fn) {
      const idx = listeners.findIndex((item) => item.type === type && item.fn === fn);
      if (idx >= 0) listeners.splice(idx, 1);
    },
  };
  const root = {
    ownerDocument: doc,
    contains: (node) => node === button,
  };

  const cleanup = installClinicCopyButtons(root, 50);
  assert.equal(listeners.length, 1);
  assert.equal(listeners[0].type, 'click');

  listeners[0].fn({ defaultPrevented: false, target: button });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(button.hasAttribute('data-failed'), true);
  assert.equal(button.hasAttribute('data-copied'), false);
  assert.equal(tip.textContent, 'Copy failed');

  cleanup();
  assert.equal(listeners.length, 0);
});
