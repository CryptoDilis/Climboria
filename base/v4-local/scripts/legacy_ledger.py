#!/usr/bin/env python3
"""Synthetic single-campaign SQLite reservation boundary; trusted local caller only."""
import json
import os
import sqlite3
import sys
from pathlib import Path
from validate_legacy_manifest import MAX_ALLOCATION, hexword, parse, require, uint

CONFIG = {"campaign", "sourceDomain", "snapshotBlockhash", "eligibilityCommitment",
          "destinationVerifier", "claimContract", "asset", "cutoff", "budgetRaw"}
RECORD = (CONFIG - {"budgetRaw"}) | {"sourceId", "nonce", "destination", "amountRaw",
           "acquiredSlot", "issuedAt", "expiresAt", "verifiedAt", "evidenceCommitment",
           "sourceAuthorizationDigest", "destinationDigest"}


def shape(obj, fields):
    require(type(obj) is dict and set(obj) == fields, "shape")


def context(obj):
    for key in ("campaign", "sourceDomain", "snapshotBlockhash", "eligibilityCommitment"):
        hexword(obj[key], 64, key)
    for key in ("destinationVerifier", "claimContract", "asset"):
        hexword(obj[key], 40, key)
    require(len({obj[k] for k in ("destinationVerifier", "claimContract", "asset")}) == 3, "address collision")
    uint(obj["cutoff"], 2**63-1, "cutoff")


def validate_config(config):
    shape(config, CONFIG)
    context(config)
    uint(config["budgetRaw"], MAX_ALLOCATION, "budget")


def validate_record(record):
    shape(record, RECORD)
    context(record)
    for key in ("sourceId", "nonce", "evidenceCommitment", "sourceAuthorizationDigest", "destinationDigest"):
        hexword(record[key], 64, key)
    hexword(record["destination"], 40, "destination")
    require(record["destination"] not in {record[k] for k in ("destinationVerifier", "claimContract", "asset")}, "destination collision")
    uint(record["amountRaw"], MAX_ALLOCATION, "amount")
    uint(record["acquiredSlot"], record["cutoff"], "acquisition")
    for key in ("issuedAt", "expiresAt", "verifiedAt"):
        uint(record[key], 2**63-1, key)
    require(record["issuedAt"] <= record["verifiedAt"] < record["expiresAt"] <= record["issuedAt"] + 600, "window")


def encode(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"))


def connect(path):
    # mode=rw never silently recreates a missing ledger.
    conn = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=rw", uri=True, timeout=10, isolation_level=None)
    conn.execute("PRAGMA synchronous=FULL")
    return conn


def initialize(path, config):
    validate_config(config)
    # Explicit one-time setup, refuses any pre-existing path. Failed init requires operator investigation.
    fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    os.close(fd)
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("CREATE TABLE config (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL)")
        conn.execute("""CREATE TABLE reservations (
            source_id TEXT PRIMARY KEY NOT NULL, nonce TEXT UNIQUE NOT NULL,
            evidence TEXT UNIQUE NOT NULL, amount INTEGER NOT NULL CHECK(amount>0 AND amount<=8888888880000),
            data TEXT NOT NULL)""")
        conn.execute("INSERT INTO config VALUES (1,?)", (encode(config),))
        conn.commit()
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()
    return {"status": "SYNTHETIC_LEDGER_INITIALIZED_NO_GO", "authorization": False}


def reserve(path, record):
    validate_record(record)
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        stored = conn.execute("SELECT data FROM config WHERE id=1").fetchone()
        require(stored is not None, "missing config")
        config = json.loads(stored[0])
        validate_config(config)
        require(all(record[k] == config[k] for k in CONFIG - {"budgetRaw"}), "campaign context")
        total = conn.execute("SELECT COALESCE(SUM(amount),0) FROM reservations").fetchone()[0]
        require(0 <= total <= config["budgetRaw"], "invalid stored total")
        require(record["amountRaw"] <= config["budgetRaw"]-total, "budget exceeded")
        conn.execute("INSERT INTO reservations VALUES (?,?,?,?,?)",
                     (record["sourceId"], record["nonce"], record["evidenceCommitment"],
                      record["amountRaw"], encode(record)))
        conn.commit()
        return {"status": "SYNTHETIC_RESERVED_NO_GO", "authorization": False,
                "reservedRaw": total+record["amountRaw"], "evidenceCommitment": record["evidenceCommitment"]}
    except BaseException:
        conn.rollback()
        raise
    finally:
        conn.close()


def main(argv):
    if len(argv) != 3 or argv[1] not in ("init", "reserve"):
        raise SystemExit("usage: legacy_ledger.py init|reserve PRIVATE_LOCAL_DB")
    try:
        raw = sys.stdin.buffer.read(65537)
        require(len(raw) <= 65536, "input size")
        obj = parse(raw)
        result = (initialize if argv[1] == "init" else reserve)(argv[2], obj)
    except (ValueError, OSError, sqlite3.Error, RecursionError, UnicodeError):
        raise SystemExit("synthetic ledger rejected") from None
    print(encode(result))


if __name__ == "__main__":
    main(sys.argv)
