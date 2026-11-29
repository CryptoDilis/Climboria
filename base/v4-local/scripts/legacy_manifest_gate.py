#!/usr/bin/env python3
"""Synthetic final manifest reconciliation. Not approval, a production gate, or an eligibility oracle."""
import json
import sqlite3
from contextlib import closing
from pathlib import Path
from build_legacy_merkle import build, MAX_PROOF_ROWS
from legacy_ledger import CONFIG, validate_config, validate_record
from validate_legacy_manifest import validate, require, hexword, digest, parse


def eligibility_commitment(doc, config):
    # Destination proof evidence is excluded to avoid circular signing.
    validate(doc)
    validate_config(config)
    require(doc["sourceDomain"] == config["sourceDomain"] and
            doc["cutoffSlot"] == config["cutoff"] and
            doc["budgetRaw"] == config["budgetRaw"], "eligibility context")
    terms = {k: v for k, v in doc.items() if k != "records"}
    terms["records"] = sorted(
        [{k: v for k, v in row.items() if k != "destinationEvidence"} for row in doc["records"]],
        key=lambda r: r["sourceId"])
    context = {k: v for k, v in config.items() if k != "eligibilityCommitment"}
    return digest(b"climb-v4-legacy-pre-signature-v1", [context, terms])


def read_snapshot(path):
    # One consistent read-only transaction, never creates a DB or changes reservations.
    with closing(sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True,
                         timeout=10, isolation_level=None)) as conn:
        try:
            conn.execute("BEGIN")
            configs = conn.execute("SELECT id,data FROM config LIMIT 2").fetchall()
            require(len(configs) == 1 and configs[0][0] == 1, "config cardinality")
            config = parse(configs[0][1].encode())
            validate_config(config)
            records = []
            indexed = conn.execute("SELECT source_id,nonce,evidence,amount,data FROM reservations "
                                   "ORDER BY source_id LIMIT ?", (MAX_PROOF_ROWS+1,)).fetchall()
            require(0 < len(indexed) <= MAX_PROOF_ROWS, "reservation count")
            ids, nonces, evidence = set(), set(), set()
            for sid, nonce, ev, amount, data in indexed:
                row = parse(data.encode())
                validate_record(row)
                require((sid, nonce, ev, amount) == (row["sourceId"], row["nonce"],
                        row["evidenceCommitment"], row["amountRaw"]), "index mismatch")
                require(all(row[k] == config[k] for k in CONFIG - {"budgetRaw"}), "reservation context")
                require(sid not in ids and nonce not in nonces and ev not in evidence, "duplicate reservation")
                ids.add(sid); nonces.add(nonce); evidence.add(ev)
                records.append(row)
            require(sum(r["amountRaw"] for r in records) <= config["budgetRaw"], "reservation budget")
            return config, records
        finally:
            conn.rollback()


def checkpoint(config, records):
    # External trusted checkpoint must be kept outside the ledger and independently reviewed.
    return digest(b"climb-v4-legacy-reservation-checkpoint-v1", [config, sorted(records,key=lambda r:r["sourceId"])])


def reconcile(doc, path, expected_checkpoint):
    preflight = validate(doc)
    hexword(expected_checkpoint, 64, "external checkpoint")
    config, records = read_snapshot(path)
    require(checkpoint(config, records) == expected_checkpoint, "checkpoint mismatch")
    require(eligibility_commitment(doc, config) == config["eligibilityCommitment"], "pre-signature commitment")
    by_id = {r["sourceId"]: r for r in records}
    require(set(by_id) == {r["sourceId"] for r in doc["records"]}, "reservation set mismatch")
    require(sum(r["amountRaw"] for r in records) == preflight["budgetRaw"], "incomplete budget")
    for row in doc["records"]:
        r = by_id[row["sourceId"]]
        require(all(row[k] == r[k] for k in ("destination", "amountRaw", "acquiredSlot")), "claim terms mismatch")
        require(row["destinationEvidence"] == r["evidenceCommitment"], "dual evidence mismatch")
    return config, preflight


def build_reconciled(doc, path, expected_checkpoint):
    config, preflight = reconcile(doc, path, expected_checkpoint)
    return build_from_reconciled(doc, config, preflight, expected_checkpoint)


def build_from_reconciled(doc, config, preflight, expected_checkpoint):
    # Trusted internal helper; call only with the same reconciled in-memory inputs.
    result = build(doc, config["claimContract"], config["asset"])
    require(result["manifest"] == "0x"+preflight["manifestSha256"], "manifest mismatch")
    return dict(result, status="SYNTHETIC_RECONCILED_PROOFS_NO_GO", authorization=False,
                reservationCheckpoint=expected_checkpoint, campaign=config["campaign"])
