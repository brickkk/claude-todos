#!/usr/bin/env python3
"""Drives the desktop app's bundled CLI the way the app does (stream-json + stdio permission prompts), headless.
With dev/probe as one of the plugin dirs no model login is needed: the probe plays the model.
example: HARNESS_ENV="CLAUDE_CONFIG_DIR=/tmp/cfg" python3 dev/harness.py default "$PWD,$PWD/dev/probe" 'probe-call {"add":[{"project":"Probe","title":"Test"}]}' /todos
usage: harness.py <permission-mode> <plugin-dir>[,<plugin-dir>...] <prompt> [<prompt> ...]   (extra CLI args via HARNESS_ARGS)"""
import json, os, shlex, subprocess, sys, threading, time

import glob
def bundled_cli():
    """The CLI the desktop app ships: the newest build under its claude-code folder."""
    found = sorted(glob.glob(os.path.expanduser("~/Library/Application Support/Claude/claude-code/*/*/claude.app/Contents/MacOS/claude")))
    if not found: sys.exit("no bundled Claude CLI found under ~/Library/Application Support/Claude/claude-code")
    return found[-1]
CL = bundled_cli()
mode, plugin_dirs, prompts = sys.argv[1], sys.argv[2], sys.argv[3:]
answer_delay = float(os.environ.get("HARNESS_ANSWER_DELAY", "1.5"))
behavior = os.environ.get("HARNESS_BEHAVIOR", "allow")

args = [CL, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
        "--permission-prompt-tool", "stdio", "--no-session-persistence", "--model", "haiku",
        "--setting-sources", os.environ.get("HARNESS_SOURCES", ""), "--permission-mode", mode]
for d in filter(None, plugin_dirs.split(",")):
    args += ["--plugin-dir", d]
args += shlex.split(os.environ.get("HARNESS_ARGS", ""))

env = {k: os.environ[k] for k in ("HOME", "USER", "LOGNAME", "PATH", "TMPDIR") if k in os.environ}
env.update({"SHELL": "/bin/zsh", "LANG": "en_US.UTF-8"})
for pair in filter(None, os.environ.get("HARNESS_ENV", "").split(";")):
    k, _, v = pair.partition("=")
    env[k] = v

p = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env, cwd=os.environ.get("HARNESS_CWD", os.getcwd()))
t0 = time.time()
def stamp(): return f"[{time.time()-t0:6.2f}s]"
def send(obj):
    p.stdin.write(json.dumps(obj) + "\n"); p.stdin.flush()
def user(text):
    print(stamp(), "HOST -> user:", text, flush=True)
    send({"type": "user", "message": {"role": "user", "content": text}, "parent_tool_use_id": None, "session_id": ""})

threading.Thread(target=lambda: [print(stamp(), "STDERR", l.rstrip()[:300], flush=True) for l in p.stderr], daemon=True).start()
queue = list(prompts)
def step():
    """Sends the next prompt. A queue entry `@sh <command>` is run here on the Mac instead (to change a file between two prompts), then the one after it is taken."""
    while queue and queue[0].startswith("@sh "):
        command = queue.pop(0)[4:]
        done = subprocess.run(command, shell=True, capture_output=True, text=True)
        print(stamp(), "HOST ran:", command[:140], "->", done.returncode, (done.stdout + done.stderr).strip()[:200], flush=True)
    if queue:
        user(queue.pop(0))
        return True
    return False
step()
for line in p.stdout:
    try: m = json.loads(line)
    except Exception:
        print(stamp(), "RAW", line[:200]); continue
    t = m.get("type")
    if t == "control_request":
        r = m["request"]
        print(stamp(), "CLI -> control_request", r.get("subtype"), r.get("tool_name"), json.dumps(r.get("input"))[:120], flush=True)
        if r.get("subtype") == "can_use_tool":
            time.sleep(answer_delay)
            if behavior == "allow":
                inp = dict(r.get("input") or {})
                if r.get("tool_name") == "AskUserQuestion":
                    inp["answers"] = {q["question"]: q["options"][0]["label"] for q in inp.get("questions", [])}
                resp = {"behavior": "allow", "updatedInput": inp}
            else:
                resp = {"behavior": "deny", "message": "denied by harness"}
            print(stamp(), "HOST -> control_response", behavior, flush=True)
            send({"type": "control_response", "response": {"subtype": "success", "request_id": m["request_id"], "response": resp}})
        else:
            send({"type": "control_response", "response": {"subtype": "success", "request_id": m["request_id"], "response": {}}})
    elif t == "system":
        sub = m.get("subtype")
        if sub == "init":
            print(stamp(), "CLI system init: mode=%s plugins=%s" % (m.get("permissionMode"), [x.get("name") for x in m.get("plugins", [])]), flush=True)
        else:
            print(stamp(), "CLI system", sub, json.dumps(m)[:260], flush=True)
    elif t == "assistant":
        for b in m["message"]["content"]:
            print(stamp(), "CLI assistant", b.get("type"), (b.get("text") or b.get("name") or "")[:100], flush=True)
    elif t == "user":
        c = m["message"]["content"]
        if isinstance(c, list):
            for b in c:
                if b.get("type") == "tool_result":
                    print(stamp(), "CLI tool_result", "ERR" if b.get("is_error") else "ok", json.dumps(b.get("content"))[:160], flush=True)
    elif t == "result":
        print(stamp(), "CLI result", m.get("subtype"), "is_error=%s" % m.get("is_error"), repr((m.get("result") or "")[:120]), flush=True)
        time.sleep(float(os.environ.get("HARNESS_GAP", "0.5")))
        if not step():
            time.sleep(float(os.environ.get("HARNESS_LINGER", "1.5")))
            p.stdin.close()
    elif t in ("stream_event", "rate_limit_event"):
        pass
    else:
        print(stamp(), "CLI", t, json.dumps(m)[:200], flush=True)
p.wait()
print(stamp(), "exit", p.returncode)
