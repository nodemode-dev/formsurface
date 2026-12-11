from test_window import KEYS, engine, key_script


def test_the_about_dialog_shows_the_third_party_notices(engine):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.add_init_script(key_script(KEYS[engine]))
        page.goto(engine + "/", wait_until="load", timeout=120_000)
        page.wait_for_function("() => [...document.querySelectorAll('.cv-menu-btn')].some((b) => b.textContent.trim() === 'Help')", timeout=60_000)
        page.locator(".cv-menu-btn", has_text="Help").first.dispatch_event("pointerdown", {"button": 0})
        page.locator(".cv-menu-item", has_text="About FormSurface").first.dispatch_event("click")
        summary = page.locator(".fs-notices summary")
        summary.wait_for(timeout=60_000)
        box = page.locator(".fs-notices-text")
        summary.click()
        page.wait_for_function("() => document.querySelector('.fs-notices-text').textContent.startsWith('FormSurface third-party notices')", timeout=30_000)
        height = box.evaluate("(e) => e.getBoundingClientRect().height")
        scrolls = box.evaluate("(e) => e.scrollHeight > e.clientHeight")
        browser.close()
    assert 300 <= height <= 340, height
    assert scrolls
