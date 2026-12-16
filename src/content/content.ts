import { getProfile, getSettings, saveSettings } from "../shared/storage";
import type { Message } from "../shared/types";
import { fillPage, type FillReport } from "./engine";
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

  async function runFill(): Promise<Omit<FillReport, "attention"> | { error: string }> {
    const profile = await getProfile();
    if (!profile) {
      panel.setStatus("No profile yet: click ⚙ to import it.");
      return { error: "no-profile" };
    }
    const { foundVia } = await getSettings();
    panel.setStatus("Filling…");
    const report = await fillPage({ profile, foundVia }, highlighter);
    panel.showReport(report);
    const { attention: _attention, ...serializable } = report;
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
