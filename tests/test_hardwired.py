"""Run the GDOLIB contact loop with a simulated clock and active-low pins."""
from pathlib import Path
import subprocess
import tempfile
import unittest


class HardwiredTest(unittest.TestCase):
    def test_wall_button(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = Path("src/drycontact.cpp").read_text()
            (root / "drycontact.cpp").write_text(source)
            for header in ("ratgdo.h", "config.h", "comms.h", "drycontact.h", "gdo.h"):
                (root / header).touch()
            exe = root / "buttons"
            subprocess.run(["c++", "-std=c++17", "-I", directory,
                            "tests/hardwired.cpp", "-o", exe], check=True)
            subprocess.run([exe], check=True)
