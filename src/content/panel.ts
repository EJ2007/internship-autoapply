import type { AttentionItem, FillReport } from "./engine";
import { FOUND_VIA_OPTIONS, type FoundVia } from "../shared/types";

/**
 * Floating panel, rendered inside a closed shadow root so the site's CSS can't
 * restyle it and its markup stays separate from the application form.
 */
export interface PanelCallbacks {
  onFill: () => void;
  onStop: () => void;
  onFoundViaChange: (v: FoundVia) => void;
  onOpenSettings: () => void;
  onJump: (target: HTMLElement) => void;
}

const CSS = `
:host { all: initial; }
.wrap {
  position: fixed; right: 18px; bottom: 18px; z-index: 2147483647;
  font: 13px/1.4 system-ui, -apple-system, sans-serif; color: #1d1d1f;
}
.pill, .panel {
  background: #fff; border: 1px solid #d4d4d8; border-radius: 10px;
  box-shadow: 0 6px 24px rgba(0,0,0,.14);
}
.pill { padding: 7px 12px; cursor: pointer; font-weight: 600; user-select: none; }
.pill:hover { background: #f4f4f5; }
.panel { width: 260px; padding: 12px; }
.head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
.title { font-weight: 700; }
.icon { border: 0; background: none; cursor: pointer; font-size: 15px; color: #6b6b70; padding: 2px 4px; }
.icon:hover { color: #1d1d1f; }
label { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; color: #52525b; }
select { font: inherit; padding: 3px 6px; border: 1px solid #d4d4d8; border-radius: 6px; background: #fff; color: #1d1d1f; }
.fill {
  width: 100%; font: inherit; font-weight: 600; padding: 8px; cursor: pointer;
  border: 0; border-radius: 7px; background: #2563eb; color: #fff;
}
.fill:hover { background: #1d4ed8; }
.stop {
  float: right; margin: 5px 0 0 8px; font: inherit; font-weight: 600; padding: 2px 12px; cursor: pointer;
  border: 1px solid #dc2626; border-radius: 6px; background: #fff; color: #dc2626;
}
.stop:hover { background: #fef2f2; }
.status { margin-top: 8px; color: #52525b; min-height: 1.4em; }
.note { margin-top: 4px; font-size: 12px; color: #15803d; }
.list { list-style: none; margin: 8px 0 0; padding: 0; max-height: 240px; overflow-y: auto; }
.item {
  display: block; width: 100%; text-align: left; font: inherit; cursor: pointer; background: none;
  border: 0; border-left: 3px solid #dc2626; border-radius: 0 6px 6px 0; padding: 4px 8px; margin-bottom: 4px; color: #1d1d1f;
}
.item.uncertain { border-left-color: #eab308; }
.item:hover, .item:focus-visible { background: #f4f4f5; outline: none; }
.name { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.why { display: block; font-size: 12px; color: #6b6b70; }
[hidden] { display: none !important; }
`;

export class Panel {
  private host: HTMLElement;
  private pill: HTMLElement;
  private panel: HTMLElement;
  private statusEl: HTMLElement;
  private select: HTMLSelectElement;
  private listEl: HTMLElement;
  private noteEl: HTMLElement;
  private stopEl: HTMLElement;
  private noteTimer = 0;
  private report: Pick<FillReport, "filled" | "total"> | null = null;
  private items: AttentionItem[] = [];

  constructor(private cb: PanelCallbacks, foundVia: FoundVia) {
    this.host = document.createElement("autoapply-panel");
    const root = this.host.attachShadow({ mode: "closed" });
    root.innerHTML = `
      <style>${CSS}</style>
      <div class="wrap">
        <div class="pill" title="Internship AutoApply">AutoApply</div>
        <div class="panel" hidden>
          <div class="head">
            <span class="title">AutoApply</span>
            <span>
              <button class="icon settings" title="Edit profile">⚙</button>
              <button class="icon min" title="Minimize">–</button>
            </span>
          </div>
          <label>Found via
            <select>${FOUND_VIA_OPTIONS.map((o) => `<option>${o}</option>`).join("")}</select>
          </label>
          <button class="fill">Fill this page</button>
          <button class="stop" hidden>Stop</button>
          <div class="status" role="status"></div>
          <div class="note" hidden></div>
          <ul class="list"></ul>
        </div>
      </div>`;

    this.pill = root.querySelector(".pill")!;
    this.panel = root.querySelector(".panel")!;
    this.statusEl = root.querySelector(".status")!;
    this.listEl = root.querySelector(".list")!;
    this.noteEl = root.querySelector(".note")!;
    this.stopEl = root.querySelector(".stop")!;
    this.select = root.querySelector("select")!;
    this.select.value = foundVia;

    this.pill.addEventListener("click", () => this.expand());
    root.querySelector(".min")!.addEventListener("click", () => this.collapse());
    root.querySelector(".settings")!.addEventListener("click", cb.onOpenSettings);
    root.querySelector(".fill")!.addEventListener("click", cb.onFill);
    // detail > 1: the second half of a double-click on Fill, not a press of Stop.
    this.stopEl.addEventListener("click", (e) => e.detail <= 1 && cb.onStop());
    this.select.addEventListener("change", () => cb.onFoundViaChange(this.select.value as FoundVia));
  }

