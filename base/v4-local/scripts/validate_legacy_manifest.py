#!/usr/bin/env python3
"""Synthetic V4 legacy manifest preflight. Not a snapshot, approval, Merkle builder or claim offer."""
import hashlib
import json
import re
import sys
from pathlib import Path

MAX_ALLOCATION = 8888888880000
MAX_ROWS = 10000
MAX_BYTES = 16 * 1024 * 1024
SCHEMA = "climb-v4-legacy-synthetic-v1"
TOP = {"schema", "sourceDomain", "cutoffSlot", "cutoffEvidence", "snapshotEvidence", "budgetRaw", "records"}
ROW = {"sourceOwner", "sourceId", "acquiredSlot", "destination", "amountRaw", "purchaseEvidence", "ownershipEvidence", "destinationEvidence"}


def require(ok, label):
    if not ok:
        raise ValueError(label)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "duplicate JSON key")
        result[key] = value
    return result


def parse(data):
    require(len(data) <= MAX_BYTES, "input too large")
    return json.loads(data, object_pairs_hook=unique_object,
                      parse_constant=lambda _: (_ for _ in ()).throw(ValueError("non-finite JSON")))


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode("ascii")


def digest(domain, payload):
    return hashlib.sha256(domain + b"\x00" + canonical(payload)).hexdigest()


def uint(value, maximum, label):
    require(type(value) is int and 0 < value <= maximum, label)
    return value


def hexword(value, width, label):
    require(isinstance(value, str) and re.fullmatch(r"[0-9a-f]{" + str(width) + "}", value)
            and int(value, 16) != 0, label)
    return value


def source_id(domain, owner):
    # Stable per synthetic beneficial owner, not per token account, destination, or claim amount.
    return digest(b"climb-v4-legacy-source-id-v1", [domain, owner])


def validate(doc):
    require(type(doc) is dict and set(doc) == TOP, "manifest fields")
    require(doc["schema"] == SCHEMA, "synthetic schema required")
    domain = hexword(doc["sourceDomain"], 64, "source domain")
    cutoff = uint(doc["cutoffSlot"], 2**64 - 1, "cutoff slot")
    hexword(doc["cutoffEvidence"], 64, "cutoff evidence")
    hexword(doc["snapshotEvidence"], 64, "snapshot evidence")
    budget = uint(doc["budgetRaw"], MAX_ALLOCATION, "budget")
    rows = doc["records"]
    require(type(rows) is list and 0 < len(rows) <= MAX_ROWS, "record count")
    ids, owners = set(), set()
    total = 0
    for row in rows:
        require(type(row) is dict and set(row) == ROW, "record fields")
        owner = hexword(row["sourceOwner"], 64, "source owner")
        sid = hexword(row["sourceId"], 64, "source ID")
        require(sid == source_id(domain, owner), "source ID mismatch")
        require(owner not in owners and sid not in ids, "duplicate beneficial owner")
        owners.add(owner)
        ids.add(sid)
        uint(row["acquiredSlot"], cutoff, "acquisition after cutoff or invalid")
        hexword(row["destination"], 40, "destination")
        for field in ("purchaseEvidence", "ownershipEvidence", "destinationEvidence"):
            hexword(row[field], 64, field)
        total += uint(row["amountRaw"], budget, "raw amount")
        require(total <= budget, "overcommitted budget")
    require(total == budget, "manifest total must equal declared claim budget")
    # Sorting removes source input ordering as a source of commitment malleability.
    normalized = dict(doc, records=sorted(rows, key=lambda r: r["sourceId"]))
    return {
        "status": "SYNTHETIC_STRUCTURE_ONLY_NOT_AUTHORIZED",
        "authorization": False,
        "manifestSha256": digest(b"climb-v4-legacy-manifest-v1", normalized),
        "recordCount": len(rows),
        "budgetRaw": budget,
        "totalRaw": total,
        "unassignedCanonicalCapRaw": MAX_ALLOCATION - budget,
    }


def main(argv):
    if len(argv) != 2:
        raise SystemExit("usage: validate_legacy_manifest.py SYNTHETIC_JSON")
    with Path(argv[1]).open("rb") as fh:
        data = fh.read(MAX_BYTES + 1)
    try:
        result = validate(parse(data))
    except (ValueError, UnicodeError, RecursionError) as exc:
        # Never print raw input, source IDs, addresses or evidence.
        raise SystemExit("synthetic manifest rejected: " + type(exc).__name__) from None
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main(sys.argv)
