import unittest
from provenance_pin_evidence import check_provenance_pin, check_initcode, ARGS_BYTES


class ProvenancePinTests(unittest.TestCase):
    def test_exact_unique_pin_required(self):
        pin="0x"+"a"*64
        source="bytes32 public constant PROVENANCE_RUNTIME_HASH = "+pin+";"
        self.assertEqual(check_provenance_pin(pin,source),pin)
        for wrong in ("",source+source,source.replace(pin,"0x"+"b"*64)):
            with self.assertRaises(ValueError):
                check_provenance_pin(pin,wrong)

    def test_constructor_argument_inclusive_size_boundaries(self):
        for name,args in ARGS_BYTES.items():
            self.assertEqual(check_initcode(name,49152-args),49152)
            with self.assertRaises(ValueError):
                check_initcode(name,49153-args)
            with self.assertRaises(ValueError):
                check_initcode(name,False)
