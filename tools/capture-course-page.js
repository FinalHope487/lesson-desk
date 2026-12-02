(function captureCoursePage({ conversationId, branch, assistantId, observations = [] }) {
  const originPath = location.pathname.match(/\/c\/([a-f0-9-]+)\/?$/i);
  if (location.origin !== "https://chatgpt.com" || originPath?.[1] !== conversationId) {
    throw new Error("原頁對話 ID 不符");
  }

  const nodes = [...document.querySelectorAll("[data-message-author-role][data-message-id]")]
    .filter(node => node.getClientRects().length && ["user", "assistant"].includes(node.dataset.messageAuthorRole));
  if (!nodes.some(node => node.dataset.messageAuthorRole === "assistant" && node.dataset.messageId === assistantId)) {
    throw new Error("指定回覆在原頁不可見");
  }

  const messages = nodes.map(node => {
    const role = node.dataset.messageAuthorRole;
    const body = role === "user" ? node.querySelector(".whitespace-pre-wrap") ?? node : node;
    const visible = element => element.getClientRects().length > 0;
    const component = body.children.length ? [...body.children] : [body];
    const matching = (block, selector) => [
      ...(block.matches(selector) ? [block] : []),
      ...block.querySelectorAll(selector),
    ];
    return {
      id: node.dataset.messageId,
      role,
      text: body.innerText,
      blocks: component.filter(visible).map(block => ({
        tag: block.localName,
        html: block.outerHTML,
        text: block.innerText ?? block.textContent,
        tex: matching(block, 'annotation[encoding="application/x-tex"]').map(item => item.textContent),
        assets: matching(block, "img, video, audio, svg, canvas, iframe, a[href]")
          .filter(item => visible(item) && !item.closest(".katex"))
          .map(item => ({
            tag: item.localName,
            label: item.getAttribute("alt") ?? item.getAttribute("aria-label") ?? item.innerText ?? "",
            url: item.currentSrc || item.getAttribute("src") || item.getAttribute("href") || null,
            svg: item.localName === "svg" ? item.outerHTML : null,
          })),
        controls: matching(block, "button, input, select, textarea, [role=slider], [role=radio], [role=checkbox]")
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
