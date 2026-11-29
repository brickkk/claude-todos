#!/usr/bin/env python3
"""Runs the desktop app's bundled CLI in a pty, types what it is told, and saves what the terminal showed (replay it with screen.py).
example: DRIVE_ENV="CLAUDE_CONFIG_DIR=/tmp/cfg;ANTHROPIC_API_KEY=sk-ant-none" DRIVE_ARGS=$'--plugin-dir\x1f'"$PWD"$'\x1f--setting-sources\x1f' python3 dev/terminal.py 100 60 /tmp/out.bin wait:5 'key:\x1b[A' 'key:\r' wait:5 type:/todos 'key:\r' wait:3
(the first two keys answer "use this API key?" with Yes; a fresh CLAUDE_CONFIG_DIR needs .claude.json with hasCompletedOnboarding and the folder trusted)
usage: drive.py <cols> <rows> <outfile> <step> [<step> ...]   step: 'wait:<s>' | 'key:<bytes as python escape>' | 'type:<text>'"""
import os, pty, re, select, sys, time, fcntl, struct, termios
import glob
def bundled_cli():
    """The CLI the desktop app ships: the newest build under its claude-code folder."""
    found = sorted(glob.glob(os.path.expanduser("~/Library/Application Support/Claude/claude-code/*/*/claude.app/Contents/MacOS/claude")))
    if not found: sys.exit("no bundled Claude CLI found under ~/Library/Application Support/Claude/claude-code")
    return found[-1]
CL = bundled_cli()
cols, rows, out = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
steps = sys.argv[4:]
env = {k: os.environ[k] for k in ("HOME", "USER", "LOGNAME", "PATH", "TMPDIR") if k in os.environ}
env.update({"SHELL": "/bin/zsh", "LANG": "en_US.UTF-8", "TERM": "xterm-256color", "COLUMNS": str(cols), "LINES": str(rows)})
for pair in filter(None, os.environ.get("DRIVE_ENV", "").split(";")):
    k, _, v = pair.partition("="); env[k] = v
args = [CL] + os.environ.get("DRIVE_ARGS", "").split("\x1f") if os.environ.get("DRIVE_ARGS") else [CL]
pid, fd = pty.fork()
if pid == 0:
    os.execve(CL, args, env)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
buf = bytearray()
def pump(seconds):
    end = time.time() + seconds
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.1)
        if r:
            try: data = os.read(fd, 65536)
            except OSError: return False
            if not data: return False
            buf.extend(data)
    return True
for step in steps:
    kind, _, arg = step.partition(":")
    if kind == "wait": pump(float(arg))
    elif kind == "key": os.write(fd, arg.encode().decode("unicode_escape").encode("latin1")); pump(0.4)
    elif kind == "type":
        for ch in arg: os.write(fd, ch.encode()); pump(0.02)
    elif kind == "mark": buf.extend(f"\n<<<MARK {arg}>>>\n".encode())
open(out, "wb").write(bytes(buf))
try: os.kill(pid, 9)
except Exception: pass
