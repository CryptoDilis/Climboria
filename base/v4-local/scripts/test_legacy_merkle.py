import copy
import unittest
from build_legacy_merkle import build, verify, keccak, EMPTY_KECCAK
from test_legacy_manifest import fixture, word
from validate_legacy_manifest import source_id

INSTANCE = word(0x10001, 40)
ASSET = word(0x10002, 40)
ROOT = "0x19fed27bd1bfdc4ac232ebfa4a3b60cdbcdf96fc0536377b3bc24002c5731822"
MANIFEST = "0x1adfebe2dfc82d43916acc8a7e612fb1af956953856e669b5035fd805b7f8c15"


def raw(s):
    return bytes.fromhex(s[2:])


class MerkleTests(unittest.TestCase):
    def test_independent_known_vector(self):
        self.assertEqual(keccak(b"").hex(), EMPTY_KECCAK)
        r = build(fixture(), INSTANCE, ASSET)
        self.assertEqual(r["root"], ROOT)
        self.assertEqual(r["manifest"], MANIFEST)
        self.assertFalse(r["authorization"])
        self.assertEqual(r["claims"][0]["leaf"], "0x58940c22f259eff7865583c7f073d3776b8664b0c7065626b7b83e558959a1d7")
        self.assertEqual(r["claims"][1]["leaf"], "0x3af1d1d48b17418b35d531f137dad3acb3ea88d0c15cc43280c29f32567d66cf")

    def test_order_and_domain_binding(self):
        doc = fixture()
        original = build(doc, INSTANCE, ASSET)
        doc["records"].reverse()
        self.assertEqual(original, build(doc, INSTANCE, ASSET))
        self.assertNotEqual(original["root"], build(doc, word(0x10003, 40), ASSET)["root"])
        self.assertNotEqual(original["root"], build(doc, INSTANCE, word(0x10004, 40))["root"])
        doc["cutoffSlot"] += 1
        self.assertNotEqual(original["root"], build(doc, INSTANCE, ASSET)["root"])

    def test_single_and_odd_tree(self):
        doc = fixture()
        doc["records"] = doc["records"][:1]
        doc["budgetRaw"] = 60
        r = build(doc, INSTANCE, ASSET)
        self.assertEqual(r["root"], r["claims"][0]["leaf"])
        self.assertEqual(r["claims"][0]["proof"], [])
        doc = fixture()
        row = copy.deepcopy(doc["records"][0])
        row.update(sourceOwner=word(3), sourceId=source_id(doc["sourceDomain"], word(3)), destination=word(3,40), amountRaw=5)
        doc["records"].append(row)
        doc["budgetRaw"] += 5
        r = build(doc, INSTANCE, ASSET)
        self.assertEqual(sorted(len(c["proof"]) for c in r["claims"]), [1,2,2])
        for c in r["claims"]:
            self.assertTrue(verify(raw(c["leaf"]), [raw(p) for p in c["proof"]], raw(r["root"])))

    def test_tampered_leaf_and_proof(self):
        r = build(fixture(), INSTANCE, ASSET)
        c = r["claims"][0]
        self.assertFalse(verify(bytes(32), [raw(p) for p in c["proof"]], raw(r["root"])))
        self.assertFalse(verify(raw(c["leaf"]), [bytes(32)], raw(r["root"])))

    def test_invalid_manifest_or_destination(self):
        doc = fixture()
        doc["records"][0]["amountRaw"] += 1
        with self.assertRaises(ValueError):
            build(doc, INSTANCE, ASSET)
        doc = fixture()
        doc["records"][0]["destination"] = INSTANCE
        with self.assertRaises(ValueError):
            build(doc, INSTANCE, ASSET)
        with self.assertRaises(ValueError):
            build(fixture(), ASSET, ASSET)


if __name__ == "__main__":
    unittest.main()
