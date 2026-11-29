import copy
import sqlite3
import tempfile
import unittest
from pathlib import Path
from legacy_ledger import initialize, reserve, encode
from legacy_manifest_gate import eligibility_commitment, checkpoint, read_snapshot, reconcile, build_reconciled
from test_legacy_ledger import config, record, h
from test_legacy_manifest import fixture


class ManifestGateTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/"ledger.db"
        self.doc=fixture()
        self.cfg=config()
        self.cfg["sourceDomain"]=self.doc["sourceDomain"]
        self.cfg["eligibilityCommitment"]=eligibility_commitment(self.doc,self.cfg)
        initialize(self.path,self.cfg)
        self.records=[]
        for n,row in enumerate(self.doc["records"],1):
            r=record(n,row["amountRaw"])
            r.update({k:v for k,v in self.cfg.items() if k!="budgetRaw"})
            r.update(sourceId=row["sourceId"],destination=row["destination"],acquiredSlot=row["acquiredSlot"],
                     evidenceCommitment=row["destinationEvidence"])
            self.records.append(r)
        self.expected=checkpoint(self.cfg,self.records)

    def populate(self):
        for r in self.records:
            reserve(self.path,r)

    def test_exact_reconciliation_and_proof_output_no_go(self):
        self.populate()
        r=build_reconciled(self.doc,self.path,self.expected)
        self.assertFalse(r["authorization"])
        self.assertEqual(r["status"],"SYNTHETIC_RECONCILED_PROOFS_NO_GO")
        self.assertEqual(r["budgetRaw"],100)
        self.assertEqual(r["instance"],"0x"+self.cfg["claimContract"])
        self.assertEqual(len(r["claims"]),2)

    def test_order_independence(self):
        self.populate()
        other=copy.deepcopy(self.doc)
        other["records"].reverse()
        self.assertEqual(reconcile(self.doc,self.path,self.expected),reconcile(other,self.path,self.expected))

    def test_missing_reservation_and_stale_backup(self):
        reserve(self.path,self.records[0])
        stale=checkpoint(*read_snapshot(self.path))
        with self.assertRaises(ValueError):
            reconcile(self.doc,self.path,self.expected)
        with self.assertRaises(ValueError):
            reconcile(self.doc,self.path,stale)
        reserve(self.path,self.records[1])
        with self.assertRaises(ValueError):
            reconcile(self.doc,self.path,stale)
        reconcile(self.doc,self.path,self.expected)

    def test_final_destination_evidence_is_not_circular(self):
        self.populate()
        other=copy.deepcopy(self.doc)
        other["records"][0]["destinationEvidence"]=h(999)
        self.assertEqual(eligibility_commitment(other,self.cfg),self.cfg["eligibilityCommitment"])
        with self.assertRaises(ValueError):
            reconcile(other,self.path,self.expected)

    def test_pre_signature_terms_and_evidence_cannot_change(self):
        self.populate()
        for field,value in (("destination",h(999,40)),("acquiredSlot",98),
                            ("purchaseEvidence",h(999)),("ownershipEvidence",h(999))):
            other=copy.deepcopy(self.doc)
            other["records"][0][field]=value
            with self.assertRaises(ValueError):
                reconcile(other,self.path,self.expected)
        for field in ("snapshotEvidence","cutoffEvidence"):
            other=copy.deepcopy(self.doc)
            other[field]=h(999)
            with self.assertRaises(ValueError):
                reconcile(other,self.path,self.expected)

    def test_index_mismatch_denied(self):
        self.populate()
        with sqlite3.connect(self.path) as c:
            c.execute("UPDATE reservations SET amount=amount+1 WHERE source_id=?",(self.records[0]["sourceId"],))
        with self.assertRaises(ValueError):
            reconcile(self.doc,self.path,self.expected)

    def test_substituted_database_context_denied(self):
        self.populate()
        cfg=dict(self.cfg,campaign=h(999))
        alt=self.path.with_name("alt.db")
        initialize(alt,cfg)
        for row in self.records:
            reserve(alt,dict(row,campaign=cfg["campaign"]))
        with self.assertRaises(ValueError):
            reconcile(self.doc,alt,self.expected)
        with self.assertRaises(ValueError):
            reconcile(self.doc,alt,checkpoint(*read_snapshot(alt)))

    def test_wrong_record_even_with_recomputed_checkpoint(self):
        changed=dict(self.records[0],destination=h(999,40))
        reserve(self.path,changed)
        reserve(self.path,self.records[1])
        with self.assertRaises(ValueError):
            reconcile(self.doc,self.path,checkpoint(*read_snapshot(self.path)))

    def test_missing_database_never_created(self):
        missing=self.path.with_name("missing.db")
        with self.assertRaises(sqlite3.OperationalError):
            reconcile(self.doc,missing,self.expected)
        self.assertFalse(missing.exists())


if __name__=="__main__":
    unittest.main()
