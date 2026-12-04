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

  globalThis.CxVision = { defaultBase, defaultModel, resolveEndpoint, responseText, sameService, savedKey };
})();
