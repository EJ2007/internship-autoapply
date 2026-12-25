import { getLearnedAnswers, getProfile, getSettings, saveLearnedAnswers, saveProfile, saveSettings } from "../shared/storage";
import { LANGUAGE_LEVEL_LABELS, LANGUAGE_LEVELS, LANGUAGE_SKILLS, migrateProfile, toLanguageLevel } from "../shared/languages";
import { describeLogic, excludeText, includeText, parseExclude, parseInclude } from "../shared/logic";
import { logoSvg } from "../shared/logo";
import type { Json, JsonObject, LearnedAnswer, Profile } from "../shared/types";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const els = {
  save: $<HTMLButtonElement>("save"),
  status: $("status"),
  importInput: $<HTMLInputElement>("import"),
  exportBtn: $<HTMLButtonElement>("export"),
  clear: $<HTMLButtonElement>("clear"),
  empty: $("empty"),
  profile: $("profile"),
  learned: $("learned"),
  addAnswer: $<HTMLButtonElement>("add-answer"),
  savedToggle: $<HTMLInputElement>("saved-toggle"),
};

$("logo").innerHTML = logoSvg();

/** Working copy edited in place by the form; saved on "Save". */
let draft: Profile | null = null;

// ---------- helpers ----------

function humanize(key: string): string {
  if (/^\d+$/.test(key)) return `#${Number(key) + 1}`;
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}

const isObject = (v: Json): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

function setDirty(dirty: boolean, msg = "") {
  els.save.disabled = !dirty;
  els.status.textContent = dirty ? "Unsaved changes" : msg;
}

/** An empty copy of an object, used when adding a new list item (e.g. a job). */
function blankLike(v: Json): Json {
  if (Array.isArray(v)) return [];
  if (isObject(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankLike(x)]));
  if (typeof v === "boolean") return false;
  return "";
}

/** A level field inside a spokenLanguages entry ({ language, overall, speaking, ... }). */
function isLanguageLevel(parent: JsonObject | Json[], key: string | number): boolean {
  return !Array.isArray(parent) && "language" in parent && (LANGUAGE_SKILLS as readonly (string | number)[]).includes(key);
}

// ---------- renderer ----------
// Renders any JSON shape: objects -> fieldsets, string lists -> comma lists,
// object lists -> repeatable cards. Keys starting with "_" are shown as notes.

function renderValue(parent: JsonObject | Json[], key: string | number, label: string, container: HTMLElement) {
  const value = (parent as Record<string | number, Json>)[key];
  const set = (v: Json) => {
    (parent as Record<string | number, Json>)[key] = v;
    setDirty(true);
  };

  if (isObject(value)) {
    container.appendChild(renderObject(value, label));
    return;
  }

  if (Array.isArray(value) && value.some(isObject)) {
    container.appendChild(renderObjectList(value, label));
    return;
  }

  const row = document.createElement("div");
  row.className = "row";
  const lab = document.createElement("label");
  lab.textContent = label;
  row.appendChild(lab);

  if (isLanguageLevel(parent, key)) {
    // Spoken-language levels: one of four choices, blank = use the overall level.
    const sel = document.createElement("select");
    const blank = key === "overall" ? "— not set —" : "— same as overall —";
    sel.add(new Option(blank, ""));
    for (const lv of LANGUAGE_LEVELS) sel.add(new Option(LANGUAGE_LEVEL_LABELS[lv], lv));
    sel.value = toLanguageLevel(value) ?? "";
    sel.onchange = () => set(sel.value);
    row.appendChild(sel);
  } else if (typeof value === "boolean") {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = value;
    cb.onchange = () => set(cb.checked);
    row.appendChild(cb);
  } else if (Array.isArray(value)) {
    const input = document.createElement("input");
    input.type = "text";
    input.value = value.join(", ");
    input.placeholder = "comma-separated";
    input.oninput = () =>
      set(input.value.split(",").map((s) => s.trim()).filter(Boolean));
    row.appendChild(input);
  } else {
    const text = value === null ? "" : String(value);
    const long = text.length > 80;
    const input = long ? document.createElement("textarea") : document.createElement("input");
    if (input instanceof HTMLInputElement) input.type = "text";
    input.value = text;
    if (value === null) {
      input.classList.add("missing");
      input.placeholder = "not set";
    }
    input.oninput = () => {
      input.classList.remove("missing");
      if (typeof value === "number" && input.value.trim() !== "" && !isNaN(Number(input.value))) {
        set(Number(input.value));
      } else {
        set(input.value);
      }
    };
    row.appendChild(input);
  }
  container.appendChild(row);
}

