"""The practice canvas must teach one wheel gesture at a time."""
from pathlib import Path
import tempfile
import time

from storage_test import browser, demo, wait


def main():
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp, browser(Path(tmp) / "tour") as js:
        js("m.showTour()")
        wait(js, "document.querySelector('#kivo-tour[open]')")

        def tour(script):
            return js("""const root=document.querySelector('#kivo-tour > div').shadowRoot,
                find=s=>root.querySelector(s),
                key=(key,repeat=false)=>window.dispatchEvent(new KeyboardEvent('keydown',{key,repeat})),
                wheel=(deltaMode,deltaY)=>{
                    const card=find('article'), b=card.getBoundingClientRect();
                    card.dispatchEvent(new WheelEvent('wheel',{bubbles:true,cancelable:true,
                        altKey:true,deltaMode,deltaY,clientX:b.left+50,clientY:b.top+50}));
                };""" + script)

        def current():
            return tour("return find('.lesson.current')?.dataset.step")

        tour("for(let i=0;i<3;i++)find('nav .primary').click()")
        for mode, delta in [(1, -3), (0, -12)]:
            tour("find('.back').click();find('nav .primary').click();wheel(0,-800)")
            assert current() == "pan"
            tour("key('ArrowRight')")
            assert current() == "zoom"
            for goal in ["align", "fit", "flows"]:
                tour(f"for(let i=0;i<80;i++)wheel({mode},{delta})")
                assert current() == goal
                # A long tail of wheel events must keep extending the pause.
                for _ in range(3):
                    time.sleep(.15)
                    tour("wheel(0,-90)")
                    assert current() == goal
                time.sleep(.45)
            tour("find('.tour-flows').click()")
            assert current() == "move"
            tour("find('.back').click()")
        tour("key('ArrowDown');key('=');for(let i=0;i<12;i++)key('=',true)")
        assert current() == "zoom"
        tour("""for(let i=0;i<3;i++)find('[aria-label="Zoom in"]').click()""")
        assert current() == "align"
        tour("key('+');key('+',true)")
        assert current() == "fit"
        tour("key('+')")
        assert current() == "flows"
        print("PASS practice canvas wheel, momentum, keyboard and button controls")


if __name__ == "__main__":
    main()
