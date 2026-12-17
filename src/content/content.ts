import { getLearnedAnswers, getProfile, getSettings, saveLearnedAnswers, saveSettings } from "../shared/storage";
import type { Message } from "../shared/types";
import { fillPage, type FillReport, type Learnable } from "./engine";
import { answerOf, findSaved, parseKeywords, suggestKeywords } from "./engine/learn";
import { SavePrompt } from "./savePrompt";
import { Highlighter } from "./engine/highlight";
import { scanFields } from "./engine/scan";
import { Panel } from "./panel";

// Only the top frame shows a panel for now. Embedded ATS iframes are handled later.
if (window.top === window) void main();

/** Scroll to a field and put the cursor in it. */
function jumpTo(target: HTMLElement) {
  target.scrollIntoView({ block: "center", behavior: "smooth" });
  const control = target.matches("input, select, textarea, button") ? target : target.querySelector<HTMLElement>("input, select, textarea, button");
  (control ?? target).focus({ preventScroll: true });
}

async function main() {
  const settings = await getSettings();
  const highlighter = new Highlighter((el) => panel.resolve(el));
  let filling = false;

  // ---- extra feature: offer to save answers the user gives in red / yellow fields ----
  // Everything about it is in this block, engine/learn.ts and savePrompt.ts; with
  // "savedAnswers" off (or the block removed) filling works exactly the same.
  let watched: Learnable[] = [];
  /** Answer each field had when we last asked about it (or the user said No). */
  const asked = new Map<Learnable, string>();
  const queue: Learnable[] = [];
  const prompt = new SavePrompt();

  async function showNext() {
    if (prompt.open) return;
    const w = queue.shift();
    if (!w) return;
    const answer = answerOf(w.field);
    if (!answer || asked.get(w) === answer) return void showNext();
    asked.set(w, answer);
    const existing = findSaved(await getLearnedAnswers(), w.key);
    prompt.show(
      { label: w.label, answer, keywords: existing?.keywords ?? suggestKeywords(w.key), updating: !!existing },
      queue.length,
      {
        onNo: () => void showNext(),
        onSave: async (text) => {
          const keywords = parseKeywords(text);
          const latest = answerOf(w.field) || answer;
          asked.set(w, latest);
          const list = await getLearnedAnswers();
          const entry = { question: w.key, keywords, originalQuestion: w.label, answer: latest, source: location.hostname, updatedAt: Date.now() };
          // Replace the entry being updated, or one with the same keywords.
          const id = (a: { question: string; keywords?: string[] }) => (a.keywords?.length ? a.keywords : [a.question]).join(",");
          let i = existing ? list.findIndex((a) => id(a) === id(existing)) : -1;
          if (i < 0) i = list.findIndex((a) => id(a) === keywords.join(","));
          if (i >= 0) list[i] = entry;
          else list.push(entry);
          await saveLearnedAnswers(list);
          prompt.saved(() => void showNext());
        },
      },
    );
  }
  async function offerToSave() {
    if (!watched.length || !(await getSettings()).savedAnswers) return;
    for (const w of watched) {
      const answer = answerOf(w.field);
      if (answer && answer !== w.ours && asked.get(w) !== answer && !queue.includes(w)) queue.push(w);
    }
    void showNext();
  }
  let offerTimer: number | undefined;
  for (const type of ["change", "focusout", "click"]) {
    document.addEventListener(type, (e) => {
      if (!e.isTrusted || prompt.owns(e) || !watched.length) return;
      clearTimeout(offerTimer);
      offerTimer = window.setTimeout(() => void offerToSave(), 500);
    }, true);
  }

  async function runFill(): Promise<Omit<FillReport, "attention" | "learnable"> | { error: string }> {
    const profile = await getProfile();
    if (!profile) {
      panel.setStatus("No profile yet: click ⚙ to import it.");
      return { error: "no-profile" };
    }
    const { foundVia, savedAnswers } = await getSettings();
    panel.setStatus("Filling…");
    const learned = savedAnswers ? await getLearnedAnswers() : undefined;
    const report = await fillPage({ profile, foundVia, learned }, highlighter);
    watched = savedAnswers ? report.learnable : [];
    queue.length = 0;
    panel.showReport(report);
    const { attention: _attention, learnable: _learnable, ...serializable } = report;
    return serializable;
  }

  const panel = new Panel(
    {
      onFill: () => {
        if (filling) return; // ignore double clicks while a fill is running
        filling = true;
        void runFill().finally(() => (filling = false));
      },
      onFoundViaChange: (v) => void saveSettings({ foundVia: v }),
      onJump: (target) => {
        if (!target.isConnected) return panel.setStatus("The page has changed. Click Fill again to refresh the list.");
        jumpTo(target);
        highlighter.flash(target);
      },
      onOpenSettings: () => {
        const msg: Message = { type: "open-options" };
        void chrome.runtime.sendMessage(msg);
      },
    },
    settings.foundVia,
  );

  chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
    if (msg.type === "toggle-panel") panel.toggle();
    if (msg.type === "fill") {
      panel.expand();
      void runFill().then(sendResponse);
      return true; // async response
    }
  });

  // Show the small "AutoApply" pill automatically on pages that look like a form.
  // Many application forms render late (SPAs), so keep watching.
  const MIN_FIELDS = 3;
  const check = () => {
    if (!panel.mounted && !panel.dismissed && scanFields().length >= MIN_FIELDS) panel.mount();
  };
  check();
  let timer: number | undefined;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = window.setTimeout(check, 500);
  }).observe(document.body, { childList: true, subtree: true });
}
