import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import legacy_witness

ROOT = pathlib.Path(__file__).resolve().parent


class SingleSnapshotTests(unittest.TestCase):
    def test_witness_build_reconciles_exactly_once(self):
        cert = {"sourceDomain":"d","campaign":"c","eligibilityCommitment":"e",
                "claimContract":"r","asset":"a","cutoff":"100","budgetRaw":"100",
                "reservationCheckpoint":"p","manifest":"m"}
        cfg = {k:cert[k] for k in ("sourceDomain","campaign","eligibilityCommitment","claimContract","asset")}
        cfg.update(cutoff=100,budgetRaw=100)
        preflight = {"manifestSha256":"m"}
        doc = {"synthetic":True}
        with patch.object(legacy_witness,"reconcile",return_value=(cfg,preflight)) as reconcile, \
             patch.object(legacy_witness,"build_from_reconciled",return_value={"authorization":False}) as build:
            self.assertIs(legacy_witness.build("ledger",{"cert":cert,"doc":doc})["authorization"],False)
            reconcile.assert_called_once_with(doc,"ledger","p")
            build.assert_called_once_with(doc,cfg,preflight,"p")

    def test_raw_input_limits_reject_whitespace_padding_before_init(self):
        with tempfile.TemporaryDirectory() as d:
            for script,limit in (("legacy_ledger.py",65536),("legacy_witness.py",1048576)):
                path=pathlib.Path(d)/script
                result=subprocess.run([sys.executable,str(ROOT/script),"init",str(path)],
                    input=b"{}"+b" "*(limit+1),capture_output=True,timeout=15)
                self.assertNotEqual(result.returncode,0)
                self.assertFalse(path.exists())

    def test_witness_exact_byte_boundary_and_missing_trailing_payload(self):
        with tempfile.TemporaryDirectory() as d:
            for n,ok in ((1048576,True),(1048577,False)):
                path=pathlib.Path(d)/str(n)
                result=subprocess.run([sys.executable,str(ROOT/"legacy_witness.py"),"init",str(path)],
                    input=b"{}"+b" "*(n-2),capture_output=True,timeout=15)
                self.assertEqual(result.returncode==0,ok)
                self.assertEqual(path.exists(),ok)
            path=pathlib.Path(d)/"trailing"
            result=subprocess.run([sys.executable,str(ROOT/"legacy_witness.py"),"init",str(path)],
                input=b"{}"+b" "*1048576+b"{}",capture_output=True,timeout=15)
            self.assertNotEqual(result.returncode,0)
            self.assertFalse(path.exists())
