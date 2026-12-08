"""Reproduce synthetic signed-output fixture using Python and OpenSSL KECCAK-256.
No RPC, private keys, external network or JS dependencies. Requires OpenSSL
with KECCAK-256 support. Not an actual Base block or consensus proof.
"""
import subprocess
import json

def digest(data):
    return subprocess.check_output(["openssl", "dgst", "-keccak-256", "-binary"], input=data)

def quantity(n):
    return n.to_bytes((n.bit_length() + 7) // 8, "big")

def rlp(x):
    if isinstance(x, list):
        body, prefix = b"".join(map(rlp, x)), 192
    else:
        body, prefix = x, 128
        if len(body) == 1 and body[0] < 128:
            return body
    n = len(body)
    size = quantity(n)
    return (bytes([prefix + n]) if n < 56 else bytes([prefix + 55 + len(size)]) + size) + body

def hx(b):
    return "0x" + b.hex()

def generate():
    raw = bytes.fromhex("02f86982210580010283010000943333333333333333333333333333333333333333808412345678c001a0c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5a06e40920e0f5455129401136b00c44d07c3237b1738a77bfc96e65616b148ee30")
    receipt = bytes([2]) + rlp([quantity(1), quantity(21000), bytes(256), []])
    tx_root = digest(rlp([bytes.fromhex("2080"), raw]))
    receipt_root = digest(rlp([bytes.fromhex("2080"), receipt]))
    storage_root = bytes.fromhex("aa" * 32)
    account = rlp([quantity(1), quantity(0), storage_root, bytes.fromhex("bb" * 32)])
    key = digest(bytes.fromhex("4200000000000000000000000000000000000016"))
    node = rlp([bytes([32]) + key, account])
    state = digest(node)
    fields = [bytes.fromhex("11"*32), bytes.fromhex("22"*32), bytes.fromhex("33"*20),
        bytes.fromhex("44"*32), tx_root, receipt_root, bytes(256), quantity(0),
        quantity(16), quantity(0x1c9c380), quantity(21000), quantity(0x6553f100),
        bytes.fromhex("1234"), bytes.fromhex("77"*32), bytes(8), quantity(100),
        bytes.fromhex("88"*32), quantity(0), quantity(0), bytes.fromhex("99"*32)]
    base = previous = digest(rlp(fields))
    for i in range(1, 4):
        fields[0] = previous
        fields[8] = quantity(16+i)
        fields[11] = quantity(0x6553f100+2*i)
        if i == 3:
            fields[3] = state
        previous = digest(rlp(fields))
    return dict(baseHash=hx(base), endpointHash=hx(previous), stateRoot=hx(state),
        accountRlp=hx(account), accountProof=[hx(node)],
        outputRoot=hx(digest(bytes(32)+state+storage_root+previous)))

if __name__ == "__main__":
    print(json.dumps(generate(), indent=2))
