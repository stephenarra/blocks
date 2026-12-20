"""Local regression checks. No credentials or GPU required."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import batch


class BatchTests(unittest.TestCase):
    def setUp(self):
        self.manifest = json.loads((batch.ART / "batch.json").read_text())
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        out = patch.object(batch, "OUT", Path(tmp.name))
        out.start()
        self.addCleanup(out.stop)

    def test_gate_denial_precedes_allocation(self):
        with patch("sys.argv", ["batch", "--only", "badger"]), \
             patch.dict("os.environ", {"HF_TOKEN": "fake"}), \
             patch("batch.http.client.HTTPSConnection") as conn, patch("batch.generate") as run:
            conn.return_value.getresponse.return_value.status = 403
            with self.assertRaisesRegex(SystemExit, "403"):
                batch.main()
            run.assert_not_called()
            conn.return_value.close.assert_called_once()

    def test_recovery_and_cache(self):
        jobs = batch.plan(self.manifest, ["badger", "rock"], "1024")
        fixture = batch.ART.parents[1] / "apps/web/public/models/village/hero/cottage.glb"
        calls = []

        def cli(cmd, **kwargs):
            if cmd[1]=="new":
                calls.append("new")
                return subprocess.CompletedProcess(cmd,0,"ready")
            if cmd[1]=="download" and cmd[-2].endswith(".tar"):
                cmd[-1].write_bytes(b"test cache")
                return
            calls.append(cmd[1])
            if cmd[1] == "download":
                if calls.count("download") == 2:
                    raise subprocess.CalledProcessError(1, cmd)
                cmd[-1].write_bytes(fixture.read_bytes())

        with patch("batch.subprocess.run", side_effect=cli), self.assertRaises(subprocess.CalledProcessError):
            batch.generate(jobs, "A100", "fake")
        self.assertEqual(calls[-1], "stop")
        self.assertEqual(batch.plan(self.manifest, ["badger"], "1024"), [])
        self.assertFalse(jobs[1][2].exists())
        metadata = jobs[0][2].with_suffix(".json")
        metadata.write_text("{}")
        self.assertTrue(batch.plan(self.manifest, ["badger"], "1024"))
        metadata.write_text(json.dumps(jobs[0][0]))
        self.assertTrue(batch.plan(self.manifest, ["badger"], "512"))
        self.manifest["seed"] += 1
        self.assertTrue(batch.plan(self.manifest, ["badger"], "1024"))
        self.manifest["seed"] -= 1
        jobs[0][2].write_bytes(fixture.read_bytes()[:-1])
        self.assertTrue(batch.plan(self.manifest, ["badger"], "1024"))
        self.assertFalse(list(batch.OUT.rglob("token")))

    def test_kernel_failure_never_uploads_token(self):
        jobs = batch.plan(self.manifest, ["badger"], "512")
        calls = []

        def cli(cmd, **kwargs):
            calls.append(cmd)
            if cmd[1] == "new": return subprocess.CompletedProcess(cmd,0,"ready")
            if cmd[1] == "exec":
                compile(kwargs["input"], "colab", "exec")
            if cmd[1] == "restart-kernel":
                raise subprocess.CalledProcessError(1, cmd)

        with patch("batch.subprocess.run", side_effect=cli), self.assertRaises(subprocess.CalledProcessError):
            batch.generate(jobs, "L4", "fake")
        self.assertEqual(calls[-1][1], "stop")
        self.assertEqual(calls[0][3], calls[-1][3])
        self.assertNotIn("/content/.hf_token", [c[-1] for c in calls])

    def test_worker_loads_once(self):
        import io
        from unittest.mock import MagicMock
        worker = MagicMock()
        worker.poll.return_value = None
        worker.stdout = io.StringIO("VILLAGE_DONE one\nVILLAGE_DONE two\n")
        state = {}
        with patch("subprocess.Popen", return_value=worker) as launch:
            for key in ("one", "two"):
                state.update(key=key,request=json.dumps({"key":key}))
                exec(batch.WORKER, state)
            launch.assert_called_once()
            self.assertEqual(worker.stdin.write.call_count, 2)

    def test_capacity_503_retries_until_a_session_exists(self):
        jobs = batch.plan(self.manifest, ["badger"], "1024")
        news = []

        def cli(cmd, **kwargs):
            if cmd[1] == "sessions":
                return subprocess.CompletedProcess(cmd, 0, "[colab] No active sessions found on server.")
            if cmd[1] == "new":
                news.append(cmd[3])
                if len(news) < 3:
                    raise subprocess.CalledProcessError(
                        1, cmd, output="[colab] Backend returned HTTP 503 while allocating A100.")
                return subprocess.CompletedProcess(cmd, 0, "ready")
            if cmd[1] == "restart-kernel":
                raise subprocess.CalledProcessError(1, cmd)

        with patch("batch.subprocess.run", side_effect=cli), \
             patch("batch.time.sleep") as pause, \
             self.assertRaises(subprocess.CalledProcessError):
            batch.generate(jobs, "A100", "fake")
        self.assertEqual(len(news), 3)
        self.assertEqual(len(set(news)), 3)
        self.assertEqual([c.args[0] for c in pause.call_args_list], [30.0, 60.0])

    def test_capacity_503_stops_when_a_session_exists(self):
        calls = []

        def cli(cmd, **kwargs):
            calls.append(cmd[1])
            if cmd[1] == "sessions":
                return subprocess.CompletedProcess(cmd, 0, "village-abc A100 GPU")
            if cmd[1] == "new":
                raise subprocess.CalledProcessError(
                    1, cmd, output="[colab] Backend returned HTTP 503 while allocating A100.")
            return subprocess.CompletedProcess(cmd, 0, "ready")

        with patch("batch.subprocess.run", side_effect=cli), \
             patch("batch.time.sleep") as pause, \
             self.assertRaises(subprocess.CalledProcessError):
            batch.generate([], "A100", "fake")
        self.assertEqual(calls.count("new"), 1)
        pause.assert_not_called()

    def test_allocation_timeout_is_not_retried(self):
        def cli(cmd, **kwargs):
            if cmd[1] == "new":
                raise subprocess.TimeoutExpired(cmd, 300)
            return subprocess.CompletedProcess(cmd, 0, "ready")

        with patch("batch.subprocess.run", side_effect=cli), \
             patch("batch.time.sleep") as pause, \
             self.assertRaises(subprocess.TimeoutExpired):
            batch.generate([], "A100", "fake")
        pause.assert_not_called()

    def test_gpu_fallback_only_on_confirmed_refusal(self):
        refusal = subprocess.CalledProcessError(1, ["colab"], output="Backend rejected accelerator")
        with patch("batch.generate", side_effect=[refusal, None]) as launch:
            batch.allocate([], ["A100", "H100"], "fake")
            self.assertEqual(launch.call_count,2)
        with patch("batch.generate", side_effect=subprocess.TimeoutExpired("colab",60)) as launch:
            with self.assertRaises(subprocess.TimeoutExpired):
                batch.allocate([], ["A100", "H100"], "fake")
            launch.assert_called_once()

    def test_invalid_input(self):
        self.manifest["assets"][0]["image"] = "../colab/batch.py"
        with self.assertRaises(ValueError):
            batch.plan(self.manifest, ["badger"], "512")


if __name__ == "__main__":
    unittest.main()
