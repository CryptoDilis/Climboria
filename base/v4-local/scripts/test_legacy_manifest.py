import copy
import json
import unittest
from validate_legacy_manifest import MAX_ALLOCATION, SCHEMA, parse, source_id, validate


def word(n, width=64):
    return format(n, "0" + str(width) + "x")


def fixture():
    domain = word(7)
    def row(n, amount):
        owner = word(n)
        return dict(sourceOwner=owner, sourceId=source_id(domain, owner),
                    acquiredSlot=100, destination=word(n, 40), amountRaw=amount,
                    purchaseEvidence=word(n+10), ownershipEvidence=word(n+20),
                    destinationEvidence=word(n+30))
    return dict(schema=SCHEMA, sourceDomain=domain, cutoffSlot=100,
                cutoffEvidence=word(90), snapshotEvidence=word(91),
                budgetRaw=100, records=[row(1, 60), row(2, 40)])


class ManifestTests(unittest.TestCase):
    def test_valid_structure_never_authorizes(self):
        r = validate(fixture())
        self.assertEqual(r["totalRaw"], 100)
        self.assertFalse(r["authorization"])
        self.assertEqual(len(r["manifestSha256"]), 64)

    def test_order_independent_commitment(self):
        a = fixture()
        b = copy.deepcopy(a)
        b["records"].reverse()
        self.assertEqual(validate(a), validate(b))

    def test_commitment_binds_destination_and_evidence(self):
        a = fixture()
        b = copy.deepcopy(a)
        b["records"][0]["destination"] = word(12, 40)
        self.assertNotEqual(validate(a), validate(b))
        b = copy.deepcopy(a)
        b["snapshotEvidence"] = word(123)
        self.assertNotEqual(validate(a), validate(b))

    def test_duplicate_owner_with_alternate_destination(self):
        a = fixture()
        a["records"][1]["sourceOwner"] = a["records"][0]["sourceOwner"]
        a["records"][1]["sourceId"] = a["records"][0]["sourceId"]
        with self.assertRaises(ValueError):
            validate(a)

    def test_forged_source_id(self):
        a = fixture()
        a["records"][0]["sourceId"] = word(42)
        with self.assertRaises(ValueError):
            validate(a)

    def test_cutoff_boundary(self):
        a = fixture()
        validate(a)
        for bad in (101, 0, -1, True, 99.0):
            a["records"][0]["acquiredSlot"] = bad
            with self.assertRaises(ValueError):
                validate(a)

    def test_over_and_under_committed_budget(self):
        for amount in (39, 41):
            a = fixture()
            a["records"][1]["amountRaw"] = amount
            with self.assertRaises(ValueError):
                validate(a)

    def test_maximum_cap(self):
        a = fixture()
        a["budgetRaw"] = MAX_ALLOCATION
        a["records"][0]["amountRaw"] = MAX_ALLOCATION - 40
        self.assertEqual(validate(a)["unassignedCanonicalCapRaw"], 0)
        a["budgetRaw"] += 1
        a["records"][0]["amountRaw"] += 1
        with self.assertRaises(ValueError):
            validate(a)

    def test_raw_integer_only(self):
        for bad in (True, 0, -1, "60", 60.0):
            a = fixture()
            a["records"][0]["amountRaw"] = bad
            with self.assertRaises(ValueError):
                validate(a)

    def test_missing_zero_or_noncanonical_evidence(self):
        for bad in ("0"*64, "A"*64, "x", None):
            a = fixture()
            a["records"][0]["purchaseEvidence"] = bad
            with self.assertRaises(ValueError):
                validate(a)
        a = fixture()
        del a["records"][0]["destinationEvidence"]
        with self.assertRaises(ValueError):
            validate(a)

    def test_unknown_fields_and_non_synthetic_schema(self):
        a = fixture()
        a["approved"] = True
        with self.assertRaises(ValueError):
            validate(a)
        a = fixture()
        a["schema"] = "production"
        with self.assertRaises(ValueError):
            validate(a)

    def test_duplicate_json_keys_and_nonfinite_rejected(self):
        for data in (b'{"a":1,"a":2}', b'{"a":NaN}', b'{"a":{"b":1,"b":2}}'):
            with self.assertRaises(ValueError):
                parse(data)
        self.assertEqual(validate(parse(json.dumps(fixture()).encode())), validate(fixture()))

    def test_empty_and_zero_destination(self):
        a = fixture()
        a["records"] = []
        with self.assertRaises(ValueError):
            validate(a)
        a = fixture()
        a["records"][0]["destination"] = "0"*40
        with self.assertRaises(ValueError):
            validate(a)


if __name__ == "__main__":
    unittest.main()
