"""Generate test-only runtime reconstruction helpers from exact compiler artifacts.

The artifact reference IDs are compiler AST IDs, not stable field names. The
reviewed declaration order below is bound to pinned controller/bootstrap
template identities. Each generated helper fills every immutable occurrence
and compares whole runtime Keccak, including metadata and all opcode bytes.
"""
import hashlib
import json
import re
import subprocess

CONTROLLER_FIELDS = ("wallet","singleton","proxyHash","singletonHash",
    "epochVerifier","epochVerifierHash","witnessPolicy","witnessPolicyHash",
    "stageVerifier","stageVerifierHash","reviewer","source","sourceHash")
BOOTSTRAP_FIELDS = ("plan","voteSource","voteSourceHash","electorateHash",
    "expectedWallet","expectedGuard")
PINNED = {
    "controller": "a41bc6b893e16f0097674eb7500edffb909e4dd8d9c11e890194da46fefb37db",
    "bootstrap": "af2f89be801d855da93990bc9130ed24848e44a9a6090e0f12fcae45112c9b89",
}
# Exact reviewed offsets from the frozen 616-case compiler evidence.
CONTROLLER_OFFSETS = (
    (1254,2838,3186,4378,6784,7681,7861,8040,8188,8329,8543,8762,8976,9255,9883,10994,11934,12085,12477,15136,16885,17279,18181,18816,18963,19103,20263,20458,20847),
    (1972,7946,7998,17339),(1535,7828),(1682,7913),
    (1293,13505,16639),(1787,16606),(1332,6405,13550,16555),(2375,16522),
    (2414,4053,4518,4730,5001,5215,6155,15318,15448,15683),
    (2206,15285,15650),(1894,2953,3334,4339,5455,5652,17024,19322,19699),
    (1431,3042,3418,4418,5495,5692,17161,19491,19640),(1845,19607))
BOOTSTRAP_OFFSETS = ((605,1764,2237,6927),(336,1077,1848,3712),
    (842,1044,1887,3778),(705,1559,1802),(470,1489,2436,3551,3860,4622),
    (932,1522,2667,3925,4683))

def template(path, label, fields, expected_offsets=None):
    a=(path if isinstance(path,dict) else json.loads(path.read_text()))["deployedBytecode"]
    code=a["object"]
    if not re.fullmatch(r"0x(?:[0-9a-fA-F]{2})+",code) or a.get("linkReferences"):
        raise ValueError("invalid runtime template: "+label)
    raw=bytes.fromhex(code[2:])
    digest=hashlib.sha256(raw).hexdigest()
    if label in PINNED and digest!=PINNED[label]:
        raise ValueError("frozen template identity mismatch: "+label)
    refs=a.get("immutableReferences",{})
    if len(refs)!=len(fields) or any(not re.fullmatch(r"[0-9]+",k) for k in refs):
        raise ValueError("unexpected immutable fields: "+label)
    groups=[]
    used=set()
    for k in sorted(refs,key=int):
        offsets=[]
        for entry in refs[k]:
            start=entry["start"]
            if type(start) is not int or entry["length"]!=32 or start<0 or start+32>len(raw):
                raise ValueError("invalid immutable reference")
            if raw[start:start+32]!=bytes(32) or used.intersection(range(start,start+32)):
                raise ValueError("nonzero or overlapping immutable placeholder")
            used.update(range(start,start+32)); offsets.append(start)
        if not offsets:
            raise ValueError("empty immutable group")
        groups.append(tuple(sorted(offsets)))
    if expected_offsets is not None and tuple(groups)!=expected_offsets:
        raise ValueError("frozen immutable offset map mismatch: "+label)
    keccak=subprocess.check_output(["cast","keccak",code],text=True).strip()
    if not re.fullmatch(r"0x[0-9a-f]{64}",keccak):
        raise ValueError("invalid runtime keccak")
    return {"label":label,"sha256":digest,"keccak":keccak,"length":len(raw),
            "fields":dict(zip(fields,groups))}

