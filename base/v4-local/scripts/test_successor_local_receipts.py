"""Local-only regression coverage for asynchronous receipt collection."""
import unittest
from successor_local_receipts import wait_mined

HASH="0x"+"11"*32
BLOCK="0x"+"22"*32
RECEIPT={"transactionHash":HASH,"blockHash":BLOCK,"status":"0x1"}
TRANSACTION={"hash":HASH,"blockHash":BLOCK}
BLOCK_DATA={"hash":BLOCK,"transactions":[HASH]}

class FakeRPC:
    def __init__(self,steps):
        self.steps=list(steps)
        self.calls=[]
    def __call__(self,method,args):
        self.calls.append((method,args))
        if not self.steps:
            raise AssertionError("unexpected RPC")
        expected,result=self.steps.pop(0)
        if expected!=method:
            raise AssertionError("unexpected method: "+method)
        if args!=([BLOCK,False] if method=="eth_getBlockByHash" else [HASH]):
            raise AssertionError("wrong RPC identity")
        return result

class ReceiptPollingTests(unittest.TestCase):
    def test_pending_receipt_then_mined(self):
        rpc=FakeRPC([("eth_getTransactionReceipt",None),("eth_getTransactionReceipt",None),
            ("eth_getTransactionReceipt",RECEIPT),("eth_getTransactionByHash",TRANSACTION),
            ("eth_getBlockByHash",BLOCK_DATA)])
        row={}
        self.assertEqual(wait_mined(rpc,HASH,row,attempts=3,delay=0),(RECEIPT,TRANSACTION,BLOCK_DATA))
        self.assertEqual(row,{"receipt":RECEIPT,"transaction":TRANSACTION,"block":BLOCK_DATA})
        self.assertFalse(rpc.steps)
    def test_delayed_transaction_and_block_visibility(self):
        rpc=FakeRPC([("eth_getTransactionReceipt",RECEIPT),("eth_getTransactionByHash",None),
            ("eth_getTransactionReceipt",RECEIPT),("eth_getTransactionByHash",TRANSACTION),
            ("eth_getBlockByHash",None),("eth_getTransactionReceipt",RECEIPT),
            ("eth_getTransactionByHash",TRANSACTION),("eth_getBlockByHash",BLOCK_DATA)])
        row={}
        self.assertEqual(wait_mined(rpc,HASH,row,attempts=3,delay=0),(RECEIPT,TRANSACTION,BLOCK_DATA))
        self.assertFalse(rpc.steps)
    def test_timeout_preserves_submission_and_never_resends(self):
        rpc=FakeRPC([("eth_getTransactionReceipt",None)]*3)
        row={"submittedHash":HASH,"receipt":None}
        with self.assertRaisesRegex(TimeoutError,HASH):
            wait_mined(rpc,HASH,row,attempts=3,delay=0)
        self.assertEqual(row,{"submittedHash":HASH,"receipt":None})
        self.assertEqual(len(rpc.calls),3)
        self.assertFalse(rpc.steps)
    def test_mismatched_receipt_is_preserved_and_rejected(self):
        receipt={**RECEIPT,"transactionHash":"0x"+"33"*32}
        rpc=FakeRPC([("eth_getTransactionReceipt",receipt)])
        row={}
        with self.assertRaisesRegex(ValueError,"invalid mined receipt"):
            wait_mined(rpc,HASH,row,attempts=3,delay=0)
        self.assertEqual(row["receipt"],receipt)
        self.assertFalse(rpc.steps)
    def test_failed_receipt_not_discarded(self):
        receipt={**RECEIPT,"status":"0x0"}
        rpc=FakeRPC([("eth_getTransactionReceipt",receipt),("eth_getTransactionByHash",TRANSACTION),
            ("eth_getBlockByHash",BLOCK_DATA)])
        row={}
        self.assertEqual(wait_mined(rpc,HASH,row,attempts=1,delay=0)[0]["status"],"0x0")
        self.assertEqual(row["receipt"],receipt)
        self.assertFalse(rpc.steps)

if __name__=="__main__":
    unittest.main()
