import { requestImage } from "./api.js";
import { captureFullPage } from "./capture.js";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_HINT = "也可以在此页面按 Ctrl+V 粘贴截图。";
const requestedTab = new URL(location.href).searchParams.get("tab");
const tabId = requestedTab && /^\d+$/.test(requestedTab) ? Number(requestedTab) : null;
const ui = Object.fromEntries([...document.querySelectorAll("[id]")].map((el) => [el.id, el]));
const defaultPrompt = ui.question.defaultValue;

let imageUrl = "";
let preparing = false;
let sending = false;

function status(element, message, error = false) {
  element.textContent = message;
  element.dataset.error = String(error);
}

function syncControls() {
  const locked = preparing || sending;
  ui.capture.disabled = locked || tabId === null;
  ui["capture-diagnostics"].disabled = locked || tabId === null;
  ui.browse.disabled = locked;
  ui.clear.disabled = locked || !imageUrl;
  ui.send.disabled = locked || !imageUrl;
  ui.test.disabled = locked;
  ui.protocol.disabled = sending;
  ui.address.disabled = sending;
  ui.model.disabled = sending;
  ui.key.disabled = sending;
  ui.webSearch.disabled = sending;
  ui.customPrompt.disabled = sending;
  ui["save-key"].disabled = sending;
}

function currentService() {
  return { address: ui.address.value.trim(), model: ui.model.value.trim(), protocol: ui.protocol.value,
    customPrompt: ui.customPrompt.value, webSearch: ui.webSearch.checked };
}

function updateServiceLabel() {
  const { address, model, protocol } = currentService();
  try {
    const endpoint = CxVision.resolveEndpoint(address, protocol);
    ui.service.textContent = (model || CxVision.defaultModel) + " · " + new URL(endpoint.url).host;
  } catch {
    ui.service.textContent = "图片 API 地址无效";
  }
}

function fileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("读取图片失败。"));
    reader.readAsDataURL(file);
  });
}

function imageBytes(url) {
  const comma = url.indexOf(",");
  const padding = url.endsWith("==") ? 2 : url.endsWith("=") ? 1 : 0;
  return Math.floor((url.length - comma - 1) * 3 / 4) - padding;
}

async function prepareImage(load) {
  if (preparing || sending) return;
  preparing = true;
  syncControls();
  const target = ui["capture-status"];
  status(target, "正在生成图片预览…");
  try {
    const { url, scaled } = await load();
    const image = new Image();
    image.src = url;
    await image.decode();
    let readyUrl = url;
    if (imageBytes(url) > MAX_IMAGE_BYTES) {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { alpha: false });
      context.drawImage(image, 0, 0);
      readyUrl = canvas.toDataURL("image/jpeg", 0.85);
    }
    if (readyUrl === "data:," || imageBytes(readyUrl) > MAX_IMAGE_BYTES) {
      throw new Error("图片超过 10 MiB，请裁剪后改用「选择图片」。");
    }
    imageUrl = readyUrl;
    ui.image.src = readyUrl;
    ui.preview.hidden = false;
    ui.preview.scrollTop = 0;
    ui["image-info"].textContent = image.naturalWidth + " × " + image.naturalHeight
      + " · " + Math.ceil(imageBytes(readyUrl) / 1024) + " KiB" + (scaled ? " · 已按比例缩小" : "");
    status(target, "截图已就绪。");
  } catch (error) {
    const message = error.name === "EncodingError" ? "无法打开这张图片。" : error.message;
    status(target, message + (imageUrl ? " 当前预览仍是上一次的截图。" : ""), true);
  } finally {
    preparing = false;
    syncControls();
  }
}

async function useFile(file) {
  if (!file) return;
  await prepareImage(async () => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      throw new Error("请选择 PNG、JPEG 或 WebP 图片。");
    }
    if (!file.size || file.size > MAX_IMAGE_BYTES) {
      throw new Error("请选择小于或等于 10 MiB 的非空图片。");
    }
    return { url: await fileAsDataUrl(file) };
  });
}