def helper(item, artifact_name):
    label=item["label"]
    lines=[f"    function expected_{label}(bytes32[{len(item['fields'])}] memory words) private returns(bytes memory code){{",
           f'        code=vm.getDeployedCode("{artifact_name}");',
           f"        require(code.length=={item['length']}&&keccak256(code)=={item['keccak']});"]
    for i,(field,offsets) in enumerate(item["fields"].items()):
        lines.append("        // "+field)
        for offset in offsets:
            lines.append(f"        _patchWord(code,{offset},words[{i}]);")
    lines.append("    }")
    return "\n".join(lines)

def principal_helper(item, artifact_name):
    # The compact Foundry artifact has immutable groups but no source AST.
    # Resolve inherited field names on an isolated, sentinel-filled compiler
    # template, never on the target instance or its getters. Every group must
    # match exactly one public getter. The final expected runtime is rebuilt
    # from the unmodified template and independently supplied semantic words.
    fields=("token","tokenHash","start","control","controlHash")
    groups=list(item["fields"].values())
    item["fields"]={f"compilerGroup{i+1}":offsets for i,offsets in enumerate(groups)}
    item["semanticFields"]=fields
    item["mappingMethod"]="isolated template getter sentinels; no observed instance inputs"
    lines=[
        "    function expected_principal(bytes32[5] memory words) private returns(bytes memory code){",
        f'        code=vm.getDeployedCode("{artifact_name}");',
        f"        require(code.length=={item['length']}&&keccak256(code)=={item['keccak']},\"principal template\");",
        f'        bytes memory probe=vm.getDeployedCode("{artifact_name}");',
        "        require(keccak256(probe)==keccak256(code));",
        '        address scratch=address(uint160(uint256(keccak256("CLIMB_V4_LOCAL_PRINCIPAL_IMMUTABLE_PROBE"))));',
        "        require(scratch.code.length==0&&scratch.balance==0&&vm.getNonce(scratch)==0);",
    ]
    for i,offsets in enumerate(groups):
        for offset in offsets:
            lines.append(f"        _patchWord(probe,{offset},bytes32(uint256({i+1})));")
    lines.extend(["        vm.etch(scratch,probe);",
                  "        uint256[5] memory mappingByGroup;uint256 seen;",
                  "        uint256 group;"])
    for i,field in enumerate(fields):
        lines.extend([f'        group=_principalProbe(scratch,bytes4(keccak256("{field}()")));',
                      '        require(group<5&&(seen&(uint256(1)<<group))==0,"principal group collision");',
                      "        seen|=uint256(1)<<group;",
                      f"        mappingByGroup[group]={i};"])
    lines.extend(['        require(seen==31,"principal group coverage");',
                  '        vm.etch(scratch,hex"");'])
    for i,offsets in enumerate(groups):
        for offset in offsets:
            lines.append(f"        _patchWord(code,{offset},words[mappingByGroup[{i}]]);")
    lines.extend(["    }",
                  "    function _principalProbe(address scratch,bytes4 selector) private view returns(uint256){",
                  "        (bool ok,bytes memory data)=scratch.staticcall(abi.encodeWithSelector(selector));",
                  '        require(ok&&data.length==32,"principal probe getter");',
                  "        uint256 marker=abi.decode(data,(uint256));",
                  '        require(marker>=1&&marker<=5,"principal probe marker");',
                  "        return marker-1;",
                  "    }"])
    return "\n".join(lines)

