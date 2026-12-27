"""Run the official PINT AE rules on the app's sample e-invoice files; exit 1 on any failed rule (fatal or warning)."""
import glob, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get("EINV_OUT") or sys.exit("EINV_OUT is not set")
CP = os.environ.get("SAXON_CP") or sys.exit("SAXON_CP is not set")
files = sorted(glob.glob(os.path.join(OUT, "*.xml")))
if len(files) < 4:
    sys.exit(f"expected the app's sample files in {OUT}, found {len(files)}")
bad = 0
for f in files:
    kind = "trn-creditnote" if "<CreditNote" in open(f, encoding="utf-8").read(800) else "trn-invoice"
    for rules in ("PINT-UBL-validation-preprocessed", "PINT-jurisdiction-aligned-rules"):
        r = subprocess.run(["java", "-cp", CP, "net.sf.saxon.Transform", f"-s:{f}", f"-xsl:{HERE}/{kind}/{rules}.xslt"],
                           capture_output=True, text=True)
        if "svrl:schematron-output" not in r.stdout:
            print(f"{os.path.basename(f)}: the rules did not run\n{r.stderr[:500]}")
            bad += 1
            continue
        for m in re.finditer(r'<svrl:failed-assert[^>]*?flag="(\w+)"[^>]*>.*?<svrl:text>(.*?)</svrl:text>', r.stdout, re.S):
            print(f"{os.path.basename(f)} [{rules}] {m.group(1).upper()}: {' '.join(m.group(2).split())}")
            bad += 1
    print(f"checked {os.path.basename(f)}")
print(f"{len(files)} files, {bad} failed rules")
sys.exit(1 if bad else 0)
