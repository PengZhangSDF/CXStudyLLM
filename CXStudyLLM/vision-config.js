(() => {
  const defaultBase = "https://api.openai.com/v1";
  const defaultModel = "gpt-4.1-mini";

  function resolveEndpoint(address, protocol) {
    const value = String(address || "").trim();
    const url = new URL(value || defaultBase);
    const local = ["127.0.0.1", "localhost"].includes(url.hostname);
    if (url.username || url.password || url.hash || !(url.protocol === "https:" || (local && url.protocol === "http:"))) {
      throw new Error("请输入 HTTPS API 地址，本机 localhost 或 127.0.0.1 可以使用 HTTP。");
    }
    const path = url.pathname.replace(/\/+$/, "");
    const explicitProtocol = /\/responses$/i.test(path) ? "responses"
      : /\/chat\/completions$/i.test(path) ? "chat" : null;
    const selected = explicitProtocol || (protocol === "responses" ? "responses" : "chat");
    if (!explicitProtocol) {
      const base = path.replace(/\/models$/i, "") || "/v1";
      url.pathname = base + (selected === "responses" ? "/responses" : "/chat/completions");
    } else url.pathname = path;
    return { url: url.href, protocol: selected };
  }

  function responseText(result) {
    return result.output_text || (result.output ?? [])
      .filter((item) => item.type === "message")
      .flatMap((item) => item.content ?? [])
      .filter((part) => part.type === "output_text" || part.type === "refusal")
      .map((part) => part.text ?? part.refusal)
      .join("\n");
  }

  function sameService(first, second) {
    try {
      const base = (address) => resolveEndpoint(address).url.replace(/\/(?:chat\/completions|responses)(?=\?|$)/i, "");
      return base(first) === base(second);
    } catch {
      return false;
    }
  }

  function savedKey(key, address, savedEndpoint) {
    // Older settings with a blank address used a different default service.
    if (savedEndpoint) return sameService(address, savedEndpoint) ? key || "" : "";
    return String(address || "").trim() ? key || "" : "";
  }

  function studyService(config, textAddress) {
    const imageAddress = String(config.visionApiUrl || "").trim();
    const imageKey = String(config.visionApiKey || "").trim();
    const inherit = config.sendImage && !imageAddress && !imageKey;
    const address = inherit ? textAddress.replace(/\/(?:chat\/completions|models)\/?(?=\?|$)/i, "") : imageAddress;
    const endpoint = resolveEndpoint(address, config.visionProtocol);
    const key = imageKey || (sameService(endpoint.url, textAddress) ? String(config.thtoken || "").trim() : "");
    return { ...endpoint, key, model: String(config.visionModel || "").trim() || defaultModel };
  }

  function modelsEndpoint(endpoint) {
    const url = new URL(endpoint);
    url.pathname = url.pathname.replace(/\/(?:chat\/completions|responses)$/i, "/models");
    return url.href;
  }

  function testImage() {
    const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    const code = Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => alphabet[byte % alphabet.length]).join("");
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 200;
    const context = canvas.getContext("2d");
    context.fillStyle = "white";
    context.fillRect(0, 0, 640, 200);
    context.fillStyle = "black";
    context.font = "bold 82px monospace";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(code, 320, 100);
    return { code, url: canvas.toDataURL("image/png") };
  }

  const testPrompt = "Read the 8-character code in the attached image. Return the code only.";
  const matchesTestImage = (answer, sample) => String(answer).trim().replace(/^[`"']+|[`"']+$/g, "").trim().toUpperCase() === sample.code;
  globalThis.CxVision = { defaultBase, defaultModel, resolveEndpoint, responseText, sameService, savedKey,
    studyService, modelsEndpoint, testImage, testPrompt, matchesTestImage };
})();
