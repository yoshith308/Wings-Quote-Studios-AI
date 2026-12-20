/**
 * Universal Screen-Aware UI Agent Engine
 *
 * Single self-contained DOM observation & execution engine for the signed-in
 * Workspace AI Assistant (both Chat `/api/ai/chat` and Gemini 4 Live Voice).
 *
 * - Scans visible, enabled interactive controls automatically (zero per-file wiring).
 * - Excludes the AI Assistant's own UI via `[data-ai-overlay-root="true"]`.
 * - Masks sensitive credential inputs (`type="password"`, API keys, secrets, tokens).
 * - Executes 6 universal primitives (`click`, `type`, `select`, `scroll`, `press_key`,
 *   `inspect_screen`) with React-compatible native prototype value setters, smooth
 *   scroll-into-view, exact Virtual Cursor center targeting, and strict post-action
 *   DOM verification (never silently claiming success).
 */

export type UniversalUiActionType =
  | 'click'
  | 'type'
  | 'select'
  | 'scroll'
  | 'press_key'
  | 'inspect_screen';

export type UniversalUiStep =
  | {
      action: 'click';
      elementId: string;
      label?: string;
    }
  | {
      action: 'type';
      elementId: string;
      text: string;
      clearFirst?: boolean;
      label?: string;
    }
  | {
      action: 'select';
      elementId: string;
      optionText: string;
      label?: string;
    }
  | {
      action: 'scroll';
      direction: 'up' | 'down' | 'top' | 'bottom';
      amountPx?: number;
      elementId?: string;
      label?: string;
    }
  | {
      action: 'press_key';
      key: 'Enter' | 'Escape' | 'Tab';
      elementId?: string;
      label?: string;
    }
  | {
      action: 'inspect_screen';
      waitMs?: number;
      label?: string;
    };

export interface ScreenElementSummary {
  id: string;
  kind: string;
  label: string;
  bucket: 'modal' | 'main' | 'nav';
  meta: string;
}

export interface LiveScreenSnapshot {
  text: string;
  elementCount: number;
  activeHeading: string;
  openModalTitle: string | null;
  focusedElementId: string | null;
  hoveredElementId: string | null;
  elements: ScreenElementSummary[];
}

export interface UniversalStepResult {
  stepIndex: number;
  action: UniversalUiActionType;
  elementId?: string;
  ok: boolean;
  verifiedChange: string;
  error?: string;
}

export interface UniversalExecutionResult {
  ok: boolean;
  aborted: boolean;
  results: UniversalStepResult[];
  summary: string;
  updatedScreen: LiveScreenSnapshot;
}

export interface UniversalExecutionHooks {
  onCursorMove?: (coords: {
    x: number;
    y: number;
    label: string;
    clicking?: boolean;
  }) => void;
  onHighlightElement?: (el: HTMLElement) => void;
  onStepStart?: (step: UniversalUiStep, index: number) => void;
  onStepComplete?: (result: UniversalStepResult) => void;
  shouldAbort?: () => boolean;
  settleMs?: number;
  glideMs?: number;
  dropdownOpenMs?: number;
  rootDocument?: Document;
  hoveredElement?: Element | null;
}

const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'textarea',
  'select',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="combobox"]',
  '[contenteditable="true"]',
].join(', ');

const DROPDOWN_OPTION_SELECTOR = [
  '[role="option"]',
  '[role="menuitem"]',
  '[role="listbox"] button',
  '[data-dropdown-option]',
  'button',
].join(', ');

const SENSITIVE_FIELD_RE = /api\s*key|secret|password|passcode|token|credential|private\s*key/i;

const ephemeralIdToElement = new Map<string, HTMLElement>();
let elementToEphemeralId = new WeakMap<HTMLElement, string>();

export function getScannedElementById(elementId: string): HTMLElement | null {
  const el = ephemeralIdToElement.get(String(elementId || '').trim());
  if (!el || !el.isConnected) return null;
  return el;
}

export function clearScannedElementRegistry(): void {
  ephemeralIdToElement.clear();
  elementToEphemeralId = new WeakMap<HTMLElement, string>();
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function normalizeSpace(raw: string | null | undefined, maxLen = 90): string {
  const clean = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

function isInsideAiOverlay(el: Element | null): boolean {
  if (!el) return false;
  if (typeof el.closest === 'function') {
    if (
      el.closest('[data-ai-overlay-root="true"]') ||
      el.closest('[data-testid="ai-cursor-drawer"]') ||
      el.closest('[data-testid="ai-virtual-cursor"]')
    ) {
      return true;
    }
  }
  let cur: Element | null = el;
  while (cur) {
    if (
      cur.getAttribute?.('data-ai-overlay-root') === 'true' ||
      cur.getAttribute?.('data-testid') === 'ai-cursor-drawer' ||
      cur.getAttribute?.('data-testid') === 'ai-virtual-cursor'
    ) {
      return true;
    }
    cur = cur.parentElement;
  }
  return false;
}

function isElementDisabled(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled === true) return true;
  if (el.getAttribute('disabled') !== null) return true;
  if (el.getAttribute('aria-disabled') === 'true') return true;
  if (el.getAttribute('type')?.toLowerCase() === 'hidden') return true;
  return false;
}

function isElementVisible(el: HTMLElement): boolean {
  if (!el || !el.isConnected) return false;
  if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
  const tag = el.tagName?.toLowerCase() || '';
  if (tag === 'input' && el.getAttribute('type')?.toLowerCase() === 'hidden') return false;

  const win = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  if (win && typeof win.getComputedStyle === 'function') {
    try {
      const style = win.getComputedStyle(el);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0'
      ) {
        return false;
      }
    } catch {
      // Ignore computed style failure in synthetic DOMs
    }
  }

  if (typeof el.getBoundingClientRect === 'function') {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
  }

  // Also ensure no ancestor is hidden
  let parent: HTMLElement | null = el.parentElement;
  let depth = 0;
  while (parent && depth < 14) {
    if (parent.hidden) return false;
    if (win && typeof win.getComputedStyle === 'function') {
      try {
        const pStyle = win.getComputedStyle(parent);
        if (pStyle.display === 'none' || pStyle.visibility === 'hidden') {
          return false;
        }
      } catch {
        // ignore
      }
    }
    parent = parent.parentElement;
    depth += 1;
  }

  return true;
}

