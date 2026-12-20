import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  captureLiveScreenSnapshot,
  executeUniversalUiSteps,
  clearScannedElementRegistry,
} from './universalDomAgent';
import { buildGemini4LiveConfig } from '../../server/liveTools';

/**
 * Lightweight, zero-dependency synthetic DOM harness for testing universalDomAgent
 * deterministically under Node's built-in test runner (`npx --yes tsx --test`).
 */
class SyntheticEvent {
  public readonly type: string;
  public readonly bubbles: boolean;
  public readonly cancelable: boolean;
  public defaultPrevented = false;
  public readonly key?: string;
  public readonly data?: string | null;
  public target: FakeElement | null = null;

  constructor(
    type: string,
    init?: { bubbles?: boolean; cancelable?: boolean; key?: string; data?: string | null }
  ) {
    this.type = type;
    this.bubbles = Boolean(init?.bubbles);
    this.cancelable = Boolean(init?.cancelable);
    this.key = init?.key;
    this.data = init?.data;
  }

  preventDefault(): void {
    if (this.cancelable) this.defaultPrevented = true;
  }
}

class FakeElement {
  public readonly tagName: string;
  public parentElement: FakeElement | null = null;
  public children: FakeElement[] = [];
  public attrs = new Map<string, string>();
  public isConnected = true;
  public hidden = false;
  public disabled = false;
  public readOnly = false;
  public checked = false;
  public scrollTop = 0;
  public scrollHeight = 1200;
  public rect = { left: 100, top: 100, width: 140, height: 36 };
  public ownerDocument: FakeDocument;
  public _value = '';
  public _text = '';
  public _events: string[] = [];
  public _listeners = new Map<string, Array<(ev: SyntheticEvent) => void>>();
  public _clickHandler: (() => void) | null = null;
  public classList: {
    _set: Set<string>;
    add: (...cls: string[]) => void;
    remove: (...cls: string[]) => void;
    contains: (c: string) => boolean;
  };

  constructor(tag: string, doc: FakeDocument, attrs: Record<string, string> = {}, text = '') {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this._text = text;
    for (const [k, v] of Object.entries(attrs)) {
      this.attrs.set(k, v);
      if (k === 'disabled') this.disabled = true;
      if (k === 'readonly') this.readOnly = true;
    }
    const clsSet = new Set<string>();
    this.classList = {
      _set: clsSet,
      add: (...cls: string[]) => cls.forEach((c) => clsSet.add(c)),
      remove: (...cls: string[]) => cls.forEach((c) => clsSet.delete(c)),
      contains: (c: string) => clsSet.has(c),
    };
  }

  get value(): string {
    return this._value;
  }

  set value(v: string) {
    this._value = String(v);
  }

  get type(): string {
    return (this.attrs.get('type') || 'text').toLowerCase();
  }

  get textContent(): string {
    if (this.children.length === 0) return this._text;
    return [this._text, ...this.children.map((c) => c.textContent)].filter(Boolean).join(' ');
  }

  set textContent(v: string) {
    this._text = v;
  }

  get innerText(): string {
    return this.textContent;
  }

  get options(): FakeElement[] {
    return this.children.filter((c) => c.tagName === 'OPTION');
  }

  get selectedIndex(): number {
    const idx = this.options.findIndex((o) => o.value === this._value);
    return idx >= 0 ? idx : 0;
  }

  appendChild(child: FakeElement): FakeElement {
    child.parentElement = this;
    child.isConnected = this.isConnected;
    this.children.push(child);
    return child;
  }

  remove(): void {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
    this.isConnected = false;
  }

  getAttribute(name: string): string | null {
    return this.attrs.has(name) ? this.attrs.get(name)! : null;
  }

