// ================================
// Remote Search Scraper - background.js (MV3)
// ================================

const SERVER_WS_URL = "ws://localhost:3000"; // ĐỔI nếu server của bạn khác
const GOOGLE_ORIGIN_PERMISSION = { origins: ["https://*.google.com/*"] };

let ws = null;
let reconnectDelayMs = 1500;

// ---------- Helpers ----------
function promisifyChrome(fn, ...args) {
  return new Promise((resolve, reject) => {
    fn(...args, (result) => {
      const err = chrome.runtime.lastError;
      if (err) return reject(new Error(err.message));
      resolve(result);
    });
  });
}

function createTab(opts) { return promisifyChrome(chrome.tabs.create, opts); }
function removeTab(tabId) { return promisifyChrome(chrome.tabs.remove, tabId); }
function executeScript(target, files) { return promisifyChrome(chrome.scripting.executeScript, { target, files }); }
function sendMessageToTab(tabId, msg) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, msg, (response) => {
      const err = chrome.runtime.lastError;
      if (err) return reject(err);
      resolve(response);
    });
  });
}
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

async function ensureGooglePermission() {
  return new Promise((resolve) => {
    chrome.permissions.contains(GOOGLE_ORIGIN_PERMISSION, (has) => {
      if (has) return resolve(true);
      chrome.permissions.request(GOOGLE_ORIGIN_PERMISSION, (granted) => resolve(granted));
    });
  });
}

async function sendMessageToTabWithRetry(tabId, payload, { tries = 8, intervalMs = 250 } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await sendMessageToTab(tabId, payload);
      return res;
    } catch (e) {
      if (i === tries - 1) throw e;
      await delay(intervalMs);
    }
  }
}

// ---------- Confirm bằng tab confirm.html ----------
async function confirmJob({ q, id }, timeoutMs = 30000) {
  const url = chrome.runtime.getURL(
    `confirm.html?id=${encodeURIComponent(id)}&q=${encodeURIComponent(q || "")}`
  );

  let tab;
  try {
    tab = await createTab({ url, active: true });
  } catch (e) {
    console.error("Cannot open confirm tab:", e);
    return false;
  }

  return new Promise((resolve) => {
    const timer = setTimeout(async () => {
      try { await removeTab(tab.id); } catch(e){}
      cleanup();
      resolve(false);
    }, timeoutMs);

    function onMsg(msg) {
      if (!msg || msg.type !== "confirm_result" || msg.id !== id) return;
      clearTimeout(timer);
      removeTab(tab.id).catch(() => {});
      cleanup();
      resolve(!!msg.allow);
    }

    function onTabRemoved(removedTabId) {
      if (removedTabId === tab.id) {
        clearTimeout(timer);
        cleanup();
        resolve(false);
      }
    }

    function cleanup() {
      try { chrome.runtime.onMessage.removeListener(onMsg); } catch(e){}
      try { chrome.tabs.onRemoved.removeListener(onTabRemoved); } catch(e){}
    }

    chrome.runtime.onMessage.addListener(onMsg);
    chrome.tabs.onRemoved.addListener(onTabRemoved);
  });
}

// ---------- Xử lý job từ server ----------
async function handleRemoteSearch({ q, id }) {
  try {
    // 1) Hỏi user
    const allowed = await confirmJob({ q, id });
    if (!allowed) {
      safeSendWS({ type: "result", id, ok: false, error: "user_denied_job" });
      return;
    }

    // 2) Xin host permission (Chrome sẽ hiển thị prompt nếu chưa có)
    const okPerm = await ensureGooglePermission();
    if (!okPerm) {
      safeSendWS({ type: "result", id, ok: false, error: "user_denied_permission" });
      return;
    }

    // 3) Mở tab search
    const searchUrl = "https://www.google.com/search?q=" + encodeURIComponent(q || "");
    const tab = await createTab({ url: searchUrl, active: true });
    const tabId = tab.id;

    // 4) Chờ load xong rồi inject
    const onUpdated = async (updatedTabId, info) => {
      if (updatedTabId !== tabId) return;
      if (info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(onUpdated);
        try {
          await delay(100);
          await executeScript({ tabId }, ["contentScript.js"]);
          const response = await sendMessageToTabWithRetry(tabId, { action: "scrape_search", id });
          safeSendWS({ type: "result", id, ok: true, data: response });
          // Nếu muốn đóng tab sau khi xong:
          // await removeTab(tabId);
        } catch (err) {
          console.error("Scrape error:", err);
          safeSendWS({ type: "result", id, ok: false, error: err?.message || "inject_or_send_failed" });
        }
      }
    };
    chrome.tabs.onUpdated.addListener(onUpdated);
  } catch (err) {
    console.error("handleRemoteSearch error:", err);
    safeSendWS({ type: "result", id, ok: false, error: err?.message || "unknown_error" });
  }
}

// ---------- WebSocket ----------
function connectWS() {
  try {
    ws = new WebSocket(SERVER_WS_URL);
  } catch (e) {
    console.error("WS create failed:", e);
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    console.log("[WS] connected");
    reconnectDelayMs = 1500;
  };

  ws.onmessage = (evt) => {
    try {
      const msg = JSON.parse(evt.data);
      if (msg?.type === "search") {
        handleRemoteSearch(msg);
      }
    } catch (e) {
      console.error("WS onmessage parse error:", e);
    }
  };

  ws.onclose = () => {
    console.warn("[WS] closed");
    scheduleReconnect();
  };

  ws.onerror = (e) => {
    console.error("[WS] error:", e);
  };
}

function scheduleReconnect() {
  try { ws?.close?.(); } catch(e){}
  ws = null;
  const delay = Math.min(reconnectDelayMs, 15000);
  setTimeout(connectWS, delay);
  reconnectDelayMs = Math.min(delay * 2, 15000);
}

function safeSendWS(obj) {
  try {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    } else {
      console.warn("WS not open. Dropped message:", obj);
    }
  } catch (e) {
    console.error("WS send failed:", e);
  }
}

// ---------- Optional: bấm icon để test luồng local ----------
chrome.action.onClicked.addListener(() => {
  const fakeJob = { type: "search", q: "site:vnexpress.net AI", id: "local-" + Date.now() };
  handleRemoteSearch(fakeJob);
});

// ---------- Message hub (cho popup & confirm) ----------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "popup_ping") {
    sendResponse({ ok: true });
    return true;
  }
  if (msg?.type === "confirm_result") {
    sendResponse({ ok: true });
    return true;
  }
  // fallback
  sendResponse({ ok: false, reason: "unhandled_message" });
  return true;
});

// ---------- Boot ----------
connectWS();
