import { getLearnedAnswers, getProfile, getSettings, saveLearnedAnswers, saveProfile, saveSettings } from "../shared/storage";
import { LANGUAGE_LEVEL_LABELS, LANGUAGE_LEVELS, LANGUAGE_SKILLS, migrateProfile, toLanguageLevel } from "../shared/languages";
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
  savedToggle: $<HTMLInputElement>("saved-toggle"),
};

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
    rm.className = "small danger";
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
  add.className = "small";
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

// ---------- learned answers ----------

async function renderLearned() {
  const list = await getLearnedAnswers();
  els.learned.replaceChildren();
  if (!list.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No saved answers yet. When you answer a question yourself, the extension offers to save it.";
    els.learned.appendChild(empty);
    return;
  }
  const table = document.createElement("table");
  table.innerHTML = "<thead><tr><th>Question</th><th>Keywords (all must appear)</th><th>Answer</th><th>Saved on</th><th></th></tr></thead>";
  const tbody = document.createElement("tbody");
  list.forEach((a: LearnedAnswer, i) => {
    const tr = document.createElement("tr");
    const cell = (text: string) => {
      const td = document.createElement("td");
      td.textContent = text;
      tr.appendChild(td);
    };
    cell(a.originalQuestion);
    const kwTd = document.createElement("td");
    const kw = document.createElement("input");
    kw.type = "text";
    kw.value = (a.keywords?.length ? a.keywords : [a.question]).join(", ");
    kw.onchange = async () => {
      const words = [...new Set(kw.value.split(/[,;]/).map((w) => normalizeKeyword(w)).filter(Boolean))];
      if (!words.length) return void (kw.value = (a.keywords ?? [a.question]).join(", "));
      a.keywords = words;
      kw.value = words.join(", ");
      await saveLearnedAnswers(list);
    };
    kwTd.appendChild(kw);
    tr.appendChild(kwTd);
    cell(a.answer);
    cell(a.source);
    const td = document.createElement("td");
    const del = document.createElement("button");
    del.className = "small danger";
    del.textContent = "Delete";
    del.onclick = async () => {
      list.splice(i, 1);
      await saveLearnedAnswers(list);
      renderLearned();
    };
    td.appendChild(del);
    tr.appendChild(td);
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);
  els.learned.appendChild(table);
}

/** Same normalization the page uses: lowercase, no accents or punctuation. */
function normalizeKeyword(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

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
  renderLearned();
  els.savedToggle.checked = (await getSettings()).savedAnswers;
})();
