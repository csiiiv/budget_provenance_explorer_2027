"""Offline unit tests for the Drive drop reconciliation tiers."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from drive_drop_tools import _alnum_key, _basename_key, reconcile, walk_drop  # noqa: E402


def manifest_of(rows):
    return {"files": [{"path": p, "drive_id": f"id-{i}", "bytes": b,
                        "last_modified": "x"} for i, (p, b) in enumerate(rows)]}


class Keys(unittest.TestCase):
    def test_basename_key_folds_case_and_space(self):
        self.assertEqual(_basename_key("R1/ Construction of Payac FMR.pdf"),
                         _basename_key("R1/Construction of PAYAC FMR.pdf"))

    def test_basename_key_strips_numbered_prefix(self):
        self.assertEqual(_basename_key("R3/127. Concreting of NIA Rd.pdf"),
                         _basename_key("R3/Concreting of NIA Rd.pdf"))

    def test_basename_key_separates_top_folders(self):
        self.assertNotEqual(_basename_key("R1/X.pdf"), _basename_key("R2/X.pdf"))

    def test_alnum_key_ignores_revalidation_token(self):
        self.assertEqual(_alnum_key("P/Revalidation-Construction of X.pdf"),
                         _alnum_key("P/Construction of X.pdf"))


class ReconcileTiers(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def touch(self, rel, size=10):
        p = self.root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x" * size)

    def test_exact_path_identical(self):
        self.touch("R1/a.pdf", 10)
        result = reconcile(manifest_of([("R1/a.pdf", 10)]), self.root)
        self.assertEqual(result["identical"], 1)
        self.assertEqual(result["drive_only"]["count"], 0)
        self.assertEqual(result["local_only"]["count"], 0)

    def test_exact_path_size_differs(self):
        self.touch("R1/a.pdf", 5)
        result = reconcile(manifest_of([("R1/a.pdf", 10)]), self.root)
        self.assertEqual(result["size_differs"], ["R1/a.pdf"])

    def test_tier2_renamed_match(self):
        self.touch("R1/ a.pdf", 10)  # leading space drift
        result = reconcile(manifest_of([("R1/a.pdf", 10)]), self.root)
        self.assertEqual(result["renamed"]["count"], 1)
        self.assertEqual(result["renamed"]["byte_identical"], 1)
        self.assertEqual(result["drive_only"]["count"], 0)
        self.assertEqual(result["local_only"]["count"], 0)

    def test_tier3_revalidation_prefix(self):
        self.touch("P/Construction of X.pdf", 10)
        result = reconcile(manifest_of([("P/Revalidation-Construction of X.pdf", 10)]), self.root)
        self.assertEqual(result["renamed"]["count"], 1)
        self.assertEqual(result["drive_only"]["count"], 0)

    def test_fuzzy_typo_pair_is_suggested_not_matched(self):
        self.touch("CAR/Concreting of Mataguisi- Nagsiluan-Araram FMR.pdf", 10)
        result = reconcile(
            manifest_of([("CAR/Concreting of Mataguisi- Nagsikuan-Araram FMR.pdf", 10)]),
            self.root)
        self.assertEqual(result["fuzzy_suggested"]["count"], 1)
        # authoritative buckets stay unmatched; the suggestion covers both files
        self.assertEqual(result["renamed"]["count"], 0)
        self.assertEqual(result["drive_only"]["count"], 0)
        self.assertEqual(result["local_only"]["count"], 0)

    def test_drive_only_and_local_only(self):
        self.touch("R1/old.pdf", 10)
        result = reconcile(manifest_of([("R1/new.pdf", 10)]), self.root)
        self.assertEqual(result["drive_only"]["count"], 1)
        self.assertEqual(result["local_only"]["count"], 1)

    def test_different_top_folder_never_matches(self):
        self.touch("R1/a.pdf", 10)
        result = reconcile(manifest_of([("R2/a.pdf", 10)]), self.root)
        self.assertEqual(result["renamed"]["count"], 0)

    def test_ambiguous_basenames_do_not_match(self):
        self.touch("R1/a (1).pdf", 10)
        self.touch("R1/a (2).pdf", 10)
        result = reconcile(manifest_of([("R1/a.pdf", 10)]), self.root)
        self.assertEqual(result["renamed"]["count"], 0)


if __name__ == "__main__":
    unittest.main()
