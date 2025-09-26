document.getElementById("connect").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "popup_ping" }, (resp) => {
    const err = chrome.runtime.lastError;
    document.getElementById("status").textContent = err
      ? ("Error: " + err.message)
      : (resp?.ok ? "Background is alive." : "No response.");
  });
});
