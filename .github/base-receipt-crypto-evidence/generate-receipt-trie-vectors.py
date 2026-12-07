"""Generate synthetic 130-receipt trie vectors with Python and OpenSSL KECCAK-256.
Requires an OpenSSL build exposing KECCAK-256. No RPC or JS dependency.
This is not an execution-client implementation or an actual Base block.
"""
import subprocess
import json

def digest(data):
    return subprocess.check_output(["openssl", "dgst", "-keccak-256", "-binary"], input=data)

def quantity(value):
    return value.to_bytes((value.bit_length() + 7) // 8, "big")

def rlp(value):
    if isinstance(value, list):
        body, prefix = b"".join(map(rlp, value)), 0xc0
    else:
        body, prefix = value, 0x80
        if len(body) == 1 and body[0] < 128:
            return body
    if len(body) < 56:
        return bytes([prefix + len(body)]) + body
    size = quantity(len(body))
    return bytes([prefix + 55 + len(size)]) + size + body

def nibbles(data):
    return [y for x in data for y in (x >> 4, x & 15)]

def compact(path, leaf):
    flag = 2 * leaf + len(path) % 2
    p = [flag] + path if len(path) % 2 else [flag, 0] + path
    return bytes((p[i] << 4) | p[i+1] for i in range(0, len(p), 2))

def generate():
    entries = [(nibbles(rlp(quantity(i))), b"\x02" + rlp([b"\x01", quantity((i+1)*21000), bytes(256), []])) for i in range(130)]
    store = {}
    def child(node):
        encoded = rlp(node)
        if len(encoded) < 32:
            return node
        hashed = digest(encoded)
        store[hashed] = node
        return hashed
    def trie(es):
        if len(es) == 1:
            return [compact(es[0][0], True), es[0][1]]
        common = 0
        while all(len(p) > common and p[common] == es[0][0][common] for p, _ in es):
            common += 1
        if common:
            return [compact(es[0][0][:common], False), child(trie([(p[common:], v) for p, v in es]))]
        branch = [b""] * 17
        for i in range(16):
            group = [(p[1:], v) for p, v in es if p and p[0] == i]
            if group:
                branch[i] = child(trie(group))
        for p, v in es:
            if not p:
                branch[16] = v
        return branch
    root = trie(entries)
    vectors = []
    for index in (0, 128):
        path, node = nibbles(rlp(quantity(index))), root
        proof = [rlp(node)]
        while True:
            if len(node) == 17:
                if not path:
                    break
                ref = node[path.pop(0)]
            else:
                encoded = nibbles(node[0])
                flag = encoded[0]
                sub = encoded[1 if flag & 1 else 2:]
                assert path[:len(sub)] == sub
                path = path[len(sub):]
                if flag & 2:
                    assert not path
                    break
                ref = node[1]
            if isinstance(ref, list):
                node = ref
            else:
                node = store[ref]
                proof.append(rlp(node))
        vectors.append({"index": index, "cumulativeGasUsed": hex((index+1)*21000), "proof": ["0x"+p.hex() for p in proof]})
    return {"root": "0x"+digest(rlp(root)).hex(), "vectors": vectors}

if __name__ == "__main__":
    print(json.dumps(generate(), indent=2))