  /** Set when the user hides the panel via the toolbar; stops auto-showing. */
  dismissed = false;

  get mounted() {
    return this.host.isConnected;
  }

  mount() {
    if (!this.mounted) document.documentElement.appendChild(this.host);
  }

  unmount() {
    this.host.remove();
  }

  expand() {
    this.mount();
    this.pill.hidden = true;
    this.panel.hidden = false;
  }

  collapse() {
    this.pill.hidden = false;
    this.panel.hidden = true;
  }

  /** Toolbar icon: open if hidden/collapsed, otherwise remove from page. */
  toggle() {
    if (this.mounted && !this.panel.hidden) {
      this.unmount();
      this.dismissed = true;
    } else {
      this.dismissed = false;
      this.expand();
    }
  }

  /** While a fill runs: "Filling…" and the Stop button. */
  startFilling() {
    this.setStatus("Filling…");
    this.stopEl.hidden = false;
  }

  endFilling() {
    this.stopEl.hidden = true;
  }

  /** Back to how the panel looks before any fill. */
  reset() {
    this.endFilling();
    this.setStatus("");
    this.noteEl.hidden = true;
  }

  /** Plain message; clears any earlier report. */
  setStatus(text: string) {
    this.report = null;
    this.items = [];
    this.listEl.replaceChildren();
    this.statusEl.textContent = text;
  }

  /** A short message under the status, e.g. "Saved your answer for next time". */
  note(text: string) {
    this.noteEl.textContent = text;
    this.noteEl.hidden = false;
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => (this.noteEl.hidden = true), 6000);
  }

  /** "Filled 18 of 22 fields" plus a clickable list of what's left. */
  showReport(r: FillReport) {
    this.report = { filled: r.filled, total: r.total };
    if (r.learnedUsed) this.note(`Used ${r.learnedUsed} of your saved answer${r.learnedUsed === 1 ? "" : "s"} (yellow)`);
    // Red first: those are the ones that must be answered.
    this.items = [...r.attention].sort((a, b) => Number(a.status === "uncertain") - Number(b.status === "uncertain"));
    this.render();
  }

  /** The user dealt with a field: drop it from the list. */
  resolve(target: HTMLElement) {
    const item = this.items.find((i) => i.target === target);
    if (!item || !this.report) return;
    this.items = this.items.filter((i) => i !== item);
    if (item.status === "needs-user") this.report.filled++;
    this.render();
  }

  private render() {
    if (!this.report) return;
    const { filled, total } = this.report;
    const red = this.items.filter((i) => i.status === "needs-user").length;
    const yellow = this.items.length - red;
    const parts = [total ? `Filled ${filled} of ${total} fields` : "No form fields found on this page"];
    if (red) parts.push(`${red} need${red === 1 ? "s" : ""} you`);
    if (yellow) parts.push(`${yellow} to check`);
    this.statusEl.textContent = parts.join(" · ");
    this.listEl.replaceChildren(
      ...this.items.map((item) => {
        const li = document.createElement("li");
        const button = document.createElement("button");
        button.className = `item ${item.status}`;
        for (const [cls, text] of [["name", item.label], ["why", item.reason]]) {
          const span = document.createElement("span");
          span.className = cls;
          span.textContent = text;
          button.appendChild(span);
        }
        button.title = item.label;
        button.addEventListener("click", () => this.cb.onJump(item.target));
        li.appendChild(button);
        return li;
      }),
    );
  }
}