  setAttribute(name: string, val: string): void {
    this.attrs.set(name, val);
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  getBoundingClientRect() {
    return this.rect;
  }

  scrollIntoView(): void {
    // no-op
  }

  focus(): void {
    this.ownerDocument.activeElement = this;
  }

  click(): void {
    this._events.push('click');
    if (this.tagName === 'INPUT' && this.type === 'checkbox') {
      this.checked = !this.checked;
    }
    this._clickHandler?.();
    this.dispatchEvent(new SyntheticEvent('click', { bubbles: true }));
  }

  addEventListener(type: string, cb: (ev: SyntheticEvent) => void): void {
    const list = this._listeners.get(type) || [];
    list.push(cb);
    this._listeners.set(type, list);
  }

  dispatchEvent(ev: SyntheticEvent): boolean {
    this._events.push(ev.type);
    ev.target = this;
    const list = this._listeners.get(ev.type) || [];
    for (const cb of list) cb(ev);
    return !ev.defaultPrevented;
  }

  contains(other: FakeElement | null): boolean {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  matchesSelector(single: string): boolean {
    const s = single.trim();
    if (!s) return false;
    if (s.includes(' ')) {
      const parts = s.split(/\s+/);
      const tail = parts[parts.length - 1];
      const ancestorSel = parts.slice(0, -1).join(' ');
      if (!this.matchesSelector(tail)) return false;
      return Boolean(this.parentElement?.closest(ancestorSel));
    }
    const attrEq = s.match(/^([a-zA-Z0-9_-]*)\[([a-zA-Z0-9_-]+)="([^"]*)"\]$/);
    if (attrEq) {
      const [, tag, attr, val] = attrEq;
      if (tag && this.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      return this.getAttribute(attr) === val;
    }
    const attrHas = s.match(/^([a-zA-Z0-9_-]*)\[([a-zA-Z0-9_-]+)\]$/);
    if (attrHas) {
      const [, tag, attr] = attrHas;
      if (tag && this.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      return this.hasAttribute(attr);
    }
    return this.tagName.toLowerCase() === s.toLowerCase();
  }

  matches(selectorList: string): boolean {
    return selectorList.split(',').some((s) => this.matchesSelector(s));
  }

  closest(selectorList: string): FakeElement | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.matches(selectorList)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selectorList: string): FakeElement[] {
    const out: FakeElement[] = [];
    const walk = (node: FakeElement) => {
      for (const child of node.children) {
        if (child.matches(selectorList)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selectorList: string): FakeElement | null {
    return this.querySelectorAll(selectorList)[0] || null;
  }

  cloneNode(deep?: boolean): FakeElement {
    const cloned = new FakeElement(this.tagName, this.ownerDocument, Object.fromEntries(this.attrs), this._text);
    if (deep) {
      for (const c of this.children) cloned.appendChild(c.cloneNode(true));
    }
    return cloned;
  }
}

class FakeDocument {
  public title = 'Wings Enterprises ERP';
  public body: FakeElement;
  public documentElement: { scrollHeight: number } = { scrollHeight: 2400 };
  public activeElement: FakeElement | null = null;
  public defaultView: Record<string, unknown>;

  constructor() {
    this.body = new FakeElement('body', this);
    this.defaultView = {
      Event: SyntheticEvent,
      InputEvent: SyntheticEvent,
      KeyboardEvent: SyntheticEvent,
      HTMLInputElement: { prototype: FakeElement.prototype },
      HTMLTextAreaElement: { prototype: FakeElement.prototype },
      HTMLSelectElement: { prototype: FakeElement.prototype },
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
      scrollTo: () => {},
      scrollBy: () => {},
    };
  }

  createElement(tag: string, attrs: Record<string, string> = {}, text = ''): FakeElement {
    return new FakeElement(tag, this, attrs, text);
  }

  querySelectorAll(sel: string): FakeElement[] {
    return this.body.querySelectorAll(sel);
  }

  querySelector(sel: string): FakeElement | null {
    return this.body.querySelector(sel);
  }

  getElementById(id: string): FakeElement | null {
    return this.body.querySelector(`[id="${id}"]`);
  }
}

describe('Universal Screen-Aware UI Agent (universalDomAgent.ts)', () => {
  it('captures live screen snapshot with accurate label resolution, modal prioritization, sensitive masking, and AI overlay exclusion', () => {
    clearScannedElementRegistry();
    const doc = new FakeDocument();

    // 1. Navigation control (lowest bucket priority)
    const nav = doc.createElement('nav');
    const navCatalogBtn = doc.createElement('button', {}, 'Catalog');
    nav.appendChild(navCatalogBtn);
    doc.body.appendChild(nav);

    // 2. Main workspace controls with varied labeling strategies
    const main = doc.createElement('main');
    main.appendChild(doc.createElement('h1', {}, 'Quotation Builder'));

    // Explicit <label for="cust-email">
    const emailLabel = doc.createElement('label', { for: 'cust-email' }, 'Customer Email');
    const emailInput = doc.createElement('input', { id: 'cust-email', type: 'email' });
    emailInput.value = 'buyer@kelani.lk';
    main.appendChild(emailLabel);
    main.appendChild(emailInput);

    // Wrapping <label>
    const wrapLabel = doc.createElement('label', {}, 'Discount Percent');
    const discountInput = doc.createElement('input', { type: 'number' });
    discountInput.value = '5';
    wrapLabel.appendChild(discountInput);
    main.appendChild(wrapLabel);

    // aria-label & placeholder
    const searchInput = doc.createElement('input', {
      type: 'text',
      placeholder: 'Search catalog SKU',
    });
    main.appendChild(searchInput);

    // Sensitive API key / password input -> MUST be masked!
    const apiKeyInput = doc.createElement('input', {
      type: 'password',
      'aria-label': 'Gemini API Key',
    });
    apiKeyInput.value = 'AIzaSuperSecretKey12345';
    main.appendChild(apiKeyInput);

    // Hidden / zero-size element -> excluded
    const hiddenBtn = doc.createElement('button', {}, 'Hidden Button');
    hiddenBtn.rect = { left: 0, top: 0, width: 0, height: 0 };
    main.appendChild(hiddenBtn);

    doc.body.appendChild(main);

    // 3. Open modal dialog -> MUST be prioritized FIRST (`e1`)!
    const modal = doc.createElement('div', { role: 'dialog', 'aria-modal': 'true' });
    modal.appendChild(doc.createElement('h2', {}, 'Export PDF Configuration'));
    const confirmExportBtn = doc.createElement('button', { 'aria-label': 'Download PDF Now' }, 'Download');
    modal.appendChild(confirmExportBtn);
    doc.body.appendChild(modal);

    // 4. AI Assistant's own drawer -> MUST be completely excluded!
    const aiDrawer = doc.createElement('aside', { 'data-ai-overlay-root': 'true' });
    aiDrawer.appendChild(doc.createElement('button', {}, 'AI Secret Internal Button'));
    doc.body.appendChild(aiDrawer);

    const snapshot = captureLiveScreenSnapshot({
      rootDocument: doc as unknown as Document,
      hoveredElement: searchInput as unknown as Element,
    });

    assert.equal(snapshot.openModalTitle, 'Export PDF Configuration');
    assert.equal(snapshot.activeHeading, 'Quotation Builder');

    // Modal button must be e1 (prioritized ahead of main and nav)
    assert.equal(snapshot.elements[0].id, 'e1');
    assert.equal(snapshot.elements[0].bucket, 'modal');
    assert.equal(snapshot.elements[0].label, 'Download PDF Now');

    // Label resolution checks
    const labels = snapshot.elements.map((e) => e.label);
    assert.ok(labels.includes('Customer Email'));
    assert.ok(labels.includes('Discount Percent'));
    assert.ok(labels.includes('Search catalog SKU'));
    assert.ok(labels.includes('Catalog'));

    // Exclusion checks
    assert.ok(!snapshot.text.includes('AI Secret Internal Button'));
    assert.ok(!snapshot.text.includes('Hidden Button'));

    // Sensitive credential masking check
    assert.ok(!snapshot.text.includes('AIzaSuperSecretKey12345'));
    assert.ok(snapshot.text.includes('"[masked]"'));

    // Hovered element detected
    assert.ok(snapshot.hoveredElementId !== null);
  });

  it('executes `type` with native value setter, fires input/change events, and fails cleanly on readOnly or missing elements', async () => {
    clearScannedElementRegistry();
    const doc = new FakeDocument();
    const main = doc.createElement('main');

    let reactControlledValue = '';
    const nameInput = doc.createElement('input', { 'aria-label': 'Client Name', type: 'text' });
    nameInput.addEventListener('input', (ev) => {
      reactControlledValue = (ev.target as FakeElement).value;
    });
    main.appendChild(nameInput);

    const lockedInput = doc.createElement('input', {
      'aria-label': 'Quote Number',
      readonly: 'true',
    });
    lockedInput.value = 'WE-2026-0001';
    main.appendChild(lockedInput);

    doc.body.appendChild(main);

    const snap = captureLiveScreenSnapshot({ rootDocument: doc as unknown as Document });
    const nameId = snap.elements.find((e) => e.label === 'Client Name')!.id;
    const lockedId = snap.elements.find((e) => e.label === 'Quote Number')!.id;

    const result = await executeUniversalUiSteps(
      [
        { action: 'type', elementId: nameId, text: 'Oceanic Gloves Ltd', clearFirst: true },
        { action: 'type', elementId: lockedId, text: 'WE-9999' },
        { action: 'type', elementId: 'e999', text: 'Missing' },
      ],
      {
        rootDocument: doc as unknown as Document,
        settleMs: 0,
        glideMs: 0,
      }
    );

    assert.equal(result.results.length, 3);

    // Step 1: controlled input updated and events dispatched
    assert.equal(result.results[0].ok, true);
    assert.equal(nameInput.value, 'Oceanic Gloves Ltd');
    assert.equal(reactControlledValue, 'Oceanic Gloves Ltd');
    assert.ok(nameInput._events.includes('input'));
    assert.ok(nameInput._events.includes('change'));

    // Step 2: readOnly input rejected honestly
    assert.equal(result.results[1].ok, false);
    assert.match(result.results[1].error || '', /read-only/i);

    // Step 3: missing element rejected honestly
    assert.equal(result.results[2].ok, false);
    assert.match(result.results[2].error || '', /not found/i);

    // Overall execution result must be false because 2 steps failed
    assert.equal(result.ok, false);
  });

  it('executes `select` on native <select> and custom React dropdowns, and returns ok:false when an option is missing', async () => {
    clearScannedElementRegistry();
    const doc = new FakeDocument();
    const main = doc.createElement('main');

    // 1. Native <select>
    const currencySelect = doc.createElement('select', { 'aria-label': 'Currency' });
    const optLkr = doc.createElement('option', {}, 'Sri Lankan Rupee (LKR)');
    optLkr.value = 'LKR';
    const optUsd = doc.createElement('option', {}, 'US Dollar (USD)');
    optUsd.value = 'USD';
    currencySelect.appendChild(optLkr);
    currencySelect.appendChild(optUsd);
    currencySelect.value = 'LKR';
    main.appendChild(currencySelect);

    // 2. Custom React combobox/dropdown trigger that opens a [role="listbox"] menu on click
    let selectedPreset = 'Standard';
    const customTrigger = doc.createElement(
      'button',
      { role: 'combobox', 'aria-label': 'A4 Preset' },
      'Standard'
    );
    customTrigger._clickHandler = () => {
      const listbox = doc.createElement('div', { role: 'listbox' });
      const opt1 = doc.createElement('button', { role: 'option' }, 'Wings Official Letterhead');
      opt1._clickHandler = () => {
        selectedPreset = 'Wings Official Letterhead';
        listbox.remove();
      };
      listbox.appendChild(opt1);
      doc.body.appendChild(listbox);
    };
    main.appendChild(customTrigger);
    doc.body.appendChild(main);

    const snap = captureLiveScreenSnapshot({ rootDocument: doc as unknown as Document });
    const currencyId = snap.elements.find((e) => e.label === 'Currency')!.id;
    const presetId = snap.elements.find((e) => e.label === 'A4 Preset')!.id;

    const res = await executeUniversalUiSteps(
      [
        { action: 'select', elementId: currencyId, optionText: 'USD' },
        { action: 'select', elementId: presetId, optionText: 'Wings Official Letterhead' },
        { action: 'select', elementId: currencyId, optionText: 'Bitcoin (BTC)' },
      ],
      {
        rootDocument: doc as unknown as Document,
        settleMs: 0,
        glideMs: 0,
        dropdownOpenMs: 0,
      }
    );

    // Native select matched USD
    assert.equal(res.results[0].ok, true);
    assert.equal(currencySelect.value, 'USD');
    assert.ok(currencySelect._events.includes('change'));

    // Custom dropdown opened and clicked matching option
    assert.equal(res.results[1].ok, true);
    assert.equal(selectedPreset, 'Wings Official Letterhead');

    // Non-existent option returned ok:false cleanly
    assert.equal(res.results[2].ok, false);
    assert.match(res.results[2].error || '', /not found/i);
  });

  it('STRICTLY guarantees Public QR Portal Live sessions NEVER receive `control_ui` or any screen-control tool', () => {
    const publicConfig = buildGemini4LiveConfig({
      mode: 'public',
      systemInstruction: 'Public read-only quote assistant',
    });
    assert.equal(publicConfig.tools, undefined);
    assert.equal('tools' in publicConfig, false);

    const workspaceConfig = buildGemini4LiveConfig({
      mode: 'workspace',
      systemInstruction: 'Signed-in workspace assistant',
    });
    const names =
      (
        workspaceConfig.tools?.[0] as {
          functionDeclarations?: Array<{ name?: string }>;
        }
      )?.functionDeclarations?.map((d) => d.name) || [];
    assert.ok(names.includes('control_ui'));
  });
});
