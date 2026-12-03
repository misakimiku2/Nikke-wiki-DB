"""Self-contained NIKKE bundle probe. No project imports needed.

Works against any resource pool under NIKKE_PATCH (default:
F:/NIKKE/Unity/com_proximabeta_NIKKE/com.shiftup.patch). Catalog decryption
cache goes to <NIKKE_BASE>/catalogs (default: E:/test/nikke_extract).

Commands:
  list   --pool core --like skyontherock [--limit 50]
  info   --pool core --id 15257
  dump   --pool core --id 15257 --out DIR [--name SUBSTR] [--type Texture2D]

Examples:
  python bundle_tool.py list --pool core --like cut_scene
  python bundle_tool.py info --pool core --id 26161
  python bundle_tool.py dump --pool core --id 15257 --out _probe/layers --name logo
"""
from __future__ import annotations

import argparse
import io
import os
import re
import sqlite3
import struct
import sys
import zlib
from pathlib import Path

import UnityPy
import zstandard as zstd

try:
    from Crypto.Cipher import AES
except ImportError:
    AES = None  # only needed when the catalog cache is cold

GIB = 4294967296
ROOT = Path(os.environ.get(
    "NIKKE_PATCH",
    r"F:\NIKKE\Unity\com_proximabeta_NIKKE\com.shiftup.patch",
))
BASE = Path(os.environ.get("NIKKE_BASE", r"E:\test\nikke_extract"))
CACHE = BASE / "catalogs"
POOLS = ("core", "dp", "en", "ja", "ko", "fd", "saus")


# ---------------------------------------------------------------- NKDB ----
def nkdb_decrypt(path):
    """Decrypt an NKDB container (catalog.ndb / locale db) -> plaintext bytes."""
    if AES is None:
        raise SystemExit("pycryptodome missing: pip install pycryptodome")
    data = Path(path).read_bytes()
    if data[:4] != b"NKDB":
        raise ValueError("not NKDB: " + repr(data[:8]))
    seg_size, seg_count = struct.unpack(">II", data[24:32])
    nbytes = 5 if seg_size * seg_count > 0xFFFFFFFF else 4
    pos = 32
    offsets = []
    for _ in range(seg_count + 1):
        offsets.append(int.from_bytes(data[pos:pos + nbytes], "big"))
        pos += nbytes
    key = data[8:24]
    ecb = AES.new(key, AES.MODE_ECB)
    out = bytearray()
    for i in range(seg_count):
        off, length = offsets[i], offsets[i + 1] - offsets[i]
        seg = data[off:off + length]
        iv = struct.pack("<ii", i, off & 0xFFFFFFFF) + b"\x00" * 8
        ks = iv
        plain = bytearray()
        for j in range(0, len(seg), 16):
            ks = ecb.encrypt(ks)
            plain.extend(a ^ b for a, b in zip(seg[j:j + 16], ks))
        out.extend(zlib.decompress(bytes(plain)))
    return bytes(out)


def manifest_path(pool):
    CACHE.mkdir(parents=True, exist_ok=True)
    dec = CACHE / f"{pool}_catalog.ndb.dec"
    src = ROOT / pool / "catalog.ndb"
    if not src.exists():
        raise SystemExit(f"missing {src} (set NIKKE_PATCH?)")
    if not dec.exists() or dec.stat().st_mtime < src.stat().st_mtime:
        dec.write_bytes(nkdb_decrypt(src))
    return dec


# ------------------------------------------------------------- rebuild ----
def cidx_map(pool):
    idx = (ROOT / pool / "chunk" / "store.cdb.idx").read_bytes()
    n = struct.unpack_from("<I", idx, 8)[0]
    table = {}
    for i in range(n):
        r = idx[16 + i * 28:16 + (i + 1) * 28]
        off, seg, size, _crc = struct.unpack_from("<IIII", r, 12)
        table[r[:12]] = (seg * GIB + off, size)
    return table


