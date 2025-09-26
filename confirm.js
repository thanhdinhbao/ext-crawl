const params = new URLSearchParams(location.search);
const id = params.get("id");
const q = params.get("q") || "";

document.getElementById("q").textContent = "Query: " + q;

function safeSend(msg) {
  chrome.runtime.sendMessage(msg, () => {
    // tránh crash log Receiving end... nếu bg reload
    window.close();
  });
}

document.getElementById("allow").onclick = () => safeSend({ type: "confirm_result", id, allow: true });
document.getElementById("deny").onclick  = () => safeSend({ type: "confirm_result", id, allow: false });
