// The usage preference controls new reports. Older profiles may already
// have one queued by Glean. Check the live preference before transmission,
// including on retries. Do not touch deletion requests or profile files.
function checkUsageRequest(channel) {
  channel.QueryInterface(Ci.nsIHttpChannel);
  if (channel.requestMethod !== "POST") return;
  const uri = channel.URI;
  const collector = uri.asciiHost === "incoming.telemetry.mozilla.org";
  const localTest = uri.asciiHost === "localhost" && uri.port > 0 &&
    uri.port === Services.prefs.getIntPref("telemetry.fog.test.localhost_port", 0);
  if (!(collector || localTest) || !/^\/submit\/[^/]+\/usage-reporting\//.test(uri.filePath)) return;
  if (!Services.prefs.getBoolPref("datareporting.usage.uploadEnabled", false)) {
    channel.cancel(Cr.NS_BINDING_ABORTED);
  }
}

Services.obs.addObserver(checkUsageRequest, "http-on-opening-request");
