"""Real three-pane handoff test. Run after building the debug binary."""
import os
from pathlib import Path
import pty
import select
import shlex
import subprocess
import tempfile
import termios
import time

BIN = Path(__file__).resolve().parents[1] / "target/debug/aeolus-tui"


def test_handoff():
    with tempfile.TemporaryDirectory(prefix="aeolus-nav-", dir="/tmp") as tmp:
        env = dict(HOME=tmp, PATH=os.environ["PATH"], TERM="xterm-256color",
                   SHELL="/bin/sh", LC_ALL="C.UTF-8", AEOLUS_HOME=tmp,
                   AEOLUS_SOCKET=tmp + "/offline.sock")
        tmux = ["tmux", "-S", tmp + "/tmux.sock"]

        def run(*args):
            return subprocess.check_output(tmux + list(args), env=env, text=True).strip()

        master, slave = pty.openpty()
        termios.tcsetwinsize(slave, (30, 200))
        center = run("-f", "/dev/null", "new-session", "-d", "-P", "-F", "#{pane_id}",
                     "-x", "200", "-y", "30", shlex.quote(str(BIN)))
        client = None
        try:
            def split(side):
                return run("split-window", "-d", "-h", *side, "-l", "30", "-P",
                           "-F", "#{pane_id}", "-t", center, "sleep 60")

            left = split(["-b"])
            right = split([])
            # Simulate a navigator that forwards both keys to Aeolus.
            for key in ("C-h", "C-l"):
                run("bind-key", "-n", key, "send-keys", key)
            client = subprocess.Popen(tmux + ["attach-session"], env=env,
                                      stdin=slave, stdout=slave, stderr=slave)

            def check(keys, target, label):
                os.write(master, keys)
                deadline = time.monotonic() + 4
                while time.monotonic() < deadline:
                    if select.select([master], [], [], 0.03)[0]:
                        os.read(master, 65536)
                    active = run("display-message", "-p", "#{pane_id}")
                    status = (run("capture-pane", "-p", "-t", center).splitlines() or [""])[-1]
                    if active == target and label in status and run("list-clients"):
                        return
                raise AssertionError((keys, target, label, active, status))

            check(b"", center, "NORMAL  Draft")
            check(b"\x08", left, "Draft")
            run("select-pane", "-t", center)
            check(b" e\x08", center, "Subjects")
            check(b"\x08", left, "Subjects")
            run("select-pane", "-t", center)
            check(b"\x0c", center, "Reader")
            check(b"\x0c", right, "Reader")
            run("select-pane", "-t", center)
            check(b" f\x0c", center, "Activity")
            check(b"\x0c", right, "Activity")
            run("select-pane", "-t", center)
            check(b"\x08", center, "Reader")
            check(b" e\x08", left, "Reader")
            run("select-pane", "-t", center)
            check(b" f\x0c", right, "Reader")
        finally:
            run("kill-server")
            if client:
                client.kill()
                client.wait(timeout=5)
            os.close(slave)
            os.close(master)


if __name__ == "__main__":
    test_handoff()
