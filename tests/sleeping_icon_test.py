"""Restore an SVG from Places without activating the sleeping page."""
import tempfile
from pathlib import Path

from storage_test import browser, demo, run, wait

demo.SITES = ["http://127.0.0.1:1/one", "https://cached.example.invalid/test"]
with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp:
    profile = Path(tmp) / "test"
    with browser(profile) as js:
        mime = run(js, """
          const {PlacesUtils}=ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
          const uri=s=>Services.io.newURI(s);
          const page=uri('https://cached.example.invalid/test');
          await PlacesUtils.history.insert({url:page,visits:[{}]});
          const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><rect fill="green" width="20" height="20"/></svg>';
          const data=uri('data:image/svg+xml;base64,'+btoa(svg));
          await PlacesUtils.favicons.setFaviconForPage(page,uri('https://cached.example.invalid/favicon.svg'),data);
          return (await PlacesUtils.favicons.getFaviconForPage(page,32)).mimeType
        """)
        assert mime == "image/svg+xml"
    with browser(profile) as js:
        wait(js, "m.flows[0].tabs[1].getAttribute('image')?.startsWith('data:image/png')")
        assert js("return m.flows[0].tabs[1].hasAttribute('pending')")
        print("PASS cached SVG on sleeping card after restart")