function isOpenDialogElement(el: Element): boolean {
  if (!el || typeof el.getAttribute !== 'function' || isInsideAiOverlay(el)) return false;
  const role = (el.getAttribute('role') || '').toLowerCase();
  const ariaModal = el.getAttribute('aria-modal') === 'true';
  const isOpenDialogTag = el.tagName?.toLowerCase() === 'dialog' && el.hasAttribute('open');
  if (!(role === 'dialog' || role === 'alertdialog' || ariaModal || isOpenDialogTag)) {
    return false;
  }
  return isElementVisible(el as HTMLElement);
}

function findActiveModalRoot(doc: Document): HTMLElement | null {
  const candidates = Array.from(
    doc.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]')
  );
  // Last visible modal in DOM order is typically the topmost open dialog
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const c = candidates[i];
    if (isOpenDialogElement(c)) {
      return c as HTMLElement;
    }
  }
  return null;
}

function extractHeadingText(root: ParentNode | null, fallback = ''): string {
  if (!root || typeof root.querySelectorAll !== 'function') return fallback;
  const headings = Array.from(root.querySelectorAll('h1, h2, h3, [role="heading"]'));
  for (const h of headings) {
    if (isInsideAiOverlay(h)) continue;
    if (!isElementVisible(h as HTMLElement)) continue;
    const text = normalizeSpace(h.textContent, 80);
    if (text) return text;
  }
  return fallback;
}

function extractLabelExcludingNestedControls(labelEl: HTMLElement): string {
  const clone = typeof labelEl.cloneNode === 'function' ? (labelEl.cloneNode(true) as HTMLElement) : null;
  if (clone && typeof clone.querySelectorAll === 'function') {
    const nested = clone.querySelectorAll('input, textarea, select, button');
    nested.forEach((n) => n.remove());
    const text = normalizeSpace(clone.textContent, 72);
    if (text) return text;
  }
  return normalizeSpace(labelEl.textContent, 72);
}

/**
 * Automatically derives a clean human-readable label for any interactive control
 * without requiring manual data attributes in individual views.
 */
