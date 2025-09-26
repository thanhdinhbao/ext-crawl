// contentScript.js
function scrapeGoogleSearch() {
  const results = [];

  // Các cấu trúc SERP của Google thay đổi theo khu vực/ngôn ngữ.
  // Dưới đây là cách "an toàn tương đối":
  const blocks = document.querySelectorAll('div.g, div[data-sokoban-container]');
  if (blocks.length) {
    blocks.forEach((n) => {
      try {
        const h3 = n.querySelector("h3");
        // link có thể là thẻ <a> bao quanh h3 hoặc ancestor gần
        let a = h3 ? h3.closest("a") : null;
        if (!a) {
          a = n.querySelector("a");
        }
        // snippet
        const snippetNode = n.querySelector(".IsZvec, .VwiC3b, span[data-sokoban-container]") || null;
        if (h3 && a && a.href) {
          results.push({
            title: h3.innerText || "",
            link: a.href,
            snippet: snippetNode ? snippetNode.innerText : ""
          });
        }
      } catch (e) { /* ignore */ }
    });
  } else {
    // Fallback thô: tìm mọi h3 và án ngữ a gần nhất
    const h3s = document.querySelectorAll("h3");
    h3s.forEach(h3 => {
      const a = h3.closest("a") || h3.parentElement?.querySelector("a");
      if (a && a.href) {
        results.push({
          title: h3.innerText,
          link: a.href,
          snippet: h3.parentElement?.innerText || ""
        });
      }
    });
  }

  // Loại bỏ kết quả trùng link
  const seen = new Set();
  const unique = [];
  for (const it of results) {
    const key = it.link.split("#")[0];
    if (!seen.has(key)) { seen.add(key); unique.push(it); }
  }
  return unique.slice(0, 20);
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.action === "scrape_search") {
    const data = scrapeGoogleSearch();
    sendResponse({
      source: location.href,
      items: data,
      scrapedAt: Date.now(),
      id: msg.id
    });
    return true;
  }
});
