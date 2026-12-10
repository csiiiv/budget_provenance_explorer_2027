"""Check the root landing hub, its destinations, and the FMR legacy redirect."""
import re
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
    'dpwh.html': 'DPWH Budget Explorer',
}
FMR_TOOLS = {
    'FMR-provenance.html': 'Farm-to-Market Roads',
    'FMR-summary.html': 'FMR Budget Change Summary',
    'FMR-senate-second-reading.html': 'FMR Senate Second Reading',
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
                    home = page.get_by_role('navigation', name='Main').get_by_role('link', name='Home', exact=True)
                    expect(home).to_be_visible()
                    home.click()
                    expect(page.get_by_role('heading', level=1)).to_have_text('Budget Provenance Explorers')

            page.goto(base + 'dpwh.html')
            page.locator('.nia-hub-card[href="./dpwh-foreign-assisted.html"]').click()
            expect(page.get_by_role('heading', level=1)).to_have_text('DPWH Foreign Assisted Projects')
            fap = page.get_by_role('region', name='Foreign assisted project allocations')
            expect(fap.locator('tbody tr')).to_have_count(29)
            expect(fap.get_by_role('cell', name='Raised', exact=True)).to_have_count(20)
            expect(fap.get_by_role('cell', name='Reduced', exact=True)).to_have_count(2)
            expect(fap.get_by_role('cell', name='Untouched', exact=True)).to_have_count(7)
            expect(page.get_by_text('₱70.88B', exact=True)).to_be_visible()
            page.get_by_role('checkbox', name='Exact peso amounts').check()
            expect(page.get_by_text('₱70,879,011,000', exact=True)).to_be_visible()
            davao = fap.get_by_role('row').filter(has_text='PH-P282')
            expect(davao).to_contain_text('₱2,670,440,000')
            expect(davao).to_contain_text('-₱1,250,000,000')
            response = page.request.get(davao.get_by_role('link', name='Second reading p. 300').evaluate('(link) => link.href'))
            assert response.ok and response.body().startswith(b'%PDF-')
            page.goto(base + 'dpwh.html')
            page.locator('.nia-hub-card[href="./dpwh-summary.html"]').click()
            expect(page.get_by_role('heading', level=1)).to_have_text('DPWH Budget Change Summary')
            summary = page.get_by_role('region', name='House to Senate second-reading summary')
            removed = summary.get_by_role('row').filter(has_text='House allocation cut to zero')
            expect(removed.get_by_role('link', name='View records for removed')).to_have_text('3,542')
            expect(removed.get_by_role('link', name='BetterGov records for removed')).to_have_text('BetterGov 3,540')
            restored = summary.get_by_role('row').filter(has_text='A funded Senate insertion linked')
            expect(restored.get_by_role('link', name='View records for restored from the NEP')).to_have_text('23')
            expect(restored).to_contain_text('₱5.43B')
            page.get_by_role('checkbox', name='Exact peso amounts').check()
            expect(restored).to_contain_text('₱5,430,000,000')
            untouched = summary.get_by_role('row').filter(has_text='House record without a linked A-5 row')
            expect(untouched.get_by_role('link', name='View records for untouched')).to_have_text('7,380')
            # House and Senate match the residual. SCR carries House too, but the
            # cell also shows an A-4 coverage note so it is not an exact-name match.
            expect(untouched.get_by_role('cell', name='₱299,922,306,000', exact=True)).to_have_count(2)
            expect(untouched).to_contain_text('₱299,922,306,000')
            expect(untouched).to_contain_text('in A-4')

            expect(page.locator('.summary-kpis').get_by_text('₱563,000,064,790', exact=True)).to_be_visible()
            programs = page.get_by_role('region', name='Program totals as printed')
            expect(programs.get_by_role('columnheader', name='vs House', exact=True)).to_be_visible()
            expect(programs.get_by_role('columnheader', name='vs SCR', exact=True)).to_be_visible()
            expect(programs.get_by_role('columnheader', name='Increase', exact=True)).to_have_count(2)
            expect(programs.get_by_role('columnheader', name='Decrease', exact=True)).to_have_count(2)
            expect(programs.get_by_role('columnheader', name='Net', exact=True)).to_have_count(2)
            fap_row = programs.get_by_role('row').filter(has_text='FOREIGN-ASSISTED PROJECTS')
            expect(fap_row).to_contain_text('₱70,879,011,000')
            expect(fap_row).to_contain_text('+₱28,130,000,000')  # printed Increase vs House
            expect(fap_row).to_contain_text('-₱2,000,000,000')   # printed Decrease vs House
            expect(fap_row).to_contain_text('+₱26,130,000,000')  # printed Net vs House
            expect(fap_row).to_contain_text('-₱6,967,262,000')   # Net vs SCR
            paps = page.get_by_role('region', name='PAP totals as printed')
            expect(paps.get_by_role('columnheader', name='vs House', exact=True)).to_be_visible()
            expect(paps.get_by_role('columnheader', name='vs SCR', exact=True)).to_be_visible()
            expect(paps.get_by_role('columnheader', name='Increase', exact=True)).to_have_count(2)
            expect(paps.get_by_role('columnheader', name='Decrease', exact=True)).to_have_count(2)
            # leaf PAPs only: parent headings like "Preventive Maintenance" (no
            # project rows carry that exact program name) must not appear as
            # rows — only suffixed leaves like "Preventive Maintenance - ..."
            expect(paps.get_by_role('cell', name='Preventive Maintenance', exact=True)).to_have_count(0)
            expect(paps.get_by_role('cell', name='Road Widening', exact=True)).to_have_count(0)
            expect(paps.get_by_role('cell', name='Nationwide', exact=True)).to_have_count(0)
            access = paps.get_by_role('row').filter(has_text='BIP - Access Roads')
            expect(access).to_contain_text('₱134,385,949,604')
            multipurpose = paps.get_by_role('row').filter(has_text='BIP - Multi-Purpose Buildings')
            expect(multipurpose).to_contain_text('₱70,730,546,000')
            expect(multipurpose).to_contain_text('₱26,292,413,000')
            # subtotals include the sub-program residual and tally with the
            # Program totals section; the footer is the Operations control
            convergence = paps.get_by_role('row').filter(has_text='Subtotal — CONVERGENCE')
            expect(convergence).to_contain_text('₱231,448,287,000')
            expect(convergence).to_contain_text('₱217,389,528,604')
            pap_footer = paps.get_by_role('row').filter(has_text='Operations total')
            expect(pap_footer).to_contain_text('₱587,075,661,000')
            expect(pap_footer).to_contain_text('₱520,876,384,250')
            expect(pap_footer).to_contain_text('₱563,000,064,790')
            restored.get_by_role('link', name='View records for restored from the NEP').click()
            expect(page.get_by_role('heading', name='Title comparison — 23 chains')).to_be_visible()
            expect(page.get_by_role('group', name='House → Senate second reading')
                   .get_by_role('button', name='Restored from the NEP (23)', exact=True)).to_have_attribute('aria-pressed', 'true')

            page.goto(base + 'dpwh.html')
            page.locator('.nia-hub-card[href="./dpwh-titles.html"]').click()
            expect(page.get_by_role('heading', level=1)).to_contain_text('DPWH Title Comparison')
            page.goto(base + 'dpwh-titles.html?q=hb%3Aic%3Ac0191')
            reviewed = page.get_by_role('row').filter(has_text='Annex A-5 · p. 7')
            expect(reviewed.get_by_role('cell').nth(2)).to_contain_text('Annex A-4 · p. 1')
            expect(reviewed.get_by_role('cell').nth(3)).to_contain_text('₱0')

            page.goto(base + 'dpwh-titles.html?q=hb%3Aic%3Ac10675')
            expect(page.get_by_role('columnheader', name='Senate second-reading title')).to_be_visible()
            project = page.get_by_role('row').filter(has_text='Annex A-5 · p. 145')
            expect(project.get_by_role('cell').nth(2)).to_contain_text('₱20M')
            expect(project.get_by_role('cell').nth(3)).to_contain_text('₱0')
            project.get_by_role('cell').nth(3).get_by_role('button').click()
            source = page.get_by_role('complementary', name='Project details').get_by_role(
                'link', name='Open Annex A-5, page 145')
            expect(source).to_be_visible()
            response = page.request.get(source.evaluate('(link) => link.href'))
            assert response.ok and response.body().startswith(b'%PDF-')

            # The FMR hub lists eight analysis tools; each renders its own page.
            page.goto(base + 'FMR.html')
            fmr_cards = page.locator('.nia-hub-card')
            expect(fmr_cards).to_have_count(8)
            for path, heading in FMR_TOOLS.items():
                page.goto(base + 'FMR.html')
                card = page.locator(f'.nia-hub-card[href="./{path}"]')
                expect(card).to_be_visible()
                card.click()
                expect(page).to_have_url(base + path)
                expect(page.get_by_role('heading', level=1)).to_contain_text(heading, timeout=30000)
                back = page.get_by_role('navigation', name='Main').get_by_role('link', name='FMR', exact=True)
                back.click()
                expect(page).to_have_url(base + 'FMR.html')

            # Budget change summary: printed totals, BetterGov corroboration, DA verification.
            page.goto(base + 'FMR-summary.html')
            summary = page.get_by_role('region', name='House to Senate second-reading summary')
            expect(page.get_by_text('₱19,628,100,000 → ₱16,160,000,000', exact=True)).to_be_visible()
            raised = summary.get_by_role('row').filter(has_text='Funded in both stages with a larger Senate allocation')
            expect(raised.get_by_role('link', name='View records for raised')).to_have_text('3')
            expect(raised.get_by_role('link', name='BetterGov records for raised')).to_have_text('BetterGov 16')
            expect(page.get_by_role('heading', name='Agency statement verification')).to_be_visible()
            expect(page.get_by_role('region', name='DA statement claims')).to_contain_text('577')
            source = page.get_by_role('link', name='Open Annex A-1, page 1', exact=True)
            response = page.request.get(source.evaluate('(link) => link.href'))
            assert response.ok and response.body().startswith(b'%PDF-')
            raised.get_by_role('link', name='View records for raised').click()
            expect(page.get_by_role('heading', name=re.compile(r'Title comparison — 3 chains'))).to_be_visible()
            expect(page.get_by_role('group', name='House → Senate second reading')
                   .get_by_role('button', name='Raised (3)', exact=True)).to_have_attribute('aria-pressed', 'true')

            page.goto(base + 'FMR-titles.html')
            transitions = page.get_by_role('group', name='SCR → Senate second reading')
            expect(transitions.get_by_role('button', name='Funded SCR without a second-reading link (0)', exact=True)).to_be_visible()
            expect(transitions.get_by_role('button', name='Funded second reading without an SCR link (8)', exact=True)).to_be_visible()

            page.goto(base + 'FMR-titles.html?q=senate_a1%3Ap82%3Ar748')
            santol = page.get_by_role('row').filter(has_text='Santol FMR')
            expect(santol.get_by_role('cell').nth(2)).to_contain_text('—')
            expect(santol.get_by_role('cell').nth(2)).not_to_contain_text('Santol FMR')
            expect(santol.get_by_role('cell').nth(3)).to_contain_text('R4A-NEW-0006')
            expect(santol.get_by_role('cell').nth(5)).to_contain_text('SCR Annex A-1 · p. 82')

            page.goto(base + 'FMR-titles.html?q=ib%3Ap677%3Ar3')
            isabela = page.get_by_role('row').filter(has_text='Second reading Annex A-1 · p. 33')
            expect(isabela).to_contain_text('Same title and amount')
            expect(isabela).not_to_contain_text('+₱0 from SCR')
            transitions = page.get_by_role('group', name='SCR → Senate second reading')
            expect(transitions.get_by_role('button', name='Amount changed from SCR (0)', exact=True)).to_be_visible()

            page.goto(base + 'FMR-titles.html?q=ib%3Ap694%3Ar2')
            expect(page.get_by_role('columnheader', name='Senate second-reading title')).to_be_visible()
            revision = page.get_by_role('row').filter(has_text='Silangang Maligaya to Dayap')
            expect(revision).to_contain_text('Kanlurang Calutan')
            expect(revision).to_contain_text('Second reading Annex A-1')
            expect(revision).to_contain_text('Title revised')
            transition = page.get_by_role('group', name='SCR → Senate second reading')
            transition.get_by_role('button', name='Amount changed from SCR (0)', exact=True).click()
            expect(revision).to_have_count(0)
            transition.get_by_role('button', name='Title changed (1)', exact=True).click()
            expect(revision).to_be_visible()
            transition.get_by_role('button', name='Any (1)', exact=True).click()

            revision.get_by_role('button', name='Changed from SCR Title revised').click()
            drawer = page.get_by_role('complementary', name='Project details')
            expect(drawer.get_by_role('table', name='Amounts')).to_contain_text('Second reading')
            expect(drawer.get_by_role('link', name='p. 85 · Open PDF')).to_be_visible()

            page.goto(base + 'FMR-senate-second-reading.html')
            expect(page.get_by_role('status')).to_have_text('1,363 annex project rows')
            comparison = page.get_by_role('region', name='Senate stage comparison')
            national = comparison.get_by_role('row').filter(has_text='National total')
            expect(national.get_by_role('cell')).to_have_text(['₱16,000,000,000', '₱16,160,000,000', '+₱160,000,000'])
            ilocos = comparison.get_by_role('row').filter(has_text='REGION I - ILOCOS')
            expect(ilocos.get_by_role('cell')).to_have_text(['₱1,760,000,000', '₱1,790,000,000', '+₱30,000,000'])
            page.get_by_label('Region').select_option('REGION I - ILOCOS')
            page.get_by_role('searchbox', name='Project title').fill('Sitio Rango')
            expect(page.get_by_role('status')).to_have_text('2 annex project rows')
            source = page.get_by_role('link', name='Open Annex A-1 page 1', exact=True).first
            response = page.request.get(source.evaluate('(link) => link.href'))
            assert response.ok and response.body().startswith(b'%PDF-')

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
