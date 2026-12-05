// 在 ChatGPT 原頁執行：回傳互動版面回覆（GenUI）的原始定義與圖片來源，放進 captureCoursePage 的 observations。
// 只在目前頁面上補寫圖片顯示寬度與大型 SVG 的樣式屬性，讓離線轉換保有大小與顏色；不送出任何訊息。
(function captureGenuiObservations({ assistantId } = {}) {
  const bodies = [...document.querySelectorAll("main [data-response-body]")];
  const body = bodies.find(item => item.closest("[data-chatgpt-assistant-response]")
    ?.getAttribute("data-chatgpt-search-message-ids")?.includes(assistantId)) ?? bodies.at(-1);
  if (!body) throw new Error("原頁沒有可見回覆");
  const start = body.querySelector("[data-d-component]");
  if (!start) return [];
  let fiber = start[Object.keys(start).find(key => key.startsWith("__reactFiber"))];
  let saved;
  for (let depth = 0; fiber && !saved && depth < 200; depth++, fiber = fiber.return) {
    saved = fiber.memoizedProps?.errorFallback?.props?.savedAnswer?.model_dil_v2;
  }
  if (!saved) throw new Error("找不到回覆的版面定義");

  const properties = ["fill", "fill-opacity", "stroke", "stroke-width", "stroke-opacity", "stroke-dasharray",
    "stroke-linecap", "stroke-linejoin", "opacity", "font-size", "font-weight", "text-anchor",
    "dominant-baseline", "display", "visibility"];
  for (const image of body.querySelectorAll("img")) {
    image.setAttribute("data-lesson-width", String(Math.round(image.getBoundingClientRect().width)));
  }
  let styled = 0;
  for (const svg of body.querySelectorAll("svg")) {
    if (svg.closest(".katex, button, [data-d-component=icon]") || svg.getBoundingClientRect().width < 150) continue;
    for (const element of svg.querySelectorAll("*")) {
      const computed = getComputedStyle(element);
      element.setAttribute("style", properties.map(name => `${name}:${computed.getPropertyValue(name)}`).join(";"));
    }
    svg.setAttribute("style", `color:${getComputedStyle(svg).color};font-family:sans-serif`);
    svg.setAttribute("data-lesson-diagram", String(++styled));
    svg.setAttribute("data-lesson-width", String(Math.round(svg.getBoundingClientRect().width)));
  }

  const images = {};
  for (const [id, result] of Object.entries(saved.appData?.opGenui?.componentResults ?? {})) {
    images[id] = (result.state?.images ?? []).map(({ url, content_url, thumbnail_url, original_content_url, title }) =>
      ({ url, content_url, thumbnail_url, original_content_url, title }));
  }
  return [{ kind: "genui", title: document.title, code: saved.code, constants: saved.constants, images, styledDiagrams: styled }];
})