function renderObject(obj: JsonObject, label: string): HTMLElement {
  const fs = document.createElement("fieldset");
  const lg = document.createElement("legend");
  lg.textContent = label;
  fs.appendChild(lg);
  for (const [k, v] of Object.entries(obj)) {
    if (k.startsWith("_")) {
      const note = document.createElement("div");
      note.className = "note";
      note.textContent = String(v);
      fs.appendChild(note);
      continue;
    }
    renderValue(obj, k, humanize(k), fs);
  }
  return fs;
}

function renderObjectList(list: Json[], label: string): HTMLElement {
  const fs = document.createElement("fieldset");
  const lg = document.createElement("legend");
  lg.textContent = label;
  fs.appendChild(lg);

  list.forEach((item, i) => {
    const title = isObject(item)
      ? String(item.title ?? item.language ?? (isObject(item.school) ? item.school.value : "") ?? "") || `#${i + 1}`
      : `#${i + 1}`;
    const wrap = document.createElement("div");
    renderValue(list, i, title, wrap);
    const actions = document.createElement("div");
    actions.className = "item-actions";
    const rm = document.createElement("button");
    rm.className = "btn danger small";
    rm.textContent = "Remove";
    rm.onclick = () => {
      list.splice(i, 1);
      setDirty(true);
      renderProfile();
    };
    actions.appendChild(rm);
    wrap.appendChild(actions);
    fs.appendChild(wrap);
  });

  const add = document.createElement("button");
  add.className = "btn line small";
  add.textContent = `Add ${label.toLowerCase()} entry`;
  add.onclick = () => {
    list.push(list.length ? blankLike(list[0]) : {});
    setDirty(true);
    renderProfile();
  };
  fs.appendChild(add);
  return fs;
}

function renderProfile() {
  els.profile.replaceChildren();
  els.empty.hidden = draft !== null;
  if (!draft) return;
  for (const [k, v] of Object.entries(draft)) {
    if (k.startsWith("_")) continue;
    if (isObject(v) || (Array.isArray(v) && v.some(isObject))) {
      renderValue(draft, k, humanize(k), els.profile);
    } else {
      // top-level scalars / string lists (e.g. "awards") get their own card
      const fs = document.createElement("fieldset");
      const lg = document.createElement("legend");
      lg.textContent = humanize(k);
      fs.appendChild(lg);
      renderValue(draft, k, humanize(k), fs);
      els.profile.appendChild(fs);
    }
  }
}

// ---------- saved answers ----------

/** As stored; a new rule joins once it has keywords and an answer. */
let answers: LearnedAnswer[] = [];

function renderAnswers() {
  els.learned.replaceChildren(...answers.map((a) => answerCard(a)));
  if (answers.length) return;
  const empty = document.createElement("div");
  empty.className = "empty";
  empty.textContent = "No saved answers yet. When you answer a question yourself, the extension offers to save it. You can also add one here.";
  els.learned.appendChild(empty);
}

