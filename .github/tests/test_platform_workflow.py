"""Exercise the actual workflow expressions and image-tag shell on safe inputs."""
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest

import yaml  # Installed by the existing uvicorn[standard] dependency.


ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = yaml.load(
    (ROOT / ".github/workflows/platform.yml").read_text(), Loader=yaml.BaseLoader
)
BASH = shutil.which("bash")
if os.name == "nt" and Path("C:/Program Files/Git/bin/bash.exe").exists():
    BASH = "C:/Program Files/Git/bin/bash.exe"


def can_publish(ref, event, confirmed=False):
    expression = WORKFLOW["jobs"]["images"]["if"]
    for key, value in {
        "github.ref": ref,
        "github.event_name": event,
        "inputs.publish_production": confirmed,
    }.items():
        expression = expression.replace(key, repr(value))
    expression = re.sub(r"\btrue\b", "True", expression)
    expression = expression.replace("&&", "and").replace("||", "or")
    return eval(expression, {"__builtins__": {}}, {})


class PublishingRulesTests(unittest.TestCase):
    def test_only_canonical_pushes_trigger_workflow(self):
        self.assertEqual(WORKFLOW["on"]["push"], {"branches": ["staging", "production"]})
        self.assertNotIn("release", WORKFLOW["on"])

    def test_prs_and_historical_branches_never_publish(self):
        for branch in ["staging", "production", "main", "feature/raased-v0.2", "fix/test"]:
            self.assertFalse(can_publish(f"refs/heads/{branch}", "pull_request", True))
        for branch in ["main", "feature/raased-v0.2", "fix/test"]:
            for event in ["push", "workflow_dispatch"]:
                self.assertFalse(can_publish(f"refs/heads/{branch}", event, True))

    def test_staging_push_is_automatic(self):
        self.assertTrue(can_publish("refs/heads/staging", "push"))
        self.assertFalse(can_publish("refs/heads/staging", "workflow_dispatch"))

    def test_production_requires_manual_confirmation(self):
        self.assertFalse(can_publish("refs/heads/production", "push", True))
        self.assertFalse(can_publish("refs/heads/production", "workflow_dispatch", False))
        self.assertTrue(can_publish("refs/heads/production", "workflow_dispatch", True))

    def test_production_release_gate_precedes_registry_login(self):
        steps = WORKFLOW["jobs"]["images"]["steps"]
        names = [step["name"] for step in steps]
        gate = next(step for step in steps if "Require exact stable release" in step["name"])
        self.assertLess(names.index(gate["name"]), names.index("Log in to Docker Hub"))
        self.assertEqual(gate["if"], "github.ref == 'refs/heads/production'")
        self.assertIn('git rev-parse "$tag^{commit}"', gate["run"])
        self.assertIn('== "$GITHUB_SHA"', gate["run"])
        self.assertIn(".isDraft == false and .isPrerelease == false", gate["run"])

    @unittest.skipUnless(BASH, "Bash required to execute the workflow's shell")
    def test_actual_tag_generation_keeps_environments_separate(self):
        script = next(
            step["run"] for step in WORKFLOW["jobs"]["images"]["steps"]
            if step.get("id") == "meta"
        )
        for branch, version, suffix in [
            ("staging", "1.1.0-rc.1", "-staging"),
            ("production", "1.0.0", ""),
        ]:
            with self.subTest(branch=branch), tempfile.TemporaryDirectory() as directory:
                path = Path(directory)
                (path / "VERSION").write_text(version + "\n")
                environment = {
                    **os.environ,
                    "GITHUB_REF": f"refs/heads/{branch}",
                    "GITHUB_SHA": "a" * 40,
                    "GITHUB_OUTPUT": "outputs.txt",
                    "IMAGE_NAMESPACE": "example",
                }
                subprocess.run([BASH, "-c", script], cwd=path, env=environment, check=True)
                output = (path / "outputs.txt").read_text()
                self.assertIn(f"example/rased-frontend:sha-{'a' * 12}{suffix}\n", output)
                self.assertIn(f"example/rased-backend:sha-{'a' * 12}\n", output)
                self.assertIn(f"example/rased-frontend:{branch}\n", output)
                if branch == "staging":
                    self.assertIn("base_path=/staging\n", output)
                    self.assertNotIn(":production", output)
                    self.assertNotIn(":latest", output)
                    self.assertNotIn(":v1.", output)
                else:
                    self.assertIn("base_path=\n", output)
                    self.assertNotIn(":staging", output)
                    self.assertIn("example/rased-frontend:v1.0.0\n", output)


if __name__ == "__main__":
    unittest.main()
