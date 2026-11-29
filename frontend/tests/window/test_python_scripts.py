from test_window import KEYS, engine, key_script

SCRIPT = """
import json
import js
import httpx
from pyodide.ffi import run_sync

refused = run_sync(js.fetch('/api/commands/prefs.get', method='POST', body='{}', headers=js.Object.fromEntries([['content-type', 'application/json']])))
listed = httpx.post('http://127.0.0.1/api/agent', json={'command': 'list_commands', 'args': {}})
print('python-check ' + json.dumps({'own': refused.status, 'document': hasattr(js, 'document'), 'tools': listed.status_code, 'commands': len(listed.json()['result']['commands'])}))
"""

RUN = """(code) => {
  document.getElementById('py-code').value = code;
  document.getElementById('py-run').click();
}"""

OUTPUT = """() => [...document.querySelectorAll('#py-out div')].map((d) => d.textContent).join('\\n')"""


def test_a_python_script_reaches_the_editor_tools_but_not_the_window_key(engine):
    import json

    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        page.add_init_script(key_script(KEYS[engine]))
        page.goto(engine + "/", wait_until="load", timeout=120_000)
        page.wait_for_function("() => !!document.getElementById('py-run') && !document.getElementById('py-run').disabled", timeout=60_000)
        page.evaluate(RUN, SCRIPT)
        page.wait_for_function(f"() => /python-check |Error/.test(({OUTPUT})())", timeout=180_000)
        text = page.evaluate(OUTPUT)
        browser.close()
    line = next((row for row in text.splitlines() if row.startswith("python-check ")), None)
    assert line, f"the script did not finish: {text}"
    seen = json.loads(line.removeprefix("python-check "))
    assert seen["own"] == 403, seen
    assert seen["document"] is False, seen
    assert seen["tools"] == 200 and seen["commands"] > 0, seen
