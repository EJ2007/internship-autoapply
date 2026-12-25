import { DOT_CSS, dotSvg, type Mark } from "../marks";
import { groupQuestionEnd } from "./question";

/**
 * A colored circle beside each field, drawn in our own overlay (closed shadow root,
 * fixed position, pointer-events: none). The site's inputs are never restyled, and nothing here
 * is part of what the form submits.
 */
const DOT = 16;
/** Space between a field and its circle. */
const GAP = 6;

const overlaps = (r: DOMRect, x: number, y: number) => r.left < x + DOT && r.right > x && r.top < y + DOT && r.bottom > y;

/** Lone checkboxes have their text on the right, so their circle goes on the left. */
const isTick = (el: HTMLElement) => el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio");

interface Extras {
  /** Custom dropdowns fire no change event, so ask whether they have an answer now. */
  answered?: () => boolean;
  /** For a group of choices: its inputs. The circle goes beside the question, not beside one of the choices. */
  options?: HTMLInputElement[];
}

interface Box extends Extras {
  el: HTMLElement;
  mark: Mark;
  div: HTMLDivElement;
}

/** Just after the question of a group of choices; before it when a choice is in the way. */
function besideQuestion(options: HTMLInputElement[], width: number): { x: number; y: number } | null {
  const end = groupQuestionEnd(options);
  if (!end) return null;
  const { line, extra } = end;
  const y = line.top + line.height / 2 - DOT / 2;
  const x = line.right + extra + GAP;
  const choices = options.flatMap((o) => [o, ...Array.from(o.labels ?? [])]).map((c) => c.getBoundingClientRect());
  if (x + DOT <= width && !choices.some((c) => overlaps(c, x, y))) return { x, y };
  return { x: Math.max(0, line.left - GAP - DOT), y };
}

export class Highlighter {
  private host = document.createElement("autoapply-highlights");
  private layer: HTMLDivElement;
  private boxes: Box[] = [];
  /** Shown for a moment around the field the user jumped to. */
  private ring: { el: HTMLElement; div: HTMLDivElement } | null = null;
  private raf = 0;
  private interval = 0;
  private onResolved?: (el: HTMLElement) => void;

  /** onResolved: the user dealt with a red or yellow field. */
  constructor(onResolved?: (el: HTMLElement) => void) {
    this.onResolved = onResolved;
    const root = this.host.attachShadow({ mode: "closed" });
    root.innerHTML = `<style>
      :host { all: initial; }
      .layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483646; }
      .box { position: fixed; width: ${DOT}px; height: ${DOT}px; border-radius: 50%; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, .85); }
      .ring { position: fixed; box-sizing: border-box; border: 2px solid #4d94ff; border-radius: 6px; }
      ${DOT_CSS}
    </style><div class="layer"></div>`;
    this.layer = root.querySelector(".layer")!;
  }

  clear() {
    for (const b of this.boxes) {
      b.el.removeEventListener("input", this.handleEdit);
      b.el.removeEventListener("change", this.handleEdit);
    }
    this.boxes = [];
    this.ring = null;
    this.layer.replaceChildren();
    cancelAnimationFrame(this.raf);
    clearInterval(this.interval);
    window.removeEventListener("scroll", this.schedule, true);
    window.removeEventListener("resize", this.schedule);
    this.host.remove();
  }

  mark(el: HTMLElement, mark: Mark, extras: Extras = {}) {
    if (!this.host.isConnected) this.start();
    const existing = this.boxes.find((b) => b.el === el);
    if (existing) {
      existing.mark = mark;
      existing.div.innerHTML = dotSvg(mark);
      return;
    }
    const div = document.createElement("div");
    div.className = "box";
    div.innerHTML = dotSvg(mark);
    this.layer.appendChild(div);
    this.boxes.push({ el, mark, div, ...extras });
    // When the user fixes a red/yellow field themselves, drop its circle.
    if (mark !== "filled") {
      el.addEventListener("input", this.handleEdit);
      el.addEventListener("change", this.handleEdit);
    }
    this.schedule();
  }

  /** Blink a ring around one field so it's easy to spot after jumping to it. */
  flash(el: HTMLElement) {
    if (!this.boxes.some((b) => b.el === el)) return;
    this.ring?.div.remove();
    const div = document.createElement("div");
    div.className = "ring";
    this.layer.appendChild(div);
    const ring = (this.ring = { el, div });
    const blink = div.animate([{ boxShadow: "0 0 0 0 #4d94ff00" }, { boxShadow: "0 0 0 8px #4d94ff55" }, { boxShadow: "0 0 0 0 #4d94ff00" }], { duration: 700, iterations: 2 });
    blink.onfinish = () => {
      div.remove();
      if (this.ring === ring) this.ring = null;
    };
    this.position();
  }

  /** Remove the circle of one element. */
  unmark(el: HTMLElement) {
    const i = this.boxes.findIndex((b) => b.el === el);
    if (i < 0) return;
    this.boxes[i].div.remove();
    this.boxes.splice(i, 1);
  }

  private handleEdit = (e: Event) => {
    if (!e.isTrusted) return; // our own fill events, not the user
    const el = e.currentTarget as HTMLElement;
    const box = this.boxes.find((b) => b.el === el);
    if (box?.answered && !box.answered()) return; // still typing a search
    this.unmark(el);
    this.onResolved?.(el);
  };

  private start() {
    document.documentElement.appendChild(this.host);
    window.addEventListener("scroll", this.schedule, { capture: true, passive: true });
    window.addEventListener("resize", this.schedule, { passive: true });
    // Layout can shift without scroll/resize (validation messages, accordions).
    this.interval = window.setInterval(this.schedule, 400);
  }

  private schedule = () => {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => this.position());
  };

  private position() {
    for (const b of [...this.boxes]) {
      if (b.mark !== "needs-user" || !b.answered?.()) continue;
      this.unmark(b.el);
      this.onResolved?.(b.el);
    }
    const rects = new Map(this.boxes.map((b) => [b, b.el.getBoundingClientRect()]));
    const width = document.documentElement.clientWidth;
    for (const [b, r] of rects) {
      const hidden = !b.el.isConnected || (r.width === 0 && r.height === 0);
      b.div.style.display = hidden ? "none" : "block";
      if (hidden) continue;
      const q = b.options && besideQuestion(b.options, width);
      if (q) {
        b.div.style.left = `${q.x}px`;
        b.div.style.top = `${q.y}px`;
        continue;
      }
      // Beside the field, level with its first line.
      let x = isTick(b.el) ? Math.max(0, r.left - GAP - DOT) : r.right + GAP;
      let y = r.top + Math.min(r.height / 2, 20) - DOT / 2;
      // No room (screen edge, or the next field is close), or choices without a visible question: on the field's corner instead.
      if (b.options || x + DOT > width || [...rects].some(([o, or]) => o !== b && !o.el.contains(b.el) && !b.el.contains(o.el) && overlaps(or, x, y))) {
        x = Math.min(r.right - DOT / 2, width - DOT);
        y = r.top - DOT / 2;
      }
      b.div.style.left = `${x}px`;
      b.div.style.top = `${y}px`;
    }
    if (this.ring) {
      const r = this.ring.el.getBoundingClientRect();
      const pad = 3;
      Object.assign(this.ring.div.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    }
  }
}
