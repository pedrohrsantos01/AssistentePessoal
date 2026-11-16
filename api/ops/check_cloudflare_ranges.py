"""Q212: compare the versioned Cloudflare edge list with cloudflare.com/ips. Read-only.

Exit 0 = equal, 1 = divergent (diff printed), 2 = invalid list/response or fetch failure.
Never changes environment variables, firewall rules or the versioned list.
"""
from __future__ import annotations

import ipaddress
import sys
import urllib.request
from pathlib import Path
from typing import Callable, TextIO

EQUAL, DIVERGENT, INVALID = 0, 1, 2
SOURCES = {4: "https://www.cloudflare.com/ips-v4", 6: "https://www.cloudflare.com/ips-v6"}
DEFAULT_LIST = Path(__file__).resolve().parent.parent / "deploy" / "cloudflare-ranges.txt"

class Invalid(Exception):
    pass

def parse(text: str, origin: str, version: int | None = None) -> set[str]:
    ranges = set()
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"): continue
        try:
            network = ipaddress.ip_network(line, strict=True)
        except ValueError as error:
            raise Invalid(f"invalid {origin}: {line!r}") from error
        if "/" not in line or (version is not None and network.version != version):
            raise Invalid(f"invalid {origin}: {line!r}")
        ranges.add(str(network))
    if not ranges: raise Invalid(f"invalid {origin}: empty")
    return ranges

def fetch_url(url: str) -> str:
    request = urllib.request.Request(url, headers={"User-Agent": "ritmo-cloudflare-ranges-check"})
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.read(65536).decode("ascii")

def main(argv: list[str], fetch: Callable[[str], str] = fetch_url,
         out: TextIO = sys.stdout, err: TextIO = sys.stderr) -> int:
    listing = Path(argv[0]) if argv else DEFAULT_LIST
    try:
        versioned = parse(listing.read_text(encoding="utf-8"), str(listing))
        published: set[str] = set()
        for version, url in SOURCES.items():
            try:
                body = fetch(url)
            except Exception as error:
                print(f"fetch_failed {url}: {error}", file=err)
                return INVALID
            published |= parse(body, url, version)
    except (Invalid, OSError, UnicodeError) as error:
        print(str(error) if isinstance(error, Invalid) else f"invalid {listing}: {error}", file=err)
        return INVALID
    if versioned == published:
        print(f"equal: {len(versioned)} ranges", file=out)
        return EQUAL
    key = lambda value: (ipaddress.ip_network(value).version, ipaddress.ip_network(value))
    print("divergent: update api/deploy/cloudflare-ranges.txt, RITMO_CLOUDFLARE_RANGES and cf-origin-lock", file=out)
    for value in sorted(published - versioned, key=key): print(f"+ {value}", file=out)
    for value in sorted(versioned - published, key=key): print(f"- {value}", file=out)
    return DIVERGENT

if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
