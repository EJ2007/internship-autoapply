/**
 * Colored outlines drawn in our own overlay (closed shadow root, fixed position,
 * pointer-events: none). The site's inputs are never restyled, and nothing here
 * is part of what the form submits.
 */
export type Mark = "filled" | "uncertain" | "needs-user";

const COLORS: Record<Mark, string> = {
  filled: "#16a34a",
  uncertain: "#eab308",
  "needs-user": "#dc2626",
};

interface Box {
  el: HTMLElement;
  mark: Mark;
  div: HTMLDivElement;
  /** Custom dropdowns fire no change event, so ask whether they have an answer now. */
  answered?: () => boolean;
}

export class Highlighter {
  private host = document.createElement("autoapply-highlights");
  private layer: HTMLDivElement;
  private boxes: Box[] = [];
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
      .box { position: fixed; border: 2px solid; border-radius: 5px; box-sizing: border-box; transition: opacity .2s; }
    </style><div class="layer"></div>`;
    this.layer = root.querySelector(".layer")!;
  }

  clear() {
    for (const b of this.boxes) {
      b.el.removeEventListener("input", this.handleEdit);
      b.el.removeEventListener("change", this.handleEdit);
    }
    this.boxes = [];
    this.layer.replaceChildren();
    cancelAnimationFrame(this.raf);
    clearInterval(this.interval);
    window.removeEventListener("scroll", this.schedule, true);
    window.removeEventListener("resize", this.schedule);
    this.host.remove();
  }

  mark(el: HTMLElement, mark: Mark, answered?: () => boolean) {
    if (!this.host.isConnected) this.start();
    const existing = this.boxes.find((b) => b.el === el);
    if (existing) {
      existing.mark = mark;
      existing.div.style.borderColor = COLORS[mark];
      return;
    }
    const div = document.createElement("div");
    div.className = "box";
    div.style.borderColor = COLORS[mark];
    this.layer.appendChild(div);
    this.boxes.push({ el, mark, div, answered });
    // When the user fixes a red/yellow field themselves, drop its outline.
    if (mark !== "filled") {
      el.addEventListener("input", this.handleEdit);
      el.addEventListener("change", this.handleEdit);
    }
    this.schedule();
  }

  /** Blink one outline so it's easy to spot after jumping to it. */
  flash(el: HTMLElement) {
    this.boxes
      .find((b) => b.el === el)
      ?.div.animate([{ boxShadow: "0 0 0 0 #2563eb" }, { boxShadow: "0 0 0 8px #2563eb55" }, { boxShadow: "0 0 0 0 #2563eb" }], { duration: 600, iterations: 2 });
  }

  /** Remove the outline of one element. */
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
    for (const b of this.boxes) {
      const r = b.el.getBoundingClientRect();
      const hidden = !b.el.isConnected || (r.width === 0 && r.height === 0);
      b.div.style.display = hidden ? "none" : "block";
      if (hidden) continue;
      const pad = 3;
      b.div.style.left = `${r.left - pad}px`;
      b.div.style.top = `${r.top - pad}px`;
      b.div.style.width = `${r.width + pad * 2}px`;
      b.div.style.height = `${r.height + pad * 2}px`;
    }
  }
}