def rebuild(conn, table, cdb, dec, file_id, cdb_size):
    """Reassemble one bundle from its chunks (authoritative order = file_offset)."""
    parts = conn.execute(
        """select m.file_offset, k.hash, k.original_size
           from chunk_file_map m join chunks k on k.chunk_id = m.chunk_id
           where m.file_id = ? order by m.file_offset""",
        (file_id,),
    ).fetchall()
    if not parts:
        return None, 0, 0
    buf = bytearray()
    missing = 0
    with cdb.open("rb") as fh:
        for foff, h, _orig in parts:
            entry = table.get(h[4:16])
            if entry is None:
                missing += 1
                continue
            real, size = entry
            if size <= 0 or real + size > cdb_size:
                missing += 1
                continue
            fh.seek(real)
            data = dec.decompressobj().decompress(fh.read(size))
            if foff + len(data) > len(buf):
                buf.extend(b"\x00" * (foff + len(data) - len(buf)))
            buf[foff:foff + len(data)] = data
    return bytes(buf), len(parts), missing


def load_bundle(pool, fid):
    cat = sqlite3.connect(manifest_path(pool))
    table = cidx_map(pool)
    cdb = ROOT / pool / "chunk" / "store.cdb"
    dec = zstd.ZstdDecompressor()
    blob, parts, missing = rebuild(cat, table, cdb, dec, fid, cdb.stat().st_size)
    if missing or not blob or not blob.startswith(b"UnityFS"):
        raise SystemExit(f"bundle incomplete: parts={parts} missing={missing} "
                         f"magic={blob[:8] if blob else None}")
    return blob


# ----------------------------------------------------------------- cli ----
def text_bytes(obj):
    s = obj.read().m_Script
    if isinstance(s, str):
        return s.encode("utf-8", "surrogateescape")
    return bytes(s or b"")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)

    sp = sub.add_parser("list", help="search files_chunktype by key substring")
    sp.add_argument("--pool", default="core")
    sp.add_argument("--like", required=True)
    sp.add_argument("--limit", type=int, default=100)

    sp = sub.add_parser("info", help="list objects inside one bundle")
    sp.add_argument("--pool", default="core")
    sp.add_argument("--id", type=int, required=True)

    sp = sub.add_parser("dump", help="export Texture2D / TextAsset from one bundle")
    sp.add_argument("--pool", default="core")
    sp.add_argument("--id", type=int, required=True)
    sp.add_argument("--out", required=True)
    sp.add_argument("--name", default="", help="only objects whose name contains this")
    sp.add_argument("--type", action="append", default=None,
                    help="repeatable: Texture2D / TextAsset / Sprite (default: both)")

    args = ap.parse_args()

    if args.cmd == "list":
        cat = sqlite3.connect(manifest_path(args.pool))
        rows = cat.execute(
            "select file_id, key from files_chunktype where lower(key) like ? "
            "order by file_id limit ?", (f"%{args.like.lower()}%", args.limit),
        ).fetchall()
        for fid, key in rows:
            print(f"{fid:>8}  {key}")
        print(f"-- {len(rows)} rows (pool={args.pool}, like={args.like!r})")
        return

    blob = load_bundle(args.pool, args.id)
    env = UnityPy.load(io.BytesIO(blob))
    if args.cmd == "dump":
        needle = args.name.lower()
        want = set(args.type) if args.type else {"Texture2D", "TextAsset"}
        out = Path(args.out)
        out.mkdir(parents=True, exist_ok=True)
    else:
        needle, want, out = "", None, None

    counts: dict[str, int] = {}
    for o in env.objects:
        counts[o.type.name] = counts.get(o.type.name, 0) + 1
        try:
            d = o.read()
            name = str(getattr(d, "m_Name", "") or "")
        except Exception as e:
            if args.cmd == "info":
                print(f"  [{o.type.name}] <read fail: {type(e).__name__}>")
            continue
        if args.cmd == "info":
            extra = ""
            if o.type.name == "Texture2D":
                extra = f"  {d.m_Width}x{d.m_Height}"
            print(f"  [{o.type.name}]{extra}  {name}  (path_id={o.path_id})")
            continue
        if o.type.name not in want or (needle and needle not in name.lower()):
            continue
        safe = re.sub(r"[^\w.-]+", "_", name) or f"obj_{o.path_id}"
        dest = out / safe
        try:
            if o.type.name == "Texture2D":
                dest = dest.with_suffix(".png")
                d.image.save(dest)
                print(f"  tex  {name} {d.m_Width}x{d.m_Height} -> {dest}")
            elif o.type.name == "TextAsset":
                dest.write_bytes(text_bytes(o))
                print(f"  text {name} ({dest.stat().st_size:,}B) -> {dest}")
        except Exception as e:
            print(f"  FAIL {o.type.name} {name}: {e}")
    print("counts:", counts)


if __name__ == "__main__":
    main()
