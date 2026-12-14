import "./vision-config.js";

export async function requestImage({ address, protocol, model, key, customPrompt, webSearch }, prompt, url) {
  const endpoint = CxVision.answerEndpoint(address, protocol, webSearch);
  const selectedModel = model || CxVision.defaultModel;
  const responses = endpoint.protocol === "responses";
  const instructions = prompt === CxVision.testPrompt ? "Read the test image and return only the code." : CxVision.answerInstructions("", customPrompt, webSearch,
    "按照用户问题指定的格式回答。未指定时用中文简要说明答案和关键步骤，看不清的内容请指出。");
  const payload = responses
    ? CxVision.responsePayload(selectedModel, instructions, prompt, url, webSearch)
    : { model: selectedModel, messages: [{ role: "user", content: [
      { type: "text", text: prompt },
      { type: "image_url", image_url: { url, detail: "high" } }
    ] }] };
  if (!responses && customPrompt?.trim()) payload.messages.unshift({ role: "system", content: instructions });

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
    const hint = webSearch && [400, 404, 405, 422].includes(response.status)
      ? "请确认服务和模型支持 Responses 的 web_search 工具，或关闭联网搜索。" : hints[response.status];
    throw new Error(["HTTP " + response.status, hint, detail].filter(Boolean).join(" "));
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
    search: webSearch ? CxVision.searchReport(result) : null,
    partial
  };
}
