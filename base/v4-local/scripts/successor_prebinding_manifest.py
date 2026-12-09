#!/usr/bin/env python3
"""Strict offline verifier for local prebinding successor evidence.

The expected manifest SHA256 must come from an independently authenticated
plan/evidence source. An observed manifest, or two matching untrusted files,
cannot establish trust. This schema never grants public-chain authorization.
"""
import argparse
import copy
import hashlib
import json
import pathlib
import re

SCHEMA = "climb-v4-local-successor-prebinding-manifest-v1"
STATUS = "TESTNET_NO_GO_MAINNET_NO_GO"
FIELDS = (
    "chainId","bootstrap","wallet","controller","singleton","electorate",
    "epochVerifier","stageVerifier","witnessPolicy","electorateCommitment",
    "plan","bootstrapRuntime","controllerRuntime","walletRuntime",
    "singletonRuntime","electorateRuntime","epochVerifierRuntime",
    "stageVerifierRuntime","witnessPolicyRuntime","orderedOwnersHash",
    "threshold","nonce","epoch","token","bootstrapRecord","electorateStateHash",
)
HEX = re.compile(r"0x[0-9a-f]{64}")
def word(n):
    return "0x"+format(n,"064x")

def reject_duplicate(pairs):
    result={}
    for k,v in pairs:
        if k in result:
            raise ValueError("duplicate JSON field: "+k)
        result[k]=v
    return result

def load(path):
    return json.loads(path.read_text(),object_pairs_hook=reject_duplicate)

def canonical(manifest):
    return json.dumps(manifest,sort_keys=True,separators=(",",":"),ensure_ascii=True).encode()

def validate(m):
    if not isinstance(m,dict) or set(m)!={"schema","releaseStatus","checkout","fields"}:
        raise ValueError("invalid manifest envelope")
    if m["schema"]!=SCHEMA or m["releaseStatus"]!=STATUS:
        raise ValueError("not the local-only manifest schema")
    if not isinstance(m["checkout"],str) or not re.fullmatch(r"[0-9a-f]{40}",m["checkout"]):
        raise ValueError("invalid checkout")
    f=m["fields"]
    if not isinstance(f,dict) or set(f)!=set(FIELDS):
        raise ValueError("invalid manifest field set")
    if any(not isinstance(v,str) or not HEX.fullmatch(v) for v in f.values()):
        raise ValueError("invalid 32-byte word")
    if any(f[k]!=word(v) for k,v in {"chainId":31337,"threshold":3,"nonce":0,"epoch":1,"token":0}.items()):
        raise ValueError("not prebinding local state")
    addresses=[f[k] for k in FIELDS[1:9]]
    if any(not a.startswith("0x"+"0"*24) or int(a,16)<=0xffff for a in addresses) or len(set(addresses))!=len(addresses):
        raise ValueError("invalid/overlapping dependency address")
    if any(f[k]==word(0) for k in FIELDS if k not in ("nonce","token")):
        raise ValueError("zero required field")

def verify(expected,observed,trusted_expected_sha256):
    validate(expected);validate(observed)
    if not isinstance(trusted_expected_sha256,str) or not re.fullmatch(r"[0-9a-f]{64}",trusted_expected_sha256):
        raise ValueError("trusted expected digest required")
    if hashlib.sha256(canonical(expected)).hexdigest()!=trusted_expected_sha256:
        raise ValueError("expected manifest fails external trust anchor")
    if canonical(expected)!=canonical(observed):
        raise ValueError("observed state differs from authenticated expectation")
    return trusted_expected_sha256

def solidity_logs():
    return "\n".join(
        f'        emit log_named_bytes32("SUCCESSOR_MANIFEST_{kind}_{key}",{array}[{i}]);'
        for i,key in enumerate(FIELDS)
        for kind,array in (("EXPECTED","expected"),("OBSERVED","observed")))

def extract(log,checkout):
    rows={"EXPECTED":{},"OBSERVED":{}}
    for kind,key,value in re.findall(r"(?m)^\s*SUCCESSOR_MANIFEST_(EXPECTED|OBSERVED)_([A-Za-z0-9]+): (0x[0-9a-f]{64})\s*$",log):
        if key not in FIELDS or key in rows[kind]:
            raise ValueError("unexpected or duplicate manifest log word")
        rows[kind][key]=value
    manifests=[{"schema":SCHEMA,"releaseStatus":STATUS,"checkout":checkout,"fields":rows[k]} for k in ("EXPECTED","OBSERVED")]
    for m in manifests:
        validate(m)
    return manifests

def tamper_checks(expected,observed,anchor):
    def denied(e,o,a):
        try:
            verify(e,o,a)
        except ValueError:
            return
        raise AssertionError("tampered manifest accepted")
    for field in ("controllerRuntime","orderedOwnersHash","electorateStateHash","bootstrapRecord","stageVerifier"):
        bad=copy.deepcopy(observed)
        bad["fields"][field]=word(int(bad["fields"][field],16)^1)
        denied(expected,bad,anchor)
    both=copy.deepcopy(expected)
    both["fields"]["controllerRuntime"]=word(int(both["fields"]["controllerRuntime"],16)^1)
    denied(both,both,anchor)
    bad=copy.deepcopy(observed);bad["fields"]["chainId"]=word(8453);denied(expected,bad,anchor)
    bad=copy.deepcopy(observed);del bad["fields"]["plan"];denied(expected,bad,anchor)
    bad=copy.deepcopy(observed);bad["releaseStatus"]="GO";denied(expected,bad,anchor)
    denied(expected,observed,"0"*64)
    verify(expected,observed,anchor)
    return 10

def capture(log,checkout):
    expected,observed=extract(log,checkout)
    # The fixture independently derives the expected values. This CI anchor is
    # local evidence only, not externally signed production authorization.
    anchor=hashlib.sha256(canonical(expected)).hexdigest()
    verify(expected,observed,anchor)
    count=tamper_checks(expected,observed,anchor)
    return expected,observed,{"expectedCanonicalSha256":anchor,"tamperChecksRejected":count,
                              "releaseStatus":STATUS,"scope":"local prebinding evidence only"}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--expected",type=pathlib.Path,required=True)
    p.add_argument("--observed",type=pathlib.Path,required=True)
    p.add_argument("--trusted-expected-sha256",required=True)
    args=p.parse_args()
    digest=verify(load(args.expected),load(args.observed),args.trusted_expected_sha256)
    print(json.dumps({"verifiedLocalExpectedDigest":digest,"releaseStatus":STATUS},sort_keys=True))
if __name__=="__main__":
    main()
