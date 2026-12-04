const MAX_CAPTURE_WIDTH = 1920;
const MAX_CAPTURE_HEIGHT = 12000;
const MAX_CAPTURE_PIXELS = 12_000_000;

export async function captureFullPage(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab?.url || !/^https?:\/\//i.test(tab.url)) {
    throw new Error("请在要截图的普通网页上点击扩展图标，重新打开截图面板。");
  }
  return capturePage(tabId);
}

export async function capturePage(tabId, { bounds } = {}) {
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, "1.3");
  } catch (error) {
    throw new Error("浏览器无法开始截图。请关闭该网页的开发者工具后重试。", { cause: error });
  }
  let previousScroll;
  let panelStyleId;
  try {
    if (bounds) {
      const { result } = await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
        expression: "(() => { const position = [scrollX, scrollY]; scrollTo({ left: 0, top: 0, behavior: 'instant' }); return position; })()",
        returnByValue: true
      });
      previousScroll = result.value;
      await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
        expression: "new Promise(resolve => { const timer = setTimeout(resolve, 160); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); resolve(); })); })",
        awaitPromise: true
      });
      panelStyleId = "cx-capture-" + crypto.randomUUID();
      await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
        expression: `(() => {
          const style = document.createElement("style");
          style.id = ${JSON.stringify(panelStyleId)};
          style.textContent = ".cx-task-dialog, #xxxxzx #csbutton, #zeokdjg { opacity: 0 !important; }";
          document.documentElement.append(style);
          setTimeout(() => style.remove(), 2000);
        })()`
      });
    }
    const { cssContentSize } = await chrome.debugger.sendCommand(target, "Page.getLayoutMetrics");
    const { x, y, width, height } = bounds ?? cssContentSize;
    if (bounds && (x + width > cssContentSize.width + 2 || y + height > cssContentSize.height + 2)) {
      throw new Error("题目超出网页截图范围。");
    }
    const { result } = await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
      expression: "window.devicePixelRatio",
      returnByValue: true
    });
    const pixelRatio = Number(result.value) || 1;
    const outputScale = Math.min(
      1,
      MAX_CAPTURE_WIDTH / width,
      MAX_CAPTURE_HEIGHT / height,
      Math.sqrt(MAX_CAPTURE_PIXELS / width / height)
    );
    if (!Number.isFinite(outputScale) || outputScale <= 0 || width < 1 || height < 1) {
      throw new Error("网页还没有可截图的内容，请等待它加载后重试。");
    }
    const { data } = await chrome.debugger.sendCommand(target, "Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x, y, width, height, scale: outputScale / pixelRatio }
    });
    return {
      url: "data:image/png;base64," + data,
      scaled: outputScale < 0.99
    };
  } finally {
    if (panelStyleId) {
      await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
        expression: "document.getElementById(" + JSON.stringify(panelStyleId) + ")?.remove()"
      }).catch(() => {});
    }
    if (previousScroll?.some(Boolean)) {
      await chrome.debugger.sendCommand(target, "Runtime.evaluate", {
        expression: "scrollTo({ left: " + Number(previousScroll[0]) + ", top: " + Number(previousScroll[1]) + ", behavior: 'instant' })"
      }).catch(() => {});
    }
    await chrome.debugger.detach(target).catch(() => {});
  }
}
