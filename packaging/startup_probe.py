"""Local experiment, scoped to the packaged runtime. Do not modify Firefox sources."""
def stage_probe(runtime):
    def inject(path, anchor, code):
        src = path.read_text(encoding="utf8")
        if src.count(anchor) != 1:
            raise ValueError(f"Unexpected Firefox source in {path.name}")
        path.write_text(src.replace(anchor, code + "\n" + anchor), encoding="utf8")

    native = runtime / "modules/NativeMessaging.sys.mjs"
    inject(native, "    this.startupPromise = lazy.NativeManifests.lookupManifest(", """
    const probe = context.extension?.id === "{d634138d-c276-4fc8-924b-40a0ea21d284}" ? context.extension : null;
    if (probe) probe.kivoBridgePhase = "lookup";
""")
    inject(native, "        return lazy.Subprocess.call(subprocessOpts);",
           '        if (probe) probe.kivoBridgePhase = "launch";')
    inject(native, "        this.proc = proc;",
           '        if (probe) probe.kivoBridgePhase = "started";')
    api = runtime / "modules/ExtensionParent.sys.mjs"
    record = """
    let checkpoint;
    if (context.isBackgroundContext && context.extension.id === "{d634138d-c276-4fc8-924b-40a0ea21d284}") {
      const ext = context.extension;
      const steps = ext.kivoStartupSteps ??= [];
      if (steps.length < 60) {
        const category = data.path.split(".")[0];
        const known = ["runtime","storage","windows","tabs","webNavigation","browserAction",
          "permissions","alarms","management","idle","webRequest","privacy","i18n",
          "contextMenus","menus","scripting","notifications","downloads","declarativeNetRequest"];
        checkpoint = {api:known.includes(category) ? category : "other",
          status:KIVO_STATUS, ms:Math.round(ChromeUtils.now())};
        steps.push(checkpoint);
      }
    }
"""
    inject(api, "    let { childId, alreadyLogged = false } = data;",
           record.replace("KIVO_STATUS", '"listen"'))
    inject(api, "    let target = actor.browsingContext?.top.embedderElement;\n\n    let reply = result => {",
           record.replace("KIVO_STATUS", 'data.callId ? "waiting" : "sent"'))
    inject(api, "      if (target && !context.parentMessageManager) {", """
      if (checkpoint) {
        checkpoint.status = result.error ? "rejected" : "resolved";
        checkpoint.elapsed = Math.round(ChromeUtils.now()) - checkpoint.ms;
      }
""")
    child = runtime / "modules/ExtensionPageChild.sys.mjs"
    inject(child, "    this.browsingContextId = contentWindow.docShell.browsingContext.id;", """
    if (viewType === "background" && extension.id === "{d634138d-c276-4fc8-924b-40a0ea21d284}") {
      // Only fixed event labels. Never read rejection reasons or exception text.
      for (const kind of ["error", "unhandledrejection"]) {
        contentWindow.addEventListener(kind, () => Cu.reportError("KivoStartupEvent-" + kind),
          {capture:true, once:true});
      }
    }
""")
