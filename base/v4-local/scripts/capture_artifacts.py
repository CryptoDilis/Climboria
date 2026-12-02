#!/usr/bin/env python3
"""Local compiler artifact evidence, not deployed bytecode or production attestation."""
import hashlib
import json
import pathlib
import re
import subprocess
import sys
from factory_pin_evidence import factory_runtime_hash, FACTORIES
from provenance_pin_evidence import check_provenance_pin, check_initcode, check_governed_factory_pin, check_witness_factory_pin

ROOT = pathlib.Path(__file__).resolve().parents[1]
CONTRACTS = {
    "V4FiveGenesisStageLocal.sol": ["FiveVaultGenesisFixture", "V4FiveGenesisStageLocal"],
    "V4FiveStageVerifierLocal.sol": ["V4FiveStageVerifierLocal"],
    "V4FiveSafeLocal.sol": ["V4FiveSafeLocal"],
    "V4BoundVestingLocal.sol": ["V4BoundVestingLocal"],
    "V4StakingLocal.sol": ["V4StakingPrincipalLocal", "V4StakingRewardsLocal"],
    "V4StakingSafeLocal.sol": ["V4StakingSafeLocal"],
    "V4RevocableLiquiditySafeLocal.sol": ["V4RevocableLiquiditySafeLocal"],
    "V4DonationAwareLiquiditySafeLocal.sol": ["V4DonationAwareLiquiditySafeLocal"],
    "V4ReviewedAtomicLiquiditySafeLocal.sol": ["V4ReviewedAtomicLiquiditySafeLocal"],
    "V4LiquidityLifecycleLocal.sol": ["V4LiquidityLifecycleLocal"],
    "V4LiquidityLockLocal.sol": ["V4LpLockLocal", "V4LpNoticeSafeLocal"],
    "V4LegacyDestinationLocal.sol": ["V4LegacyDestinationLocal"],
    "V4LegacyGovernedReserveLocal.sol": ["V4LegacyGovernedReserveLocal", "V4LegacyGovernedGenesisLocal"],
    "V4LegacyActivationSafeLocal.sol": ["V4LegacyActivationSafeLocal"],
    "V4LegacyDirectReserveLocal.sol": ["V4LegacyDirectReserveLocal", "V4LegacyGenesisCandidateLocal"],
    "V4ModularExactProvenanceLocal.sol": ["V4ModularExactProvenanceLocal"],
    "V4ModularBindingVerifierLocal.sol": ["V4ModularBindingVerifierLocal"],
    "V4ModularSafeLocal.sol": ["V4ModularSafeLocal"],
    "V4ModularProvenanceLocal.sol": ["V4ModularProvenanceLocal"],
    "V4BurnAwareSafeLocal.sol": ["V4BurnAwareSafeLocal"],
    "V4BurnAwareModularBindingVerifierLocal.sol": ["V4BurnAwareModularBindingVerifierLocal"],
    "V4BurnAwareWitnessAttestationLocal.sol": ["V4BurnAwareWitnessAttestationLocal"],
    "V4BurnAwareWitnessPolicyLocal.sol": ["V4BurnAwareWitnessPolicyLocal"],
    "V4BurnAwareWitnessPolicyFactoryLocal.sol": ["V4BurnAwareWitnessPolicyFactoryLocal"],
    "V4BurnAwareEpochWitnessVerifierLocal.sol": ["V4BurnAwareEpochWitnessVerifierLocal"],
    "V4ReplacementConsentLocal.sol": ["V4ReplacementConsentLocal"],
    "V4StagedGenesisAdmissionLocal.sol": ["V4StagedGenesisAdmissionLocal"],
    "V4AtomicGenesisBindingLocal.sol": ["V4AtomicGenesisBindingLocal"],
    "V4OwnerConsentBootstrapLocal.sol": ["V4OwnerConsentBootstrapLocal"],
    "V4CanonicalSafeBootstrapLocal.sol": ["V4CanonicalSafeBootstrapLocal"],
    "V4AtomicSafeBootstrapLocal.sol": ["V4AtomicSafeBootstrapLocal"],
    "V4TransferGatedSafeLocal.sol": ["V4TransferGatedSafeLocal"],
    "V4TransferGatedModularBindingVerifierLocal.sol": ["V4TransferGatedModularBindingVerifierLocal"],
    "V4TransferGatedModularGenesisLocal.sol": ["V4TransferGatedModularGenesisLocal"],
    "V4TransferGatedModularProvenanceLocal.sol": ["V4TransferGatedModularProvenanceLocal"],
    "V4BurnAwareModularGenesisLocal.sol": ["V4BurnAwareModularGenesisLocal"],
    "V4BurnAwareModularProvenanceLocal.sol": ["V4BurnAwareModularProvenanceLocal"],
    "V4BurnAwareLegacyReserveLocal.sol": ["V4BurnAwareLegacyReserveLocal"],
    "V4ModularBurnAwareLegacyFactoryLocal.sol": ["V4ModularBurnAwareLegacyFactoryLocal"],
    "V4SeparatedWitnessPolicyFactoryLocal.sol": ["V4SeparatedWitnessPolicyFactoryLocal"],
    "V4SeparatedWitnessPolicyLocal.sol": ["V4SeparatedWitnessPolicyLocal"],
    "V4SeparatedWitnessAttestationLocal.sol": ["V4SeparatedWitnessAttestationLocal"],
    "V4LegacyWitnessPolicyFactoryLocal.sol": ["V4LegacyWitnessPolicyFactoryLocal"],
    "V4LegacyWitnessPolicyLocal.sol": ["V4LegacyWitnessPolicyLocal"],
    "V4LegacyWitnessAttestationLocal.sol": ["V4LegacyWitnessAttestationLocal"],
    "V4SeparatedWitnessSafeLocal.sol": ["V4SeparatedWitnessSafeLocal"],
    "V4SeparatedEpochWitnessVerifierLocal.sol": ["V4SeparatedEpochWitnessVerifierLocal"],
    "V4EpochWitnessSafeLocal.sol": ["V4EpochWitnessSafeLocal"],
    "V4EpochWitnessVerifierLocal.sol": ["V4EpochWitnessVerifierLocal"],
    "V4WitnessEnforcedSafeLocal.sol": ["V4WitnessEnforcedSafeLocal"],
    "V4GovernedModularSafeLocal.sol": ["V4GovernedModularSafeLocal"],
    "V4GovernedModularBindingVerifierLocal.sol": ["V4GovernedModularBindingVerifierLocal"],
    "V4GovernedModularProvenanceLocal.sol": ["V4GovernedModularProvenanceLocal"],
    "V4GovernedModularGenesisLocal.sol": ["V4GovernedModularGenesisLocal"],
    "V4ModularGovernedLegacyFactoryLocal.sol": ["V4ModularGovernedLegacyFactoryLocal"],
    "V4ModularGenesisLocal.sol": ["V4ModularGenesisLocal"],
    "V4ModularFactoriesLocal.sol": ["V4ModularStakeFactoryLocal", "V4ModularDistributionFactoryLocal", "V4ModularGovernanceFactoryLocal", "V4ModularLegacyFactoryLocal"],
    "V4LegacyClaimLocal.sol": ["V4LegacyClaimLocal"],
    "V4AtomicLiquidityLocal.sol": ["V4MockPairLocal", "V4AtomicReceiptLockLocal", "V4AtomicLiquiditySafeLocal"],
    "V4CanonicalStakingLocal.sol": ["V4CanonicalStakePrincipalLocal", "V4CanonicalStakeRewardsLocal"],
    "V4GovernancePaymentLocal.sol": ["V4GovernancePaymentLocal"],
    "V4DistributionLocal.sol": ["V4DistributionLocal"],
    "V4GenesisLocalFixture.sol": ["V4ClosedReserveFixture"],
    "V4SharedEvidenceLocal.sol": ["V4SharedEvidenceLocal"],
    "V4MilestoneLocal.sol": ["V4MilestoneLocal"],
    "V4DaoAuthorizationLocal.sol": ["V4DaoAuthorizationLocal", "V4VoteSourceLocal"],
    "V4LocalEpochGuard.sol": ["V4LocalGuardBootstrap"],
    "Safe.sol": ["Safe"],
    "SafeProxy.sol": ["SafeProxy"],
}
PINS = {
    "openzeppelin-contracts": "dc44c9f1a4c3b10af99492eed84f83ed244203f6",
    "safe-contracts": "bf943f80fec5ac647159d26161446ac5d716a294",
}


