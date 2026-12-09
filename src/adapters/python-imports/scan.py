#!/usr/bin/env python3
"""codetriage Python import scanner.

Standard library only. Reads the candidate file list as a JSON array on stdin,
parses each file with the interpreter's own AST and prints one repository-relative
edge per line as a JSON array [importer, imported]. A name that resolves to nothing
in the candidate set (the standard library, site-packages, a dynamic import) is
not an edge and is not an error. A file that vanished or does not parse is skipped.
Run with -B -E -s so it writes no byte-code and reads no PYTHON* environment.
"""

import argparse
import ast
import json
import os
import sys


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    args = parser.parse_args(argv)
    root = os.path.abspath(args.root)

    raw = sys.stdin.read()
    try:
        candidates = json.loads(raw) if raw.strip() else []
    except json.JSONDecodeError:
        candidates = []
    candidates = [c.replace("\\", "/") for c in candidates if isinstance(c, str) and c.endswith(".py")]
    candidate_set = set(candidates)

    # Import roots: the repository root plus the parent of every package directory,
    # which is what makes a src/ layout resolve.
    roots = {""}
    for rel in candidates:
        parts = rel.split("/")
        if parts and parts[-1] == "__init__.py" and len(parts) >= 2:
            roots.add("/".join(parts[:-2]))

    ordered_roots = sorted(roots, key=len, reverse=True)

    def resolve_absolute(dotted):
        sub = dotted.replace(".", "/")
        for prefix in ordered_roots:
            base = f"{prefix}/{sub}" if prefix else sub
            for cand in (base + ".py", base + "/__init__.py"):
                if cand in candidate_set:
                    return cand
        return None

    def resolve_relative(file_rel, level, dotted):
        dir_parts = file_rel.split("/")[:-1]
        up = level - 1
        if up > len(dir_parts):
            return None
        base_parts = dir_parts[: len(dir_parts) - up] if up else dir_parts
        target = base_parts + (dotted.split(".") if dotted else [])
        if not target:
            return None
        base = "/".join(target)
        for cand in (base + ".py", base + "/__init__.py"):
            if cand in candidate_set:
                return cand
        return None

    out = sys.stdout
    for rel in candidates:
        abs_path = os.path.join(root, *rel.split("/"))
        try:
            with open(abs_path, "rb") as handle:
                source = handle.read()
            tree = ast.parse(source, filename=rel)
        except (OSError, SyntaxError, ValueError):
            continue

        found = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    resolved = resolve_absolute(alias.name)
                    if resolved:
                        found.append(resolved)
            elif isinstance(node, ast.ImportFrom):
                module = node.module
                level = node.level or 0
                names = [f"{module}.{alias.name}" if module else alias.name for alias in node.names if alias.name != "*"]
                dotted_list = ([module] if module else []) + names
                for dotted in dotted_list:
                    resolved = resolve_relative(rel, level, dotted) if level else resolve_absolute(dotted)
                    if resolved:
                        found.append(resolved)

        seen = set()
        for resolved in found:
            key = (rel, resolved)
            if key in seen:
                continue
            seen.add(key)
            out.write(json.dumps([rel, resolved]) + "\n")


if __name__ == "__main__":
    main()
