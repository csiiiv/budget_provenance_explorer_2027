"""Check the root landing hub, its destinations, and the FMR legacy redirect."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright, expect

DIST = Path(__file__).resolve().parents[1] / 'dist'
PREFIX = '/budget_provenance_explorer_2027/'
DESTINATIONS = {
    'Overview.html': 'Infrastructure budget overview',
    'FMR.html': 'FMR Budget Explorer',
    'nia.html': 'NIA Budget Explorer',
    'dpwh.html': 'DPWH Provenance Explorer',
}
FMR_TOOLS = {
    'FMR-provenance.html': 'Farm-to-Market Roads',
    'FMR-titles.html': 'FMR Title Comparison',
    'FMR-coordinates.html': 'FMR Coordinate Coverage',
    'FMR_map.html': 'FMR Project Map',
}

with TemporaryDirectory() as tmp:
    (Path(tmp) / PREFIX.strip('/')).symlink_to(DIST, target_is_directory=True)
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=tmp)) as server:
        Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}' + PREFIX
        with sync_playwright() as p:
            chrome = Path('/usr/bin/google-chrome')
            browser = p.chromium.launch(executable_path=str(chrome) if chrome.exists() else None)
            page = browser.new_page(viewport={'width': 1280, 'height': 900})
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))

            page.goto(base + 'index.html')
            expect(page.get_by_role('heading', level=1)).to_have_text('Budget Provenance Explorers')
            cards = page.locator('.nia-hub-card')
            expect(cards).to_have_count(4)

            for path, heading in DESTINATIONS.items():
                page.goto(base + 'index.html')
                card = page.locator(f'.nia-hub-card[href="./{path}"]')
                expect(card).to_be_visible()
                card.click()
                expect(page).to_have_url(base + path)
                expect(page.get_by_role('heading', level=1)).to_contain_text(heading, timeout=30000)
                if path == 'Overview.html':
                    page.get_by_role('navigation', name='Main').get_by_role('link', name='Home', exact=True).click()
                    expect(page).to_have_url(base + 'index.html')
                elif path != 'FMR.html':
                    home = page.get_by_role('link', name='Explorers home')
                    expect(home).to_be_visible()
                    home.click()
                    expect(page.get_by_role('heading', level=1)).to_have_text('Budget Provenance Explorers')

            # The FMR hub lists five analysis tools; each renders its own page.
            page.goto(base + 'FMR.html')
            fmr_cards = page.locator('.nia-hub-card')
            expect(fmr_cards).to_have_count(5)
            for path, heading in FMR_TOOLS.items():
                page.goto(base + 'FMR.html')
                card = page.locator(f'.nia-hub-card[href="./{path}"]')
                expect(card).to_be_visible()
                card.click()
                expect(page).to_have_url(base + path)
                expect(page.get_by_role('heading', level=1)).to_contain_text(heading, timeout=30000)
                back = page.locator('.nia-section-nav a[aria-current="page"], a[href="./FMR.html"]').first
                back.click()
                expect(page).to_have_url(base + 'FMR.html')

            # Root URL (no filename) serves the hub too.
            page.goto(base)
            expect(page.get_by_role('heading', level=1)).to_have_text('Budget Provenance Explorers')

            # Legacy FMR deep links (?q=) land on the explorer with the search applied.
            page.goto(base + 'index.html?q=R1-L-0006')
            expect(page).to_have_url(base + 'FMR-provenance.html?q=R1-L-0006', timeout=10000)
            explorer = page.locator('#explorer')
            explorer.scroll_into_view_if_needed()
            expect(explorer.get_by_role('searchbox')).to_have_value('R1-L-0006', timeout=30000)

            # Mobile layout: four cards, no horizontal overflow.
            page.goto(base + 'index.html')
            page.set_viewport_size({'width': 390, 'height': 844})
            expect(page.locator('.nia-hub-card')).to_have_count(4)
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Mobile page overflows'

            assert not errors, errors
            browser.close()
        server.shutdown()
print('Landing hub, four destinations, return navigation, root URL, legacy search link and mobile layout passed')