def command(*args, cwd=ROOT):
    return subprocess.check_output(args, cwd=cwd, text=True).strip()


def canonical(obj):
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=True).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def bytecode(part):
    obj = part["object"]
    if not isinstance(obj, str) or not re.fullmatch(r"0x(?:[0-9a-fA-F]{2})+", obj):
        raise ValueError("empty or unlinked bytecode")
    raw = bytes.fromhex(obj[2:])
    return {"sha256": sha(raw), "bytes": len(raw),
            "linkReferences": part.get("linkReferences", {}),
            "immutableReferences": part.get("immutableReferences", {})}


def creation_keccak(part):
    # EIP-3860 permits more bytes than the runtime limit; do not reuse the
    # runtime-only hash helper. Exact unlinked compiler creation code only.
    obj = part["object"]
    if not isinstance(obj, str) or not re.fullmatch(r"0x(?:[0-9a-fA-F]{2})+", obj):
        raise ValueError("invalid creation bytecode")
    if part.get("linkReferences") or part.get("immutableReferences"):
        raise ValueError("unresolved creation bytecode")
    if not 0 < (len(obj)-2)//2 <= 49152:
        raise ValueError("creation bytecode size")
    h = command("cast", "keccak", obj)
    if not re.fullmatch(r"0x[0-9a-f]{64}", h) or h == "0x"+"0"*64:
        raise ValueError("invalid creation Keccak")
    return h


