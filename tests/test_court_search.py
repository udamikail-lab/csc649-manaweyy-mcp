"""Tests for court-name search across arbitrary places and common aliases."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mcp_server"))
from court_search import court_search_conditions, court_search_groups


class CourtSearchTests(unittest.TestCase):
    def test_malay_and_abbreviation(self):
        self.assertEqual(court_search_groups("kes dekat court di KL"),
                         court_search_groups("Kuala Lumpur"))
        self.assertIn("kuala lumpur", court_search_groups("mahkamah di KL")[0])

    def test_unlisted_places_and_court_levels(self):
        self.assertEqual(court_search_groups("cases at courts in San Francisco"),
                         [["san"], ["francisco"]])
        groups = court_search_groups("Mahkamah Tinggi di Kota Bharu")
        self.assertIn("high", groups[0])
        self.assertEqual(groups[1:], [["kota"], ["bharu"]])
        self.assertEqual(court_search_groups("New York"), [["new"], ["york"]])

    def test_parameters_only_match_court_field(self):
        conditions, values = court_search_conditions("KL")
        self.assertEqual(len(conditions), 1)
        self.assertIn("LOWER(COALESCE(c.court_name, f.court_name)) REGEXP %s", conditions[0])
        self.assertIn("(^|[^a-z0-9])kl([^a-z0-9]|$)", values)
        self.assertNotIn("location_name", conditions[0])
        self.assertEqual(court_search_conditions("court di mana"), ([], []))


if __name__ == "__main__":
    unittest.main()
