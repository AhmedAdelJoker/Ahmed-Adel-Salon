"""Merge i18n staging fragments into owner.json (ar + en) with full validation.

Agents working in parallel write their NEW keys to
    AUDIT_V3.1_HR_INVENTORY/i18n_staging/<name>.ar.json
    AUDIT_V3.1_HR_INVENTORY/i18n_staging/<name>.en.json
as nested objects (e.g. {"empArch": {"exportButton": "تصدير"}}). Running this
script deep-merges every fragment into

    frontend/src/i18n/locales/ar/owner.json
    frontend/src/i18n/locales/en/owner.json

preserving CRLF line endings, indent=2, ensure_ascii=False, and refusing to
write if any rule from src/test/i18n.test.ts would break:

  * identical key sets in ar and en,
  * no empty / whitespace-only values,
  * interpolation placeholders {{x}} identical across locales,
  * no Arabic characters inside en values,
  * no English words (3+ letters) inside ar values except the test's
    allowlist (Excel, CSV, PDF, ID, ...),
  * no key collisions between fragments or with existing keys.

Usage:  python merge_i18n_staging.py [--dry-run]
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STAGING = ROOT / "AUDIT_V3.1_HR_INVENTORY" / "i18n_staging"
LOCALES = ROOT / "frontend" / "src" / "i18n" / "locales"

PLACEHOLDER = re.compile(r"\{\{\s*[\w.]+\s*\}\}")
ARABIC = re.compile(r"[\u0600-\u06FF]")
# ASCII-only word boundaries (lookarounds, NOT \b): Python's \b is
# Unicode-aware, so `\bExcel\b` would NOT match inside "وExcel" (و counts as
# a word character there) while JavaScript's \b — which the repo's own i18n
# test uses — treats و as a non-word character and DOES match. These
# lookarounds replicate the JS semantics exactly: boundary = not [A-Za-z0-9_].
ALLOWED_EN = re.compile(
    r"(?<![A-Za-z0-9_])(?:requestDevice|WebUSB|Electron|TAURI|Chrome|Edge|Ctrl|Enter|SMTP|API|URL|SSL|POS|CSV|PDF|PNG|JPG|JPEG|GIF|WEBP|Excel|Email|VAT|USB|QR|Code|Web|ID|VIP|XXX)(?![A-Za-z0-9_])"
)


def flatten(tree: dict, prefix: str = "") -> list[str]:
    keys: list[str] = []
    for key, value in tree.items():
        path = f"{prefix}.{key}" if prefix else key
        if isinstance(value, str):
            keys.append(path)
        else:
            keys.extend(flatten(value, path))
    return keys


def lookup(tree: dict, path: str):
    node = tree
    for part in path.split("."):
        if not isinstance(node, dict) or part not in node:
            return None
        node = node[part]
    return node


def deep_merge(base: dict, fragment: dict, source: str, errors: list[str]) -> None:
    for key, value in fragment.items():
        if key in base:
            if isinstance(base[key], dict) and isinstance(value, dict):
                deep_merge(base[key], value, source, errors)
            else:
                errors.append(f"{source}: key '{key}' collides with an existing key")
            continue
        base[key] = value


def validate(ar: dict, en: dict, errors: list[str]) -> None:
    ar_keys = set(flatten(ar))
    en_keys = set(flatten(en))
    for missing in sorted(ar_keys - en_keys):
        errors.append(f"key in ar but not en: {missing}")
    for extra in sorted(en_keys - ar_keys):
        errors.append(f"key in en but not ar: {extra}")
    for lang, tree in (("ar", ar), ("en", en)):
        for path in flatten(tree):
            value = lookup(tree, path)
            if not isinstance(value, str) or not value.strip():
                errors.append(f"{lang}: empty value at {path}")
    for path in sorted(ar_keys & en_keys):
        ar_value = str(lookup(ar, path))
        en_value = str(lookup(en, path))
        ar_ph = sorted(PLACEHOLDER.findall(ar_value))
        en_ph = sorted(PLACEHOLDER.findall(en_value))
        if ar_ph != en_ph:
            errors.append(f"placeholder mismatch at {path}: {ar_ph} vs {en_ph}")
        if ARABIC.search(en_value):
            errors.append(f"Arabic chars in en value at {path}: {en_value!r}")
        stripped = PLACEHOLDER.sub("", ar_value)
        stripped = ALLOWED_EN.sub("", stripped)
        if re.search(r"[A-Za-z]{3,}", stripped):
            errors.append(f"English words in ar value at {path}: {ar_value!r}")


def load_locale(lang: str) -> dict:
    path = LOCALES / lang / "owner.json"
    return json.loads(path.read_text(encoding="utf-8"))


def main() -> int:
    dry_run = "--dry-run" in sys.argv
    if not STAGING.exists():
        print(f"no staging directory at {STAGING} — nothing to do")
        return 0

    fragments = sorted(STAGING.glob("*.ar.json"))
    if not fragments:
        print("no staging fragments — nothing to do")
        return 0

    ar_tree = load_locale("ar")
    en_tree = load_locale("en")
    errors: list[str] = []
    added = {"ar": [], "en": []}

    for frag in fragments:
        name = frag.name[: -len(".ar.json")]
        en_frag_path = STAGING / f"{name}.en.json"
        if not en_frag_path.exists():
            errors.append(f"{name}: missing {en_frag_path.name}")
            continue
        ar_frag = json.loads(frag.read_text(encoding="utf-8"))
        en_frag = json.loads(en_frag_path.read_text(encoding="utf-8"))
        before_ar = set(flatten(ar_tree))
        deep_merge(ar_tree, ar_frag, name, errors)
        deep_merge(en_tree, en_frag, name, errors)
        after_ar = set(flatten(ar_tree))
        added["ar"].extend(sorted(after_ar - before_ar))
        added["en"].extend(sorted(after_ar - before_ar))

    validate(ar_tree, en_tree, errors)

    if errors:
        print("VALIDATION FAILED — nothing written:")
        for err in errors:
            print(f"  - {err}")
        return 1

    print(f"merging {len(fragments)} fragment(s): {', '.join(f.name[: -len('.ar.json')] for f in fragments)}")
    print(f"new keys: {len(set(added['ar']))}")
    for key in sorted(set(added["ar"])):
        print(f"  + {key}")

    if dry_run:
        print("dry-run — nothing written")
        return 0

    for lang, tree in (("ar", ar_tree), ("en", en_tree)):
        path = LOCALES / lang / "owner.json"
        text = json.dumps(tree, ensure_ascii=False, indent=2)
        # Preserve the file's CRLF convention used across this repo.
        path.write_text(text.replace("\n", "\r\n"), encoding="utf-8", newline="")
        print(f"wrote {path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())