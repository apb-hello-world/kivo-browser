"""Exercise the sample workspace, guided Canvas and replay isolation."""
from pathlib import Path
import tempfile
import time

from storage_test import browser, demo, wait

demo.use_staged_runtime()


def main():
    with tempfile.TemporaryDirectory(dir=demo.ROOT, ignore_cleanup_errors=True) as tmp, browser(Path(tmp) / "tour") as js:
        js("window.beforeTour={tab:gBrowser.selectedTab,count:gBrowser.tabs.length};m.showTour()")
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

        tour("if(!find('.intro').hidden)find('.skip-intro').click()")
        assert tour("""const label=find('[data-demo=canvas] span');
            return label.clientWidth>0 && label.scrollWidth<=label.clientWidth""")
        tour("find('[data-demo=flows]').click()")
        assert tour("""return find('[data-demo=flows]').ariaPressed==='true' &&
            find('.sample-body').querySelectorAll('b').length===2 && find('[data-demo=tile5]').clientWidth>0""")
        assert tour("""const input=find('.sample-find');input.value='type library';input.oninput();
            return find('[data-demo=tile0]').hidden && !find('[data-demo=tile1]').hidden""")
        assert tour("""find('[data-demo=canvas]').click();
            const tools=find('.sample-zoom');tools.children[2].click();
            const larger=tools.children[1].textContent!=='65%';tools.lastChild.click();
            return larger && tools.children[1].textContent==='65%' && !find('.sample-address')""")
        tour("find('[data-demo=tile1]').click()")
        assert tour("return find('.sample-address span').textContent") == "Type library"
        tour("find('[data-demo=add]').click();find('[data-demo=flow]').click()")
        assert tour("return find('[data-demo=flow] span').textContent") == "Research"
        tour("find('[data-demo=library]').click();find('[data-demo=shelf1]').click()")
        assert tour("return find('.sample-body strong').textContent===find('[data-demo=shelf1]').title")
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
            tour("find('.practice-switch').click()")
            assert current() == "move"
            tour("find('.back').click()")
        tour("key('ArrowDown');key('=');for(let i=0;i<12;i++)key('=',true)")
        assert current() == "zoom"
        tour("""for(let i=0;i<3;i++)find('[aria-label="Zoom in"]').click()""")
        assert current() == "align"
        tour("key('+');key('+',true)")
        assert current() == "fit"
        tour("find('.practice-views button:nth-child(2)').click()")
        assert current() == "flows"
        assert tour("return find('.practice-views [aria-pressed=true]').textContent==='Page'")
        tour("find('.tour-more').click();key('Escape')")
        assert tour("return find('.flyout').hidden") and current() == "flows"
        tour("find('.back').click();find('nav .primary').click()")
        for goal in ["pan", "zoom", "align", "fit", "flows", "move", "return"]:
            assert current() == goal, (current(), goal)
            if goal == "return":
                tour("find('.practice-views button:last-child').click()")
            else:
                tour("find('.show-me').click()")
        assert tour("return find('nav .primary').textContent") == "Open Kivo"
        tour("find('nav .primary').click()")
        wait(js, "!document.querySelector('#kivo-tour')")
        assert js("return gBrowser.selectedTab===window.beforeTour.tab && gBrowser.tabs.length===window.beforeTour.count")
        print("PASS sample workspace, momentum, keyboard, guided controls and replay isolation")


if __name__ == "__main__":
    main()
