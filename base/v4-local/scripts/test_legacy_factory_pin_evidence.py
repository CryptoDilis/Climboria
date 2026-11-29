import copy
import subprocess
import unittest
from factory_pin_evidence import FACTORIES, SOURCE, RELEASE, PINS, candidate, factory_runtime_hash, verify_compiled_pins


def fixture():
    return {"schema":"climb-v4-local-artifacts-v1", "releaseStatus":RELEASE,
            "commit":"a"*40, "dependencies":dict(PINS), "foundry":"forge Version: 1.5.0",
            "foundryConfigSha256":"b"*64,
            "contracts":{SOURCE+n:{"compiler":"0.8.19+commit.7dd6d404",
                "settings":{"evmVersion":"london","optimizer":{"enabled":True,"runs":200}},
                "metadataSha256":"c"*64,"runtimeTemplate":{"bytes":100+i,"sha256":"d"*64,
                "keccak256":"0x"+format(i+1,"064x"),"linkReferences":{},"immutableReferences":{}}}
                for i,n in enumerate(FACTORIES)}}


class FactoryPinTests(unittest.TestCase):
    def test_ordered_no_go_candidate(self):
        a=fixture();r=candidate(a,copy.deepcopy(a),a["commit"])
        self.assertIs(r["authorization"],False)
        self.assertEqual([x["name"] for x in r["factories"]],list(FACTORIES))
        self.assertEqual([x["index"] for x in r["factories"]],list(range(4)))

    def test_mismatched_build_or_commit(self):
        a=fixture();b=copy.deepcopy(a);b["foundry"]="other"
        with self.assertRaises(ValueError):candidate(a,b,a["commit"])
        with self.assertRaises(ValueError):candidate(a,a,"f"*40)

    def test_wrong_dependencies_or_compiler_settings(self):
        a=fixture();a["dependencies"]["safe-contracts"]="f"*40
        with self.assertRaises(ValueError):candidate(a,a,a["commit"])
        a=fixture();a["contracts"][SOURCE+FACTORIES[0]]["settings"]["optimizer"]["runs"]=1
        with self.assertRaises(ValueError):candidate(a,a,a["commit"])

    def test_duplicate_or_zero_hash(self):
        a=fixture();r=a["contracts"][SOURCE+FACTORIES[1]]["runtimeTemplate"]
        r["keccak256"]=a["contracts"][SOURCE+FACTORIES[0]]["runtimeTemplate"]["keccak256"]
        with self.assertRaises(ValueError):candidate(a,a,a["commit"])
        r["keccak256"]="0x"+"0"*64
        with self.assertRaises(ValueError):candidate(a,a,a["commit"])

    def test_unresolved_or_oversize_runtime(self):
        for k,v in (("immutableReferences",{"1":[{"start":0,"length":32}]}),("linkReferences",{"x":{}}),("bytes",24577)):
            a=fixture();a["contracts"][SOURCE+FACTORIES[0]]["runtimeTemplate"][k]=v
            with self.assertRaises(ValueError):candidate(a,a,a["commit"])

    def test_fixed_pin_table_matches_and_rejects_changes(self):
        a=fixture();r=candidate(a,a,a["commit"])
        source="\n".join(f'if(i=={row["index"]})return {row["runtimeKeccak256"]};' for row in r["factories"])
        verify_compiled_pins(r,source)
        for wrong in (source.replace("i==0","i==1"), source.replace(r["factories"][0]["runtimeKeccak256"], "0x"+"f"*64), source+"\n"+source):
            with self.assertRaises(ValueError):verify_compiled_pins(r,wrong)

    def test_ethereum_keccak_known_answer_and_actual_runtime(self):
        out=subprocess.check_output(["cast","keccak","0x"],text=True).strip()
        self.assertEqual(out,"0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470")
        p={"object":"0x6000","linkReferences":{},"immutableReferences":{}}
        self.assertEqual(factory_runtime_hash(p),subprocess.check_output(["cast","keccak","0x6000"],text=True).strip())
        for change in ({"object":"0x"},{"object":"0x__"},{"immutableReferences":{"1":[{}]}},{"linkReferences":{"x":{}}}):
            with self.assertRaises(ValueError):factory_runtime_hash(dict(p,**change))


if __name__=="__main__":
    unittest.main()
