"""A same-label focus announcement is not evidence of both semantic roles."""
import importlib.util
from pathlib import Path
import unittest

helper = Path(__file__).resolve().parents[1] / "ci/eng-accept-orca-markers.py"
spec = importlib.util.spec_from_file_location("orca_markers", helper)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class MarkerTests(unittest.TestCase):
    def test_focus_and_unparsed_prefix_never_signal_readiness_or_success(self):
        self.assertEqual(module.event_tags("OBJECT EVENT: object:state-changed:focused for [private] in [app] (1, 0, 0)"),
                         ["diag-focus"])
        self.assertEqual(module.event_tags("OBJECT EVENT: object:state-changed:focused for [private] in [app] (0, 0, 0)"), [])
        self.assertEqual(module.event_tags("SPEECH OUTPUT: 'Takibi öne al heading düzey 2.'"),
                         ["diag-prefix"])
        self.assertEqual(module.event_tags("unrelated private message"), [])
        self.assertEqual(module.event_tags("SPEECH OUTPUT: 'private' {}"), ["diag-prefix", "ready"])
        self.assertEqual(module.event_tags("SPEECH OUTPUT: 'Takibi öne al heading düzey 2.' {}"),
                         ["diag-prefix", "ready", "move-heading", "diag-label", "diag-heading"])

    def test_semantic_move_roles(self):
        self.assertEqual(module.markers("Takibi öne al heading düzey 2 tıklanabilir."), ["move-heading"])
        self.assertEqual(module.markers("Takibi öne al push button."), ["move-submit"])
        for text in ("Takibi öne al", "Takibi öne al heading düzey 3.", "heading düzey 2.", "push button."):
            self.assertEqual(module.markers(text), [])
        self.assertNotIn("move-submit", module.markers("Bu takibi öne al · İmplant kontrolü push button."))


    def test_safe_diagnostics_never_pass_split_or_wrong_roles(self):
        self.assertEqual(module.diagnostic_markers("Takibi öne al"), ["diag-label"])
        self.assertEqual(module.diagnostic_markers("heading düzey 2"), ["diag-heading"])
        self.assertEqual(module.diagnostic_markers("irrelevant push button"), ["diag-button"])
        for text in ("Takibi öne al", "heading düzey 2", "irrelevant push button", "unrelated text"):
            self.assertEqual(module.markers(text), [])
        self.assertEqual(module.diagnostic_markers("unrelated text"), [])


if __name__ == "__main__":
    unittest.main()
