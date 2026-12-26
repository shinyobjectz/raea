"""tools/scripts.py on what it was made for: a script moved without its paths."""
import unittest

from scripts import faults

PATH = "sdk/react/bench/games/gate.sh"
HERE = {"sdk/react/bench/games", "sdk/react/bench/games/pong/edit.tsx", "tools/bench/lib/compare.sh"}
GOOD = """cd "$(dirname "$0")/../../../.."
. tools/bench/lib/compare.sh
play "sdk/react/bench/games/$g/edit.tsx"
play sdk/react/bench/games/pong/edit.tsx
"""


def said(text):
    return faults(PATH, text, HERE.__contains__)


class Scripts(unittest.TestCase):
    def test_a_script_that_finds_its_files(self):
        self.assertEqual(said(GOOD), [])

    def test_one_that_starts_in_the_wrong_folder(self):
        moved = GOOD.replace("/../../../..", "/../..")
        self.assertEqual(said(moved), [f"{PATH} starts in sdk/react, and names its files from the repo's root"])

    def test_one_that_names_where_its_files_were(self):
        moved = GOOD.replace("sdk/react/bench/games/$g", "tools/bench/games/$g")
        self.assertEqual(said(moved), [f"{PATH} names tools/bench/games, which isn't there"])


if __name__ == "__main__":
    unittest.main()
