#!/usr/bin/env python3
"""Render a weekly lateness bar chart PNG from JSON on stdin.

Input JSON:
{
  "title": str,
  "subtitle": str,
  "bars": [{"label": str, "value": number, "detail": str}],
  "footer": str
}
Writes PNG bytes to stdout. Exit 0 on success.
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError as exc:
    sys.stderr.write(f"Pillow missing: {exc}\n")
    sys.exit(2)


def find_font(size: int) -> ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "/Library/Fonts/Arial Unicode.ttf",
    ]
    for path in candidates:
        if Path(path).is_file():
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def main() -> int:
    raw = sys.stdin.read()
    data = json.loads(raw)
    bars = data.get("bars") or []
    title = str(data.get("title") or "Lateness")
    subtitle = str(data.get("subtitle") or "")
    footer = str(data.get("footer") or "")

    width = 1000
    left = 220
    right = 40
    top = 110
    bottom = 70 if footer else 40
    row_h = 54
    height = top + max(len(bars), 1) * row_h + bottom
    img = Image.new("RGB", (width, height), (248, 250, 252))
    draw = ImageDraw.Draw(img)
    font_title = find_font(28)
    font_sub = find_font(18)
    font_label = find_font(18)
    font_value = find_font(16)

    draw.rectangle((0, 0, width, 86), fill=(15, 23, 42))
    draw.text((28, 18), title, fill=(248, 250, 252), font=font_title)
    if subtitle:
        draw.text((28, 52), subtitle, fill=(148, 163, 184), font=font_sub)

    max_val = max([float(b.get("value") or 0) for b in bars] + [1.0])
    chart_w = width - left - right

    if not bars:
        draw.text((left, top + 10), "No attendance data", fill=(100, 116, 139), font=font_label)
    else:
        for i, bar in enumerate(bars):
            y = top + i * row_h
            label = str(bar.get("label") or "")[:28]
            value = float(bar.get("value") or 0)
            detail = str(bar.get("detail") or "")
            bar_w = int((value / max_val) * chart_w) if max_val else 0
            bar_w = max(bar_w, 4 if value > 0 else 0)
            # label
            draw.text((20, y + 8), f"{i + 1}. {label}", fill=(30, 41, 59), font=font_label)
            # track
            draw.rounded_rectangle(
                (left, y + 10, left + chart_w, y + 34),
                radius=8,
                fill=(226, 232, 240),
            )
            if bar_w > 0:
                # warmer red for more lateness
                intensity = min(1.0, value / max_val)
                color = (
                    int(220 - 40 * (1 - intensity)),
                    int(80 + 40 * (1 - intensity)),
                    int(70 + 20 * (1 - intensity)),
                )
                draw.rounded_rectangle(
                    (left, y + 10, left + bar_w, y + 34),
                    radius=8,
                    fill=color,
                )
            draw.text(
                (left, y + 36),
                detail or f"{value:g} min",
                fill=(71, 85, 105),
                font=font_value,
            )

    if footer:
        draw.text((28, height - 36), footer, fill=(100, 116, 139), font=font_sub)

    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    sys.stdout.buffer.write(buf.getvalue())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
