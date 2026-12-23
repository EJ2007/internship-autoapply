import { describeLogic, excludeText, includeText, matchScore, parseExclude, parseInclude, type Logic } from "../shared/logic";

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
.card {
  position: fixed; right: 18px; top: 90px; z-index: 2147483647; width: 270px;
  font: 13px/1.4 system-ui, -apple-system, sans-serif; color: #1d1d1f;
  background: #fff; border: 1px solid #d4d4d8; border-radius: 10px; padding: 12px;
  box-shadow: 0 6px 24px rgba(0,0,0,.16);
}
.title { font-weight: 700; margin-bottom: 6px; }
.q { color: #52525b; margin-bottom: 2px; overflow-wrap: anywhere; }
.a { font-weight: 600; margin-bottom: 10px; overflow-wrap: anywhere; }
.row { display: flex; gap: 8px; }
button { font: inherit; padding: 6px 12px; border-radius: 6px; cursor: pointer; border: 1px solid #d4d4d8; background: #fff; color: #1d1d1f; }
button.primary { background: #2563eb; border-color: #2563eb; color: #fff; }
label { display: block; font-weight: 600; margin-bottom: 4px; }
input { box-sizing: border-box; width: 100%; font: inherit; padding: 5px 8px; border: 1px solid #d4d4d8; border-radius: 6px; margin-bottom: 4px; }
.hint { font-size: 12px; color: #6b6b70; margin-bottom: 10px; }
.logic { font-size: 12px; font-weight: 600; margin-bottom: 10px; color: #15803d; overflow-wrap: anywhere; }
.logic.warn { color: #b45309; }
.more { font-size: 12px; color: #6b6b70; margin-top: 8px; }
.done { color: #15803d; font-weight: 600; }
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
          <div class="row"><button class="primary yes">Yes</button><button class="no">No</button></div>
        </div>
        <div class="keys" hidden>
          <label for="kw">Must include</label>
          <input id="kw" placeholder="serve or service, military" />
          <div class="hint">Comma = both must appear. “or” = either one is fine.</div>
          <label for="not">Must not include</label>
          <input id="not" placeholder="optional, e.g. family, spouse" />
          <div class="hint">Skips questions with any of these.</div>
          <div class="logic" aria-live="polite"></div>
          <div class="row"><button class="primary save">Save</button><button class="cancel">Cancel</button></div>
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
