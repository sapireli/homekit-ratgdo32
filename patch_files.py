#!/usr/bin/env python3
#
# This script runs patch command on specified files.
#
# Copyright (c) 2024-25 David Kerr, https://github.com/dkerr64
#
import os

Import("env")
#print(env['PROJECT_PACKAGES_DIR']);
#print(env['PROJECT_LIBDEPS_DIR']);

# Some vendor checkouts carry a local patch to quiet 404 logging.
# A clean checkout has no patch and must not modify the global WebServer library.
from pathlib import Path
import subprocess

patch = Path(env["PROJECT_DIR"]) / "url_not_found_log.patch"
if os.name != "nt" and patch.is_file():
    source = Path(env["PROJECT_PACKAGES_DIR"]) / "framework-arduinoespressif32/libraries/WebServer/src/WebServer.cpp"
    subprocess.run(["patch", "-N", str(source), str(patch)], check=False)