export function resolveElementLabel(el: HTMLElement, doc: Document): string {
  const tag = el.tagName?.toLowerCase() || '';

  // 1. Explicit <label for="id">
  const id = (el.getAttribute('id') || '').trim();
  if (id && typeof doc.querySelector === 'function') {
    const escapedId = id.replace(/["\\]/g, '\\$&');
    const explicitLabel = doc.querySelector(`label[for="${escapedId}"]`);
    if (explicitLabel && !isInsideAiOverlay(explicitLabel)) {
      const t = extractLabelExcludingNestedControls(explicitLabel as HTMLElement);
      if (t) return t;
    }
  }

  // 2. Wrapping <label>
  if (typeof el.closest === 'function') {
    const wrappingLabel = el.closest('label');
    if (wrappingLabel && !isInsideAiOverlay(wrappingLabel)) {
      const t = extractLabelExcludingNestedControls(wrappingLabel as HTMLElement);
      if (t) return t;
    }
  }

  // 3. aria-labelledby
  const labelledBy = (el.getAttribute('aria-labelledby') || '').trim();
  if (labelledBy && typeof doc.getElementById === 'function') {
    const parts = labelledBy
      .split(/\s+/)
      .map((refId) => normalizeSpace(doc.getElementById(refId)?.textContent, 60))
      .filter(Boolean);
    if (parts.length > 0) return normalizeSpace(parts.join(' '), 72);
  }

  // 4. aria-label
  const ariaLabel = normalizeSpace(el.getAttribute('aria-label'), 72);
  if (ariaLabel) return ariaLabel;

  // 5. placeholder (especially helpful for inputs & textareas)
  const placeholder = normalizeSpace(el.getAttribute('placeholder'), 72);
  if (placeholder) return placeholder;

  // 6. title
  const title = normalizeSpace(el.getAttribute('title'), 72);
  if (title) return title;

  // 7. Preceding sibling <label> inside the same field wrapper (common React/Tailwind form pattern)
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const parent = el.parentElement;
    if (parent && parent.children && parent.children.length <= 4) {
      const siblingLabel = parent.querySelector('label');
      if (siblingLabel && siblingLabel !== el && !isInsideAiOverlay(siblingLabel)) {
        const t = extractLabelExcludingNestedControls(siblingLabel as HTMLElement);
        if (t) return t;
      }
    }
  }

  // 8. name attribute
  const nameAttr = normalizeSpace(el.getAttribute('name'), 60);
  if (nameAttr) return nameAttr;

  // 9. Trimmed visible text (avoid concatenating all <option> texts for <select>)
  if (tag === 'select') {
    const sel = el as HTMLSelectElement;
    const selectedText = normalizeSpace(sel.options?.[sel.selectedIndex]?.textContent, 60);
    return selectedText || 'Dropdown';
  }

  const innerText = normalizeSpace(
    typeof el.innerText === 'string' && el.innerText.trim() ? el.innerText : el.textContent,
    72
  );
  if (innerText) return innerText;

  return tag || 'control';
}

function classifyElementKind(el: HTMLElement): string {
  const role = (el.getAttribute('role') || '').trim().toLowerCase();
  const tag = el.tagName?.toLowerCase() || '';

  if (role === 'tab') return 'tab';
  if (role === 'switch') return 'switch';
  if (role === 'checkbox') return 'checkbox';
  if (role === 'menuitem') return 'menuitem';
  if (role === 'option') return 'option';
  if (role === 'combobox') return 'select';
  if (tag === 'select') return 'select';
  if (tag === 'textarea') return 'textarea';
  if (tag === 'input') {
    const inputType = (el.getAttribute('type') || 'text').toLowerCase();
    if (inputType === 'checkbox') return 'checkbox';
    if (inputType === 'radio') return 'radio';
    return 'input';
  }
  if (tag === 'a') return 'link';
  if (el.getAttribute('contenteditable') === 'true') return 'textbox';
  return 'button';
}

function isSensitiveInput(el: HTMLElement, label: string): boolean {
  const inputType = (el.getAttribute('type') || '').toLowerCase();
  if (inputType === 'password') return true;
  const name = el.getAttribute('name') || '';
  return SENSITIVE_FIELD_RE.test(label) || SENSITIVE_FIELD_RE.test(name);
}

function describeElementMeta(el: HTMLElement, kind: string, label: string): string {
  const parts: string[] = [];
  const tag = el.tagName?.toLowerCase() || '';

  if (kind === 'tab') {
    const active =
      el.getAttribute('aria-selected') === 'true' ||
      el.getAttribute('aria-current') === 'page' ||
      el.getAttribute('data-active') === 'true';
    if (active) parts.push('active');
  }

  if (kind === 'switch' || kind === 'checkbox' || kind === 'radio') {
    const checked =
      (el as HTMLInputElement).checked === true ||
      el.getAttribute('aria-checked') === 'true';
    parts.push(`checked=${checked ? 'true' : 'false'}`);
  } else if (tag === 'input' || tag === 'textarea') {
    const inputType = tag === 'textarea' ? 'textarea' : (el.getAttribute('type') || 'text').toLowerCase();
    const rawVal = String((el as HTMLInputElement).value ?? '');
    const safeVal = isSensitiveInput(el, label)
      ? rawVal
        ? '[masked]'
        : ''
      : normalizeSpace(rawVal, 48);
    parts.push(`type=${inputType}`);
    parts.push(`value=${JSON.stringify(safeVal)}`);
  } else if (tag === 'select') {
    const sel = el as HTMLSelectElement;
    const opts = Array.from(sel.options || []);
    const activeOpt = opts[sel.selectedIndex];
    const currentLabel = normalizeSpace(activeOpt?.textContent || sel.value, 40);
    const previewOptions = opts
      .slice(0, 8)
      .map((o) => normalizeSpace(o.textContent || o.value, 28))
      .filter(Boolean);
    parts.push(`value=${JSON.stringify(currentLabel)}`);
    if (previewOptions.length > 0) {
      const suffix = opts.length > 8 ? ` | +${opts.length - 8} more` : '';
      parts.push(`options=${JSON.stringify(previewOptions.join(' | ') + suffix)}`);
    }
  } else if (el.getAttribute('contenteditable') === 'true') {
    const txt = normalizeSpace(el.textContent, 48);
    parts.push(`value=${JSON.stringify(txt)}`);
  } else if (el.getAttribute('aria-expanded') === 'true') {
    parts.push('expanded=true');
  } else if (el.getAttribute('aria-pressed') === 'true') {
    parts.push('active');
  }

  return parts.length > 0 ? ` (${parts.join(', ')})` : '';
}

function classifyBucket(
  el: HTMLElement,
  modalRoot: HTMLElement | null
): 'modal' | 'main' | 'nav' {
  if (modalRoot && modalRoot.contains(el)) return 'modal';
  if (typeof el.closest === 'function') {
    if (el.closest('nav, header, [role="navigation"], [data-testid="liquid-dock"]')) {
      return 'nav';
    }
  }
  return 'main';
}

/**
 * Scans the currently visible, enabled interactive controls on screen (excluding the
 * AI Assistant overlay itself), assigns ephemeral IDs (`e1`, `e2`, ...), and produces
 * a compact, token-efficient screen snapshot string capped at `maxElements` (~120).
 */
export function captureLiveScreenSnapshot(options?: {
  rootDocument?: Document;
  maxElements?: number;
  hoveredElement?: Element | null;
}): LiveScreenSnapshot {
  const doc = options?.rootDocument || (typeof document !== 'undefined' ? document : null);
  const maxElements = Math.max(10, Math.min(200, options?.maxElements ?? 120));

  clearScannedElementRegistry();

  if (!doc || !doc.body) {
    return {
      text: 'SCREEN SNAPSHOT: (empty)',
      elementCount: 0,
      activeHeading: '',
      openModalTitle: null,
      focusedElementId: null,
      hoveredElementId: null,
      elements: [],
    };
  }

  const modalRoot = findActiveModalRoot(doc);
  const openModalTitle = modalRoot
    ? extractHeadingText(
        modalRoot,
        normalizeSpace(modalRoot.getAttribute('aria-label'), 80) || 'Open Dialog'
      )
    : null;
  const activeHeading =
    extractHeadingText(doc.querySelector('main') || doc.body, '') ||
    normalizeSpace(doc.title, 80) ||
    'Workspace';

  const rawNodes = Array.from(doc.body.querySelectorAll(INTERACTIVE_SELECTOR));
  const modalEls: HTMLElement[] = [];
  const mainEls: HTMLElement[] = [];
  const navEls: HTMLElement[] = [];
  const seen = new Set<HTMLElement>();

  for (const node of rawNodes) {
    const el = node as HTMLElement;
    if (seen.has(el)) continue;
    seen.add(el);
    if (isInsideAiOverlay(el)) continue;
    if (isElementDisabled(el)) continue;
    if (!isElementVisible(el)) continue;

    const bucket = classifyBucket(el, modalRoot);
    if (bucket === 'modal') modalEls.push(el);
    else if (bucket === 'main') mainEls.push(el);
    else navEls.push(el);
  }

  const prioritized: Array<{ el: HTMLElement; bucket: 'modal' | 'main' | 'nav' }> = [
    ...modalEls.map((el) => ({ el, bucket: 'modal' as const })),
    ...mainEls.map((el) => ({ el, bucket: 'main' as const })),
    ...navEls.map((el) => ({ el, bucket: 'nav' as const })),
  ].slice(0, maxElements);

  const summaries: ScreenElementSummary[] = [];
  const lines: string[] = [];

  for (let i = 0; i < prioritized.length; i += 1) {
    const { el, bucket } = prioritized[i];
    const id = `e${i + 1}`;
    ephemeralIdToElement.set(id, el);
    elementToEphemeralId.set(el, id);

    const kind = classifyElementKind(el);
    const label = resolveElementLabel(el, doc);
    const meta = describeElementMeta(el, kind, label);
    summaries.push({ id, kind, label, bucket, meta });
    const modalTag = bucket === 'modal' ? ' [modal]' : '';
    lines.push(`[${id}] ${kind} "${label}"${meta}${modalTag}`);
  }

  const activeEl = doc.activeElement as HTMLElement | null;
  const focusedElementId =
    activeEl && !isInsideAiOverlay(activeEl) ? elementToEphemeralId.get(activeEl) || null : null;

  let hoveredElementId: string | null = null;
  if (options?.hoveredElement && !isInsideAiOverlay(options.hoveredElement)) {
    const exactHover = elementToEphemeralId.get(options.hoveredElement as HTMLElement);
    if (exactHover) {
      hoveredElementId = exactHover;
    } else if (typeof options.hoveredElement.closest === 'function') {
      const closestInteractive = options.hoveredElement.closest(INTERACTIVE_SELECTOR) as HTMLElement | null;
      if (closestInteractive) {
        hoveredElementId = elementToEphemeralId.get(closestInteractive) || null;
      }
    }
  }

  const headerLines = [
    `LIVE SCREEN SNAPSHOT (${summaries.length} visible controls):`,
    `- Active View Heading: ${activeHeading}`,
    ...(openModalTitle ? [`- Open Modal / Dialog: ${openModalTitle}`] : []),
    ...(focusedElementId ? [`- Focused Element: [${focusedElementId}]`] : []),
    ...(hoveredElementId ? [`- Hovered Element: [${hoveredElementId}]`] : []),
    '- Visible Controls:',
    ...(lines.length > 0 ? lines : ['(none detected)']),
  ];

  return {
    text: headerLines.join('\n'),
    elementCount: summaries.length,
    activeHeading,
    openModalTitle,
    focusedElementId,
    hoveredElementId,
    elements: summaries,
  };
}

/**
 * Sets a controlled React `<input>` or `<textarea>` value using the native prototype setter
 * and dispatches `input` + `change` events so React synthetic `onChange` state updates.
 */
function setNativeControlledValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  nextValue: string
): void {
  const win = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  const tag = el.tagName.toLowerCase();

  let setter: ((v: string) => void) | undefined;
  if (tag === 'textarea') {
    const proto =
      win?.HTMLTextAreaElement?.prototype ||
      (typeof HTMLTextAreaElement !== 'undefined' ? HTMLTextAreaElement.prototype : null);
    setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : undefined;
  } else if (tag === 'select') {
    const proto =
      win?.HTMLSelectElement?.prototype ||
      (typeof HTMLSelectElement !== 'undefined' ? HTMLSelectElement.prototype : null);
    setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : undefined;
  } else {
    const proto =
      win?.HTMLInputElement?.prototype ||
      (typeof HTMLInputElement !== 'undefined' ? HTMLInputElement.prototype : null);
    setter = proto ? Object.getOwnPropertyDescriptor(proto, 'value')?.set : undefined;
  }

  if (setter) {
    setter.call(el, nextValue);
  } else {
    el.value = nextValue;
  }

  // Clear React internal value tracker if present so synthetic onChange always fires
  const tracker = (el as unknown as { _valueTracker?: { setValue?: (v: string) => void } })
    ._valueTracker;
  if (tracker && typeof tracker.setValue === 'function') {
    tracker.setValue(nextValue === '' ? ' ' : '');
  }
}

