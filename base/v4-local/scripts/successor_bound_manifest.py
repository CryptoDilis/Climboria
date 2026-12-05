#!/usr/bin/env python3
"""Offline local bound-genesis evidence comparison; never a release authorization.

Expected token and reserve identities are reconstructed from local compiler
templates and synthetic constructor inputs, not approved production pins. The trust anchor must be authenticated separately.
"""
import argparse
import copy
import hashlib
import json
import pathlib
import re
from successor_prebinding_manifest import canonical, load, word, HEX, STATUS

SCHEMA="climb-v4-local-successor-bound-genesis-manifest-v1"
FIELDS=("chainId","wallet","controller","controllerRuntime","stage","token","stagePlan",
        "tokenRuntime","stageRuntime","genesisManifest","stageRecord","marketing","team","advisor",
        "supply","burned","burnEnabled","marketingBalance","nonce","epoch","orderedOwnersHash",
        "threshold","bootstrapRecord","moduleIdentityHash")+tuple(
        f"reserve{i}{suffix}" for i in range(11) for suffix in ("Address","Runtime","Balance"))
ALLOCATIONS=(106666666560000,71111111040000,53333333280000,35555555520000,177777777600000,
             159999999840000,106666666560000,88888888800000,59111111052000,17777777760000,8888888880000)
def validate(m):
    if not isinstance(m,dict) or set(m)!={"schema","releaseStatus","checkout","fields"}:
        raise ValueError("invalid bound manifest envelope")
    if m["schema"]!=SCHEMA or m["releaseStatus"]!=STATUS:
        raise ValueError("not local bound-genesis evidence")
    if not isinstance(m["checkout"],str) or not re.fullmatch(r"[0-9a-f]{40}",m["checkout"]):
        raise ValueError("invalid checkout")
    f=m["fields"]
    if not isinstance(f,dict) or set(f)!=set(FIELDS):
        raise ValueError("invalid bound manifest field set")
    if any(not isinstance(v,str) or not HEX.fullmatch(v) for v in f.values()):
        raise ValueError("invalid manifest word")
    exact={"chainId":31337,"supply":888888888000000,"burned":0,"burnEnabled":1,
           "marketingBalance":3111111108000,"nonce":1,"epoch":1,"threshold":3}
    exact.update({f"reserve{i}Balance":amount for i,amount in enumerate(ALLOCATIONS)})
    if any(f[k]!=word(v) for k,v in exact.items()):
        raise ValueError("incorrect bound genesis state")
    addresses=[f[k] for k in ("wallet","controller","stage","token","marketing","team","advisor")]
    addresses.extend(f[f"reserve{i}Address"] for i in range(11))
    if any(not a.startswith("0x"+"0"*24) or int(a,16)<=0xffff for a in addresses) or len(set(addresses))!=len(addresses):
        raise ValueError("invalid or overlapping bound addresses")
    if any(v==word(0) for k,v in f.items() if k!="burned"):
        raise ValueError("zero required word")
    if sum(int(f[f"reserve{i}Balance"],16) for i in range(11))+int(f["marketingBalance"],16)!=int(f["supply"],16):
        raise ValueError("supply conservation failure")

def verify(expected,observed,anchor):
    validate(expected);validate(observed)
    if not isinstance(anchor,str) or not re.fullmatch(r"[0-9a-f]{64}",anchor):
        raise ValueError("trusted expected digest required")
    if hashlib.sha256(canonical(expected)).hexdigest()!=anchor:
        raise ValueError("expected manifest fails external trust anchor")
    if canonical(expected)!=canonical(observed):
        raise ValueError("observed bound state differs from authenticated expectation")
    return anchor

def solidity_logs():
    return "\n".join(
        f'        emit log_named_bytes32("SUCCESSOR_BOUND_{kind}_{key}",{array}[{i}]);'
        for i,key in enumerate(FIELDS)
        for kind,array in (("EXPECTED","expected"),("OBSERVED","observed")))

def capture(log,checkout):
    rows={"EXPECTED":{},"OBSERVED":{}}
    for kind,key,value in re.findall(r"(?m)^\s*SUCCESSOR_BOUND_(EXPECTED|OBSERVED)_([A-Za-z0-9]+): (0x[0-9a-f]{64})\s*$",log):
        if key not in FIELDS or key in rows[kind]:
            raise ValueError("unexpected or duplicate bound manifest word")
        rows[kind][key]=value
    expected,observed=[{"schema":SCHEMA,"releaseStatus":STATUS,"checkout":checkout,"fields":rows[k]}
                       for k in ("EXPECTED","OBSERVED")]
    anchor=hashlib.sha256(canonical(expected)).hexdigest()
    verify(expected,observed,anchor)
    def denied(e,o,a):
        try:
            verify(e,o,a)
        except ValueError:
            return
        raise AssertionError("tampered bound manifest accepted")
    count=0
    for key in ("reserve4Address","reserve4Runtime","reserve4Balance","tokenRuntime","stageRecord",
                "moduleIdentityHash","supply","burnEnabled","team","orderedOwnersHash"):
        bad=copy.deepcopy(observed)
        bad["fields"][key]=word(int(bad["fields"][key],16)^1)
        denied(expected,bad,anchor);count+=1
    both=copy.deepcopy(expected);both["fields"]["tokenRuntime"]=word(int(both["fields"]["tokenRuntime"],16)^1)
    denied(both,both,anchor);count+=1
    denied(expected,observed,"0"*64);count+=1
    return expected,observed,{"expectedCanonicalSha256":anchor,"tamperChecksRejected":count,
                              "fieldCount":len(FIELDS),"releaseStatus":STATUS,
                              "scope":"local bound genesis; compiler-derived synthetic runtime identities, not production pins"}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--expected",type=pathlib.Path,required=True)
    p.add_argument("--observed",type=pathlib.Path,required=True)
    p.add_argument("--trusted-expected-sha256",required=True)
    args=p.parse_args()
    anchor=verify(load(args.expected),load(args.observed),args.trusted_expected_sha256)
    print(json.dumps({"verifiedLocalExpectedDigest":anchor,"releaseStatus":STATUS},sort_keys=True))
if __name__=="__main__":
    main()
