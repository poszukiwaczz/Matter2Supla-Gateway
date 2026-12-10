(function () {
  "use strict";
  var isV2 = location.pathname === "/v6";
  var fallback = isV2 ? "dark" : "light";
  var theme = fallback;
  try {
    if (!isV2 && localStorage.getItem("m2s-ui-skin") === "v6") {
      location.replace("/v6");
      return;
    }
    theme = localStorage.getItem(isV2 ? "m2s-v6-theme" : "m2s-theme") || fallback;
  } catch (_) {}
  document.documentElement.dataset.theme = ["light", "dark", "thread"].includes(theme) ? theme : fallback;
})();
