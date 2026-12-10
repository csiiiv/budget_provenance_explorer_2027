"""Work-type modifiers are stripped for locality matching.

Construction↔Concreting (and the rarer Improvement / Rehab / Upgrade /
Paving / Widening / Repair swaps) with the same barangay/municipality tokens
must count as an exact title match. Location identity is the primary signal.
"""
from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = HERE.parent / 'scripts' / 'export_fmr_docs.py'
SPEC = importlib.util.spec_from_file_location('export_fmr_docs', SCRIPT)
mod = importlib.util.module_from_spec(SPEC)
sys.modules['export_fmr_docs'] = mod
SPEC.loader.exec_module(mod)


class WorkTypeInventory(unittest.TestCase):
    def test_canonical_forms_cover_gaps(self):
        expected = {
            'construction', 'concreting', 'rehabilitation', 'improvement',
            'upgrading', 'reconstruction', 'paving', 'widening', 'repair',
        }
        self.assertEqual(set(mod.WORK_TYPE_MODIFIERS), expected)

    def test_aliases_map_to_canonical(self):
        cases = {
            'con': 'construction', 'constructing': 'construction',
            'conc': 'concreting', 'concrete': 'concreting',
            'rehab': 'rehabilitation', 'rehabilitating': 'rehabilitation',
            'upgrade': 'upgrading', 'improve': 'improvement',
            'pave': 'paving', 'widen': 'widening', 'repairing': 'repair',
        }
        for alias, canonical in cases.items():
            self.assertEqual(mod.WORK_TYPE_ALIAS[alias], canonical, alias)
            self.assertIn(alias, mod.STOPWORDS)


class ExtractWorkType(unittest.TestCase):
    def test_leading_canonical(self):
        self.assertEqual(
            mod.extract_work_type('Construction of Brgy. Gueteb FMR, Urbiztondo'),
            'construction')
        self.assertEqual(
            mod.extract_work_type('Concreting of Brgy. Gueteb FMR, Urbiztondo'),
            'concreting')

    def test_aliases_and_gaps(self):
        self.assertEqual(mod.extract_work_type('Conc. of Sitio X FMR, Y'), 'concreting')
        self.assertEqual(mod.extract_work_type('UPGRADE of Brgy. Taal FMR'), 'upgrading')
        self.assertEqual(mod.extract_work_type('Rehab of Brgy. Mayag FMR'), 'rehabilitation')
        self.assertEqual(mod.extract_work_type('Paving of Brgy. A FMR, B'), 'paving')
        self.assertEqual(mod.extract_work_type('Widening of Brgy. A FMR, B'), 'widening')
        self.assertEqual(mod.extract_work_type('Repair of Brgy. A FMR, B'), 'repair')

    def test_compound_leading_modifiers(self):
        self.assertEqual(
            mod.extract_work_type(
                'Concreting and Rehabilitation of FMR at Brgy. Burot'),
            'concreting+rehabilitation')
        self.assertEqual(
            mod.extract_work_type(
                'Construction&Improvement of Catal-apan - Sinamar FMR'),
            'construction+improvement')

    def test_no_modifier(self):
        self.assertIsNone(mod.extract_work_type('Brgy. Gueteb FMR, Urbiztondo'))
        self.assertIsNone(mod.extract_work_type(''))


class ModifierOnlyIsExact(unittest.TestCase):
    def test_construction_vs_concreting_same_tokens(self):
        a = mod.title_forms('Construction of Brgy. Gueteb FMR, Urbiztondo, Pangasinan')
        b = mod.title_forms('Concreting of Brgy. Gueteb FMR, Urbiztondo, Pangasinan')
        self.assertEqual(a[0], b[0])
        self.assertEqual(a[1], b[1])
        self.assertGreater(len(a[1]), 0)

    def test_upgrade_vs_construction_same_tokens(self):
        a = mod.title_forms('UPGRADING OF BRGY. TAAL FMR, BRGY. TAAL, QUIAPO')
        b = mod.title_forms('Construction of Brgy. Taal FMR, Brgy. Taal, Quiapo')
        self.assertEqual(a[0], b[0])

    def test_gap_modifiers_do_not_block_location_match(self):
        a = mod.title_forms('Paving of Brgy. Mabini FMR, Sta. Monica')
        b = mod.title_forms('Repair of Brgy. Mabini FMR, Sta. Monica')
        c = mod.title_forms('Widening of Brgy. Mabini FMR, Sta. Monica')
        self.assertEqual(a[1], b[1])
        self.assertEqual(b[1], c[1])

    def test_different_location_still_differs(self):
        a = mod.title_forms('Concreting of Brgy. Veterans Village FMR, Ipil')
        b = mod.title_forms('Construction of Brgy. Timalang FMR, Ipil')
        self.assertNotEqual(a[1], b[1])
        # Shared municipality alone must not make tokens identical.
        self.assertTrue({'veterans', 'village'} <= a[1] or 'veterans' in a[1])
        self.assertIn('timalang', b[1])


if __name__ == '__main__':
    unittest.main()
