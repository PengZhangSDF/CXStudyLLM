import { capturePage } from "./capture.js";

const activeCaptures = new Set();
const MAX_IMAGE_BASE64_LENGTH = 4 * Math.ceil(10 * 1024 * 1024 / 3);
let fontTable;

async function captureQuestion(sender, bounds) {
  const tabId = sender.tab?.id;
  if (!Number.isInteger(tabId) || !sender.documentId) throw new Error("无法定位当前标签页。");
  if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) ||
      bounds.x < 0 || bounds.y < 0 || bounds.width < 1 || bounds.height < 1) throw new Error("题目截图范围无效。");
  if (activeCaptures.has(tabId)) throw new Error("此标签页正在截图，请稍后重试。");
  activeCaptures.add(tabId);
  try {
    const { url } = await capturePage(tabId, { bounds });
    if (url.length > MAX_IMAGE_BASE64_LENGTH) throw new Error("题目截图超过 10 MiB。");
    return { url };
  } finally {
    activeCaptures.delete(tabId);
  }
}

async function requestModel({ url, method, key, data, timeout }) {
  const endpoint = new URL(url);
  const local = endpoint.hostname === "localhost" || endpoint.hostname === "127.0.0.1";
  if (endpoint.username || endpoint.password || (endpoint.protocol !== "https:" && !(local && endpoint.protocol === "http:")) ||
      (method !== "GET" && method !== "POST") || typeof key !== "string" || !key) {
    throw new Error("API 请求配置无效。");
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort("timeout"), Math.min(90_000, Math.max(1000, Number(timeout) || 90000)));
  try {
    // A single message event can run for 90 seconds, but slow response headers can suspend a service worker.
    const keepAlive = setInterval(() => { void chrome.runtime.getPlatformInfo().catch(() => {}); }, 20000);
    try {
      const response = await fetch(endpoint, {
        method,
        headers: method === "POST" ? { "Content-Type": "application/json", Authorization: "Bearer " + key } : { Authorization: "Bearer " + key },
        body: method === "POST" ? data : undefined,
        credentials: "omit",
        redirect: "error",
        signal: controller.signal
      });
      return { status: response.status, responseText: await response.text() };
    } finally {
      clearInterval(keepAlive);
    }
  } catch {
    return controller.signal.aborted ? { timeout: true } : { error: "API 网络请求失败。" };
  } finally {
    clearTimeout(timeoutId);
  }
}

const examReviewPrefix = (tabId) => "examReview:" + tabId + ":";
async function examReview({ key, state }, sender) {
  const page = new URL(sender.url);
  if (!/^\/(?:exam-ans|mooc-ans)\/exam\/test\/reVersionTestStartNew$/.test(page.pathname)) {
    throw new Error("考试检查状态只能从考试页面访问。");
  }
  const slot = examReviewPrefix(sender.tab.id) + sender.frameId;
  if (state === undefined) {
    const { [slot]: saved } = await chrome.storage.session.get(slot);
    return { state: saved?.key === key && saved.expires > Date.now() ? saved.state : null };
  }
  if (state === null) await chrome.storage.session.remove(slot);
  else await chrome.storage.session.set({ [slot]: { key, state, expires: Date.now() + 120_000 } });
  return {};
}
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const prefix = examReviewPrefix(tabId);
  const keys = (await chrome.storage.session.getKeys()).filter((key) => key.startsWith(prefix));
  if (keys.length) await chrome.storage.session.remove(keys);
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab) return;
  let work;
  if (message?.type === "study:exam-review") work = examReview(message, sender);
  if (message?.type === "study:capture") work = captureQuestion(sender, message.bounds);
  if (message?.type === "study:request") work = requestModel(message);
  if (message?.type === "study:font-table") {
    fontTable ??= fetch(chrome.runtime.getURL("vendor/ttf.json"))
      .then(async (response) => ({ table: await response.text() }))
      .catch((error) => { fontTable = undefined; throw error; });
    work = fontTable;
  }
  if (!work) return;
  work.then(reply, (error) => reply({ error: error.message || "扩展操作失败。" }));
  return true;
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!Number.isInteger(tab.id)) return;
  const url = new URL(chrome.runtime.getURL("panel.html"));
  url.searchParams.set("tab", String(tab.id));
  await chrome.tabs.create({ url: url.href, windowId: tab.windowId, openerTabId: tab.id, index: tab.index + 1 });
});