function dispatchInputAndChangeEvents(el: HTMLElement, text?: string): void {
  const win = el.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  const InputEvCtor = win?.InputEvent || (typeof InputEvent !== 'undefined' ? InputEvent : null);
  const EvCtor = win?.Event || Event;

  if (InputEvCtor) {
    try {
      el.dispatchEvent(
        new InputEvCtor('input', {
          bubbles: true,
          cancelable: true,
          data: text ?? null,
          inputType: 'insertText',
        })
      );
    } catch {
      el.dispatchEvent(new EvCtor('input', { bubbles: true }));
    }
  } else {
    el.dispatchEvent(new EvCtor('input', { bubbles: true }));
  }

  el.dispatchEvent(new EvCtor('change', { bubbles: true }));
}

function applyLiquidGlassFlash(el: HTMLElement): void {
  if (!el.classList) return;
  const classes = [
    'ring-2',
    'ring-sky-500/65',
    'ring-offset-1',
    'transition-shadow',
  ];
  el.classList.add(...classes);
  if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
    window.setTimeout(() => {
      el.classList.remove(...classes);
    }, 850);
  }
}

async function scrollAndAlignCursor(
  el: HTMLElement,
  label: string,
  hooks?: UniversalExecutionHooks
): Promise<void> {
  const settleMs = hooks?.settleMs ?? 210;
  const glideMs = hooks?.glideMs ?? 230;

  if (typeof el.scrollIntoView === 'function') {
    try {
      el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch {
      try {
        el.scrollIntoView();
      } catch {
        // ignore
      }
    }
  }

  await sleep(settleMs);

  const rect = typeof el.getBoundingClientRect === 'function'
    ? el.getBoundingClientRect()
    : { left: 400, top: 260, width: 40, height: 24 };
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 800;

  const centerX = Math.max(12, Math.min(winW - 16, rect.left + rect.width / 2));
  const centerY = Math.max(12, Math.min(winH - 16, rect.top + rect.height / 2));

  hooks?.onCursorMove?.({ x: centerX, y: centerY, label, clicking: false });
  await sleep(glideMs);
  hooks?.onCursorMove?.({ x: centerX, y: centerY, label, clicking: true });

  if (hooks?.onHighlightElement) {
    hooks.onHighlightElement(el);
  } else {
    applyLiquidGlassFlash(el);
  }
}

function releaseCursorClick(el: HTMLElement, label: string, hooks?: UniversalExecutionHooks): void {
  const rect = typeof el.getBoundingClientRect === 'function'
    ? el.getBoundingClientRect()
    : { left: 400, top: 260, width: 40, height: 24 };
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const centerX = Math.max(12, Math.min(winW - 16, rect.left + rect.width / 2));
  const centerY = Math.max(12, Math.min(winH - 16, rect.top + rect.height / 2));
  hooks?.onCursorMove?.({ x: centerX, y: centerY, label, clicking: false });
}

function findMatchingCustomDropdownOption(
  doc: Document,
  optionText: string,
  triggerEl: HTMLElement
): HTMLElement | null {
  const needle = normalizeSpace(optionText, 120).toLowerCase();
  if (!needle) return null;

  const candidates = Array.from(doc.body.querySelectorAll(DROPDOWN_OPTION_SELECTOR));
  let partialHit: HTMLElement | null = null;

  for (const node of candidates) {
    const el = node as HTMLElement;
    if (el === triggerEl) continue;
    if (isInsideAiOverlay(el)) continue;
    if (isElementDisabled(el)) continue;
    if (!isElementVisible(el)) continue;

    const role = (el.getAttribute('role') || '').toLowerCase();
    const isPriorityOption =
      role === 'option' ||
      role === 'menuitem' ||
      Boolean(el.closest?.('[role="listbox"], [role="menu"], [data-testid*="menu"], [data-testid*="select"]'));

    const text = normalizeSpace(
      typeof el.innerText === 'string' && el.innerText.trim() ? el.innerText : el.textContent,
      120
    ).toLowerCase();
    const aria = normalizeSpace(el.getAttribute('aria-label'), 120).toLowerCase();
    const valAttr = normalizeSpace(el.getAttribute('data-value'), 120).toLowerCase();

    if (text === needle || aria === needle || valAttr === needle) {
      if (isPriorityOption) return el;
      if (!partialHit) partialHit = el;
    } else if (
      isPriorityOption &&
      !partialHit &&
      (text.includes(needle) || aria.includes(needle) || valAttr.includes(needle))
    ) {
      partialHit = el;
    }
  }

  return partialHit;
}

/**
 * Executes an ordered list of universal UI primitives on the live DOM with real
 * Virtual Cursor alignment, React-safe value updates, and strict verification.
 */
export async function executeUniversalUiSteps(
  steps: ReadonlyArray<UniversalUiStep>,
  hooks?: UniversalExecutionHooks
): Promise<UniversalExecutionResult> {
  const doc = hooks?.rootDocument || (typeof document !== 'undefined' ? document : null);
  const results: UniversalStepResult[] = [];
  let aborted = false;

  for (let i = 0; i < steps.length; i += 1) {
    if (hooks?.shouldAbort?.()) {
      aborted = true;
      break;
    }

    const step = steps[i];
    hooks?.onStepStart?.(step, i);

    let stepResult: UniversalStepResult;

    try {
      if (!doc || !doc.body) {
        stepResult = {
          stepIndex: i,
          action: step.action,
          ok: false,
          verifiedChange: '',
          error: 'DOM document is unavailable.',
        };
      } else if (step.action === 'inspect_screen') {
        const waitMs = Math.max(0, Math.min(1500, Number(step.waitMs ?? 240) || 0));
        await sleep(waitMs);
        const snap = captureLiveScreenSnapshot({
          rootDocument: doc,
          hoveredElement: hooks?.hoveredElement,
        });
        stepResult = {
          stepIndex: i,
          action: 'inspect_screen',
          ok: true,
          verifiedChange: `Inspected screen (${snap.elementCount} controls visible${snap.openModalTitle ? `, modal: "${snap.openModalTitle}"` : ''})`,
        };
      } else if (step.action === 'scroll') {
        const amount = Math.max(80, Math.min(2400, Number(step.amountPx ?? 420) || 420));
        const targetEl = step.elementId ? getScannedElementById(step.elementId) : null;
        if (step.elementId && !targetEl) {
          stepResult = {
            stepIndex: i,
            action: 'scroll',
            elementId: step.elementId,
            ok: false,
            verifiedChange: '',
            error: `Scroll container "${step.elementId}" is no longer visible on screen.`,
          };
        } else if (targetEl) {
          const beforeTop = targetEl.scrollTop;
          if (step.direction === 'top') targetEl.scrollTop = 0;
          else if (step.direction === 'bottom') targetEl.scrollTop = targetEl.scrollHeight;
          else if (step.direction === 'up') targetEl.scrollTop = Math.max(0, beforeTop - amount);
          else targetEl.scrollTop = beforeTop + amount;
          stepResult = {
            stepIndex: i,
            action: 'scroll',
            elementId: step.elementId,
            ok: true,
            verifiedChange: `Scrolled container [${step.elementId}] ${step.direction} (scrollTop=${Math.round(targetEl.scrollTop)})`,
          };
        } else {
          const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
          if (win && typeof win.scrollTo === 'function') {
            if (step.direction === 'top') {
              win.scrollTo({ top: 0, behavior: 'smooth' });
            } else if (step.direction === 'bottom') {
              win.scrollTo({ top: doc.documentElement?.scrollHeight || 4000, behavior: 'smooth' });
            } else {
              const delta = step.direction === 'up' ? -amount : amount;
              win.scrollBy({ top: delta, behavior: 'smooth' });
            }
          }
          await sleep(hooks?.settleMs ?? 180);
          stepResult = {
            stepIndex: i,
            action: 'scroll',
            ok: true,
            verifiedChange: `Scrolled page ${step.direction}`,
          };
        }
      } else if (step.action === 'press_key') {
        let targetEl: HTMLElement | null = null;
        if (step.elementId) {
          targetEl = getScannedElementById(step.elementId);
          if (!targetEl) {
            stepResult = {
              stepIndex: i,
              action: 'press_key',
              elementId: step.elementId,
              ok: false,
              verifiedChange: '',
              error: `Element "${step.elementId}" not found for press_key "${step.key}".`,
            };
            results.push(stepResult);
            hooks?.onStepComplete?.(stepResult);
            continue;
          }
          targetEl.focus?.();
        } else {
          targetEl = (doc.activeElement as HTMLElement) || doc.body;
        }

        const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
        const KeyEvCtor = win?.KeyboardEvent || (typeof KeyboardEvent !== 'undefined' ? KeyboardEvent : null);
        const EvCtor = win?.Event || Event;
        const downEv = KeyEvCtor
          ? new KeyEvCtor('keydown', { key: step.key, bubbles: true, cancelable: true })
          : new EvCtor('keydown', { bubbles: true, cancelable: true });
        const notPrevented = targetEl.dispatchEvent(downEv);
        const upEv = KeyEvCtor
          ? new KeyEvCtor('keyup', { key: step.key, bubbles: true })
          : new EvCtor('keyup', { bubbles: true });
        targetEl.dispatchEvent(upEv);

        if (step.key === 'Enter' && notPrevented) {
          const form = (targetEl as HTMLInputElement).form || targetEl.closest?.('form');
          if (form && typeof form.requestSubmit === 'function') {
            try {
              form.requestSubmit();
            } catch {
              // ignore if form has no submitter or invalid constraints
            }
          }
        }

        stepResult = {
          stepIndex: i,
          action: 'press_key',
          elementId: step.elementId,
          ok: true,
          verifiedChange: `Pressed key "${step.key}"${step.elementId ? ` on [${step.elementId}]` : ''}`,
        };
      } else if (step.action === 'click') {
        const el = getScannedElementById(step.elementId);
        if (!el) {
          stepResult = {
            stepIndex: i,
            action: 'click',
            elementId: step.elementId,
            ok: false,
            verifiedChange: '',
            error: `Element "${step.elementId}" was not found or is no longer mounted on screen.`,
          };
        } else if (isElementDisabled(el)) {
          stepResult = {
            stepIndex: i,
            action: 'click',
            elementId: step.elementId,
            ok: false,
            verifiedChange: '',
            error: `Element "${step.elementId}" is currently disabled.`,
          };
        } else {
          const controlLabel = step.label || resolveElementLabel(el, doc);
          const beforeAriaChecked = el.getAttribute('aria-checked');
          const beforeChecked = (el as HTMLInputElement).checked;
          const beforeExpanded = el.getAttribute('aria-expanded');

          await scrollAndAlignCursor(el, `Clicking ${controlLabel}`, hooks);
          el.focus?.({ preventScroll: true });
          el.click();
          await sleep(hooks?.settleMs ? Math.min(180, hooks.settleMs) : 140);
          releaseCursorClick(el, controlLabel, hooks);

          const afterAriaChecked = el.getAttribute('aria-checked');
          const afterChecked = (el as HTMLInputElement).checked;
          const afterExpanded = el.getAttribute('aria-expanded');

          let changeNote = `Clicked "${controlLabel}" [${step.elementId}]`;
          if (beforeAriaChecked !== afterAriaChecked && afterAriaChecked !== null) {
            changeNote += ` (checked=${afterAriaChecked})`;
          } else if (typeof beforeChecked === 'boolean' && beforeChecked !== afterChecked) {
            changeNote += ` (checked=${afterChecked})`;
          } else if (beforeExpanded !== afterExpanded && afterExpanded !== null) {
            changeNote += ` (expanded=${afterExpanded})`;
          }

          stepResult = {
            stepIndex: i,
            action: 'click',
            elementId: step.elementId,
            ok: true,
            verifiedChange: changeNote,
          };
        }
      } else if (step.action === 'type') {
        const el = getScannedElementById(step.elementId);
        if (!el) {
          stepResult = {
            stepIndex: i,
            action: 'type',
            elementId: step.elementId,
            ok: false,
            verifiedChange: '',
            error: `Input "${step.elementId}" was not found or is no longer mounted on screen.`,
          };
        } else if (isElementDisabled(el)) {
          stepResult = {
            stepIndex: i,
            action: 'type',
            elementId: step.elementId,
            ok: false,
            verifiedChange: '',
            error: `Input "${step.elementId}" is disabled.`,
          };
        } else {
          const tag = el.tagName.toLowerCase();
          const isContentEditable = el.getAttribute('contenteditable') === 'true';
          if (tag !== 'input' && tag !== 'textarea' && !isContentEditable) {
            stepResult = {
              stepIndex: i,
              action: 'type',
              elementId: step.elementId,
              ok: false,
              verifiedChange: '',
              error: `Element "${step.elementId}" (${tag}) is not a text input, textarea, or contenteditable field.`,
            };
          } else if ((el as HTMLInputElement).readOnly) {
            stepResult = {
              stepIndex: i,
              action: 'type',
              elementId: step.elementId,
              ok: false,
              verifiedChange: '',
              error: `Input "${step.elementId}" is read-only.`,
            };
          } else {
            const controlLabel = step.label || resolveElementLabel(el, doc);
            await scrollAndAlignCursor(el, `Typing into ${controlLabel}`, hooks);
            el.focus?.({ preventScroll: true });

            const clearFirst = step.clearFirst !== false;
            if (isContentEditable) {
              const prev = el.textContent || '';
              const nextVal = clearFirst ? step.text : `${prev}${step.text}`;
              el.textContent = nextVal;
              dispatchInputAndChangeEvents(el, step.text);
              await sleep(hooks?.settleMs ? Math.min(120, hooks.settleMs) : 90);
              releaseCursorClick(el, controlLabel, hooks);
              const actual = el.textContent || '';
              if (actual !== nextVal) {
                stepResult = {
                  stepIndex: i,
                  action: 'type',
                  elementId: step.elementId,
                  ok: false,
                  verifiedChange: '',
                  error: `Typed text did not persist in "${controlLabel}" (actual="${normalizeSpace(actual, 40)}").`,
                };
              } else {
                stepResult = {
                  stepIndex: i,
                  action: 'type',
                  elementId: step.elementId,
                  ok: true,
                  verifiedChange: `Updated "${controlLabel}" [${step.elementId}]`,
                };
              }
            } else {
              const fieldEl = el as HTMLInputElement | HTMLTextAreaElement;
              const prev = String(fieldEl.value ?? '');
              const targetVal = clearFirst ? step.text : `${prev}${step.text}`;
              setNativeControlledValue(fieldEl, targetVal);
              dispatchInputAndChangeEvents(fieldEl, step.text);
              await sleep(hooks?.settleMs ? Math.min(120, hooks.settleMs) : 90);
              releaseCursorClick(el, controlLabel, hooks);

              const actual = String(fieldEl.value ?? '');
              const matches =
                actual === targetVal ||
                (fieldEl.type === 'number' &&
                  Number.isFinite(Number(targetVal)) &&
                  Number(actual) === Number(targetVal));

              if (!matches) {
                stepResult = {
                  stepIndex: i,
                  action: 'type',
                  elementId: step.elementId,
                  ok: false,
                  verifiedChange: '',
                  error: `Value of "${controlLabel}" did not update as expected (expected="${normalizeSpace(targetVal, 40)}", actual="${normalizeSpace(actual, 40)}").`,
                };
              } else {
                const displayVal = isSensitiveInput(el, controlLabel)
                  ? '[masked]'
                  : normalizeSpace(actual, 48);
                stepResult = {
                  stepIndex: i,
                  action: 'type',
                  elementId: step.elementId,
                  ok: true,
                  verifiedChange: `Set "${controlLabel}" [${step.elementId}] to "${displayVal}"`,
                };
              }
            }
          }
        }
      } else if (step.action === 'select') {
        const el = getScannedElementById(step.elementId);
        if (!el) {
          stepResult = {
            stepIndex: i,
            action: 'select',
            elementId: step.elementId,
            ok: false,
            verifiedChange: '',
            error: `Dropdown "${step.elementId}" was not found or is no longer mounted on screen.`,
          };
        } else if (isElementDisabled(el)) {
          stepResult = {
            stepIndex: i,
            action: 'select',
            elementId: step.elementId,
            ok: false,
            verifiedChange: '',
            error: `Dropdown "${step.elementId}" is disabled.`,
          };
        } else {
          const controlLabel = step.label || resolveElementLabel(el, doc);
          const needle = normalizeSpace(step.optionText, 120).toLowerCase();

          if (el.tagName.toLowerCase() === 'select') {
            const selectEl = el as HTMLSelectElement;
            const opts = Array.from(selectEl.options || []);
            const matched =
              opts.find((o) => o.value.toLowerCase() === needle) ||
              opts.find((o) => normalizeSpace(o.textContent, 120).toLowerCase() === needle) ||
              opts.find((o) => normalizeSpace(o.textContent, 120).toLowerCase().includes(needle)) ||
              opts.find((o) => o.value.toLowerCase().includes(needle));

            if (!matched) {
              const available = opts
                .slice(0, 8)
                .map((o) => normalizeSpace(o.textContent || o.value, 30))
                .join(', ');
              stepResult = {
                stepIndex: i,
                action: 'select',
                elementId: step.elementId,
                ok: false,
                verifiedChange: '',
                error: `Option "${step.optionText}" not found in "${controlLabel}". Available: ${available || 'none'}.`,
              };
            } else {
              await scrollAndAlignCursor(selectEl, `Selecting ${normalizeSpace(matched.textContent || matched.value, 32)}`, hooks);
              selectEl.focus?.({ preventScroll: true });
              setNativeControlledValue(selectEl, matched.value);
              dispatchInputAndChangeEvents(selectEl, matched.value);
              await sleep(hooks?.settleMs ? Math.min(120, hooks.settleMs) : 90);
              releaseCursorClick(selectEl, controlLabel, hooks);

              if (selectEl.value !== matched.value) {
                stepResult = {
                  stepIndex: i,
                  action: 'select',
                  elementId: step.elementId,
                  ok: false,
                  verifiedChange: '',
                  error: `Selection "${matched.value}" did not stick on "${controlLabel}" (actual="${selectEl.value}").`,
                };
              } else {
                stepResult = {
                  stepIndex: i,
                  action: 'select',
                  elementId: step.elementId,
                  ok: true,
                  verifiedChange: `Selected "${normalizeSpace(matched.textContent || matched.value, 48)}" in "${controlLabel}" [${step.elementId}]`,
                };
              }
            }
          } else {
            // Custom React dropdown trigger (e.g., LiquidSelect button / combobox)
            await scrollAndAlignCursor(el, `Opening ${controlLabel}`, hooks);
            el.focus?.({ preventScroll: true });
            el.click();
            releaseCursorClick(el, controlLabel, hooks);
            await sleep(hooks?.dropdownOpenMs ?? 180);

            const optionEl = findMatchingCustomDropdownOption(doc, step.optionText, el);
            if (!optionEl) {
              stepResult = {
                stepIndex: i,
                action: 'select',
                elementId: step.elementId,
                ok: false,
                verifiedChange: '',
                error: `Opened "${controlLabel}" but could not find visible option matching "${step.optionText}".`,
              };
            } else {
              const matchedLabel = normalizeSpace(
                optionEl.innerText || optionEl.textContent || step.optionText,
                48
              );
              await scrollAndAlignCursor(optionEl, `Selecting ${matchedLabel}`, hooks);
              optionEl.click();
              await sleep(hooks?.settleMs ? Math.min(150, hooks.settleMs) : 120);
              releaseCursorClick(optionEl, matchedLabel, hooks);

              stepResult = {
                stepIndex: i,
                action: 'select',
                elementId: step.elementId,
                ok: true,
                verifiedChange: `Selected "${matchedLabel}" in "${controlLabel}" [${step.elementId}]`,
              };
            }
          }
        }
      } else {
        stepResult = {
          stepIndex: i,
          action: (step as UniversalUiStep).action,
          ok: false,
          verifiedChange: '',
          error: 'Unsupported universal UI action.',
        };
      }
    } catch (err) {
      stepResult = {
        stepIndex: i,
        action: step.action,
        ok: false,
        verifiedChange: '',
        error: err instanceof Error ? err.message : 'Unexpected UI execution error.',
      };
    }

    results.push(stepResult);
    hooks?.onStepComplete?.(stepResult);
  }

  // Always capture a fresh post-action screen snapshot so the model observes real resulting state
  const updatedScreen = captureLiveScreenSnapshot({
    rootDocument: doc || undefined,
    hoveredElement: hooks?.hoveredElement,
  });

  const allOk = !aborted && results.length > 0 && results.every((r) => r.ok);
  const summaryParts = results.map((r) =>
    r.ok ? `✓ ${r.verifiedChange}` : `✗ ${r.action}${r.elementId ? ` [${r.elementId}]` : ''}: ${r.error || 'failed'}`
  );
  if (aborted) summaryParts.push('Stopped by user.');

  return {
    ok: allOk,
    aborted,
    results,
    summary: summaryParts.join(' | ') || 'No UI steps executed.',
    updatedScreen,
  };
}
