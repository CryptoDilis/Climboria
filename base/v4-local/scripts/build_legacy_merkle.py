#!/usr/bin/env python3
"""Offline synthetic proof generation only; no RPC, credentials, deployment or eligibility authorization."""
import json
import re
import subprocess
import sys
from pathlib import Path
from validate_legacy_manifest import MAX_BYTES, hexword, parse, require, validate

MAX_PROOF_ROWS = 256  # bounded subprocess cost; not production scale
EMPTY_KECCAK = "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"


def keccak(data):
    # Uses the pinned Foundry cast in CI, not hashlib.sha3_256 (different padding).
    result = subprocess.run(["cast", "keccak", "0x" + data.hex()], check=True,
                            capture_output=True, text=True, timeout=10).stdout.strip()
    require(re.fullmatch(r"0x[0-9a-f]{64}", result) is not None, "unexpected cast output")
    return bytes.fromhex(result[2:])


def word(n):
    return n.to_bytes(32, "big")


def address_word(s):
    return bytes.fromhex(s).rjust(32, b"\x00")


def leaf(row, instance, asset, manifest, cutoff):
    # All tuple elements static; abi.encode emits nine 32-byte words.
    payload = (word(31337) + address_word(instance) + address_word(asset)
               + bytes.fromhex(manifest) + word(cutoff) + bytes.fromhex(row["sourceId"])
               + word(row["acquiredSlot"]) + address_word(row["destination"]) + word(row["amountRaw"]))
    require(len(payload) == 288, "ABI width")
    return keccak(keccak(payload))


def pair(a, b):
    return keccak(min(a, b) + max(a, b))


def verify(node, proof, root):
    for sibling in proof:
        node = pair(node, sibling)
    return node == root


def build(doc, instance, asset):
    result = validate(doc)
    hexword(instance, 40, "instance")
    hexword(asset, 40, "asset")
    require(instance != asset, "instance and asset must differ")
    require(len(doc["records"]) <= MAX_PROOF_ROWS, "synthetic proof row limit")
    require(keccak(b"").hex() == EMPTY_KECCAK, "not Ethereum Keccak")
    rows = sorted(doc["records"], key=lambda r: r["sourceId"])
    require(all(r["destination"] not in (instance, asset) for r in rows), "invalid destination")
    leaves = [leaf(r, instance, asset, result["manifestSha256"], doc["cutoffSlot"]) for r in rows]
    require(len(set(leaves)) == len(leaves), "duplicate leaves")
    # Sort by source ID, not hash; hash pairs sorted lexicographically as in OZ.
    # An unpaired node is promoted unchanged, never duplicated.
    levels = [leaves]
    while len(levels[-1]) > 1:
        level = levels[-1]
        levels.append([pair(level[i], level[i+1]) if i+1 < len(level) else level[i]
                       for i in range(0, len(level), 2)])
    root = levels[-1][0]
    claims = []
    for i, row in enumerate(rows):
        pos, proof = i, []
        for level in levels[:-1]:
            sibling = pos ^ 1
            if sibling < len(level):
                proof.append(level[sibling])
            pos //= 2
        require(verify(leaves[i], proof, root), "proof self-check")
        claims.append(dict(sourceId=row["sourceId"], acquiredSlot=row["acquiredSlot"],
                           destination="0x"+row["destination"], amountRaw=row["amountRaw"],
                           leaf="0x"+leaves[i].hex(), proof=["0x"+v.hex() for v in proof]))
    return dict(status="SYNTHETIC_PROOFS_NOT_AUTHORIZED", authorization=False, chainId=31337,
                instance="0x"+instance, asset="0x"+asset, cutoffSlot=doc["cutoffSlot"],
                manifest="0x"+result["manifestSha256"], root="0x"+root.hex(),
                budgetRaw=result["budgetRaw"], claims=claims)


def main(argv):
    if len(argv) != 4:
        raise SystemExit("usage: build_legacy_merkle.py SYNTHETIC_JSON INSTANCE_HEX ASSET_HEX")
    try:
        with Path(argv[1]).open("rb") as fh:
            data = fh.read(MAX_BYTES + 1)
        output = build(parse(data), argv[2], argv[3])
    except (ValueError, UnicodeError, RecursionError, OSError, subprocess.SubprocessError) as exc:
        raise SystemExit("synthetic proof generation rejected: " + type(exc).__name__) from None
    print(json.dumps(output, sort_keys=True, separators=(",", ":")))


if __name__ == "__main__":
    main(sys.argv)
