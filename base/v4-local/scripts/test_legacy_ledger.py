import concurrent.futures
import sqlite3
import tempfile
import unittest
from pathlib import Path
from legacy_ledger import initialize, reserve


def h(n, width=64):
    return format(n, "0"+str(width)+"x")


def config():
    return dict(campaign=h(1), sourceDomain=h(2), snapshotBlockhash=h(3),
                eligibilityCommitment=h(4), destinationVerifier=h(5,40), claimContract=h(6,40),
                asset=h(7,40), cutoff=100, budgetRaw=100)


def record(n=1, amount=40):
    x=config()
    del x["budgetRaw"]
    return dict(x, sourceId=h(n+10), nonce=h(n+20), destination=h(n+30,40),
                amountRaw=amount, acquiredSlot=99, issuedAt=1000, expiresAt=1300,
                verifiedAt=1001, evidenceCommitment=h(n+40), sourceAuthorizationDigest=h(n+50),
                destinationDigest=h(n+60))


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/"ledger.db"
        initialize(self.path, config())

    def test_restart_and_duplicate_source(self):
        self.assertEqual(reserve(self.path,record())["reservedRaw"],40)
        with self.assertRaises(sqlite3.IntegrityError):
            reserve(self.path,dict(record(2),sourceId=record()["sourceId"]))
        self.assertEqual(reserve(self.path,record(2))["reservedRaw"],80)

    def test_nonce_and_evidence_reuse(self):
        reserve(self.path,record())
        for field in ("nonce","evidenceCommitment"):
            with self.assertRaises(sqlite3.IntegrityError):
                reserve(self.path,dict(record(2),**{field:record()[field]}))
        self.assertEqual(reserve(self.path,record(2))["reservedRaw"],80)

    def test_budget_and_context(self):
        reserve(self.path,record(1,60))
        with self.assertRaises(ValueError):
            reserve(self.path,record(2,41))
        for field in ("campaign","sourceDomain","snapshotBlockhash","eligibilityCommitment",
                      "claimContract","destinationVerifier","asset"):
            with self.assertRaises(ValueError):
                reserve(self.path,dict(record(2),**{field:h(99,len(record()[field]))}))
        self.assertEqual(reserve(self.path,record(2,40))["reservedRaw"],100)

    def test_concurrent_duplicate(self):
        def attempt(_):
            try:
                reserve(self.path,record())
                return True
            except sqlite3.IntegrityError:
                return False
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(sum(pool.map(attempt,range(4))),1)
        self.assertEqual(reserve(self.path,record(2))["reservedRaw"],80)

    def test_concurrent_budget(self):
        def attempt(n):
            try:
                reserve(self.path,record(n,60))
                return True
            except ValueError:
                return False
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            self.assertEqual(sum(pool.map(attempt,range(1,5))),1)
        self.assertEqual(reserve(self.path,record(5,40))["reservedRaw"],100)

    def test_missing_database_and_reinitialize_denied(self):
        with self.assertRaises(FileExistsError):
            initialize(self.path,config())
        missing=self.path.with_name("missing.db")
        with self.assertRaises(sqlite3.OperationalError):
            reserve(missing,record())
        self.assertFalse(missing.exists())

    def test_invalid_terms_do_not_reserve(self):
        for change in ({"verifiedAt":1300},{"acquiredSlot":101},{"amountRaw":True},
                       {"destination":config()["asset"]},{"evidenceCommitment":"0"*64}):
            with self.assertRaises(ValueError):
                reserve(self.path,dict(record(),**change))
        self.assertFalse(reserve(self.path,record())["authorization"])

    def test_database_abort_rolls_back(self):
        with sqlite3.connect(self.path) as c:
            c.execute("CREATE TRIGGER fail_insert AFTER INSERT ON reservations BEGIN SELECT RAISE(ABORT,'synthetic'); END")
        with self.assertRaises(sqlite3.IntegrityError):
            reserve(self.path,record())
        with sqlite3.connect(self.path) as c:
            self.assertEqual(c.execute("SELECT COUNT(*) FROM reservations").fetchone()[0],0)
            c.execute("DROP TRIGGER fail_insert")
        self.assertEqual(reserve(self.path,record())["reservedRaw"],40)


if __name__=="__main__":
    unittest.main()
