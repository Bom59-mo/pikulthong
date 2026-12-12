#!/usr/bin/env python3
"""Fail if the iOS app binary hard-links a system library that the oldest
supported iPadOS does not have.

SwiftUICore.framework exists only on iOS 18+. A binary built with a new SDK
that hard-links it is killed by dyld at launch on iPadOS 17 ("Library
missing"), which is what happened on the main-branch iPad (iPadOS 17.5.1).

Usage: check-ios-binary.py path/to/App.app/App
"""
import struct
import sys

# Frameworks that do not exist on every iOS version this app supports (16+).
TOO_NEW = ("SwiftUICore.framework",)

LC_LOAD_DYLIB = 0xC
LC_LOAD_WEAK_DYLIB = 0x80000018
LC_REEXPORT_DYLIB = 0x8000001F
LC_LAZY_LOAD_DYLIB = 0x20
LC_LOAD_UPWARD_DYLIB = 0x80000023
HARD = {LC_LOAD_DYLIB: "LOAD", LC_REEXPORT_DYLIB: "REEXPORT", LC_LOAD_UPWARD_DYLIB: "UPWARD", LC_LAZY_LOAD_DYLIB: "LAZY"}


def linked_dylibs(data):
    magic = struct.unpack_from("<I", data, 0)[0]
    if magic != 0xFEEDFACF:
        raise SystemExit("not a 64-bit Mach-O (fat binaries are not expected here)")
    ncmds = struct.unpack_from("<I", data, 16)[0]
    off = 32
    for _ in range(ncmds):
        cmd, size = struct.unpack_from("<II", data, off)
        if cmd in HARD or cmd == LC_LOAD_WEAK_DYLIB:
            name_off = struct.unpack_from("<I", data, off + 8)[0]
            name = data[off + name_off: off + size].split(b"\0")[0].decode()
            yield ("WEAK" if cmd == LC_LOAD_WEAK_DYLIB else HARD[cmd]), name
        off += size


def main(path):
    with open(path, "rb") as f:
        data = f.read()
    bad = [(kind, name) for kind, name in linked_dylibs(data)
           if kind != "WEAK" and any(t in name for t in TOO_NEW)]
    for kind, name in bad:
        print(f"FAIL: {kind} {name} (not present on iPadOS 17)")
    if bad:
        return 1
    print("OK: no hard link to libraries missing on iPadOS 16/17")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
