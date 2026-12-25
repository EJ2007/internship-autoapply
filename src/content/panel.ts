import type { AttentionItem, FillReport } from "./engine";
import { barLogoSvg, logoSvg } from "../shared/logo";
import THEME from "../shared/theme.css?inline";
import { FOUND_VIA_OPTIONS, type FoundVia } from "../shared/types";
import { DOT_CSS, dotSvg } from "./marks";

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
${THEME}
${DOT_CSS}
/* High enough to leave a site's "Next" / "Submit" row at the bottom free. */
.wrap {
  position: fixed; right: 0; bottom: min(96px, 20vh); z-index: 2147483647;
  font: 13px/1.4 system-ui, -apple-system, sans-serif; color: var(--aa-text);
}
.pill {
  box-sizing: border-box; width: 42px; height: 112px; padding: 0; cursor: pointer; color: var(--aa-ink);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  border: 1px solid var(--aa-line); border-right: 0; border-radius: 12px 0 0 12px;
  background: var(--aa-glass), var(--aa-glass-base);
  backdrop-filter: blur(10px) saturate(1.5);
  box-shadow: inset 0 1px 0 var(--aa-rim), 0 6px 18px rgba(40, 110, 255, .22);
  transition: width .15s;
}
.pill:hover { width: 48px; }
.pill:focus-visible { outline: 2px solid var(--aa-focus); outline-offset: 2px; }
.pill svg { width: 34px; height: 34px; }
.pill i { width: 14px; height: 2px; margin-bottom: 5px; border-radius: 2px; background: currentColor; opacity: .6; box-shadow: 0 5px currentColor; }
.panel {
  box-sizing: border-box; width: 276px; margin-right: 18px; padding: 14px;
  max-height: calc(100vh - min(96px, 20vh) - 12px); display: flex; flex-direction: column;
  background: var(--aa-card); border: 1px solid var(--aa-border); border-radius: 12px; box-shadow: var(--aa-shadow);
}
.panel > * { flex: none; }
.head { display: flex; align-items: center; gap: 8px; margin-bottom: 12px; }
.title { flex: 1; font-weight: 700; font-size: 14px; }
.icon { border: 0; border-radius: 5px; background: none; cursor: pointer; font-size: 15px; color: var(--aa-muted); padding: 2px 5px; }
.icon:hover { color: var(--aa-text); background: var(--aa-soft); }
label { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; color: var(--aa-muted); }
select { font: inherit; padding: 4px 8px; border: 1px solid var(--aa-border); border-radius: 6px; background: var(--aa-soft); color: var(--aa-text); }
.icon:focus-visible, select:focus-visible { outline: 2px solid var(--aa-focus); outline-offset: 1px; }
.status { margin-top: 12px; color: var(--aa-muted); min-height: 1.4em; }
.note { margin-top: 4px; font-size: 12px; color: var(--aa-ok); }
.panel > .list { flex: 0 1 auto; min-height: 0; list-style: none; margin: 6px 0 0; padding: 0; max-height: 240px; overflow-y: auto; }
.item {
  display: flex; gap: 9px; align-items: flex-start; box-sizing: border-box; width: 100%; padding: 6px 4px;
  text-align: left; font: inherit; color: inherit; cursor: pointer; background: none; border: 0; border-radius: 6px;
}
.item .dot { margin-top: 1px; }
.item:hover, .item:focus-visible { background: var(--aa-soft); }
.item:focus-visible { outline: 2px solid var(--aa-focus); outline-offset: -2px; }
.text { min-width: 0; }
.name { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.why { display: block; font-size: 12px; color: var(--aa-muted); }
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
  private fillEl: HTMLElement;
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
        <button class="pill" title="Open AutoApply" aria-label="Open AutoApply">${barLogoSvg()}<i></i></button>
        <div class="panel" hidden>
          <div class="head">
            <span class="logo-tile">${logoSvg(true)}</span>
            <span class="title">AutoApply</span>
            <span>
              <button class="icon settings" title="Edit profile">⚙</button>
              <button class="icon min" title="Minimize">–</button>
            </span>
          </div>
          <label>Found via
            <select>${FOUND_VIA_OPTIONS.map((o) => `<option>${o}</option>`).join("")}</select>
          </label>
          <button class="btn solid fill">Fill this page</button>
          <button class="btn line stop" hidden>Stop</button>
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
    this.fillEl = root.querySelector(".fill")!;
    this.stopEl = root.querySelector(".stop")!;
    this.select = root.querySelector("select")!;
    this.select.value = foundVia;

    this.pill.addEventListener("click", () => this.expand());
    root.querySelector(".min")!.addEventListener("click", () => this.collapse());
    root.querySelector(".settings")!.addEventListener("click", cb.onOpenSettings);
    this.fillEl.addEventListener("click", cb.onFill);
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

  /** While a fill runs: "Filling…", and Stop takes the place of Fill. */
  startFilling() {
    this.setStatus("Filling…");
    this.fillEl.hidden = true;
    this.stopEl.hidden = false;
  }

  endFilling() {
    this.stopEl.hidden = true;
    this.fillEl.hidden = false;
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
        button.innerHTML = `${dotSvg(item.status)}<span class="text"></span>`;
        for (const [cls, text] of [["name", item.label], ["why", item.reason]]) {
          const span = document.createElement("span");
          span.className = cls;
          span.textContent = text;
          button.lastElementChild!.appendChild(span);
        }
        button.title = item.label;
        button.addEventListener("click", () => this.cb.onJump(item.target));
        li.appendChild(button);
        return li;
      }),
    );
  }
}
