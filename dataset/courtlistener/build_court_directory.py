"""Build the court directory for the sampled CourtListener dockets."""
import bz2
import csv
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = "https://com-courtlistener-storage.s3-us-west-2.amazonaws.com/bulk-data/courts-2026-09-30.csv.bz2"


def main():
    snapshot = ROOT / "courts-2026-09-30.csv.bz2"
    if not snapshot.exists():
        with urllib.request.urlopen(SOURCE, timeout=60) as response:
            snapshot.write_bytes(response.read())
    with bz2.open(snapshot, "rt", encoding="utf-8", newline="") as stream:
        courts = list(csv.DictReader(stream))
    lookup = {row["id"]: row["full_name"] for row in courts}
    if len(lookup) != len(courts):
        raise ValueError("Duplicate source court IDs")
    with (ROOT / "synthetic_files_2000.csv").open(encoding="utf-8-sig", newline="") as stream:
        files = list(csv.DictReader(stream))
    ids = sorted({row["court_id"] for row in files})
    missing = [court_id for court_id in ids if not lookup.get(court_id)]
    if missing:
        raise ValueError(f"Missing court names: {missing}")
    if any(len(lookup[court_id]) > 180 for court_id in ids):
        raise ValueError("Court name exceeds application limit")
    with (ROOT / "courts_2000.csv").open("w", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=["court_id", "court_name"])
        writer.writeheader()
        writer.writerows({"court_id": court_id, "court_name": lookup[court_id]} for court_id in ids)
    print(json.dumps({"source": SOURCE, "files": len(files), "courts": len(ids), "missing": len(missing)}, indent=2))


if __name__ == "__main__":
    main()