def capture():
    deps = {}
    for name, expected in PINS.items():
        path = ROOT / "lib" / name
        actual = command("git", "rev-parse", "HEAD", cwd=path)
        if actual != expected or command("git", "status", "--porcelain", "--untracked-files=all", cwd=path):
            raise ValueError("dependency checkout mismatch: " + name)
        deps[name] = actual
    contracts = {}
    for source, names in CONTRACTS.items():
        for name in names:
            path = ROOT / "out" / source / (name + ".json")
            artifact = json.loads(path.read_text())
            meta = artifact["metadata"]
            if isinstance(meta, str):
                meta = json.loads(meta)
            settings = meta["settings"]
            if not meta["compiler"]["version"].startswith("0.8.19+"):
                raise ValueError("wrong compiler: " + name)
            if settings["evmVersion"] != "london" or settings["optimizer"] != {"enabled": True, "runs": 200}:
                raise ValueError("wrong build settings: " + name)
            creation = bytecode(artifact["bytecode"])
            runtime = bytecode(artifact["deployedBytecode"])
            if creation["bytes"] > 49152 or runtime["bytes"] > 24576:
                raise ValueError("size exceeded: " + name)
            if name in ("V4TransferGatedSafeLocal", "V4CanonicalSafeBootstrapLocal", "V4AtomicSafeBootstrapLocal", "SafeProxy", "Safe", "V4LocalGuardBootstrap"):
                creation["keccak256"] = creation_keccak(artifact["bytecode"])
                print("BOOTSTRAP_CREATION_PIN_CANDIDATE", name, creation["bytes"], creation["keccak256"])
            if name in ("SafeProxy", "Safe", "V4LocalGuardBootstrap"):
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("BOOTSTRAP_RUNTIME_PIN_CANDIDATE", name, runtime["bytes"], runtime["keccak256"])
            if source == "V4ModularFactoriesLocal.sol" and name in FACTORIES:
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
            if name == "V4ModularBurnAwareLegacyFactoryLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("BURN_AWARE_LEGACY_FACTORY_RUNTIME_HASH", runtime["keccak256"])
                check_governed_factory_pin(runtime["keccak256"], (ROOT / "src/V4BurnAwareModularGenesisLocal.sol").read_text())
            if name == "V4TransferGatedModularProvenanceLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("TRANSFER_GATED_PROVENANCE_RUNTIME_HASH", runtime["keccak256"])
                check_provenance_pin(runtime["keccak256"], (ROOT / "src/V4TransferGatedModularBindingVerifierLocal.sol").read_text())
            if name == "V4BurnAwareModularProvenanceLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("BURN_AWARE_PROVENANCE_RUNTIME_HASH", runtime["keccak256"])
                check_provenance_pin(runtime["keccak256"], (ROOT / "src/V4BurnAwareModularBindingVerifierLocal.sol").read_text())
            if name == "V4BurnAwareWitnessPolicyFactoryLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("BURN_AWARE_WITNESS_FACTORY_RUNTIME_HASH", runtime["keccak256"])
                check_witness_factory_pin(runtime["keccak256"], (ROOT / "src/V4BurnAwareSafeLocal.sol").read_text())
            if name == "V4SeparatedWitnessPolicyFactoryLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("SEPARATED_WITNESS_FACTORY_RUNTIME_HASH", runtime["keccak256"])
                check_witness_factory_pin(runtime["keccak256"], (ROOT / "src/V4SeparatedWitnessSafeLocal.sol").read_text())
            if name == "V4LegacyWitnessPolicyFactoryLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("WITNESS_POLICY_FACTORY_RUNTIME_HASH", runtime["keccak256"])
                check_witness_factory_pin(runtime["keccak256"], (ROOT / "src/V4WitnessEnforcedSafeLocal.sol").read_text())
                check_witness_factory_pin(runtime["keccak256"], (ROOT / "src/V4EpochWitnessSafeLocal.sol").read_text())
            if name == "V4ModularGovernedLegacyFactoryLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                check_governed_factory_pin(runtime["keccak256"], (ROOT / "src/V4GovernedModularGenesisLocal.sol").read_text())
            if name == "V4GovernedModularProvenanceLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                print("GOVERNED_PROVENANCE_RUNTIME_HASH", runtime["keccak256"])
                check_provenance_pin(runtime["keccak256"], (ROOT / "src/V4GovernedModularBindingVerifierLocal.sol").read_text())
            if name == "V4ModularExactProvenanceLocal":
                runtime["keccak256"] = factory_runtime_hash(artifact["deployedBytecode"])
                check_provenance_pin(runtime["keccak256"],
                    (ROOT / "src/V4ModularBindingVerifierLocal.sol").read_text())
            # EIP-3860 covers creation bytecode plus ABI-encoded constructor arguments.
            if name in ("V4ModularSafeLocal", "V4ModularExactProvenanceLocal", "V4ModularGenesisLocal", "V4GovernedModularGenesisLocal", "V4LegacyActivationSafeLocal", "V4LegacyGovernedGenesisLocal", "V4LegacyGovernedReserveLocal", "V4GovernedModularProvenanceLocal", "V4GovernedModularSafeLocal", "V4LegacyWitnessAttestationLocal", "V4LegacyWitnessPolicyLocal", "V4WitnessEnforcedSafeLocal", "V4EpochWitnessSafeLocal", "V4EpochWitnessVerifierLocal", "V4SeparatedWitnessPolicyFactoryLocal", "V4SeparatedWitnessPolicyLocal", "V4SeparatedWitnessAttestationLocal", "V4SeparatedWitnessSafeLocal", "V4SeparatedEpochWitnessVerifierLocal", "V4BurnAwareLegacyReserveLocal", "V4ModularBurnAwareLegacyFactoryLocal", "V4BurnAwareModularGenesisLocal", "V4BurnAwareModularProvenanceLocal", "V4BurnAwareModularBindingVerifierLocal", "V4BurnAwareWitnessAttestationLocal", "V4BurnAwareWitnessPolicyLocal", "V4BurnAwareWitnessPolicyFactoryLocal", "V4BurnAwareEpochWitnessVerifierLocal", "V4BurnAwareSafeLocal", "V4LiquidityLifecycleLocal", "V4ReviewedAtomicLiquiditySafeLocal", "V4DonationAwareLiquiditySafeLocal", "V4RevocableLiquiditySafeLocal", "V4TransferGatedModularGenesisLocal", "V4TransferGatedModularProvenanceLocal", "V4TransferGatedSafeLocal", "V4TransferGatedModularBindingVerifierLocal", "V4AtomicSafeBootstrapLocal", "V4CanonicalSafeBootstrapLocal", "V4OwnerConsentBootstrapLocal", "V4AtomicGenesisBindingLocal", "V4StagedGenesisAdmissionLocal", "V4ReplacementConsentLocal"):
                creation["initcodeBytesWithArgs"] = check_initcode(name, creation["bytes"])
            contracts[source + ":" + name] = {
                "creation": creation, "runtimeTemplate": runtime,
                "metadataSha256": sha(canonical(meta)),
                "abiSha256": sha(canonical(artifact["abi"])),
                "compiler": meta["compiler"]["version"],
                "sourceHashes": {k: v["keccak256"] for k, v in meta["sources"].items()},
                "settings": settings,
            }
    # Fail closed if either clean build disagrees with the installed bootstrap pins.
    source = (ROOT / "src/V4CanonicalSafeBootstrapLocal.sol").read_text()
    consent_source = (ROOT / "src/V4OwnerConsentBootstrapLocal.sol").read_text()
    checks = {
        "GUARD_CREATION_HASH": contracts["V4TransferGatedSafeLocal.sol:V4TransferGatedSafeLocal"]["creation"]["keccak256"],
        "SINGLETON_RUNTIME_HASH": contracts["Safe.sol:Safe"]["runtimeTemplate"]["keccak256"],
        "PROXY_RUNTIME_HASH": contracts["SafeProxy.sol:SafeProxy"]["runtimeTemplate"]["keccak256"],
        "INSTALLER_RUNTIME_HASH": contracts["V4LocalEpochGuard.sol:V4LocalGuardBootstrap"]["runtimeTemplate"]["keccak256"],
    }
    for name, actual in checks.items():
        if re.findall(r"bytes32 public constant " + name + r" = (0x[0-9a-f]{64});", source) != [actual] or re.findall(r"bytes32 public constant " + name + r" = (0x[0-9a-f]{64});", consent_source) != [actual]:
            raise ValueError("canonical bootstrap pin mismatch: " + name)
    for name, actual in {
        "GUARD_CREATION_BYTES": contracts["V4TransferGatedSafeLocal.sol:V4TransferGatedSafeLocal"]["creation"]["bytes"],
        "GUARD_ARGS_BYTES": contracts["V4TransferGatedSafeLocal.sol:V4TransferGatedSafeLocal"]["creation"]["initcodeBytesWithArgs"] - contracts["V4TransferGatedSafeLocal.sol:V4TransferGatedSafeLocal"]["creation"]["bytes"],
    }.items():
        if re.findall(r"uint256 public constant " + name + r" = ([0-9]+);", source) != [str(actual)] or re.findall(r"uint256 public constant " + name + r" = ([0-9]+);", consent_source) != [str(actual)]:
            raise ValueError("canonical bootstrap length mismatch: " + name)
    return {
        "schema": "climb-v4-local-artifacts-v1",
        "releaseStatus": "TESTNET_NO_GO_MAINNET_NO_GO",
        "commit": command("git", "rev-parse", "HEAD"),
        "foundry": command("forge", "--version"),
        "foundryConfigSha256": sha((ROOT / "foundry.toml").read_bytes()),
        "dependencies": deps,
        "contracts": contracts,
    }


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: capture_artifacts.py OUTPUT.json")
    result = capture()
    pathlib.Path(sys.argv[1]).write_bytes(canonical(result) + b"\n")
    print("Captured", len(result["contracts"]), "local compiler artifacts")


if __name__ == "__main__":
    main()
