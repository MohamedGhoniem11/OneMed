"""Make local review contact sheets without mutating the original UI evidence."""
import argparse
import json
import re
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
PALETTE = {"page": "#e9eef4", "panel": "#f7fafc", "text": "#112b44"}
SAFE_SLUG = re.compile(r"^[a-z0-9_-]+$")


def manifest(viewport: Path):
    manifest_file = viewport / "manifest.json"
    if not manifest_file.is_file():
        return []
    return json.loads(manifest_file.read_text(encoding="utf-8")).get("captures", [])


def make_sheet(viewport: Path, rows, role, output: Path):
    mobile = viewport.name == "mobile" or viewport.name.startswith("phone-") and viewport.name != "phone-landscape"
    cols, cell_w, cell_h = (3, 215, 370) if mobile else (2, 550, 370)
    canvas = Image.new("RGB", (cols * cell_w + 28, ((len(rows) + cols - 1) // cols) * cell_h + 45), PALETTE["page"])
    draw = ImageDraw.Draw(canvas)
    draw.text((16, 16), f"{role.replace('_', ' ')} | {viewport.name} | synthetic OneMed UI", fill=PALETTE["text"])
    for i, row in enumerate(rows):
        x, y = 14 + (i % cols) * cell_w, 40 + (i // cols) * cell_h
        draw.rounded_rectangle((x, y, x + cell_w - 10, y + cell_h - 12), radius=8, fill=PALETTE["panel"])
        draw.text((x + 10, y + 10), row["id"], fill=PALETTE["text"])
        image_path = viewport / role / f'{row["id"]}.png'
        if not image_path.is_file():
            draw.text((x + 10, y + 34), "No image available. See manifest.", fill=PALETTE["text"])
            continue
        with Image.open(image_path) as image:
            image.thumbnail((cell_w - 30, cell_h - 60), Image.Resampling.LANCZOS)
            canvas.paste(image.convert("RGB"), (x + (cell_w - image.width - 10) // 2, y + 33))
    canvas.save(output / f"{viewport.name}-{role}.png", optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("before", "after"))
    parser.add_argument("--mobile-matrix", action="store_true")
    parser.add_argument("--mobile-labels", action="store_true")
    args = parser.parse_args()
    if args.mobile_labels and (not args.mobile_matrix or args.phase != "after"):
        parser.error("--mobile-labels requires after --mobile-matrix")
    folder = "labels-after" if args.mobile_labels else args.phase
    base = ROOT / "reports" / "ui"
    if args.mobile_matrix:
        base = base / "mobile"
    evidence = base / folder
    output = evidence.parent / "review" / folder
    output.mkdir(parents=True, exist_ok=True)
    links = []
    variants = ("phone-320", "phone-360", "phone-390", "tablet-768", "desktop-1440", "phone-landscape") if args.mobile_matrix else ("desktop", "mobile")
    for viewport_name in variants:
        viewport = evidence / viewport_name
        grouped = {}
        for row in manifest(viewport):
            role, name = row["role"], row["id"]
            if row["outcome"] == "captured" and SAFE_SLUG.fullmatch(role) and SAFE_SLUG.fullmatch(name):
                grouped.setdefault(role, []).append(row)
        for role, rows in grouped.items():
            make_sheet(viewport, rows, role, output)
            links.append(f"- [{viewport_name} {role}]({viewport_name}-{role}.png): {len(rows)} originals in [`{viewport_name}/{role}`](../../{folder}/{viewport_name}/{role}/).")
    (output / "README.md").write_text("# Synthetic UI review sheets\n\n" + "\n".join(links) + "\n", encoding="utf-8")
    if args.mobile_matrix:
        summaries = {}
        for key in variants:
            rows = manifest(evidence / key)
            if not rows:
                summaries[key] = {"state": "not captured"}
                continue
            captured = [row for row in rows if row["outcome"] == "captured"]
            geometry = [row["responsive"] for row in captured if "responsive" in row]
            tiny = {}
            fields = {}
            for screen in geometry:
                for cls, count in screen["targets"].items():
                    current = tiny.setdefault(cls, {"targets": 0, "under44": 0})
                    current["targets"] += count["count"]
                    current["under44"] += count["under44"]
                for kind, count in screen["inputs"].items():
                    current = fields.setdefault(kind, {"inputs": 0, "under16": 0, "missingName": 0, "noVisibleAssociatedLabel": 0})
                    current["inputs"] += count["count"]
                    current["under16"] += count["below16"]
                    current["missingName"] += count["count"] - count["named"]
                    current["noVisibleAssociatedLabel"] += count["count"] - count["visibleLabel"]
            summaries[key] = {
                "captured": len(captured), "routePatterns": len({row["route"] for row in captured}),
                "skipped": len(rows) - len(captured), "geometryMeasured": len(geometry),
                "widthOverflowScreens": sum(bool(row["diagnostics"]["viewportOverflowPx"]) for row in captured),
                "unexpectedAppErrorScreens": sum(bool(row["diagnostics"]["appErrors"]) for row in captured),
                "touchProfilesMeasured": sum(row["touchProfile"] for row in geometry),
                "dockCaptionFailures": sum(bool(any(row.get("dockCaptions", {}).get(key, 0) for key in ("clipped","wrapped"))) for row in geometry),
                "controlsByCategory": tiny, "fieldsByType": fields,
            }
        (output / "summary.json").write_text(json.dumps(summaries, indent=2) + "\n", encoding="utf-8")
    print(f"{len(links)} contact sheets; originals unchanged.")


if __name__ == "__main__":
    main()
