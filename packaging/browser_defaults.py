"""Shared Firefox preference overlay for packaged Windows and macOS builds."""

import json

DEFAULTS = {
    "cardbrowser.flyMode": True,
    "ui.key.menuAccessKeyFocuses": False,
    "browser.privateWindowSeparation.enabled": False,
    "browser.firefoxbridge.enabled": False,
    "browser.shell.checkDefaultBrowser": False,
    # Keep Firefox 162.0.2's fallback until streaming with a webRequest
    # listener has been tested on both platforms (Mozilla bug 2106544).
    "dom.fetch.streaming_upload": False,
    "browser.aboutwelcome.enabled": False,
    # Suppress Firefox first-run UI without recording acceptance.
    "browser.preonboarding.enabled": False,
    "termsofuse.bypassNotification": True,
    "browser.startup.homepage_override.mstone": 'ignore',
    "browser.startup.firstrunSkipsHomepage": True,
    "browser.startup.page": 3,
    "browser.tabs.hoverPreview.showThumbnails": True,
    "browser.startup.preXulSkeletonUI": False,
    "browser.startup.blankWindow": False,
    "browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features": False,
    # Firefox Home can initialize behind Kivo Quiet and Workspace. Keep
    # optional remote content off by default, including on a fresh profile.
    "browser.newtabpage.activity-stream.feeds.section.topstories": False,
    "browser.newtabpage.activity-stream.feeds.topsites": False,
    "browser.newtabpage.activity-stream.showSponsored": False,
    "browser.newtabpage.activity-stream.showSponsoredTopSites": False,
    "browser.newtabpage.activity-stream.showWeather": False,
    "browser.newtabpage.activity-stream.widgets.enabled": False,
    # WeatherFeed can fetch a location even when the widget panel is hidden.
    "browser.newtabpage.activity-stream.widgets.weather.enabled": False,
    "browser.newtabpage.activity-stream.telemetry": False,
    "browser.newtabpage.activity-stream.telemetry.privatePing.enabled": False,
    "app.update.auto": False,
    "app.update.background.enabled": False,
    "app.update.url.manual": 'about:blank',
    "app.update.url.details": 'about:blank',
    "browser.shell.defaultBrowserAgent.enabled": False,
    # Protected playback is unavailable in this beta. Gecko probes the
    # Chromium service before filtering disabled plugins for installation.
    # Hide the plugins from the separate add-on update path as well.
    # Leave the shared plugin updater and OpenH264 alone.
    "media.gmp-widevinecdm.visible": False,
    "media.gmp-widevinecdm.enabled": False,
    "media.gmp-widevinecdm.allow-chromium-update": False,
    "media.gmp-widevinecdm-l1.visible": False,
    "media.gmp-widevinecdm-l1.enabled": False,
    "media.gmp-widevinecdm-l1.allow-chromium-update": False,
    # Disable submission without recording consent or opening a policy tab.
    "datareporting.policy.dataSubmissionEnabled": False,
    "datareporting.healthreport.uploadEnabled": False,
    # Firefox's usage ping is independent of health report collection.
    "datareporting.usage.uploadEnabled": False,
}


def render_preferences(separator="\n"):
    lines = (
        f'pref({json.dumps(name)}, {json.dumps(value)});'
        for name, value in DEFAULTS.items()
    )
    return "\n" + separator.join(lines) + "\n"
