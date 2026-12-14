(() => {
  const bridgeEvent = "cx-study:page-action";
  const xhr = (options) => {
    const key = options.headers?.Authorization?.slice("Bearer ".length);
    chrome.runtime.sendMessage({
      type: "study:request", url: options.url, method: options.method, data: options.data, timeout: options.timeout, key
    }).then((result) => {
      if (result?.timeout) options.ontimeout();
      else if (result?.error || !result) options.onerror();
      else options.onload(result);
    }, () => options.onerror());
  };
  async function capture(bounds) {
    const result = await chrome.runtime.sendMessage({ type: "study:capture", bounds }).catch(() => null);
    if (!result) throw new Error("扩展后台未连接，请刷新当前页面。");
    if (result.error) throw new Error(result.error);
    return result;
  }
  function pageAction(doc, action, args = {}) {
    const detail = { action, args };
    // Chromium keeps DOM events available across worlds, but JS objects are isolated.
    const element = doc.createElement("span");
    element.hidden = true;
    element.setAttribute("data-cx-args", JSON.stringify(detail));
    doc.documentElement.append(element);
    try {
      element.dispatchEvent(new Event(bridgeEvent, { bubbles: true }));
      const result = element.getAttribute("data-cx-result");
      return result === null ? undefined : JSON.parse(result);
    } finally {
      element.remove();
    }
  }
  const settingsListeners = new Set();
  const loadSettings = () => chrome.storage.local.get("studyConfig").then(({ studyConfig = {} }) => ({
    ...studyConfig,
    visionApiKey: CxVision.savedKey(studyConfig.visionApiKey, studyConfig.visionApiUrl, studyConfig.visionApiKeyEndpoint)
  }));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.studyConfig) {
      void loadSettings().then((settings) => {
        for (const update of settingsListeners) update(settings);
      }, () => {});
    }
  });
  globalThis.CxStudyRuntime = {
    settings: loadSettings().catch(() => ({})),
    programRunning: chrome.storage.local.get("studyProgramRunning").then(({ studyProgramRunning }) => studyProgramRunning !== false),
    setProgramRunning(running) {
      return chrome.storage.local.set({ studyProgramRunning: running });
    },
    watchProgramRunning(listener) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.studyProgramRunning) listener(changes.studyProgramRunning.newValue !== false);
      });
    },
    watchSettings(update) {
      settingsListeners.add(update);
      return () => settingsListeners.delete(update);
    },
    fontTable: chrome.runtime.sendMessage({ type: "study:font-table" }).then((result) => result.table || "{}").catch(() => "{}"),
    save(settings) {
      const studyConfig = JSON.parse(JSON.stringify(settings));
      delete studyConfig.visionApiKeyEndpoint;
      if (studyConfig.visionApiKey?.trim()) {
        studyConfig.visionApiKeyEndpoint = CxVision.resolveEndpoint(studyConfig.visionApiUrl, studyConfig.visionProtocol).url;
      }
      return chrome.storage.local.set({ studyConfig });
    },
    panelState: chrome.storage.local.get("studyPanelState").then((items) => items.studyPanelState || {}).catch(() => ({})),
    rememberPanel(state) {
      return chrome.storage.local.set({ studyPanelState: state });
    },
    async examReview(key, state) {
      const result = await chrome.runtime.sendMessage({ type: "study:exam-review", key, state });
      if (!result || result.error) throw new Error(result?.error || "扩展无法读取考试检查状态。");
      return result.state;
    },
    xhr, capture, pageAction
  };
})();
