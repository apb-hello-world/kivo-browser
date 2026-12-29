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
# Gecko's chrome URLs are flat even though the overlay is grouped by feature.
$assets = @{}
foreach ($source in Get-ChildItem -Path "$PSScriptRoot/src/*/*" -File) {
  if ($assets.ContainsKey($source.Name)) { throw "Duplicate browser asset: $($source.Name)" }
  $assets[$source.Name] = $source.FullName
}
function Copy-KivoAsset([string]$Name) {
  if (!$assets.ContainsKey($Name)) { throw "Missing browser asset: $Name" }
  Copy-Item -LiteralPath $assets[$Name] -Destination "browser/base/content/$Name"
}
Push-Location "$PSScriptRoot\firefox"
try {
  foreach ($file in "fly-mode.js","fly-mode.css","live-cards.js","flows.js","CardInputParent.sys.mjs","CardInputChild.sys.mjs") {
    Copy-KivoAsset $file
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
  # Both normal startup and first-run migration can seed Firefox links.
  # Keep profile HTML imports, backup recovery, and user migrations intact.
  Add-FlyHook 'browser/components/places/PlacesBrowserStartup.sys.mjs' '              Services.policies.isAllowed("defaultBookmarks") &&' '              (!restoreDefaultBookmarks || !Services.prefs.getBoolPref("cardbrowser.flyMode", false)) &&'
  Add-FlyHook 'browser/components/migration/MigratorBase.sys.mjs' '      Services.policies.isAllowed("defaultBookmarks")' '      !Services.prefs.getBoolPref("cardbrowser.flyMode", false) &&'
  # A TabSelect listener may already have closed one pane of a split.
  # Skip Firefox's repeated-switch hint if either browser was detached.
  Add-FlyHook 'browser/components/tabbrowser/Tabbrowser.sys.mjs' '    const oldTabSpec = oldTab.linkedBrowser.currentURI.spec;' '    if (!oldTab?.linkedBrowser || !newTab?.linkedBrowser) return;'
  # Disable global visits before the browser is attached, including restore
  # and background tabs. Keep session Back/Forward history enabled.
  Add-FlyHook 'browser/components/tabbrowser/Tabbrowser.sys.mjs' '      b.setAttribute("usercontextid", String(userContextId));' '      if (Number(userContextId) > 0) b.setAttribute("disableglobalhistory", "true");'
  Add-FlyHook 'browser/components/tabbrowser/Tabbrowser.sys.mjs' '      // We need to clear the typed value' '      if (!isErrorPage && !(aFlags & Ci.nsIWebProgressListener.LOCATION_CHANGE_SESSION_STORE) &&
          Number(this._browser.getAttribute("usercontextid")) > 0) {
        ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs")
          .recordVisit(this._browser, aLocation).catch(console.error);
      }'
  Add-FlyHook 'browser/components/tabbrowser/Tabbrowser.sys.mjs' '      let titleChanged = this.setTabTitle(tab);' '      if (tab.userContextId) {
        ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs")
          .recordVisit(browser, browser.currentURI, true).catch(console.error);
      }'
  # The default Places providers include profile-wide adaptive history,
  # keywords and top sites. Only use local container results in named tabs.
  # Both Places SQL queries join the open-tabs table across all identities.
  # Default and private queries must never pick up a named tab as a visit.
  Add-FlyHook 'browser/components/urlbar/UrlbarProviderPlaces.sys.mjs' '            AND (t.userContextId = :userContextId OR (t.userContextId <> -1 AND :userContextId IS NULL))' '            AND t.userContextId <= 0'
  Add-FlyHook 'browser/components/urlbar/UrlbarProviderPlaces.sys.mjs' '     AND AUTOCOMPLETE_MATCH(:searchString, t.url, t.url, NULL,' '     AND t.userContextId <= 0 AND t.open_count > 0'
  Add-FlyHook 'browser/components/urlbar/UrlbarProvidersManager.sys.mjs' '    queryContext.canceled = false;' '    if (queryContext.userContextId > 0 && !queryContext.isPrivate) {
      providers = providers.filter(p => ["UrlbarProviderHeuristicFallback", "UrlbarProviderPlaces",
        "UrlbarProviderAliasEngines", "UrlbarProviderCalculator", "UrlbarProviderAboutPages"].includes(p.name));
    }'
  Add-FlyHook 'browser/components/urlbar/UrlbarProviderPlaces.sys.mjs' '    let instance = this.queryInstance;' '    if (queryContext.userContextId > 0 && !queryContext.isPrivate) {
      const token = this.queryInstance;
      const { RESULT_TYPE, RESULT_SOURCE } = lazy.UrlbarShared;
      const library = ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs");
      return library.searchContainer(queryContext.userContextId, queryContext.trimmedSearchString,
        queryContext.maxResults, {
          books: queryContext.sources.includes(RESULT_SOURCE.BOOKMARKS),
          history: queryContext.sources.includes(RESULT_SOURCE.HISTORY)
        }).then(rows => {
          if (queryContext.canceled || token !== this.queryInstance) return;
          for (const {url, title, bookmarked} of rows) {
            addCallback(this, new lazy.UrlbarResult({type: RESULT_TYPE.URL,
              source: bookmarked ? RESULT_SOURCE.BOOKMARKS : RESULT_SOURCE.HISTORY,
              payload: {url, title}}));
          }
        });
    }'
  Add-FlyHook 'browser/components/urlbar/UrlbarProviderPlaces.sys.mjs' '    if (details.selType == "dismiss") {' '    if (queryContext.userContextId > 0 && !queryContext.isPrivate) {
      if (details.selType == "dismiss" && result.source === lazy.UrlbarShared.RESULT_SOURCE.HISTORY) {
        ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs")
          .removeVisits(queryContext.userContextId, [result.payload.url]).catch(console.error);
        controller.removeResult(result);
      }
      return;
    }'
  Add-FlyHook 'browser/components/urlbar/UrlbarParentController.sys.mjs' '    let promise = whenReady' '    if (this.browserWindow.gBrowser?.selectedTab?.userContextId) return;'
  Add-FlyHook 'browser/components/urlbar/UrlbarParentController.sys.mjs' '      lazy.UrlbarUtils.addToUrlbarHistory(url, this.browserWindow);' '      if (!Number(browser.getAttribute("usercontextid")) && !params.userContextId)'
  # Firefox's profile-wide sanitizer also runs on shutdown. Kivo's own
  # container Clear history button deliberately doesn't use this path.
  Add-FlyHook 'browser/modules/Sanitizer.sys.mjs' '        progress.step = "clearing browsing history";' '        await ChromeUtils.importESModule("chrome://browser/content/LibraryStore.sys.mjs")
          .sanitizeContainerHistory(range).catch(console.error);'
  # Register before the first browser window. Glean can retry a report
  # queued by an earlier version before any window loads.
  Add-FlyHook 'browser/components/BrowserGlue.sys.mjs' '    let os = Services.obs;' '    if (Services.appinfo.name === "Kivo") {
      ChromeUtils.importESModule("chrome://browser/content/KivoUsage.sys.mjs");
    }'
  # The beta notice already explains playback. Keep Gecko's CDM installation,
  # preferences and playback indicator intact, but omit conflicting retry prompts.
  Add-FlyHook 'browser/actors/EncryptedMediaParent.sys.mjs' '    let notificationId;' '    if (browser.hasAttribute("data-kivo-playback-notice") &&
        ["cdm-not-installed", "api-disabled", "cdm-disabled"].includes(status)) {
      return;
    }'
  # Mouse AppCommands go directly to BrowserCommands even when a page has no history.
  Add-FlyHook 'browser/base/content/browser-commands.js' '        gBrowser.goBack();' '        if (window.CardFlows?.library?.navigate(-1)) return;'
  Add-FlyHook 'browser/base/content/browser-commands.js' '        gBrowser.goForward();' '        if (window.CardFlows?.library?.navigate(1)) return;'
  # Only normal Kivo windows with a working PUBLIC download list replace the panel.
  Add-FlyHook 'browser/components/downloads/DownloadsCommon.sys.mjs' '    let shouldOpenDownloadsPanel =' '    if (!this._isPrivate && browserWin.CardFlows?.library?.handlesDownloads) return;'
  Add-FlyHook 'browser/base/content/browser-commands.js' '      PlacesCommandHook.showPlacesOrganizer("Downloads");' '      if (window.CardFlows?.library?.handlesDownloads) return window.CardFlows.library.open("Downloads");'
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/fly-mode.js (content/fly-mode.js)`n        content/browser/fly-mode.css (content/fly-mode.css)"
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' '        content/browser/live-cards.js (content/live-cards.js)'
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' '        content/browser/flows.js (content/flows.js)'
  # Ship the startup surface in the first browser document, before delayed startup.
  foreach ($file in "kivo-startup.css","kivo-startup.js") {
    Copy-KivoAsset $file
    Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/$file (content/$file)"
  }
  Copy-Item "$PSScriptRoot/branding/kivo.svg" "browser/base/content/kivo-mark.svg"
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' '        content/browser/kivo-mark.svg (content/kivo-mark.svg)'
  # Only the browser UI's media elements need local object URLs. Keep all
  # script, frame and object directives, and website policies, unchanged.
  $browserUI = (Resolve-Path 'browser/base/content/browser.xhtml').Path
  $markup = [IO.File]::ReadAllText($browserUI)
  $oldMedia = 'media-src chrome: moz-src: resource:;'
  $localMedia = 'media-src chrome: moz-src: resource: blob:;'
  if (!$markup.Contains($localMedia)) {
    if ([regex]::Matches($markup,[regex]::Escape($oldMedia)).Count -ne 1) {throw 'Browser media directive changed'}
    [IO.File]::WriteAllText($browserUI,$markup.Replace($oldMedia,$localMedia))
  }
  Add-FlyHook 'browser/base/content/browser.xhtml' '  <title data-l10n-id="browser-main-window-default-title">' '  <link rel="stylesheet" href="chrome://browser/content/kivo-startup.css" />'
  Add-FlyHook 'browser/base/content/browser.xhtml' '  <html:div id="fullscr-toggler"' '  <html:div id="kivo-startup" role="status" aria-label="Opening Kivo">
    <html:div aria-hidden="true"><html:span>Kivo</html:span></html:div>
  </html:div>'
  Add-FlyHook 'browser/base/content/browser-init.js' '    // Run menubar initialization first, to avoid CustomTitlebar code picking' '    if (Services.prefs.getBoolPref("cardbrowser.flyMode", false) &&
        !document.documentElement.matches("[popup-window],[web-extension-popup-window],[chromeless-window],[mini-window],[aswebauth]")) {
      Services.scriptloader.loadSubScript("chrome://browser/content/kivo-startup.js", window);
    }'
  # In a standalone migration window the native popup can be transparent.
  Add-FlyHook 'browser/themes/shared/migration/migration-wizard.css' 'panel-item::part(button) {' ':host([dialog-mode]) panel-list[inxulpanel] {
  background-color: light-dark(#fff, #1c1b22);
  color: light-dark(#15141a, #fbfbfe);
  border-radius: var(--panel-border-radius, 6px);
}
'
  Copy-Item "$PSScriptRoot/branding/star.svg" "browser/base/content/kivo-star.svg"
  Copy-Item "$PSScriptRoot/branding/kivo.svg" "browser/base/content/kivo.svg"
  foreach ($asset in "kivo.svg","kivo-chevron.svg","onboarding.js","onboarding-art.js","onboarding.css","new-tab.js","new-tab.css","mcp.js","mcp-tools.js","mcp-sites.js","mcp-pages.js","KivoPage.sys.mjs","mcp.css") {
    if ($asset -ne "kivo.svg") { Copy-KivoAsset $asset }
    Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/$asset (content/$asset)"
  }
  Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' '        content/browser/kivo-star.svg (content/kivo-star.svg)'
  Add-FlyHook 'browser/base/content/browser-commands.js' '          openTrustedLinkIn(url, where, options);' '          if (!werePassedURL && window.CardFlows?.ready && where === "tab") window.CardFlows.prepareNewCard(options);'
  Add-FlyHook 'browser/base/content/browser-commands.js' '          openTrustedLinkIn(url, where, options);' '          if (!werePassedURL && !searchClipboard && where === "tab" && window.CardFlows?.startPage?.customURL()) {
            openWebLinkIn(window.CardFlows.startPage.customURL(), where, options);
            return;
          }'
  foreach ($file in "kivo-about.js","kivo-about.css","float.js","FloatHotkey.sys.mjs","KivoUpdate.sys.mjs","KivoUsage.sys.mjs","undo.js","library.js","library.css","routing-services.json","LibraryStore.sys.mjs","notes.js","notes.css","peek.js","canvas-layout.js","CanvasGeometry.sys.mjs","card-groups.js","card-groups.css","connections.js","navigation.js","extension-recovery.js","workspaces.js","card-history.js","fly-settings.js","settings-search.js","card-settings.js","card-settings.css","card-menu.js","card-tools.js","card-tools.css","close-card.js","sleep.js","palette.js","palette.css","card-diagnostics.js","card-diagnostics.xhtml","card-diagnostics.css","playback-notice.js","playback-notice.css") {
    Copy-KivoAsset $file
    Add-FlyHook 'browser/base/jar.mn' '        content/browser/browser-init.js' "        content/browser/$file (content/$file)"
  }
  foreach ($actor in "CardInputChild.sys.mjs","CardInputParent.sys.mjs","KivoStore.sys.mjs","NoteHistory.sys.mjs","SyncMerge.sys.mjs","ContainerSync.sys.mjs","LibrarySync.sys.mjs","kivo-storage.js","kivo-backup.js","files.js","sync-options.js","cloud-devices.js","vault-backups.js","opaque-worker.js","cloud-account.js","sync-review.js","kivo-sync.js") {
    Copy-KivoAsset $actor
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
  # Set the container before Gecko creates an external tab. Keep Gecko's
  # original principal, load flags and policy container intact.
  # Command-line URL lists arrive before the workspace database opens. Defer
  # plain web links only, leaving explicit window parameters to Gecko.
  $initPath=(Resolve-Path 'browser/base/content/browser-init.js').Path
  $init=[IO.File]::ReadAllText($initPath)
  # Replace the previous routing hook as a unit on incremental builds.
  if ($init.Contains('window.kivoOpenExternal = open;') -and !$init.Contains('!Services.prefs.getBoolPref("cardbrowser.seedDemo", false)')) {
    $start=$init.IndexOf('      if (Array.isArray(uriToLoad) && window.arguments.length === 1 &&')
    $end=$init.IndexOf('      if (Array.isArray(uriToLoad)) {',$start)
    if ($end -lt 0 -or $init.Substring($start,$end-$start) -notmatch 'window\.setTimeout\(open, 30000\);\s*return;\s*\}\s*$') {throw "Unexpected external URL hook"}
    [IO.File]::WriteAllText($initPath,$init.Remove($start,$end-$start))
  }
  Add-FlyHook 'browser/base/content/browser-init.js' '      if (Array.isArray(uriToLoad)) {' '      if (Array.isArray(uriToLoad) && window.arguments.length === 1 &&
          uriToLoad.length && uriToLoad.every(url => /^https?:\/\//i.test(url)) &&
          Services.prefs.getBoolPref("cardbrowser.flyMode", false) &&
          !Services.prefs.getBoolPref("cardbrowser.seedDemo", false) &&
          (uriToLoad.length === 1 || Services.prefs.getStringPref("cardbrowser.defaultFlow", "")) &&
          !PrivateBrowsingUtils.isWindowPrivate(window) && window.toolbar.visible) {
        const open = () => {
          if (window.closed || window.kivoOpenExternal !== open) return;
          delete window.kivoOpenExternal;
          window.kivoOpeningList = uriToLoad.length > 1;
          for (const url of uriToLoad) {
            try {
              window.browserDOMWindow.openURI(Services.io.newURI(url), null,
                Ci.nsIBrowserDOMWindow.OPEN_NEWTAB, Ci.nsIBrowserDOMWindow.OPEN_EXTERNAL,
                Services.scriptSecurityManager.getSystemPrincipal(), null);
            } catch (error) { console.error(error); }
          }
          delete window.kivoOpeningList;
        };
        window.kivoOpenExternal = open;
        window.setTimeout(open, 30000);
        return;
      }'
  $domPath=(Resolve-Path 'browser/modules/BrowserDOMWindow.sys.mjs').Path
  $dom=[IO.File]::ReadAllText($domPath)
  $old='    if (aIsExternal && !aIsPrivate && !aOpenWindowInfo && !aSkipLoad && !aUserContextId) {'
  if ($dom.Contains($old)) {[IO.File]::WriteAllText($domPath,$dom.Replace($old,'    if (aIsExternal && !aIsPrivate && !aOpenWindowInfo && !aSkipLoad) {'))}
  if (!$dom.Contains('win.CardFlows?.library?.route(uriString, tabOptions);')) {
    Add-FlyHook 'browser/modules/BrowserDOMWindow.sys.mjs' '    if (aWhere == Ci.nsIBrowserDOMWindow.OPEN_NEWTAB_AFTER_CURRENT) {' '    if (aIsExternal && !aIsPrivate && !aOpenWindowInfo && !aSkipLoad) {
      win.CardFlows?.library?.route(uriString, tabOptions);
    }'
  }
  Add-FlyHook 'browser/modules/BrowserDOMWindow.sys.mjs' '      win.CardFlows?.library?.route(uriString, tabOptions);' '      if (win.CardFlows?.library?.externalFloat(uriString, tabOptions)) return null;'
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
  $sessionPath=(Resolve-Path 'browser/components/sessionstore/SessionStore.sys.mjs').Path
  $session=[IO.File]::ReadAllText($sessionPath)
  $session=$session.Replace('if (aWindow.CardFlows?.peek) {','if (aWindow.CardFlows?.hasPeeks?.()) {').Replace('selected.kivoTemporary ? aWindow.CardFlows.peek.source : selected','selected.kivoTemporary ? aWindow.CardFlows.peek?.source : selected')
  [IO.File]::WriteAllText($sessionPath,$session)
  Add-FlyHook 'browser/components/sessionstore/SessionStore.sys.mjs' '    winData.selected = selectedIndex;' '    if (aWindow.CardFlows?.hasPeeks?.()) {
      const selected = tabbrowser.selectedTab;
      const actual = selected.kivoTemporary ? aWindow.CardFlows.peek?.source : selected;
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
  # Session history can reuse expired HTML from before sign-in. Validate only
  # the restored document, keeping the original history, scroll and form data.
  $sessionStore = 'browser/components/sessionstore/SessionStore.sys.mjs'
  Add-FlyHook $sessionStore '    let promises = [this.#tabStateRestorePromises.get(browser.permanentKey)];' '    let kivoValidate;
    if (state && !options.loadArguments && !Services.io.offline &&
        Services.prefs.getBoolPref("cardbrowser.flyMode", false) &&
        !browser.documentGlobal.document.documentElement.hasAttribute("popup-window")) {
      const context = browser.browsingContext;
      kivoValidate = subject => {
        const channel = subject.QueryInterface(Ci.nsIHttpChannel);
        if (channel.loadInfo.externalContentPolicyType !== Ci.nsIContentPolicy.TYPE_DOCUMENT ||
            channel.loadInfo.browsingContext !== context) return;
        Services.obs.removeObserver(kivoValidate, "http-on-opening-request");
        kivoValidate = null;
        if (channel.requestMethod !== "GET" ||
            Services.io.offline || channel.loadFlags & Ci.nsICachingChannel.LOAD_ONLY_FROM_CACHE) return;
        const flags = Ci.nsIRequest;
        channel.loadFlags = (channel.loadFlags & ~(flags.LOAD_FROM_CACHE |
          flags.VALIDATE_NEVER | flags.VALIDATE_ONCE_PER_SESSION)) | flags.VALIDATE_ALWAYS;
      };
      Services.obs.addObserver(kivoValidate, "http-on-opening-request");
    }'
  Add-FlyHook $sessionStore '      this.#restoreTabContentComplete(browser);' '      if (kivoValidate) Services.obs.removeObserver(kivoValidate, "http-on-opening-request");'
  if ($Bootstrap) {
    python mach --no-interactive bootstrap --application-choice browser_artifact_mode --no-system-changes --no-agentic-tools
    if ($LASTEXITCODE) {throw "Bootstrap failed"}
  }
  if ($Fast) {
    python mach build faster
  } else {
    # A single revision can have several different Mozilla artifacts.
    $priorTask = $env:MOZ_ARTIFACT_TASK
    try {
      if (!$priorTask) {
        $task = python -B ../packaging/check_gecko_inputs.py --windows-task .
        if ($LASTEXITCODE -or !$task) { throw "Cannot resolve the reviewed Windows artifact" }
        $env:MOZ_ARTIFACT_TASK = $task
      }
      python mach build
    } finally {
      $env:MOZ_ARTIFACT_TASK = $priorTask
    }
  }
  if ($LASTEXITCODE) {throw "Build failed"}
  & "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /out:obj-fly\dist\bin\KivoMCP.exe ..\packaging\KivoMCP.cs
  if ($LASTEXITCODE) {throw "MCP bridge build failed"}
} finally {Pop-Location}
