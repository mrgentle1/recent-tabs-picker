from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).parent.resolve()

SHOTS = [
    ("mockup-hero.html", "screenshot-hero.png"),
    ("mockup-options.html", "screenshot-options.png"),
]

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(
            viewport={"width": 1280, "height": 800},
            device_scale_factor=1,
        )
        for html, out in SHOTS:
            page = context.new_page()
            url = (HERE / html).as_uri()
            page.goto(url)
            page.wait_for_load_state("networkidle")
            page.wait_for_timeout(200)
            page.screenshot(path=str(HERE / out), type="png", full_page=False)
            print(f"wrote {out}")
            page.close()
        browser.close()

if __name__ == "__main__":
    main()
