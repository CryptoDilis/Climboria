#!/usr/bin/env python3
"""Local trusted-only one-seal signer journal. Never holds private keys."""
import os
import sqlite3
import sys
from pathlib import Path
from contextlib import closing
from legacy_ledger import encode
from validate_legacy_manifest import parse, require, hexword

IDENTITY={"signer","trustRoot"}
LOCK=IDENTITY|{"sourceDomain","campaign","sealId"}


def validate(obj, fields):
    require(type(obj) is dict and set(obj)==fields,"shape")
    for k in fields:
        hexword(obj[k],64,k)


def connect(path):
    c=sqlite3.connect(Path(path).resolve().as_uri()+"?mode=rw",uri=True,timeout=10,isolation_level=None)
    c.execute("PRAGMA synchronous=FULL")
    return c


def init(path, obj):
    validate(obj,IDENTITY)
    fd=os.open(path,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
    os.close(fd)
    with closing(connect(path)) as c:
        c.execute("BEGIN IMMEDIATE")
        c.execute("CREATE TABLE identity (id INTEGER PRIMARY KEY CHECK(id=1), signer TEXT NOT NULL, trust_root TEXT NOT NULL)")
        c.execute("CREATE TABLE locks (source_domain TEXT PRIMARY KEY NOT NULL, campaign TEXT UNIQUE NOT NULL, seal_id TEXT UNIQUE NOT NULL)")
        c.execute("INSERT INTO identity VALUES(1,?,?)",(obj["signer"],obj["trustRoot"]))
        c.commit()
    return {"authorization":False}


def lock(path,obj):
    validate(obj,LOCK)
    with closing(connect(path)) as c:
        c.execute("BEGIN IMMEDIATE")
        try:
            identity=c.execute("SELECT signer,trust_root FROM identity WHERE id=1").fetchone()
            require(identity==(obj["signer"],obj["trustRoot"]),"signer identity")
            wanted=(obj["sourceDomain"],obj["campaign"],obj["sealId"])
            current=c.execute("SELECT source_domain,campaign,seal_id FROM locks WHERE source_domain=? OR campaign=? OR seal_id=?",wanted).fetchall()
            if current:
                require(current==[wanted],"conflicting seal")
            else:
                c.execute("INSERT INTO locks VALUES(?,?,?)",wanted)
            c.commit()
        except BaseException:
            c.rollback()
            raise
    return {"authorization":False,"sealId":obj["sealId"]}


def main(argv):
    if len(argv)!=3 or argv[1] not in ("init","lock"):
        raise SystemExit("usage: legacy_witness_fence.py init|lock PRIVATE_LOCAL_DB")
    try:
        raw=sys.stdin.buffer.read(65537)
        require(len(raw)<=65536,"input size")
        data=parse(raw)
        result=(init if argv[1]=="init" else lock)(argv[2],data)
    except (ValueError,OSError,sqlite3.Error,TypeError,KeyError,UnicodeError,RecursionError):
        raise SystemExit("synthetic signer fence rejected") from None
    print(encode(result))


if __name__=="__main__":
    main(sys.argv)
