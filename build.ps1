param([switch]$Bootstrap,[switch]$Fast)
$ErrorActionPreference = "Stop"
$env:MOZBUILD_STATE_PATH = "$PSScriptRoot\.mozbuild"
$env:MOZILLABUILD = "C:\mozilla-build\"
$env:MOZCONFIG = "$PSScriptRoot\mozconfig"
$env:MOZ_AUTOMATION_NO_INTERACTIVE = "1"
$env:MACH_TELEMETRY_NO_SUBMIT = "1"
$env:PYTHONUTF8 = "1"
$env:Path = "C:\mozilla-build\python3;C:\mozilla-build\bin;C:\mozilla-build\msys2\usr\bin;$env:Path"
New-Item -ItemType Directory -Force $env:MOZBUILD_STATE_PATH | Out-Null
Push-Location "$PSScriptRoot\firefox"
try {
  foreach ($file in "fly-mode.js","fly-mode.css","live-cards.js","flows.js","CardInputParent.sys.mjs","CardInputChild.sys.mjs") {
    Copy-Item "$PSScriptRoot\$file" "browser/base/content/$file"
  }
  function Add-FlyHook($path,$anchor,$line) {
    $full = (Resolve-Path $path).Path
    $source = [IO.File]::ReadAllText($full)
    # Match existing hooks regardless of the PowerShell file's line endings.
    $line = $line.Replace("`r`n","`n")
    $crlf = $line.Replace("`n","`r`n")
    if ($source.Contains($line) -or $source.Contains($crlf)) {return}
    if (!$source.Contains($anchor)) {throw "Upstream hook changed in $path"}
    [IO.File]::WriteAllText($full,$source.Replace($anchor,$line + "`n" + $anchor))
  }
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/fly-mode.js (content/fly-mode.js)`n        content/browser/fly-mode.css (content/fly-mode.css)"
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' '        content/browser/live-cards.js (content/live-cards.js)'
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' '        content/browser/flows.js (content/flows.js)'
  # In a standalone migration window the native popup can be transparent.
  Add-FlyHook 'browser/themes/shared/migration/migration-wizard.css' 'panel-item::part(button) {' ':host([dialog-mode]) panel-list[inxulpanel] {
  background-color: light-dark(#fff, #1c1b22);
  color: light-dark(#15141a, #fbfbfe);
  border-radius: var(--panel-border-radius, 6px);
}
'
  Copy-Item "$PSScriptRoot/branding/star.svg" "browser/base/content/kivo-star.svg"
  Copy-Item "$PSScriptRoot/branding/kivo.svg" "browser/base/content/kivo.svg"
  foreach ($asset in "kivo.svg","onboarding.js","onboarding-art.js","onboarding.css") {
    if ($asset -ne "kivo.svg") { Copy-Item "$PSScriptRoot/$asset" "browser/base/content/$asset" }
    Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/$asset (content/$asset)"
  }
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' '        content/browser/kivo-star.svg (content/kivo-star.svg)'
  Add-FlyHook 'browser/base/content/browser-commands.js' '          openTrustedLinkIn(url, where, options);' '          if (!werePassedURL && window.CardFlows?.ready && where === "tab") options.userContextId = window.CardFlows.newContext();'
  foreach ($file in "notes.js","notes.css","peek.js","canvas-layout.js","connections.js","navigation.js","workspaces.js","card-history.js","fly-settings.js","settings-search.js","card-settings.js","card-settings.css","card-menu.js","card-tools.js","card-tools.css","close-card.js","sleep.js","palette.js","palette.css","card-diagnostics.js","card-diagnostics.xhtml","card-diagnostics.css") {
    Copy-Item "$PSScriptRoot/$file" "browser/base/content/$file"
    Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/$file (content/$file)"
  }
  foreach ($actor in "CardInputChild.sys.mjs","CardInputParent.sys.mjs","KivoStore.sys.mjs","kivo-storage.js","kivo-backup.js","files.js","kivo-sync.js") {
    Copy-Item "$PSScriptRoot/$actor" "browser/base/content/$actor"
    Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/$actor (content/$actor)"
  }
  Add-FlyHook 'browser/components/sidebar/browser-sidebar.js' '      !this._animationEnabled ||' '      document.getElementById("tabbrowser-tabpanels")?.hasAttribute("data-cards") ||'
  Add-FlyHook 'browser/components/sidebar/browser-sidebar.js' '      !this._animationEnabled ||' '      document.getElementById("fly") ||'
  Add-FlyHook 'browser/components/tabbrowser/Tabbrowser.sys.mjs' "    const browsers = [];`n    if (this.#activeSplitView)" '    if (this.cardBrowsers?.length && !this.#activeSplitView) {
      return this.cardBrowsers;
    }'
  Add-FlyHook 'browser/base/content/browser-init.js' '    this.delayedStartupFinished = true;' '    if (Services.prefs.getBoolPref("cardbrowser.flyMode", false)) {
      Services.scriptloader.loadSubScript("chrome://browser/content/fly-mode.js", window);
    }'
  # Inserting a background browser alone leaves its content pending
  # under lazy restoration. Use the normal crash-aware activation path.
  Add-FlyHook 'browser/components/sessionstore/SessionStore.sys.mjs' '  #maybeRestoreTabContent(tab) {' '  wakeKivoPage(tab) {
    if (!tab.isConnected || tab.closing || !tab.hasAttribute("pending")) return;
    tab.ownerDocument.defaultView.gBrowser.insertBrowser(tab);
    this.#maybeRestoreTabContent(tab);
  }

  /** @param {MozTabbrowserTab} tab */'
  # On a clean startup, restore a single view of each shared Kivo library.
  Add-FlyHook 'browser/components/sessionstore/SessionStore.sys.mjs' '            // Update the session start time using the restored session state.' '            if (decision.action === "restore" && !ss.previousSessionCrashed &&
                ss.sessionType === ss.RESUME_SESSION && state.windows.length > 1 &&
                Services.prefs.getBoolPref("cardbrowser.flyMode", false)) {
              const selected = state.windows[state.selectedWindow - 1];
              const views = new Map();
              const deferred = new Set();
              for (const win of state.windows) {
                if (win.isPopup || !win.extData?.["cardbrowser-flows-v1"]) continue;
                // Before the shared-view marker, only coalesce identical card sets.
                // Lazy windows can omit unloaded pages from native session data.
                let key = win.extData["kivo-shared-view"];
                if (!key) {
                  const ids = win.tabs.map(tab => tab.extData?.["cardbrowser-page-id"]);
                  if (!ids.length || !ids.every(Boolean)) continue;
                  key = JSON.stringify(ids.sort());
                }
                const prior = views.get(key);
                if (!prior) {
                  views.set(key, win);
                } else if (win === selected || (!selected && win.tabs.some(t => t.formdata) &&
                           !prior.tabs.some(t => t.formdata))) {
                  deferred.add(prior);
                  views.set(key, win);
                } else {
                  deferred.add(win);
                }
              }
              if (deferred.size) {
                for (const win of deferred) {
                  win.closedAt = Date.now();
                  delete win._shouldRestore;
                  (state._closedWindows ??= []).unshift(win);
                }
                state.windows = state.windows.filter(win => !deferred.has(win));
                state.selectedWindow = Math.max(1, state.windows.indexOf(selected) + 1);
              }
            }'
  # Snapshot the displayed image in its originating process. No privileged URL fetch.
  Add-FlyHook 'browser/actors/ContextMenuChild.sys.mjs' '      case "ContextMenu:Canvas:ToBlobURL": {' '      case "Kivo:Image": {
        const img = lazy.ContentDOMReference.resolve(message.data.targetIdentifier);
        if (!img || !img.naturalWidth || img.naturalWidth * img.naturalHeight > 40000000) return null;
        const canvas = this.document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        canvas.getContext("2d").drawImage(img, 0, 0);
        return new Promise(resolve => canvas.toBlob(resolve, "image/png")).then(blob => blob?.arrayBuffer());
      }'
  # Peek uses Firefox's normal link validation and principal/referrer handling.
  # Keep Firefox's own new browsing context for site-created tabs, including
  # noopener links and confirmation buttons that call window.open().
  Add-FlyHook 'browser/modules/BrowserDOMWindow.sys.mjs' '      openerBrowser: aOpenerBrowser,' '      eventDetail: !aIsExternal && aWhere === Ci.nsIBrowserDOMWindow.OPEN_NEWTAB &&
        (!aName || aName.toLowerCase() === "_blank") && aTriggeringPrincipal?.isContentPrincipal
        ? { kivoSiteTab: { browser: aOpenerBrowser, uri: uriString } } : undefined,'
  Add-FlyHook 'browser/actors/ClickHandlerChild.sys.mjs' '      json.href = href;' '      if (this.kivoClick === event) {
        json.kivoPeek = true;
        event.preventDefault();
      }'
  Add-FlyHook 'browser/actors/ClickHandlerParent.sys.mjs' '    if (where == "current") {' '    if (data.kivoPeek && window.CardFlows?.openPeek &&
        this.manager.browsingContext === this.manager.browsingContext.top &&
        this.manager === this.manager.browsingContext.currentWindowGlobal &&
        /^https?:/i.test(data.href) && /^https?:/i.test(data.triggeringPrincipal.URI?.spec)) {
      where = "peek";
    }'
  Add-FlyHook 'browser/actors/ClickHandlerParent.sys.mjs' '    window.openLinkIn(data.href, where, params);' '    if (where === "peek") {
      if (window.CardFlows.openPeek(browser, data.href, params)) return;
      where = "tab";
    }'
  Add-FlyHook 'browser/components/sessionstore/SessionStore.sys.mjs' '      if (tab == aWindow.FirefoxViewHandler.tab) {' '      if (tab.kivoTemporary) continue;'
  Add-FlyHook 'browser/components/sessionstore/SessionStore.sys.mjs' '    winData.selected = selectedIndex;' '    if (aWindow.CardFlows?.peek) {
      const selected = tabbrowser.selectedTab;
      const actual = selected.kivoTemporary ? aWindow.CardFlows.peek.source : selected;
      selectedIndex = Math.max(1, [...tabMap.keys()].indexOf(actual) + 1);
    }'
  # Apply before SessionStore chooses eager or lazy browsers, including
  # upgraded profiles that inherited the development build's eager restore.
  Add-FlyHook 'browser/components/sessionstore/SessionStore.sys.mjs' '    let restoreTabsLazily =' '    if (Services.prefs.getBoolPref("cardbrowser.flyMode", false)) {
      const lazy = Services.prefs.getCharPref("cardbrowser.startup", "active") !== "all";
      if (this.#restore_on_demand !== lazy) {
        Services.prefs.setBoolPref("browser.sessionstore.restore_on_demand", lazy);
      }
    }'
  if ($Bootstrap) {
    python mach --no-interactive bootstrap --application-choice browser_artifact_mode --no-system-changes --no-agentic-tools
    if ($LASTEXITCODE) {throw "Bootstrap failed"}
  }
  if ($Fast) {python mach build faster} else {python mach build}
  if ($LASTEXITCODE) {throw "Build failed"}
} finally {Pop-Location}
