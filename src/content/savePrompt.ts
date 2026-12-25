import { describeLogic, excludeText, includeText, matchScore, parseExclude, parseInclude, type Logic } from "../shared/logic";
import THEME from "../shared/theme.css?inline";

/**
 * Extra feature: the "Save your answer for next time?" card.
 * Shown on the right side of the page, in its own closed shadow root.
 * Step 1 asks Yes / No; Yes shows editable keywords and a Save button.
 */
export interface SaveRequest extends Logic {
  label: string;
  answer: string;
  /** The question as the matcher sees it, to check the keywords against. */
  question: string;
  /** Updating an answer saved earlier rather than adding one. */
  updating: boolean;
}

export interface SaveCallbacks {
  onSave: (logic: Logic) => void;
  onNo: () => void;
}

const CSS = `
:host { all: initial; }
${THEME}
.card {
  box-sizing: border-box; position: fixed; right: 18px; top: 90px; z-index: 2147483647; width: 296px; padding: 14px;
  font: 13px/1.4 system-ui, -apple-system, sans-serif; color: var(--aa-text);
  background: var(--aa-card); border: 1px solid var(--aa-border); border-radius: 12px; box-shadow: var(--aa-shadow);
}
.title { font-weight: 700; font-size: 14px; margin-bottom: 6px; }
.q { color: var(--aa-muted); margin-bottom: 2px; overflow-wrap: anywhere; }
.a { font-weight: 600; margin-bottom: 12px; overflow-wrap: anywhere; }
.row { display: flex; gap: 10px; }
.row .btn { flex: 1; }
label { display: block; font-weight: 600; margin-bottom: 4px; }
input {
  box-sizing: border-box; width: 100%; font: inherit; padding: 6px 8px; margin-bottom: 4px;
  border: 1px solid var(--aa-border); border-radius: 6px; background: var(--aa-soft); color: var(--aa-text);
}
input:focus-visible { outline: 2px solid var(--aa-focus); outline-offset: 0; }
.hint { font-size: 12px; color: var(--aa-muted); margin-bottom: 10px; }
.logic { font-size: 12px; font-weight: 600; margin-bottom: 12px; color: var(--aa-ok); overflow-wrap: anywhere; }
.logic.warn { color: var(--aa-warn); }
.more { font-size: 12px; color: var(--aa-muted); margin-top: 8px; }
.done { color: var(--aa-ok); font-weight: 600; }
[hidden] { display: none !important; }
`;

export class SavePrompt {
  private host = document.createElement("autoapply-save");
  private root: ShadowRoot;

  constructor() {
    this.root = this.host.attachShadow({ mode: "closed" });
  }

  get open() {
    return this.host.isConnected;
  }

  close() {
    this.host.remove();
  }

  show(req: SaveRequest, waiting: number, cb: SaveCallbacks) {
    this.root.innerHTML = `<style>${CSS}</style>
      <div class="card" role="dialog" aria-label="Save your answer">
        <div class="ask">
          <div class="title">${req.updating ? "Update your saved answer?" : "Save your answer for next time?"}</div>
          <div class="q"></div>
          <div class="a"></div>
          <div class="row"><button class="btn solid yes">Yes</button><button class="btn line no">No</button></div>
        </div>
        <div class="keys" hidden>
          <label for="kw">Must include</label>
          <input id="kw" placeholder="serve or service, military" />
          <div class="hint">Comma = both must appear. “or” = either one is fine.</div>
          <label for="not">Must not include</label>
          <input id="not" placeholder="optional, e.g. family, spouse" />
          <div class="hint">Skips questions with any of these.</div>
          <div class="logic" aria-live="polite"></div>
          <div class="row"><button class="btn solid save">Save</button><button class="btn line cancel">Cancel</button></div>
        </div>
        <div class="more" ${waiting ? "" : "hidden"}>${waiting} more answer${waiting === 1 ? "" : "s"} waiting</div>
      </div>`;
    const $ = <T extends HTMLElement>(sel: string) => this.root.querySelector(sel) as T;
    $(".q").textContent = req.label;
    $(".a").textContent = `“${req.answer}”`;
    const input = $<HTMLInputElement>("#kw");
    const not = $<HTMLInputElement>("#not");
    input.value = includeText(req.include);
    not.value = excludeText(req.exclude);
    const logic = (): Logic => ({ include: parseInclude(input.value), exclude: parseExclude(not.value) });
    const preview = () => {
      const l = logic();
      const fits = matchScore(l, req.question) > 0;
      $(".logic").classList.toggle("warn", !fits);
      $(".logic").textContent = !l.include.length ? "Add at least one keyword" : `${fits ? "✓ Matches" : "Doesn't match this question"}: ${describeLogic(l)}`;
    };
    preview();
    for (const box of [input, not]) box.addEventListener("input", preview);

    $(".yes").addEventListener("click", () => {
      $(".ask").hidden = true;
      $(".keys").hidden = false;
      input.focus();
    });
    const no = () => {
      this.close();
      cb.onNo();
    };
    $(".no").addEventListener("click", no);
    $(".cancel").addEventListener("click", no);
    const save = () => {
      const l = logic();
      if (!l.include.length) return input.focus();
      cb.onSave(l);
    };
    $(".save").addEventListener("click", save);
    for (const box of [input, not]) {
      box.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          save();
        }
        if (e.key === "Escape") no();
      });
    }
    if (!this.open) document.documentElement.appendChild(this.host);
  }

  /** Brief confirmation, then close (or the caller shows the next one). */
  saved(then: () => void) {
    const card = this.root.querySelector(".card");
    if (card) card.innerHTML = `<div class="done">Saved ✓</div>`;
    setTimeout(() => {
      this.close();
      then();
    }, 900);
  }

  /** Whether an event came from inside the card. */
  owns(e: Event) {
    return e.composedPath().includes(this.host);
  }
}
