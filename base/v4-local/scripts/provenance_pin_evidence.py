"""Local provenance runtime pin and static constructor argument size gates."""
import re

ARGS_BYTES = {"V4ModularSafeLocal":128, "V4ModularExactProvenanceLocal":32,
              "V4ModularGenesisLocal":512, "V4GovernedModularGenesisLocal":512,
              "V4LegacyActivationSafeLocal":64, "V4LegacyGovernedGenesisLocal":64,
              "V4LegacyGovernedReserveLocal":64, "V4GovernedModularProvenanceLocal":32, "V4GovernedModularSafeLocal":128, "V4LegacyWitnessAttestationLocal":256, "V4LegacyWitnessPolicyLocal":64, "V4WitnessEnforcedSafeLocal":384, "V4EpochWitnessSafeLocal":384, "V4EpochWitnessVerifierLocal":0, "V4SeparatedWitnessPolicyFactoryLocal":0, "V4SeparatedWitnessPolicyLocal":64, "V4SeparatedWitnessAttestationLocal":256, "V4SeparatedWitnessSafeLocal":384, "V4SeparatedEpochWitnessVerifierLocal":0, "V4BurnAwareLegacyReserveLocal":64, "V4ModularBurnAwareLegacyFactoryLocal":0, "V4BurnAwareModularGenesisLocal":512, "V4BurnAwareModularProvenanceLocal":32, "V4BurnAwareModularBindingVerifierLocal":0, "V4BurnAwareWitnessAttestationLocal":256, "V4BurnAwareWitnessPolicyLocal":64, "V4BurnAwareWitnessPolicyFactoryLocal":0, "V4BurnAwareEpochWitnessVerifierLocal":0, "V4BurnAwareSafeLocal":384, "V4LiquidityLifecycleLocal":64, "V4ReviewedAtomicLiquiditySafeLocal":192, "V4DonationAwareLiquiditySafeLocal":192, "V4RevocableLiquiditySafeLocal":192, "V4TransferGatedModularGenesisLocal":512, "V4TransferGatedModularProvenanceLocal":32, "V4TransferGatedSafeLocal":384, "V4TransferGatedModularBindingVerifierLocal":0, "V4AtomicSafeBootstrapLocal":32, "V4CanonicalSafeBootstrapLocal":32, "V4OwnerConsentBootstrapLocal":4320, "V4AtomicGenesisBindingLocal":0, "V4StagedGenesisAdmissionLocal":0, "V4ReplacementConsentLocal":0}


def check_provenance_pin(actual, source):
    pins = re.findall(r"bytes32 public constant PROVENANCE_RUNTIME_HASH = (0x[0-9a-f]{64});", source)
    if len(pins)!=1 or pins[0]!=actual:
        raise ValueError("fixed provenance runtime mismatch")
    return actual


def check_initcode(name, creation_bytes):
    if type(creation_bytes) is not int or creation_bytes<=0:
        raise ValueError("invalid creation size")
    total=creation_bytes+ARGS_BYTES[name]
    if total>49152:
        raise ValueError("initcode including constructor arguments exceeds EIP-3860: "+name)
    return total


def check_governed_factory_pin(actual, source):
    pins = re.findall(r"bytes32 public constant governedFactoryHash = (0x[0-9a-f]{64});", source)
    if len(pins)!=1 or pins[0]!=actual:
        raise ValueError("fixed governed factory runtime mismatch")
    return actual


def check_witness_factory_pin(actual, source):
    pins = re.findall(r"bytes32 public constant WITNESS_FACTORY_RUNTIME_HASH = (0x[0-9a-f]{64});", source)
    if len(pins)!=1 or pins[0]!=actual:
        raise ValueError("fixed witness factory runtime mismatch")
    return actual
