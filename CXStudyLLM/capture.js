const MAX_CAPTURE_WIDTH = 1920;
const MAX_CAPTURE_HEIGHT = 12000;
const MAX_CAPTURE_PIXELS = 12_000_000;

function captureError(error, stage, fallback) {
  const detail = String(error?.message || error || "").trim().replace(/https?:\/\/[^\s"'<>]+/gi, "[网页地址已省略]");
  let message = fallback;
  if (/another debugger|already attached|being debugged|devtools/i.test(detail)) {
    message = "截图目标已被调试连接占用。请关闭该标签页的 F12 开发者工具，或断开其他调试程序后重试。";
  } else if (/no tab|no target|tab (?:was )?closed|target (?:was )?closed|not attached|detached|canceled by user/i.test(detail)) {
    message = "截图连接已断开。请保留标签页，等待页面加载后重试。";
  } else if (/cannot access|restricted|not permitted|not allowed|permission denied|prohibited|blocked by/i.test(detail)) {
    message = "Edge 限制了此页面的截图。请检查扩展的站点访问权限或浏览器管理策略。";
  }
  return new Error(stage + "：" + message + (detail ? "（Edge：" + detail + "）" : ""), { cause: error });
}

export async function captureFullPage(tabId, options) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch (error) {
    throw captureError(error, "检查标签页", "找不到截图目标，请从网页重新打开截图面板。");
  }
  if (!tab.url) {
    throw new Error("检查标签页：扩展无权读取目标标签页地址。请在该网页上重新点击扩展图标，并检查站点访问权限。");
  }
  if (!/^https?:\/\//i.test(tab.url)) {
    throw new Error("检查标签页：目标页面不是普通网页。请在学习通页面重新打开截图面板。");
  }
  return capturePage(tabId, options);
}

export async function capturePage(tabId, { bounds, probe = false } = {}) {
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, "1.3");
  } catch (error) {
    throw captureError(error, "连接截图目标", "请刷新网页后重试。");
  }
  const command = async (method, params) => {
    try {
      return await chrome.debugger.sendCommand(target, method, params);
    } catch (error) {
      throw captureError(error, method, "浏览器截图命令失败。");
    }
  };
  let previousScroll;
  let panelStyleId;
  try {
    if (bounds) {
      const { result } = await command("Runtime.evaluate", {
        expression: "(() => { const position = [scrollX, scrollY]; scrollTo({ left: 0, top: 0, behavior: 'instant' }); return position; })()",
        returnByValue: true
      });
      previousScroll = result.value;
      await command("Runtime.evaluate", {
        expression: "new Promise(resolve => { const timer = setTimeout(resolve, 160); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); resolve(); })); })",
        awaitPromise: true
      });
      panelStyleId = "cx-capture-" + crypto.randomUUID();
      await command("Runtime.evaluate", {
        expression: `(() => {
          const style = document.createElement("style");
          style.id = ${JSON.stringify(panelStyleId)};
          style.textContent = ".cx-task-dialog, #xxxxzx #csbutton, #zeokdjg { opacity: 0 !important; }";
          document.documentElement.append(style);
          setTimeout(() => style.remove(), 2000);
        })()`
      });
    }
    const { cssContentSize, cssVisualViewport } = await command("Page.getLayoutMetrics");
    const clip = probe
      ? { x: cssVisualViewport?.pageX, y: cssVisualViewport?.pageY,
        width: Math.min(32, cssVisualViewport?.clientWidth), height: Math.min(32, cssVisualViewport?.clientHeight) }
      : bounds ?? cssContentSize;
    if (!clip || ![clip.x, clip.y, clip.width, clip.height].every(Number.isFinite)) {
      throw new Error("Page.getLayoutMetrics：浏览器未返回有效的页面尺寸。");
    }
    const { x, y, width, height } = clip;
    if (bounds && (!cssContentSize || x + width > cssContentSize.width + 2 || y + height > cssContentSize.height + 2)) {
      throw new Error("题目超出网页截图范围。");
    }
    const { result } = await command("Runtime.evaluate", {
      expression: "window.devicePixelRatio",
      returnByValue: true
    });
    const pixelRatio = Number(result.value) || 1;
    // DOM bounds and cssContentSize are CSS pixels. The CDP clip uses page-zoomed coordinates.
    const browserZoom = await chrome.tabs.getZoom(tabId);
    const outputScale = Math.min(
      1,
      MAX_CAPTURE_WIDTH / width,
      MAX_CAPTURE_HEIGHT / height,
      Math.sqrt(MAX_CAPTURE_PIXELS / width / height)
    );
    if (!Number.isFinite(outputScale) || outputScale <= 0 || width < 1 || height < 1) {
      throw new Error("网页还没有可截图的内容，请等待它加载后重试。");
    }
    const { data } = await command("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: true,
      clip: { x: x * browserZoom, y: y * browserZoom, width: width * browserZoom, height: height * browserZoom,
        scale: outputScale / pixelRatio }
    });
    if (!data) throw new Error("Page.captureScreenshot：浏览器返回了空图片。");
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
