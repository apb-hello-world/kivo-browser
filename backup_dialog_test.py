from storage_test import browser,demo,wait
import tempfile
from pathlib import Path
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        js("""document.getElementById('card-settings').click();
            document.querySelector('[aria-controls=settings-backups]').click()""")
        assert js("""const count=document.querySelector('#snapshot-count');
            return window.getComputedStyle(count).textAlign==='center' && count.offsetWidth>=80""")
        js("""[...document.querySelectorAll('#settings-backups button')].find(b=>b.textContent.startsWith('Export encrypted')).click()""")
        wait(js,"!!document.querySelector('#backup-password[open]')")
        assert js("""const d=document.querySelector('#backup-password');
          const [a,b]=d.querySelectorAll('input[type=password]');
          if(!b || document.activeElement!==a) return false;
          a.value='first';b.value='different';
          d.querySelector('[type=submit]').click();
          return d.open && d.querySelector('[role=alert]').textContent.includes('match')""")
        js("document.querySelector('#backup-password [type=button]').click()")
        wait(js,"!document.querySelector('#backup-password') && !!document.querySelector('#card-options:popover-open')")
        print("Snapshot count, export password dialog, mismatch and cancel OK")
