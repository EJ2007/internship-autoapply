import type { Message } from "./shared/types";

// Toolbar icon: show/hide the panel on the current tab.
chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return;
  const msg: Message = { type: "toggle-panel" };
  chrome.tabs.sendMessage(tab.id, msg).catch(() => {
    // No content script on this page (e.g. chrome:// pages or the Web Store).
  });
});

// Content scripts can't open the options page themselves.
chrome.runtime.onMessage.addListener((msg: Message) => {
  if (msg.type === "open-options") chrome.runtime.openOptionsPage();
});

// First install: open settings so the profile can be imported.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});
