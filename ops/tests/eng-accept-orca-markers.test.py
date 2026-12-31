"""A same-label focus announcement is not evidence of both semantic roles."""
import importlib.util
from pathlib import Path
import unittest

helper = Path(__file__).resolve().parents[1] / "ci/eng-accept-orca-markers.py"
spec = importlib.util.spec_from_file_location("orca_markers", helper)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class MarkerTests(unittest.TestCase):
    def test_semantic_move_roles(self):
        self.assertEqual(module.markers("Takibi öne al heading düzey 2 tıklanabilir."), ["move-heading"])
        self.assertEqual(module.markers("Takibi öne al push button."), ["move-submit"])
        for text in ("Takibi öne al", "Takibi öne al heading düzey 3.", "heading düzey 2.", "push button."):
            self.assertEqual(module.markers(text), [])
        self.assertNotIn("move-submit", module.markers("Bu takibi öne al · İmplant kontrolü push button."))


if __name__ == "__main__":
    unittest.main()
