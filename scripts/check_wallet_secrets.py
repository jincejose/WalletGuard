"""Fail CI when application source introduces wallet signing-secret handling."""

import argparse
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FORBIDDEN = re.compile(
    r"\b(private_?key|seed_?phrase|mnemonic)\b|privateKeyToAccount|fromPrivateKey|Wallet\.fromPhrase|Wallet\.fromMnemonic",
    re.IGNORECASE,
)
EXCLUDED = {"node_modules", "dist", "android", "ios", "__pycache__", "tests", ".venv"}


def findings(text):
    return [
        number
        for number, line in enumerate(text.splitlines(), 1)
        if FORBIDDEN.search(line)
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        assert findings("const private" + "Key = form.value;") == [1]
        assert findings("seed_" + "phrase = fields.String()") == [1]
        assert findings("const address = wallet.publicAddress;") == []
        print(
            "PASS: signing-secret guard catches synthetic forbidden handling and accepts public addresses"
        )
    failed = []
    for directory in ("apps", "packages", "services", "contracts"):
        for path in (ROOT / directory).rglob("*"):
            if path.suffix not in (
                ".ts",
                ".tsx",
                ".py",
                ".sol",
                ".mjs",
            ) or EXCLUDED.intersection(path.relative_to(ROOT).parts):
                continue
            for line in findings(path.read_text(encoding="utf-8")):
                failed.append(
                    f"{path.relative_to(ROOT)}:{line}: wallet signing-secret handling is forbidden"
                )
    if failed:
        raise SystemExit("\n".join(failed))
    print("PASS: application source has no forbidden wallet signing-secret handling")


if __name__ == "__main__":
    main()
