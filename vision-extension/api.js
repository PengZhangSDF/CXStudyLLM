import "./vision-config.js";

export async function requestImage({ address, protocol, model, key }, prompt, url) {
  const endpoint = CxVision.resolveEndpoint(address, protocol);
  const selectedModel = model || CxVision.defaultModel;
  const responses = endpoint.protocol === "responses";
  const payload = responses
    ? { model: selectedModel, input: [{ role: "user", content: [
      { type: "input_text", text: prompt },
      { type: "input_image", image_url: url, detail: "high" }
    ] }] }
    : { model: selectedModel, messages: [{ role: "user", content: [
      { type: "text", text: prompt },
      { type: "image_url", image_url: { url, detail: "high" } }
    ] }] };

  let response;
  try {
    response = await fetch(endpoint.url, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90_000)
    });
  } catch (error) {
    const message = error.name === "TimeoutError" ? "请求超过 90 秒，请稍后重试。" : "无法连接图像网关。";
    throw new Error(message, { cause: error });
  }

  const result = await response.json().catch((error) => {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      throw new Error("请求超过 90 秒，请稍后重试。", { cause: error });
    }
    return null;
  });
  const message = result?.error?.message;
  const detail = typeof message === "string" ? message.replaceAll(key, "[已隐藏]").slice(0, 350) : "";
  if (!response.ok) {
    const hints = {
      401: "请检查 API Key 是否有效。",
      403: "请检查 API Key 是否有权调用此模型。",
      413: "网关请求体过大，请裁剪或改用较小的截图。",
      429: "网关限流或额度不足。"
    };
    throw new Error(["HTTP " + response.status, hints[response.status], detail].filter(Boolean).join(" "));
  }
  if (result?.error || result?.status === "failed") {
    throw new Error(detail || "网关未能生成回答。");
  }
  if (!result) throw new Error("接口返回的内容无法解析。");

  const choice = result.choices?.[0];
  const answer = responses
    ? CxVision.responseText(result)
    : choice?.message?.content || choice?.message?.refusal;
  const partial = result.status === "incomplete" || choice?.finish_reason === "length";
  if (typeof answer !== "string" || !answer.trim()) {
    throw new Error(partial ? "回答达到输出长度限制，请缩小截图范围或缩短问题后重试。" : "接口未返回可显示的回答。");
  }
  return {
    answer: answer.replaceAll(key, "[已隐藏]").trim(),
    model: String(result.model || selectedModel).replaceAll(key, "[已隐藏]"),
    partial
  };
}