/** One saved answer: two keyword boxes, the answer, and what the keywords mean. Saves as you go. */
function answerCard(a: LearnedAnswer): HTMLElement {
  const card = document.createElement("fieldset");
  card.className = "answer";
  if (a.originalQuestion) {
    const from = document.createElement("div");
    from.className = "note";
    from.textContent = `Saved from “${a.originalQuestion}” on ${a.source}`;
    card.appendChild(from);
  }
  const box = (label: string, value: string, placeholder: string) => {
    const row = document.createElement("label");
    row.className = "row";
    const name = document.createElement("span");
    name.textContent = label;
    const input = document.createElement("input");
    input.type = "text";
    input.value = value;
    input.placeholder = placeholder;
    row.append(name, input);
    card.appendChild(row);
    return input;
  };
  const include = box("Must include", includeText(a.include), "serve or service, military");
  const exclude = box("Must not include", excludeText(a.exclude), "optional, e.g. family, spouse");
  const answer = box("Answer", a.answer, "Yes");
  const foot = document.createElement("div");
  foot.className = "answer-foot";
  const logic = document.createElement("span");
  const del = document.createElement("button");
  del.className = "btn danger small";
  del.textContent = "Delete";
  foot.append(logic, del);
  card.appendChild(foot);

  const read = () => ({ include: parseInclude(include.value), exclude: parseExclude(exclude.value), answer: answer.value.trim() });
  const show = () => {
    const now = read();
    const missing = !now.include.length ? "a keyword" : !now.answer ? "an answer" : "";
    logic.className = missing ? "logic warn" : "logic";
    logic.textContent = missing ? `Not saved yet: add ${missing}` : `✓ Matches: ${describeLogic(now)}`;
    return missing ? null : now;
  };
  show();
  for (const input of [include, exclude, answer]) {
    input.oninput = show;
    input.onchange = async () => {
      const now = show();
      if (!now) return;
      Object.assign(a, now, { updatedAt: Date.now() });
      if (!answers.includes(a)) answers.push(a);
      await saveLearnedAnswers(answers);
    };
  }
  del.onclick = async () => {
    const i = answers.indexOf(a);
    if (i < 0) return card.remove();
    answers.splice(i, 1);
    await saveLearnedAnswers(answers);
    renderAnswers();
  };
  return card;
}

els.addAnswer.onclick = () => {
  els.learned.querySelector(".empty")?.remove();
  const card = answerCard({ question: "", originalQuestion: "", include: [], exclude: [], answer: "", source: "", updatedAt: Date.now() });
  els.learned.appendChild(card);
  card.querySelector("input")!.focus();
};

// An answer saved on a job page while this page is open: show it, so saving here doesn't drop it.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !changes.learnedAnswers) return;
  const latest = await getLearnedAnswers();
  const key = (list: LearnedAnswer[]) => list.map((a) => `${describeLogic(a)}|${a.answer}`).join("\n");
  if (key(latest) === key(answers)) return;
  answers = latest;
  renderAnswers();
});

els.savedToggle.onchange = () => void saveSettings({ savedAnswers: els.savedToggle.checked });

// ---------- toolbar ----------

els.save.onclick = async () => {
  if (!draft) return;
  await saveProfile(draft);
  setDirty(false, "Saved ✓");
};

els.importInput.onchange = async () => {
  const file = els.importInput.files?.[0];
  els.importInput.value = "";
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text()) as Json;
    if (!isObject(parsed)) throw new Error("The file must contain a JSON object.");
    draft = migrateProfile(parsed);
    await saveProfile(draft);
    renderProfile();
    setDirty(false, `Imported ${file.name} ✓`);
  } catch (e) {
    els.status.textContent = `Import failed: ${(e as Error).message}`;
  }
};

els.exportBtn.onclick = () => {
  if (!draft) return;
  const blob = new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "autoapply-profile.json";
  a.click();
  URL.revokeObjectURL(a.href);
};

els.clear.onclick = async () => {
  // Two-click confirm instead of a browser dialog.
  if (els.clear.dataset.armed !== "1") {
    els.clear.dataset.armed = "1";
    els.clear.textContent = "Click again to clear";
    setTimeout(() => {
      els.clear.dataset.armed = "";
      els.clear.textContent = "Clear profile";
    }, 3000);
    return;
  }
  await chrome.storage.local.remove("profile");
  draft = null;
  renderProfile();
  setDirty(false, "Profile cleared");
  els.clear.dataset.armed = "";
  els.clear.textContent = "Clear profile";
};

window.addEventListener("beforeunload", (e) => {
  if (!els.save.disabled) e.preventDefault();
});

// ---------- init ----------

(async () => {
  draft = await getProfile();
  renderProfile();
  answers = await getLearnedAnswers();
  renderAnswers();
  els.savedToggle.checked = (await getSettings()).savedAnswers;
})();
