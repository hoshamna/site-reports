#!/usr/bin/env python3
"""Opens a pictures backup (.aseelmd) made by offsite_media.py: restore_media.py <file> [password] [out-folder].
Without a password on the command line it is asked for. The files come out in the folder, named as in Supabase
Storage (the names the app keeps in fileId), ready to be uploaded back to the «media» bucket."""
import getpass, io, os, sys, tarfile
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC


def decrypt(blob: bytes, password: str) -> bytes:
    if blob[:8] != b"ASEELMD1":
        raise ValueError("not a pictures backup of Aseel")
    salt, iv, ct = blob[8:24], blob[24:36], blob[36:]
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=310_000).derive(password.encode())
    return AESGCM(key).decrypt(iv, ct, None)


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    pw = sys.argv[2] if len(sys.argv) > 2 else getpass.getpass("Backup password: ")
    out = sys.argv[3] if len(sys.argv) > 3 else "media-restored"
    raw = decrypt(open(sys.argv[1], "rb").read(), pw)
    os.makedirs(out, exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(raw)) as tar:
        members = [m for m in tar.getmembers() if m.isfile() and "/" not in m.name and not m.name.startswith(".")]
        for m in members:
            with open(os.path.join(out, m.name), "wb") as f:
                f.write(tar.extractfile(m).read())
    print(f"{len(members)} files written to {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
