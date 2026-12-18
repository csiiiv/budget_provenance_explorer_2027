"""Check the NIA hub and its destinations under the Pages subpath."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from playwright.sync_api import sync_playwright, expect

DIST = Path(__file__).resolve().parents[1] / 'dist'
PREFIX = '/budget_provenance_explorer_2027/'
TOOLS = {
    'nia-provenance.html': 'NIA Provenance Explorer',
    'nia-summary.html': 'NIA Budget Change Summary',
    'nia-titles.html': 'NIA Title Comparison',
    'nia-files.html': 'NIA File Explorer',
    'nia-documents.html': 'NIA Document Coverage Analysis',
    'nia-second-reading-documents.html': 'NIA Second Reading Document Coverage',
    'nia-second-reading-attachments.html': 'NIA Second Reading Annex Attachments',
    'nia-coordinates.html': 'NIA Coordinate Coverage Analysis',
    'nia_map.html': 'NIA Project Map',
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
            for path, heading in TOOLS.items():
                page.goto(base + 'nia.html')
                expect(page.get_by_role('heading', level=1)).to_have_text('NIA Budget Explorer')
                card = page.locator(f'.nia-hub-card[href="./{path}"]')
                expect(card).to_be_visible()
                card.click()
                expect(page).to_have_url(base + path)
                expect(page.get_by_role('heading', level=1)).to_contain_text(heading, timeout=30000)
                nav = page.get_by_role('navigation', name='NIA tools')
                expect(nav.get_by_role('link', name='NIA overview')).to_be_visible()
                nav.get_by_role('link', name='NIA overview').click()
                expect(page.get_by_role('heading', level=1)).to_have_text('NIA Budget Explorer')

            # The summary tab classifies the House-to-second-reading changes and
            # crosschecks against the pinned BetterGov reference.
            page.goto(base + 'nia-summary.html')
            summary = page.get_by_role('region', name='House to Senate second-reading summary')
            removed = summary.get_by_role('row').filter(has_text='House allocation cut to zero')
            expect(removed.get_by_role('link', name='View records for removed')).to_have_text('147')
            expect(removed.get_by_role('link', name='BetterGov records for removed')).to_have_text('BetterGov 149')
            expect(removed).to_contain_text('₱5.66B')
            restored = summary.get_by_role('row').filter(has_text='A funded Senate insertion linked')
            expect(restored.get_by_role('link', name='View records for restored from the NEP')).to_have_text('104')
            expect(restored).to_contain_text('₱4.25B')
            expect(page.get_by_text('₱17,999,305,000 → ₱17,953,181,000', exact=True)).to_be_visible()
            restored.get_by_role('link', name='View records for restored from the NEP').click()
            expect(page.get_by_role('heading', name='Title comparison — 104 chains')).to_be_visible()
            expect(page.get_by_role('group', name='House → Senate second reading')
                   .get_by_role('button', name='Restored from the NEP (104)', exact=True)).to_have_attribute('aria-pressed', 'true')
            page.goto(base + 'nia-summary.html')
            programs = page.get_by_role('region', name='Program totals as printed')
            expect(programs.get_by_role('columnheader', name='Category', exact=True)).to_be_visible()
            expect(programs.get_by_role('columnheader', name='SCR', exact=True)).to_be_visible()
            expect(programs.get_by_role('columnheader', name='vs House', exact=True)).to_be_visible()
            expect(programs.get_by_role('columnheader', name='vs SCR', exact=True)).to_be_visible()
            expect(programs.get_by_role('columnheader', name='Increase', exact=True)).to_have_count(2)
            expect(programs.get_by_role('columnheader', name='Decrease', exact=True)).to_have_count(2)
            expect(programs.get_by_role('columnheader', name='Net', exact=True)).to_have_count(2)
            expect(programs).to_contain_text('IRRIGATION SYSTEMS RESTORATION PROGRAM')
            expect(programs).to_contain_text('Repair of National Irrigation Systems')
            expect(programs).to_contain_text('₱3.73B')
            source = page.get_by_role('link', name='Open Annex A-4, page 1', exact=True)
            response = page.request.get(source.evaluate('(link) => link.href'))
            assert response.ok and response.body().startswith(b'%PDF-')

            page.goto(base + 'nia-files.html?q=NVBIS+5.5M')
            expect(page.locator('.nf-row')).to_have_count(1)
            page.locator('.nf-path').click()
            expect(page.get_by_role('link', name='Open folder in Drive')).to_have_attribute(
                'href', 'https://drive.google.com/drive/u/0/folders/1DpaiQvxiGhlwOZh2d82FCK9QLTebifUJ')

            # Second-reading document coverage transfers POW/picture flags onto
            # funded Annex A-4 rows and reconciles to the printed Senate total.
            page.goto(base + 'nia-second-reading-documents.html')
            expect(page.get_by_role('heading', level=1)).to_contain_text(
                'NIA Second Reading Document Coverage', timeout=30000)
            expect(page.locator('.kpi').filter(has_text='Funded Annex A-4 rows')
                   .locator('.val')).to_have_text('797', timeout=30000)
            expect(page.locator('.kpi').filter(has_text='Unlinked A-4 row')
                   .locator('.val')).to_have_text('12')
            expect(page.locator('.kpi').filter(has_text='No hearing workbook')
                   .locator('.val')).to_have_text('4')
            expect(page.get_by_role('button', name='Export filtered CSV')).to_be_visible()

            page.goto(base + 'nia.html')
            page.set_viewport_size({'width': 390, 'height': 844})
            expect(page.locator('.nia-hub-card')).to_have_count(len(TOOLS))
            assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Mobile page overflows'
            page.goto(base + 'nia.html?q=sen%3Ar1456')
            expect(page).to_have_url(base + 'nia-provenance.html?q=sen%3Ar1456')
            explorer = page.locator('#explorer')
            explorer.scroll_into_view_if_needed()
            expect(explorer.get_by_role('searchbox')).to_have_value('sen:r1456', timeout=30000)
            assert not errors, errors
            browser.close()
        server.shutdown()
print('NIA hub, tool routes, budget change summary, return navigation, mobile layout and legacy search link passed')
