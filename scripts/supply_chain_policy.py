#!/usr/bin/env python3
"""Politique de chaîne logicielle : toute référence externe doit être immuable.

Échoue si un workflow utilise une action distante sans SHA de commit complet (40 caractères),
ou si un Dockerfile part d'une image sans digest SHA-256.

    python3 scripts/supply_chain_policy.py
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", "node_modules"}

USES = re.compile(r"""^\s*(?:-\s+)?uses:\s*["']?([^"'\s#]+)""")
FROM = re.compile(r"^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?", re.IGNORECASE)
COMMIT_SHA = re.compile(r"@[0-9a-f]{40}$")
IMAGE_DIGEST = re.compile(r"@sha256:[0-9a-f]{64}$")


def files(name_ok) -> list[Path]:
    found = []
    for directory, subdirs, names in os.walk(ROOT):
        subdirs[:] = [d for d in subdirs if d not in SKIP_DIRS]
        found += [Path(directory, n) for n in names if name_ok(Path(directory, n))]
    return sorted(found)


def check_workflow(path: Path) -> list[str]:
    errors = []
    for n, line in enumerate(path.read_text().splitlines(), 1):
        m = USES.match(line)
        if not m:
            continue
        ref = m.group(1)
        if ref.startswith("./"):  # action locale, versionnée avec le dépôt
            continue
        pinned = IMAGE_DIGEST.search(ref) if ref.startswith("docker://") else COMMIT_SHA.search(ref)
        if not pinned:
            errors.append(f"{path.relative_to(ROOT)}:{n}: action sans SHA complet : {ref}")
    return errors


def check_dockerfile(path: Path) -> list[str]:
    errors, stages = [], set()
    for n, line in enumerate(path.read_text().splitlines(), 1):
        m = FROM.match(line)
        if not m:
            continue
        image, alias = m.groups()
        if image not in stages and not IMAGE_DIGEST.search(image):  # FROM <étape précédente> : interne
            errors.append(f"{path.relative_to(ROOT)}:{n}: image sans digest SHA-256 : {image}")
        if alias:
            stages.add(alias)
    return errors


def main() -> int:
    workflows = files(lambda p: p.parent.match(".github/workflows") and p.suffix in (".yml", ".yaml"))
    dockerfiles = files(lambda p: p.name == "Dockerfile" or p.name.endswith(".Dockerfile"))
    errors = [e for p in workflows for e in check_workflow(p)] + [e for p in dockerfiles for e in check_dockerfile(p)]
    for e in errors:
        print(e, file=sys.stderr)
    print(f"{len(workflows)} workflows, {len(dockerfiles)} Dockerfiles : {len(errors)} référence(s) mutable(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
