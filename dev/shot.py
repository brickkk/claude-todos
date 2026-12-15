#!/usr/bin/env python3
"""Turns a terminal capture of dev/terminal.py into a PNG of the pane, in its colors.

usage: shot.py <capture.bin> <cols> <rows> <out.png> [--with-prompt]

The capture is replayed on a grid of cells with their colors and styles; the
pane (from its last top border to its bottom border, and with --with-prompt
the prompt box under it) is drawn as HTML, one fixed cell per character, the
box-drawing lines as CSS so they join without gaps, and Google Chrome takes
the picture at twice the pixel density. Capture with COLORTERM=truecolor and
FORCE_HYPERLINK=1 in DRIVE_ENV for the colors and links a modern terminal shows.
"""
import html
import os
import re
import subprocess
import sys
import tempfile

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
FG, BG = "#e8e6e1", "#1f1e1d"
CELL_W, CELL_H, PAD_X, PAD_Y, BAR = 8.43, 18, 20, 16, 30

BASIC = ["#000000", "#cd3131", "#0dbc79", "#e5e510", "#2472c8", "#bc3fbc", "#11a8cd", "#e5e5e5",
         "#666666", "#f14c4c", "#23d18b", "#f5f543", "#3b8eea", "#d670d6", "#29b8db", "#ffffff"]


