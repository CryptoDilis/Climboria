"""Capture ancillary runtime evidence from the independently verified local fixture."""
import hashlib
import re
from successor_prebinding_manifest import canonical, HEX, STATUS

ROLES=("registry","principal","milestone","dao","attestation")
FIELDS=("controller","controllerRuntime","token","tokenRuntime")+tuple(
    role+suffix for role in ROLES for suffix in ("Address","Runtime"))

def capture(log,checkout,bound):
    rows={"EXPECTED":{},"OBSERVED":{}}
    for kind,key,value in re.findall(r"(?m)^\s*SUCCESSOR_ANC_(EXPECTED|OBSERVED)_([A-Za-z0-9]+): (0x[0-9a-f]{64})\s*$",log):
        if key not in FIELDS or key in rows[kind]:
            raise ValueError("unexpected or duplicate ancillary evidence")
        rows[kind][key]=value
    for fields in rows.values():
        if set(fields)!=set(FIELDS) or any(not HEX.fullmatch(v) or int(v,16)==0 for v in fields.values()):
            raise ValueError("incomplete ancillary evidence")
        for key in FIELDS[:4]:
            if fields[key]!=bound["fields"][key]:
                raise ValueError("ancillary/bound identity mismatch")
        addresses=[fields[r+"Address"] for r in ROLES]
        if any(not a.startswith("0x"+"0"*24) or int(a,16)<=0xffff for a in addresses):
            raise ValueError("invalid ancillary address")
        other=[bound["fields"][k] for k in ("wallet","controller","stage","token","marketing","team","advisor")]
        other.extend(bound["fields"][f"reserve{i}Address"] for i in range(11))
        if len(set(addresses+other))!=len(addresses+other):
            raise ValueError("ancillary address overlap")
    if rows["EXPECTED"]!=rows["OBSERVED"]:
        raise ValueError("ancillary expected/observed mismatch")
    expected,observed=[{"schema":"climb-v4-local-successor-ancillary-v1","releaseStatus":STATUS,
        "checkout":checkout,"fields":rows[k]} for k in ("EXPECTED","OBSERVED")]
    return expected,observed,{"fieldCount":len(FIELDS),
        "expectedCanonicalSha256":hashlib.sha256(canonical(expected)).hexdigest(),
        "scope":"separate local fixture; no public block or finality assertion"}
