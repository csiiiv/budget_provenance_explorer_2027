"""Check the built DPWH Senate second-reading document coverage page."""
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import sync_playwright, expect

DIST = Path(__file__).resolve().parents[1] / 'dist'
PREFIX = '/budget_provenance_explorer_2027/'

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

            # The DPWH hub lists the new card and navigates to the page.
            page.goto(base + 'dpwh.html')
            card = page.locator('.nia-hub-card[href="./dpwh-senate-documents.html"]')
            expect(card).to_be_visible()
            expect(card).to_contain_text('Second reading · documents')
            card.click()
            expect(page).to_have_url(base + 'dpwh-senate-documents.html')

            # Dashboard renders after the 43 MB ledger + annex bundles load.
            expect(page.get_by_role('heading', level=1)).to_contain_text(
                'DPWH — Second-reading document breakdown', timeout=60000)
            expect(page.locator('.kpi .val').filter(has_text='17,089')).to_be_visible(timeout=60000)
            intro = page.locator('#srd-intro')
            expect(intro).to_contain_text('₱559.93B')
            expect(intro).to_contain_text('₱563,000,064,790')
            expect(intro).to_contain_text('₱3,068,094,000')

            # KPI row shows all four buckets plus the OO evidence pair.
            kpis = page.locator('.kpi')
            expect(kpis).to_have_count(6)
            expect(kpis.filter(has_text='5 of 5 key documents').locator('.val')).to_have_text('4,441')
            expect(kpis.filter(has_text='0 of 5 key documents').locator('.val')).to_have_text('2,085')
            expect(kpis.filter(has_text='Amendment folder evidence').locator('.val')).to_have_text('93')

            # Group table carries the reconciling total row.
            table = page.get_by_role('region', name='Coverage summary by group')
            expect(table.get_by_role('row').filter(has_text='All PAPs')).to_contain_text('17,089')
            expect(page.get_by_text('50 PAP groups', exact=False)).to_be_visible()

            # Coverage chart renders and the methodology discloses exclusions.
            expect(page.get_by_role('heading', name='Document coverage by PAP')).to_be_visible()
            expect(page.locator('.pap-chart-row').first).to_be_visible()
            page.get_by_text('Scope and methodology').click()
            methodology = page.locator('.pap-methodology')
            expect(methodology).to_contain_text('275 unlisted House control chains')

            # Records section: filter to the no-documents bucket.
            page.get_by_label('Coverage filter').select_option('none')
            expect(page.get_by_text('2,085 matching records · ₱29,643,559,000 surviving')).to_be_visible()

            # Amendment-folder evidence filter keeps the folder-backed rows.
            page.get_by_label('Coverage filter').select_option('partial')
            page.get_by_label('Amendment folder').select_option('1')
            expect(page.get_by_text('47 matching records · ₱7,770,831,000 surviving')).to_be_visible()

            # Office grouping adds region and office-type filters.
            page.goto(base + 'dpwh-senate-documents.html?group=office')
            expect(page.get_by_role('combobox', name=re.compile('^Region'))).to_be_visible(timeout=60000)
            expect(page.get_by_role('combobox', name=re.compile('^Office type'))).to_be_visible(timeout=60000)
            expect(page.get_by_text('220 implementing office / DEO groups', exact=False)).to_be_visible(timeout=60000)

            # Records search narrows the table.
            page.get_by_role('searchbox', name='Search records').fill('Central Office')
            page.wait_for_timeout(600)
            expect(page.locator('#srd-records p').filter(has_text='matching records')).not_to_contain_text('17,089')

            # Mobile viewport keeps the page usable.
            page.set_viewport_size({'width': 390, 'height': 844})
            expect(page.get_by_role('heading', level=1)).to_contain_text('DPWH — Second-reading document breakdown')
            expect(page.locator('.pap-chart-row').first).to_be_visible()

            assert not errors, f'page errors: {errors}'
            print('DPWH second-reading documents page OK')
            browser.close()
