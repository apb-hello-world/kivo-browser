def drag_row(call, start, end, *, shift=False, cancel=False):
    def key(kind, code):
        call("WebDriver:PerformActions", actions=[dict(
            type="key", id="keyboard", actions=[dict(type=kind, value=chr(code))])])

    def pointer(*events):
        call("WebDriver:PerformActions", actions=[dict(
            type="pointer", id="mouse", parameters={"pointerType": "mouse"}, actions=list(events))])

    if shift:
        key("keyDown", 0xe008)
    try:
        pointer(dict(type="pointerMove", **start), dict(type="pointerDown", button=0),
                dict(type="pointerMove", **end, duration=180))
        if cancel:
            key("keyDown", 0xe00c)
            key("keyUp", 0xe00c)
        pointer(dict(type="pointerUp", button=0))
    finally:
        if shift:
            key("keyUp", 0xe008)
