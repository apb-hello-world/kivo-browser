from storage_test import browser,demo,wait
import tempfile
from pathlib import Path
with tempfile.TemporaryDirectory(dir=demo.ROOT,ignore_cleanup_errors=True) as tmp:
    with browser(Path(tmp)) as js:
        js("""document.getElementById('card-settings').click();
            document.querySelector('[aria-controls=settings-backups]').click()""")
        assert js("""const count=document.querySelector('#snapshot-count');
            return window.getComputedStyle(count).textAlign==='center' && count.offsetWidth>=80""")
        assert js("""window.fieldQA=id=>document.getElementById(id);
          return ['snapshot-count','vault-count','snapshot-restore','trash-days','sync-provider-settings',
            'sync-provider-bookmarks','sync-provider-extensions'].every(id=>{
              const field=fieldQA(id);
              return field?.labels.length===1 && field.labels[0].control===field &&
                field.closest('.dialog-field') && !field.closest('label');
            })""")
        assert js("""const field=fieldQA('trash-days');
          field.focus();
          return document.activeElement===field && field.parentElement.dataset.value==='30 days'
            && window.getComputedStyle(field).appearance==='none'""")
        def key(code):
            js.call("WebDriver:PerformActions", actions=[dict(
                type="key", id="settings", actions=[
                    dict(type="keyDown", value=chr(code)), dict(type="keyUp", value=chr(code))
                ])])
        # A select may open its native picker on some platforms. Check that
        # navigation leaves its key event alone without opening that picker.
        assert js("""return document.activeElement.dispatchEvent(new window.KeyboardEvent(
          'keydown',{key:'ArrowDown',bubbles:true,cancelable:true})) &&
          document.activeElement===fieldQA('trash-days')""")
        initial=js("const n=fieldQA('snapshot-count');n.focus();return n.valueAsNumber")
        key(0xe013)  # ArrowUp
        assert js("return document.activeElement===fieldQA('snapshot-count') && document.activeElement.valueAsNumber")==initial+1
        key(0xe015)  # ArrowDown
        assert js("return fieldQA('snapshot-count').valueAsNumber")==initial
        key(0xe004)  # Tab
        assert js("return document.activeElement!==fieldQA('snapshot-count') && fieldQA('card-options').contains(document.activeElement)")
        js("""const search=fieldQA('settings-search');
          search.value='Bookmarks & Library';search.dispatchEvent(new window.Event('input'))""")
        wait(js,"fieldQA('sync-provider-bookmarks').closest('.setting-match') && fieldQA('sync-provider-bookmarks').offsetWidth")
        assert js("""const control=fieldQA('sync-provider-bookmarks');
          const row=control.closest('.dialog-field');
          return row.scrollWidth<=row.clientWidth+1 &&
            control.parentElement.dataset.value===control.selectedOptions[0].textContent""")
        js("""document.querySelector('[aria-controls=settings-backups]').click()""")
        print("PASS backup and provider labels, focus, sizing and search")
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
