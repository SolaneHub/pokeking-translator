importScripts('browser-polyfill.min.js');

const DICTIONARY_URL = "https://compscimmo.github.io/pokeking-translator/dictionary.json";
const DICTIONARY_STORAGE_KEY = "myDictionary";
const UPDATE_INTERVAL_MINUTES = 60;

async function loadLocalOverrides() {
    try {
        const res = await fetch(chrome.runtime.getURL("overrides.json"));
        if (!res.ok) {
            return {};
        }
        return await res.json();
    } catch (error) {
        console.warn("Background: Failed to load local overrides.json:", error);
        return {};
    }
}

async function fetchAndUpdateDictionary() {
    console.log("Background: Attempting to fetch and update dictionary...");
    const overrides = await loadLocalOverrides();
    let remoteDict = {};
    try {
        const response = await fetch(DICTIONARY_URL);
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        remoteDict = await response.json();
    } catch (error) {
        console.error("Background: Failed to fetch remote dictionary, using cached/overrides:", error);
        const cached = await browser.storage.local.get(DICTIONARY_STORAGE_KEY);
        remoteDict = cached[DICTIONARY_STORAGE_KEY] || {};
    }

    // Local overrides always win so fixed Pokeking shorthand never reverts.
    const merged = { ...remoteDict, ...overrides };
    await browser.storage.local.set({
        [DICTIONARY_STORAGE_KEY]: merged,
        lastDictionaryUpdate: Date.now()
    });
    console.log(`Background: Dictionary saved (${Object.keys(merged).length} entries, ${Object.keys(overrides).length} overrides).`);
    return merged;
}

async function getDictionary() {
    const result = await browser.storage.local.get(DICTIONARY_STORAGE_KEY);
    const cached = result[DICTIONARY_STORAGE_KEY] || {};
    if (Object.keys(cached).length === 0) {
        // Await initial fetch so first page load never receives an empty dictionary.
        return await fetchAndUpdateDictionary();
    }
    const overrides = await loadLocalOverrides();
    return { ...cached, ...overrides };
}

function createContextMenuItem() {
    browser.contextMenus.removeAll(() => {
        browser.contextMenus.create({
            id: "pokekingReportError",
            title: "Pokeking Translator: Report Error/Mistranslation",
            contexts: ["selection", "page"],
        });
    });
}

browser.runtime.onInstalled.addListener(async () => {
    await fetchAndUpdateDictionary();
    createContextMenuItem();
});

browser.alarms.create('updateDictionary', { periodInMinutes: UPDATE_INTERVAL_MINUTES });

browser.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === 'updateDictionary') {
        await fetchAndUpdateDictionary();
    }
});

browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === "getDictionary") {
        (async () => {
            const dict = await getDictionary();
            sendResponse({ dictionary: dict });
        })();
        return true;
    }
});

browser.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "pokekingReportError" && tab?.id) {
        await browser.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["get_selection_and_dispatch.js"]
        });
    }
});
