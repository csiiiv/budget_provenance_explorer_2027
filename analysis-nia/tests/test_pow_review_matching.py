"""Regression tests for the POW review package boundaries."""
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'data' / 'program_of_works'))
import extract_pow_review_availability as review


class TestPowReviewMatching(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.enterContext(patch.object(review, 'POW_ROOT', self.root))
        self.collector = review.Collector([])
        self.folder = self.root / 'REGION 4A' / 'ServiceRoads-NIS'
        self.folder.mkdir(parents=True)

    def package(self, kind, names):
        files = [self.folder / name for name in names]
        for path in files:
            path.touch()
        self.collector.add('REGION 4A', self.folder.name, self.folder, kind, {}, files)
        return self.collector.pkgs[-1]

    def test_generic_folder_uses_single_pow_filename(self):
        pkg = self.package('project_dir', ['SERVICEROADSNIS-STA. MARIA RIS-4.7M.pdf'])
        self.assertEqual(pkg['system_guess'], 'STA. MARIA RIS')
        self.assertEqual(pkg['amount_php'], 4_700_000)

    def test_shared_folder_never_supplies_sibling_evidence(self):
        self.package('loose_pdf', ['Sibling.pdf'])
        pkg = self.package('loose_pdf', ['Own.pdf'])
        self.assertEqual(review.package_pdf_paths(pkg), [self.folder / 'Own.pdf'])
        pkg.pop('_pdf_paths')
        self.assertEqual(review.package_pdf_paths(pkg), [self.folder / 'Own.pdf'])
        photo = self.package('loose_pdf', ['Photo.jpg'])
        self.assertEqual(review.package_pdf_paths(photo), [])

    def test_common_amount_and_pdf_wording_need_name_evidence(self):
        pkg = {'system_guess': 'UpperSaosaoCIS', 'amount_php': 10_000_000}
        top = {'pdf_confirmed': True, 'title': 'MAL RIS: Solar Pump Irrigation Project',
               'amount_hit': True, 'pdf_phrase_hit': False, 'token_overlap': 0}
        self.assertEqual(review.match_strength(top, pkg), 'review')
        top['title'] = 'Upper Saosao CIS: Solar Pump Irrigation Project'
        self.assertEqual(review.match_strength(top, pkg), 'strong')

    def test_same_system_different_amounts_stay_separate_loose_packages(self):
        """Jalaur RIS 5M vs 14M must not collapse into one package."""
        region = self.root / 'REGION 6 [FOR REVIEW]' / 'ILOILO-GUIMARAS IMO'
        region.mkdir(parents=True)
        for name in (
            'POW CY2027 JALAUR RIS 14M.pdf',
            'POW CY2027-JALAUR RIS 5M.pdf',
        ):
            (region / name).write_bytes(b'%PDF')
        self.collector.walk('REGION 6', region.parent)
        pkgs = [p for p in self.collector.pkgs if (p.get('system_guess') or '').upper().startswith('JALAUR')]
        amounts = sorted(p.get('amount_php') or 0 for p in pkgs)
        self.assertEqual(amounts, [5_000_000, 14_000_000], [p['name'] for p in pkgs])
        by_amt = {p['amount_php']: p for p in pkgs}
        self.assertTrue(any('5M' in n for n in by_amt[5_000_000]['pdfs']))
        self.assertTrue(any('14M' in n for n in by_amt[14_000_000]['pdfs']))
