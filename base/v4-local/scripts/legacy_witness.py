#!/usr/bin/env python3
"""Separate synthetic witness DB. Only trusted Node verifier may publish/read/build."""
import os
import sqlite3
import sys
from pathlib import Path
from contextlib import closing
from legacy_manifest_gate import build_from_reconciled, reconcile
from validate_legacy_manifest import parse, require, hexword
from legacy_ledger import encode


def connect(path):
    conn = sqlite3.connect(Path(path).resolve().as_uri()+"?mode=rw", uri=True,
                           timeout=10, isolation_level=None)
    conn.execute("PRAGMA synchronous=FULL")
    return conn


def init(path):
    fd = os.open(path, os.O_CREAT|os.O_EXCL|os.O_WRONLY, 0o600)
    os.close(fd)
    with closing(connect(path)) as c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("CREATE TABLE seals (source_domain TEXT PRIMARY KEY NOT NULL, campaign TEXT UNIQUE NOT NULL, seal_id TEXT UNIQUE NOT NULL, envelope TEXT NOT NULL)")
        c.commit()
    return {"authorization":False}


def publish(path, envelope):
    # Cryptography is checked by trusted Node bridge, not this raw helper.
    require(type(envelope) is dict and set(envelope)=={"cert","signatures","sealId"}, "envelope")
    cert=envelope["cert"]
    domain=hexword(cert["sourceDomain"],64,"domain")
    campaign=hexword(cert["campaign"],64,"campaign")
    sid=hexword(envelope["sealId"],64,"seal")
    with closing(connect(path)) as c:
        c.execute("BEGIN IMMEDIATE")
        try:
            c.execute("INSERT INTO seals VALUES (?,?,?,?)",(domain,campaign,sid,encode(envelope)))
            c.commit()
        except BaseException:
            c.rollback()
            raise
    return {"authorization":False,"sealId":sid}


def read(path, domain):
    hexword(domain,64,"domain")
    with closing(sqlite3.connect(Path(path).resolve().as_uri()+"?mode=ro",uri=True,timeout=10)) as c:
        row=c.execute("SELECT source_domain,campaign,seal_id,envelope FROM seals WHERE source_domain=?",(domain,)).fetchone()
        require(row is not None,"missing final seal")
        envelope=parse(row[3].encode())
        require((envelope["cert"]["sourceDomain"],envelope["cert"]["campaign"],envelope["sealId"])==row[:3],"index mismatch")
        return envelope


def build(path, payload):
    cert,doc=payload["cert"],payload["doc"]
    cfg,preflight=reconcile(doc,path,cert["reservationCheckpoint"])
    require(all(cfg[k]==cert[k] for k in ("sourceDomain","campaign","eligibilityCommitment","claimContract","asset")),"seal context")
    require(str(cfg["cutoff"])==cert["cutoff"] and str(cfg["budgetRaw"])==cert["budgetRaw"],"seal terms")
    require(preflight["manifestSha256"]==cert["manifest"],"seal manifest")
    return build_from_reconciled(doc,cfg,preflight,cert["reservationCheckpoint"])


def main(argv):
    if len(argv)!=3 or argv[1] not in ("init","publish","read","build"):
        raise SystemExit("usage: legacy_witness.py init|publish|read|build PRIVATE_LOCAL_DB")
    try:
        raw=sys.stdin.buffer.read(1048577)
        require(len(raw)<=1048576,"input size")
        data=parse(raw)
        op,path=argv[1:]
        result=init(path) if op=="init" else publish(path,data) if op=="publish" else read(path,data["sourceDomain"]) if op=="read" else build(path,data)
    except (ValueError,KeyError,TypeError,OSError,sqlite3.Error,RecursionError,UnicodeError):
        raise SystemExit("synthetic witness rejected") from None
    print(encode(result))


if __name__=="__main__":
    main(sys.argv)
