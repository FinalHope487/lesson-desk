(function captureCoursePage({ conversationId, branch, assistantId, observations = [] }) {
  const originPath = location.pathname.match(/\/c\/([a-f0-9-]+)\/?$/i);
  if (location.origin !== "https://chatgpt.com" || originPath?.[1] !== conversationId) {
    throw new Error("原頁對話 ID 不符");
  }

  const visible = element => element.getClientRects().length > 0;
  const legacyNodes = [...document.querySelectorAll("[data-message-author-role][data-message-id]")]
    .filter(node => visible(node) && ["user", "assistant"].includes(node.dataset.messageAuthorRole));
  const modernNodes = legacyNodes.length ? [] : [...document.querySelectorAll("[data-chatgpt-search-message-ids]")]
    .filter(node => visible(node) && (
      node.matches("[data-chatgpt-assistant-response]") || node.querySelector('[data-user-message-bubble="true"]')
    ));
  const records = legacyNodes.length
    ? legacyNodes.map(node => ({ node, role: node.dataset.messageAuthorRole, id: node.dataset.messageId }))
    : modernNodes.map(node => {
      const ids = [...new Set((node.getAttribute("data-chatgpt-search-message-ids") ?? "").trim().split(/\s+/).filter(Boolean))];
      const unit = node.getAttribute("data-content-search-unit-key") ??
        node.querySelector("[data-content-search-unit-key]")?.getAttribute("data-content-search-unit-key");
      const role = node.matches("[data-chatgpt-assistant-response]") ? "assistant" : unit?.split(":").at(-1);
      if (ids.length !== 1) throw new Error("原頁訊息 UUID 不唯一或缺少");
      if (!["user", "assistant"].includes(role)) throw new Error("原頁訊息角色無法辨識");
      return { node, role, id: ids[0] };
    });
  if (!records.some(item => item.role === "assistant" && item.id === assistantId)) {
    throw new Error("指定回覆在原頁不可見");
  }

  const readableText = element => {
    let text = element.innerText;
    const math = [...element.querySelectorAll('.katex-display, .katex')]
      .filter(node => node.matches('.katex-display') || !node.closest('.katex-display'));
    let offset = 0;
    for (const node of math) {
      const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
      const rendered = node.innerText;
      if (!tex || !rendered) continue;
      const index = text.indexOf(rendered, offset);
      if (index < 0) continue;
      const replacement = node.matches('.katex-display')
        ? `\n\n\\[\n${tex}\n\\]\n\n`
        : `\\(${tex}\\)`;
      text = text.slice(0, index) + replacement + text.slice(index + rendered.length);
      offset = index + replacement.length;
    }
    return text;
  };

  const messages = records.map(({ node, role, id }) => {
    const body = role === "user"
      ? node.querySelector(".whitespace-pre-wrap") ?? node.querySelector('[data-user-message-bubble="true"]') ?? node
      : node.querySelector("[data-response-body]") ?? node;
    const component = body.children.length ? [...body.children] : [body];
    const matching = (block, selector) => [
      ...(block.matches(selector) ? [block] : []),
      ...block.querySelectorAll(selector),
    ];
    return {
      id,
      role,
      text: readableText(body),
      blocks: component.filter(visible).map(block => ({
        tag: block.localName,
        html: block.outerHTML,
        text: readableText(block),
        tex: matching(block, 'annotation[encoding="application/x-tex"]').map(item => item.textContent),
        assets: matching(block, "img, video, audio, svg, canvas, iframe, a[href]")
          .filter(item => visible(item) && !item.closest(".katex"))
          .map(item => ({
            tag: item.localName,
            label: item.getAttribute("alt") ?? item.getAttribute("aria-label") ?? item.innerText ?? "",
            url: item.currentSrc || item.getAttribute("src") || item.getAttribute("href") || null,
            svg: item.localName === "svg" ? item.outerHTML : null,
          })),
        controls: matching(block, "button, input, select, textarea, math-field, [role=slider], [role=radio], [role=checkbox]")
          .filter(visible).map(item => ({
            role: item.getAttribute("role") ?? item.type ?? item.localName,
            label: item.getAttribute("aria-label") ?? item.labels?.[0]?.innerText ?? item.innerText ?? "",
            value: item.getAttribute("aria-valuenow") ?? item.value ?? null,
            min: item.getAttribute("aria-valuemin") ?? item.getAttribute("min"),
            max: item.getAttribute("aria-valuemax") ?? item.getAttribute("max"),
            checked: item.getAttribute("aria-checked") ?? item.checked ?? null,
          })),
      })),
    };
  });
  return { conversationId, branch, assistantId, sourceUrl: location.origin + location.pathname, messages, observations };
})
