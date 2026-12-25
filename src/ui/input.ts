export type InputAction =
  | 'pause_or_start'
  | 'speed_1'
  | 'speed_2'
  | 'speed_3'
  | 'speed_4'
  | 'next_unit'
  | 'follow'
  | 'overview'
  | 'zoom_in'
  | 'zoom_out'
  | 'toggle_division'
  | 'next_formation'
  | 'prev_formation'
  | 'cycle_speed'
  | 'toggle_append'
  | 'clear_waypoints'
  | 'toggle_hold_fire'
  | 'toggle_ai'
  | 'cycle_stance'
  | 'clear_target'
  | 'toggle_dock'
  | 'escape';

export type InputZone = 'map' | 'minimap';

export interface InputCallbacks {
  onAction: (action: InputAction) => void;
  onTap: (clientX: number, clientY: number, shiftKey: boolean, zone: InputZone) => void;
  onPan: (dxPx: number, dyPx: number, zone: InputZone) => void;
  onZoom: (factor: number, clientX: number, clientY: number) => void;
  onContextMenu: (clientX: number, clientY: number) => void;
  onHover: (clientX: number, clientY: number) => void;
  onHoverEnd: () => void;
}

const PAN_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** Map a key event to a tactical command; returns null for unbound keys. */
export function resolveActionKey(key: string, code: string): InputAction | null {
  switch (code) {
    case 'Space': return 'pause_or_start';
    case 'Digit1': case 'Numpad1': return 'speed_1';
    case 'Digit2': case 'Numpad2': return 'speed_2';
    case 'Digit3': case 'Numpad3': return 'speed_3';
    case 'Digit4': case 'Numpad4': return 'speed_4';
    case 'Tab': return 'next_unit';
    case 'KeyF': return 'follow';
    case 'Home': return 'overview';
    case 'Equal': case 'NumpadAdd': return 'zoom_in';
    case 'Minus': case 'NumpadSubtract': return 'zoom_out';
    case 'KeyQ': return 'next_formation';
    case 'KeyE': return 'prev_formation';
    case 'KeyH': return 'toggle_hold_fire';
    case 'KeyG': return 'toggle_ai';
    case 'Delete': case 'Backspace': return 'clear_target';
    case 'KeyX': return 'cycle_stance';
    case 'KeyV': return 'toggle_division';
    case 'KeyB': return 'cycle_speed';
    case 'KeyT': return 'toggle_append';
    case 'KeyR': return 'clear_waypoints';
    case 'KeyC': return 'toggle_dock';
    case 'Escape': return 'escape';
    default: break;
  }
  if (key === '+' || key === '=') return 'zoom_in';
  if (key === '-' || key === '_') return 'zoom_out';
  if (key === '1') return 'speed_1';
  if (key === '2') return 'speed_2';
  if (key === '3') return 'speed_3';
  if (key === '4') return 'speed_4';
  return null;
}

/** Two-finger pinch: spreading fingers zooms in (smaller view width). */
export function pinchZoomFactor(previousDistance: number, distance: number): number {
  if (previousDistance <= 0 || distance <= 0) return 1;
  return Math.min(2, Math.max(0.5, previousDistance / distance));
}

function hasModalOpen(): boolean {
  return document.querySelector('.bf-modal-backdrop') !== null;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(el.tagName);
}

/**
 * Central keyboard / mouse / touch input. `main.ts` only reacts to callbacks;
 * no game rule lives in here.
 */