def generate(controller_artifact,bootstrap_artifact,canonical_out):
    specs=[
        (controller_artifact,"controller",CONTROLLER_FIELDS,CONTROLLER_OFFSETS,
         "V4ConsentControllerSizeExperiment.generated.sol:V4ConsentControllerSizeExperiment"),
        (bootstrap_artifact,"bootstrap",BOOTSTRAP_FIELDS,BOOTSTRAP_OFFSETS,
         "V4SuccessorOwnerConsentBootstrap.generated.sol:V4SuccessorOwnerConsentBootstrapExperiment"),
        (canonical_out/"V4BurnAwareWitnessPolicyLocal.sol/V4BurnAwareWitnessPolicyLocal.json",
         "policy",("controller","policyHash"),None,"V4BurnAwareWitnessPolicyLocal.sol:V4BurnAwareWitnessPolicyLocal"),
        (canonical_out/"V4DaoAuthorizationLocal.sol/V4VoteSourceLocal.json",
         "electorate",("totalWeight","quorum","duration"),None,"V4DaoAuthorizationLocal.sol:V4VoteSourceLocal"),
        (canonical_out/"V4TransferGatedModularGenesisLocal.sol/V4TransferGatedModularGenesisLocal.json",
         "asset",("controllerHash","controller","marketing"),None,"V4TransferGatedModularGenesisLocal.sol:V4TransferGatedModularGenesisLocal"),
        (canonical_out/"V4CanonicalStakingLocal.sol/V4CanonicalStakeRewardsLocal.json",
         "stakeRewards",("token","control","controlHash","start"),None,"V4CanonicalStakingLocal.sol:V4CanonicalStakeRewardsLocal"),
        (canonical_out/"V4DistributionLocal.sol/V4DistributionLocal.json",
         "distribution",("token","control","start","controlHash","pool"),None,"V4DistributionLocal.sol:V4DistributionLocal"),
        (canonical_out/"V4GovernancePaymentLocal.sol/V4GovernancePaymentLocal.json",
         "governance",("token","control","controlHash","pool"),None,"V4GovernancePaymentLocal.sol:V4GovernancePaymentLocal"),
        (canonical_out/"V4GenesisLocalFixture.sol/V4ClosedReserveFixture.json",
         "closed",("token","reserveId"),None,"V4GenesisLocalFixture.sol:V4ClosedReserveFixture"),
        (canonical_out/"V4BoundVestingLocal.sol/V4BoundVestingLocal.json",
         "vesting",("token","control","controlHash","beneficiary","reserveId","start","allocation"),None,"V4BoundVestingLocal.sol:V4BoundVestingLocal"),
        (canonical_out/"V4BurnAwareLegacyReserveLocal.sol/V4BurnAwareLegacyReserveLocal.json",
         "legacyReserve",("token","controller","controllerHash","commitment"),None,"V4BurnAwareLegacyReserveLocal.sol:V4BurnAwareLegacyReserveLocal"),
        (canonical_out/"V4SharedEvidenceLocal.sol/V4SharedEvidenceLocal.json",
         "registry",("token","tokenHash","memberCount"),None,"V4SharedEvidenceLocal.sol:V4SharedEvidenceLocal"),
        (canonical_out/"V4CanonicalStakingLocal.sol/V4CanonicalStakePrincipalLocal.json",
         "principal",("token","tokenHash","start","control","controlHash"),None,"V4CanonicalStakingLocal.sol:V4CanonicalStakePrincipalLocal"),
        (canonical_out/"V4MilestoneLocal.sol/V4MilestoneLocal.json",
         "milestone",("controller","controllerHash","reviewer","perMilestoneCap"),None,"V4MilestoneLocal.sol:V4MilestoneLocal"),
        (canonical_out/"V4DaoAuthorizationLocal.sol/V4DaoAuthorizationLocal.json",
         "dao",("source","sourceHash","token","tokenHash","controller","controllerHash","perActionCap"),None,"V4DaoAuthorizationLocal.sol:V4DaoAuthorizationLocal"),
        (canonical_out/"V4BurnAwareWitnessAttestationLocal.sol/V4BurnAwareWitnessAttestationLocal.json",
         "attestation",("controller","reserve","asset","controllerHash","assetHash","reserveHash","commitment","contextHash","domainSeparator"),None,"V4BurnAwareWitnessAttestationLocal.sol:V4BurnAwareWitnessAttestationLocal")]
    items=[template(path,label,fields,offsets) for path,label,fields,offsets,_ in specs]
    stage=template(canonical_out/"V4TransferGatedModularBindingVerifierLocal.sol/V4TransferGatedModularBindingVerifierLocal.json",
                   "stage",(),())
    lines=[principal_helper(item,spec[4]) if item["label"]=="principal" else helper(item,spec[4])
           for item,spec in zip(items,specs)]
    lines.append("    bytes32 constant STAGE_RUNTIME_PIN="+stage["keccak"]+";")
    return "\n".join(lines),items+[stage]
