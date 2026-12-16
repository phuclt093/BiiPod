import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "desktop" / "linux"))

import biipod_desktop as bd  # noqa: E402


class TestBiiPodDesktop(unittest.TestCase):
    def test_adblock_rules_valid_json(self):
        raw = bd.build_adblock_json()
        rules = json.loads(raw)
        self.assertIsInstance(rules, list)
        self.assertGreaterEqual(len(rules), 6)
        for r in rules:
            self.assertIn("trigger", r)
            self.assertIn("action", r)
            self.assertEqual(r["action"]["type"], "block")

    def test_semver_compare(self):
        self.assertEqual(bd.compare_versions("1.2.1", "1.2.0"), 1)
        self.assertEqual(bd.compare_versions("v1.2.0", "1.2.0"), 0)
        self.assertEqual(bd.compare_versions("1.1.9", "1.2.0"), -1)

    def test_site_manifests_valid(self):
        for p in ("site/update.json", "site/desktop-update.json", "site/manifest.webmanifest"):
            data = json.loads((ROOT / p).read_text(encoding="utf-8"))
            self.assertIsInstance(data, dict)
        # Bảo toàn 100% update.json của TV Box
        tv = json.loads((ROOT / "site/update.json").read_text(encoding="utf-8"))
        self.assertIn("apkUrl", tv)
        self.assertIn("versionCode", tv)


if __name__ == "__main__":
    unittest.main()