export class InputController {
  private pointers = new Map<number, { x: number; y: number }>();
  private dragging = false;
  private moved = false;
  private downZone: InputZone = 'map';
  private lastX = 0;
  private lastY = 0;
  private pinchDist = 0;
  private pressed = new Set<string>();
  private disposers: Array<() => void> = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly cb: InputCallbacks,
    private readonly classify: (clientX: number, clientY: number) => InputZone = () => 'map',
  ) {
    const on = <K extends keyof HTMLElementEventMap>(
      target: EventTarget,
      type: K,
      handler: (event: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      const listener = handler as EventListener;
      target.addEventListener(type, listener, options);
      this.disposers.push(() => target.removeEventListener(type, listener, options));
    };

    on(canvas, 'pointerdown', (e) => this.pointerDown(e));
    on(canvas, 'pointermove', (e) => this.pointerMove(e));
    on(canvas, 'pointerup', (e) => this.pointerUp(e));
    on(canvas, 'pointercancel', (e) => this.pointerUp(e));
    on(canvas, 'pointerleave', () => {
      if (this.pointers.size === 0) this.cb.onHoverEnd();
    });
    on(
      canvas,
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.16 : 0.86;
        this.cb.onZoom(factor, e.clientX, e.clientY);
      },
      { passive: false },
    );
    on(canvas, 'contextmenu', (e) => {
      e.preventDefault();
      this.cb.onContextMenu(e.clientX, e.clientY);
    });
    on(window, 'keydown', (e) => this.keyDown(e));
    on(window, 'keyup', (e) => this.pressed.delete(e.code));
    on(window, 'blur', () => this.pressed.clear());
    // Mouse-clicked HUD buttons keep focus in Chromium, which would swallow Space
    // and other shortcuts. Keyboard-activated clicks (detail === 0) keep focus.
    on(window, 'click', (e) => {
      if (e.detail <= 0) return;
      const target = e.target as HTMLElement | null;
      const button = target?.closest?.('button');
      if (button) button.blur();
    });
  }

  public dispose(): void {
    for (const disposer of this.disposers) disposer();
    this.disposers = [];
    this.pointers.clear();
    this.pressed.clear();
  }

  /** WASD / arrow keys as drag-equivalent pixels (D moves the view right, etc.). */
  public getPanVector(): { x: number; y: number } {
    if (this.pressed.size === 0 || hasModalOpen()) return { x: 0, y: 0 };
    const has = (...codes: string[]) => codes.some((code) => this.pressed.has(code));
    return {
      x: (has('KeyA', 'ArrowLeft') ? 1 : 0) - (has('KeyD', 'ArrowRight') ? 1 : 0),
      y: (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0),
    };
  }

  private pointerDown(e: PointerEvent): void {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events may not be capturable
    }
    this.cb.onHoverEnd();
    if (this.pointers.size === 1) {
      this.dragging = true;
      this.moved = false;
      this.downZone = this.classify(e.clientX, e.clientY);
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      return;
    }
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.moved = true;
      this.dragging = false;
    }
  }

  private pointerMove(e: PointerEvent): void {
    const tracked = this.pointers.get(e.pointerId);
    if (!tracked) {
      if (this.pointers.size === 0) this.cb.onHover(e.clientX, e.clientY);
      return;
    }
    tracked.x = e.clientX;
    tracked.y = e.clientY;

    if (this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const distNow = Math.hypot(a.x - b.x, a.y - b.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      if (this.pinchDist > 0 && distNow > 0) {
        this.cb.onZoom(pinchZoomFactor(this.pinchDist, distNow), midX, midY);
      }
      this.pinchDist = distNow;
      this.moved = true;
      return;
    }

    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    if (!this.moved && Math.hypot(dx, dy) <= 4) return;
    this.moved = true;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.cb.onPan(dx, dy, this.downZone);
  }

  private pointerUp(e: PointerEvent): void {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 1) {
      // One finger left after a pinch: continue as a drag without a jump or tap
      const [remaining] = [...this.pointers.values()];
      this.dragging = true;
      this.moved = true;
      this.lastX = remaining.x;
      this.lastY = remaining.y;
      this.pinchDist = 0;
      return;
    }
    if (this.pointers.size > 0) return;
    if (this.dragging && !this.moved && e.type === 'pointerup') {
      this.cb.onTap(e.clientX, e.clientY, e.shiftKey, this.downZone);
    }
    this.dragging = false;
    this.moved = false;
    this.pinchDist = 0;
  }

  private keyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTypingTarget(e.target) || hasModalOpen()) return;
    if (PAN_CODES.has(e.code)) {
      this.pressed.add(e.code);
      e.preventDefault();
      return;
    }
    const action = resolveActionKey(e.key, e.code);
    if (!action) return;
    if (action === 'pause_or_start' || action === 'next_unit' || action === 'overview' || action === 'clear_target') {
      e.preventDefault();
    }
    this.cb.onAction(action);
  }
}
