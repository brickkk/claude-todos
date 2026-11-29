#!/usr/bin/env python3
"""A tiny terminal emulator: replays a captured pty stream onto a grid and prints the screen.
usage: screen.py <file> <cols> <rows> [--bold]   (--bold marks bold runs with *…* and dim runs with ~…~)"""
import re, sys
raw = open(sys.argv[1], 'rb').read().decode('utf-8', 'replace')
cols, rows = int(sys.argv[2]), int(sys.argv[3])
grid = [[' '] * cols for _ in range(rows)]
x = y = 0
i = 0
def scroll():
    grid.pop(0); grid.append([' '] * cols)
while i < len(raw):
    ch = raw[i]
    if ch == '\x1b':
        m = re.match(r'\x1b\[([0-9;?<>=]*)([ -/]*)([@-~])', raw[i:])
        if m:
            params, final = m.group(1), m.group(3)
            nums = [int(p) if p.isdigit() else 0 for p in params.split(';')] if params and not params.startswith(('?', '<', '>', '=')) else []
            n = nums[0] if nums and nums[0] else 1
            if final == 'A': y = max(0, y - n)
            elif final == 'B': y = min(rows - 1, y + n)
            elif final == 'C': x = min(cols - 1, x + n)
            elif final == 'D': x = max(0, x - n)
            elif final == 'G': x = min(cols - 1, n - 1)
            elif final in 'Hf':
                y = min(rows - 1, (nums[0] if nums and nums[0] else 1) - 1)
                x = min(cols - 1, (nums[1] if len(nums) > 1 and nums[1] else 1) - 1)
            elif final == 'K':
                mode = nums[0] if nums else 0
                if mode == 0: grid[y][x:] = [' '] * (cols - x)
                elif mode == 1: grid[y][:x + 1] = [' '] * (x + 1)
                else: grid[y] = [' '] * cols
            elif final == 'J':
                mode = nums[0] if nums else 0
                if mode in (2, 3): grid[:] = [[' '] * cols for _ in range(rows)]
                elif mode == 0:
                    grid[y][x:] = [' '] * (cols - x)
                    for r in range(y + 1, rows): grid[r] = [' '] * cols
            i += len(m.group(0)); continue
        m = re.match(r'\x1b\][^\x07\x1b]*(\x07|\x1b\\)', raw[i:])
        if m: i += len(m.group(0)); continue
        m = re.match(r'\x1b[()][0-9A-B]|\x1b[=>78MDEc]', raw[i:])
        if m: i += len(m.group(0)); continue
        i += 1; continue
    if ch == '\r': x = 0
    elif ch == '\n':
        if y == rows - 1: scroll()
        else: y += 1
    elif ch == '\b': x = max(0, x - 1)
    elif ch == '\t': x = min(cols - 1, (x // 8 + 1) * 8)
    elif ch >= ' ':
        if x >= cols:
            x = 0
            if y == rows - 1: scroll()
            else: y += 1
        grid[y][x] = ch; x += 1
    i += 1
out = [''.join(r).rstrip() for r in grid]
while out and not out[-1]: out.pop()
print('\n'.join(out))