def xterm(n):
    if n < 16:
        return BASIC[n]
    if n < 232:
        n -= 16
        steps = [0, 95, 135, 175, 215, 255]
        return "#%02x%02x%02x" % (steps[n // 36], steps[n // 6 % 6], steps[n % 6])
    level = 8 + (n - 232) * 10
    return "#%02x%02x%02x" % (level, level, level)


def replay(raw, cols, rows):
    blank = lambda: {"ch": " ", "fg": None, "bg": None, "b": False, "d": False, "i": False, "u": False}
    grid = [[blank() for _ in range(cols)] for _ in range(rows)]
    style = {"fg": None, "bg": None, "b": False, "d": False, "i": False, "u": False, "r": False}
    x = y = 0

    def scroll():
        grid.pop(0)
        grid.append([blank() for _ in range(cols)])

    def sgr(params):
        nums = [int(p) if p.isdigit() else 0 for p in params.split(";")] if params else [0]
        k = 0
        while k < len(nums):
            n = nums[k]
            if n == 0:
                style.update(fg=None, bg=None, b=False, d=False, i=False, u=False, r=False)
            elif n == 1: style["b"] = True
            elif n == 2: style["d"] = True
            elif n == 3: style["i"] = True
            elif n == 4: style["u"] = True
            elif n == 7: style["r"] = True
            elif n == 22: style["b"] = style["d"] = False
            elif n == 23: style["i"] = False
            elif n == 24: style["u"] = False
            elif n == 27: style["r"] = False
            elif 30 <= n <= 37: style["fg"] = BASIC[n - 30]
            elif 90 <= n <= 97: style["fg"] = BASIC[n - 90 + 8]
            elif 40 <= n <= 47: style["bg"] = BASIC[n - 40]
            elif 100 <= n <= 107: style["bg"] = BASIC[n - 100 + 8]
            elif n == 39: style["fg"] = None
            elif n == 49: style["bg"] = None
            elif n in (38, 48) and k + 1 < len(nums):
                key = "fg" if n == 38 else "bg"
                if nums[k + 1] == 5 and k + 2 < len(nums):
                    style[key] = xterm(nums[k + 2]); k += 2
                elif nums[k + 1] == 2 and k + 4 < len(nums):
                    style[key] = "#%02x%02x%02x" % tuple(nums[k + 2:k + 5]); k += 4
            k += 1

    i = 0
    while i < len(raw):
        ch = raw[i]
        if ch == "\x1b":
            m = re.match(r"\x1b\[([0-9;?<>=]*)([ -/]*)([@-~])", raw[i:])
            if m:
                params, final = m.group(1), m.group(3)
                plain = not params.startswith(("?", "<", ">", "="))
                nums = [int(p) if p.isdigit() else 0 for p in params.split(";")] if params and plain else []
                n = nums[0] if nums and nums[0] else 1
                if final == "m" and plain: sgr(params)
                elif final == "A": y = max(0, y - n)
                elif final == "B": y = min(rows - 1, y + n)
                elif final == "C": x = min(cols - 1, x + n)
                elif final == "D": x = max(0, x - n)
                elif final == "G": x = min(cols - 1, n - 1)
                elif final in "Hf":
                    y = min(rows - 1, (nums[0] if nums and nums[0] else 1) - 1)
                    x = min(cols - 1, (nums[1] if len(nums) > 1 and nums[1] else 1) - 1)
                elif final == "K":
                    mode = nums[0] if nums else 0
                    span = range(x, cols) if mode == 0 else range(0, x + 1) if mode == 1 else range(cols)
                    for c in span: grid[y][c] = blank()
                elif final == "J":
                    mode = nums[0] if nums else 0
                    if mode in (2, 3): grid[:] = [[blank() for _ in range(cols)] for _ in range(rows)]
                    elif mode == 0:
                        for c in range(x, cols): grid[y][c] = blank()
                        for r in range(y + 1, rows): grid[r] = [blank() for _ in range(cols)]
                i += len(m.group(0)); continue
            m = re.match(r"\x1b\][^\x07\x1b]*(\x07|\x1b\\)", raw[i:])
            if m: i += len(m.group(0)); continue
            m = re.match(r"\x1b[()][0-9A-B]|\x1b[=>78MDEc]", raw[i:])
            if m: i += len(m.group(0)); continue
            i += 1; continue
        if ch == "\r": x = 0
        elif ch == "\n":
            if y == rows - 1: scroll()
            else: y += 1
        elif ch == "\b": x = max(0, x - 1)
        elif ch >= " ":
            if x >= cols:
                x = 0
                if y == rows - 1: scroll()
                else: y += 1
            fg, bg = style["fg"], style["bg"]
            if style["r"]: fg, bg = bg or BG, fg or FG
            grid[y][x] = {"ch": ch, "fg": fg, "bg": bg, "b": style["b"], "d": style["d"], "i": style["i"], "u": style["u"]}
            x += 1
        i += 1
    return grid


LINES = {"─": "h", "━": "H", "│": "v", "╭": "tl", "╮": "tr", "╰": "bl", "╯": "br"}


def page(grid, top, bottom):
    rows_html = []
    for row in grid[top:bottom + 1]:
        cells = []
        for cell in row:
            kind = LINES.get(cell["ch"])
            css = []
            if cell["fg"]: css.append(f"color:{cell['fg']}")
            if cell["bg"]: css.append(f"background:{cell['bg']}")
            if cell["b"]: css.append("font-weight:700")
            if cell["d"]: css.append("opacity:.5")
            if cell["i"]: css.append("font-style:italic")
            if cell["u"]: css.append("text-decoration:underline")
            attr = f' style="{";".join(css)}"' if css else ""
            if kind:
                cells.append(f'<i class="c {kind}"{attr}></i>')
            else:
                cells.append(f'<i class="c"{attr}>{html.escape(cell["ch"]) if cell["ch"] != " " else "&#160;"}</i>')
        rows_html.append(f'<div class="r">{"".join(cells)}</div>')
    cols = len(grid[0])
    width = round(PAD_X * 2 + cols * CELL_W)
    height = BAR + PAD_Y * 2 + (bottom - top + 1) * CELL_H
    doc = f"""<!doctype html><meta charset="utf-8"><style>
html,body{{margin:0;background:transparent}}
.w{{width:{width}px;height:{height}px;background:{BG};border-radius:12px;overflow:hidden;box-sizing:border-box;border:1px solid #3a3936}}
.b{{height:{BAR}px;display:flex;align-items:center;gap:8px;padding:0 13px;background:#2a2927}}
.b span{{width:12px;height:12px;border-radius:50%}}
.t{{padding:{PAD_Y}px {PAD_X}px;color:{FG};font:14px/{CELL_H}px Menlo,"SF Mono",monospace;-webkit-font-smoothing:antialiased}}
.r{{display:flex;height:{CELL_H}px}}
.c{{display:inline-block;width:{CELL_W}px;height:{CELL_H}px;position:relative;text-align:center;font-style:normal;white-space:pre}}
.h:before,.H:before,.v:before,.tl:before,.tr:before,.bl:before,.br:before{{content:"";position:absolute;border:0 solid currentColor}}
.h:before{{left:0;right:0;top:50%;border-top-width:1px}}
.H:before{{left:0;right:0;top:calc(50% - 1px);border-top-width:2px}}
.v:before{{top:0;bottom:0;left:50%;border-left-width:1px}}
.tl:before{{left:50%;right:0;top:50%;bottom:0;border-left-width:1px;border-top-width:1px;border-top-left-radius:5px}}
.tr:before{{left:0;right:50%;top:50%;bottom:0;border-right-width:1px;border-top-width:1px;border-top-right-radius:5px}}
.bl:before{{left:50%;right:0;top:0;bottom:50%;border-left-width:1px;border-bottom-width:1px;border-bottom-left-radius:5px}}
.br:before{{left:0;right:50%;top:0;bottom:50%;border-right-width:1px;border-bottom-width:1px;border-bottom-right-radius:5px}}
</style><div class="w"><div class="b"><span style="background:#ff5f57"></span><span style="background:#febc2e"></span><span style="background:#28c840"></span></div><div class="t">{"".join(rows_html)}</div></div>"""
    return doc, width, height


def main():
    path, cols, rows, out = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
    with_prompt = "--with-prompt" in sys.argv[5:]
    grid = replay(open(path, "rb").read().decode("utf-8", "replace"), cols, rows)
    text = ["".join(cell["ch"] for cell in row) for row in grid]
    tops = [k for k, line in enumerate(text) if line.startswith("╭")]
    if not tops:
        sys.exit("no pane in the capture")
    top = tops[-1]
    bottom = next(k for k in range(top, rows) if text[k].startswith("╰"))
    if with_prompt:
        prompt = next((k for k in range(bottom, rows) if text[k].startswith("❯")), bottom)
        bottom = min(rows - 1, prompt + 1)
    doc, width, height = page(grid, top, bottom)
    with tempfile.TemporaryDirectory() as folder:
        sheet = os.path.join(folder, "shot.html")
        open(sheet, "w").write(doc)
        subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                        "--force-device-scale-factor=2", "--default-background-color=00000000",
                        f"--window-size={width},{height}", f"--screenshot={os.path.abspath(out)}",
                        "file://" + sheet], check=True, capture_output=True, timeout=60)
    print(f"{out}: {width}x{height} points, rows {top}-{bottom}")


if __name__ == "__main__":
    main()
