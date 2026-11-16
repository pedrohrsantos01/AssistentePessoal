import io
import tempfile
import unittest
from pathlib import Path
from check_cloudflare_ranges import DIVERGENT, EQUAL, INVALID, main

V4 = "173.245.48.0/20\n103.21.244.0/22\n"
V6 = "2400:cb00::/32\n2606:4700::/32\n"
VERSIONED = "# Q212 canonical list\n\n173.245.48.0/20\n103.21.244.0/22\n2400:cb00::/32\n2606:4700::/32\n"

class CloudflareRanges(unittest.TestCase):
    def run_check(self, versioned, v4, v6):
        with tempfile.TemporaryDirectory() as directory:
            listing = Path(directory) / "cloudflare-ranges.txt"
            listing.write_text(versioned, encoding="utf-8")
            def fetch(url):
                body = {"https://www.cloudflare.com/ips-v4": v4, "https://www.cloudflare.com/ips-v6": v6}[url]
                if isinstance(body, Exception): raise body
                return body
            out, err = io.StringIO(), io.StringIO()
            code = main([str(listing)], fetch, out, err)
            return code, out.getvalue(), err.getvalue()

    def test_equal_sets_pass_regardless_of_order_and_trailing_newline(self):
        code, out, _ = self.run_check(VERSIONED, "103.21.244.0/22\n173.245.48.0/20", V6)
        self.assertEqual(code, EQUAL)
        self.assertIn("4", out)

    def test_new_range_published_by_cloudflare_is_divergent(self):
        code, out, _ = self.run_check(VERSIONED, V4 + "131.0.72.0/22\n", V6)
        self.assertEqual(code, DIVERGENT)
        self.assertIn("+ 131.0.72.0/22", out)

    def test_range_removed_by_cloudflare_is_divergent(self):
        code, out, _ = self.run_check(VERSIONED, V4, "2400:cb00::/32\n")
        self.assertEqual(code, DIVERGENT)
        self.assertIn("- 2606:4700::/32", out)

    def test_empty_or_invalid_response_is_an_error_not_equal(self):
        for v4 in ("", "\n", "<html>blocked</html>", "173.245.48.1/20\n", "2400:cb00::/32\n"):
            code, _, err = self.run_check(VERSIONED, v4, V6)
            self.assertEqual(code, INVALID, repr(v4))
            self.assertIn("invalid", err)

    def test_network_failure_is_an_error(self):
        code, _, err = self.run_check(VERSIONED, OSError("fixture offline"), V6)
        self.assertEqual(code, INVALID)
        self.assertIn("fetch_failed", err)

    def test_invalid_versioned_list_is_an_error(self):
        for listing in ("", "# only comments\n", "173.245.48.0/20 # inline\n", "cloudflare.example/20\n"):
            code, _, err = self.run_check(listing, V4, V6)
            self.assertEqual(code, INVALID, repr(listing))
            self.assertIn("invalid", err)

    def test_repository_list_is_valid_and_canonical(self):
        listing = Path(__file__).resolve().parent.parent / "deploy" / "cloudflare-ranges.txt"
        lines = [line for line in listing.read_text(encoding="utf-8").splitlines() if line and not line.startswith("#")]
        v4 = "\n".join(line for line in lines if ":" not in line)
        v6 = "\n".join(line for line in lines if ":" in line)
        code, _, err = self.run_check(listing.read_text(encoding="utf-8"), v4, v6)
        self.assertEqual(code, EQUAL, err)

if __name__ == "__main__":
    unittest.main()
