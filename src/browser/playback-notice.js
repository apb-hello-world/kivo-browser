// Temporary beta restriction. Keep the notice in browser chrome so the site
// cannot cover it, and the address bar, Back and card controls stay usable.
(() => {
  const services = new Map([
    ["spotify.com", "Spotify"],
    ["www.spotify.com", "Spotify"],
    ["open.spotify.com", "Spotify"],
    ["netflix.com", "Netflix"],
    ["www.netflix.com", "Netflix"],
  ]);
  const marker = "data-kivo-playback-notice";

  function serviceFor(uri) {
    if (!uri?.schemeIs("https") && !uri?.schemeIs("http")) return null;
    return services.get(uri.asciiHost.replace(/\.$/, "")) ?? null;
  }

  function notice(service) {
    const region = document.createElement("section");
    region.className = "kivo-playback-notice";
    region.setAttribute("aria-label", service + " playback in Kivo");
    const body = document.createElement("div");
    const brand = document.createElement("span");
    brand.textContent = "Kivo Beta";
    const title = document.createElement("h1");
    title.textContent = service + " playback isn’t supported yet";
    const message = document.createElement("p");
    message.textContent = "We’re working on the DRM licensing and certification needed for reliable playback. For now, please use the " +
      service + " app or another browser.";
    body.append(brand, title, message);
    region.append(body);
    return region;
  }

  function refresh(browser, uri = browser.currentURI) {
    const service = serviceFor(uri);
    if (service === browser.getAttribute(marker)) return;
    const stack = browser.parentElement;
    if (!stack?.classList.contains("browserStack")) return;
    stack.querySelector(":scope > .kivo-playback-notice")?.remove();
    if (service) {
      if (document.activeElement === browser) browser.blur();
      browser.setAttribute(marker, service);
      stack.append(notice(service));
    } else {
      browser.removeAttribute(marker);
    }
  }

  const progress = {
    onLocationChange(browser, web, request, uri) {
      if (web?.isTopLevel) refresh(browser, uri);
    },
  };
  gBrowser.addTabsProgressListener(progress);
  // Moving a live page into or out of Float swaps documents without a load.
  window.addEventListener("EndSwapDocShells", event => {
    if (event.target.localName === "browser") refresh(event.target);
  }, true);
  for (const tab of gBrowser.tabs) {
    if (tab.linkedPanel && !tab.hasAttribute("pending")) refresh(tab.linkedBrowser);
  }
  window.addEventListener("unload", () => gBrowser.removeTabsProgressListener(progress), {once: true});
})();