async function sendImage(test) {
  if (sending || preparing || (!test && !imageUrl)) return;
  const key = ui.key.value.trim();
  const target = ui["request-status"];
  if (!key) {
    status(target, "请输入 API Key。", true);
    ui.key.focus();
    return;
  }

  sending = true;
  syncControls();
  ui.answer.hidden = true;
  ui.answer.textContent = "";
  ui.sources.replaceChildren();
  status(target, test ? "正在验证模型能否读取测试图…" : "正在发送截图并等待解答…");
  const started = performance.now();
  try {
    const sample = test ? CxVision.testImage() : null;
    const prompt = sample
      ? CxVision.testPrompt
      : ui.question.value.trim() || defaultPrompt;
    const result = await requestImage({ ...currentService(), key }, prompt, sample?.url ?? imageUrl);
    const timing = " · " + result.model + " · " + ((performance.now() - started) / 1000).toFixed(1) + " 秒";
    ui.answer.hidden = false;
    if (sample) {
      const matched = CxVision.matchesTestImage(result.answer, sample);
      ui.answer.textContent = "图中字符　" + sample.code + "\n模型返回　" + result.answer;
      status(target, (matched ? "图片自检通过" : "图片自检未通过，模型返回的字符与图中不一致") + timing, !matched);
    } else {
      ui.answer.textContent = result.answer;
      if (result.search) {
        ui.sources.textContent = result.search.status;
        for (const source of result.search.sources) {
          const link = document.createElement("a");
          link.href = source.url;
          link.textContent = source.title;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          ui.sources.append(document.createElement("br"), link);
        }
      }
      status(target, (result.partial ? "回答可能被截断" : "解答已返回") + timing, result.partial);
    }
  } catch (error) {
    status(target, error.message.replaceAll(key, "[已隐藏]"), true);
  } finally {
    sending = false;
    syncControls();
  }
}

ui.capture.addEventListener("click", () => {
  void prepareImage(() => captureFullPage(tabId));
});
ui["capture-diagnostics"].addEventListener("click", async () => {
  preparing = true;
  syncControls();
  const target = ui["capture-status"];
  status(target, "正在检查 Edge 截图接口…");
  try {
    const { url } = await captureFullPage(tabId, { probe: true });
    const image = new Image();
    image.src = url;
    await image.decode();
    status(target, "截图自检通过。若「截取整个网页」仍失败，请记录整页截图的完整报错。");
  } catch (error) {
    const browser = navigator.userAgent.match(/Edg\/[\d.]+/)?.[0] || navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || "浏览器版本未知";
    status(target, "截图自检失败 · " + browser + " · 扩展 " + chrome.runtime.getManifest().version + " · " + error.message, true);
  } finally {
    preparing = false;
    syncControls();
  }
});
ui.browse.addEventListener("click", () => ui.file.click());
ui.file.addEventListener("change", () => {
  const file = ui.file.files[0];
  ui.file.value = "";
  void useFile(file);
});
document.addEventListener("paste", (event) => {
  const file = [...(event.clipboardData?.files ?? [])].find((item) => item.type.startsWith("image/"));
  if (!file) return;
  event.preventDefault();
  void useFile(file);
});
ui.clear.addEventListener("click", () => {
  imageUrl = "";
  ui.image.removeAttribute("src");
  ui.preview.hidden = true;
  ui["image-info"].textContent = IMAGE_HINT;
  status(ui["capture-status"], "截图已移除。");
  syncControls();
});
ui.settings.addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = ui.key.value.trim();
  try {
    const service = currentService();
    const endpoint = CxVision.resolveEndpoint(service.address, service.protocol);
    await chrome.storage.local.set({ screenshotService: { ...service, key, keyEndpoint: endpoint.url } });
    status(ui["request-status"], "图片服务设置已保存到本机。");
  } catch (error) {
    status(ui["request-status"], error.message || "无法保存图片服务设置。", true);
  }
});
ui.send.addEventListener("click", () => void sendImage(false));
ui.test.addEventListener("click", () => void sendImage(true));
for (const field of [ui.address, ui.model, ui.protocol]) field.addEventListener("input", updateServiceLabel);
syncControls();
ui.address.placeholder = CxVision.defaultBase;
ui.model.placeholder = CxVision.defaultModel;
updateServiceLabel();
try {
  const { screenshotService, studyConfig } = await chrome.storage.local.get(["screenshotService", "studyConfig"]);
  let service = screenshotService || {
    address: studyConfig?.visionApiUrl, model: studyConfig?.visionModel, protocol: studyConfig?.visionProtocol,
    key: studyConfig?.visionApiKey, keyEndpoint: studyConfig?.visionApiKeyEndpoint
  };
  if (!screenshotService && studyConfig?.sendImage && !service.address?.trim() && !service.key?.trim()) {
    const textAddress = studyConfig.aiApiUrl?.trim() || "https://api.deepseek.com/v1/chat/completions";
    const inherited = CxVision.studyService(studyConfig, textAddress);
    service = { address: inherited.url, model: inherited.model, protocol: inherited.protocol, key: inherited.key };
  }
  ui.customPrompt.value = service.customPrompt ?? studyConfig?.customPrompt ?? "";
  ui.webSearch.checked = (service.webSearch ?? studyConfig?.webSearch) === true;
  ui.address.value = service.address || "";
  ui.model.value = service.model || "";
  if (service.protocol) ui.protocol.value = service.protocol;
  if (!ui.key.value) ui.key.value = CxVision.savedKey(service.key, service.address, service.keyEndpoint);
  updateServiceLabel();
} catch {
  status(ui["request-status"], "无法读取保存的 API Key，可在此手动输入。", true);
}
if (tabId === null) {
  status(ui["capture-status"], "在要截图的网页上点击扩展图标，可打开整页截图。");
}
