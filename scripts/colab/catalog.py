"""Summarize reviewed builds without editing game assets or granting approval."""
from html import escape
import json
from pathlib import Path

ART = Path(__file__).resolve().parents[1] / "image-to-3d"


def read(path):
    return json.loads(path.read_text())


def catalog(manifest, directories):
    history = read(ART / "decisions.json")
    entries = []
    cards = []
    for directory in directories:
        job = read(directory / "raw.json")
        name = job["name"]
        asset = next(a for a in manifest["assets"] if a["name"] == name)
        finish = read(directory / "finish.json")
        packed = read(directory / "runtime.json")
        result = read(directory / "metrics.json")
        metrics = result["metrics"]
        if len(metrics) == 5:
            base, _, near, far, tiny = metrics
            compared = "baseline"
        else:
            base, near, far, tiny = metrics
            compared = "raw"
        delta = [(near["size"][i] / base["size"][i] - 1) * 100 for i in (0, 2)]
        issues = []
        if result["missing"]:
            issues.append("Missing " + ", ".join(result["missing"]))
        if compared == "raw":
            issues.append("No baseline GLB; sizes compared to raw")
        if max(map(abs, delta)) > 15:
            issues.append(f"Width {delta[0]:+.0f}% and depth {delta[1]:+.0f}% versus {compared}")
        reviewed = all((directory / item).exists() for item in
                       (f"{name}-rest.png", "motion.webp", "faces.webp", "acting.json", "contacts.json", "motion.stamp.json"))
        if asset["rig"] and not reviewed:
            issues.append("Missing runtime motion review")
        decisions = [d for d in history["reviews"] if d["key"] == job["key"]]
        version = read(directory / "pack.stamp.json")["key"]
        approved = bool(decisions and decisions[-1]["status"] == "approved"
                        and decisions[-1].get("build") == version and not issues)
        rows = []
        for level in [near, far, tiny]:
            key = level["level"].lower()
            runtime = packed[key]
            rows.append(f'<tr><th><a href="{name}/{job["key"]}/{key}.runtime.glb">{key.title()}</a></th>'
                        f'<td>{finish[key]["triangles"]:,}</td><td>{level["drawCalls"]}</td>'
                        f'<td>{runtime["bytes"]/1000:.0f} KB</td><td>{level["meanPixelError"]:.2f}</td></tr>')
        entries.append(dict(name=name, key=job["key"], build=version, tier=job["tier"],
                            approved=approved, warnings=issues, history=decisions, metrics=result,
                            runtime=packed, profile=asset["profile"], anchors=asset["anchors"],
                            wear=asset["wear"], dynamic=asset["dynamic"]))
        url = name + "/" + job["key"]
        performance = (f' · <a href="{url}/motion.webp">Motion</a> · <a href="{url}/{name}-rest.png">Rest</a> · <a href="{url}/faces.webp">Faces</a> · <a href="{url}/contacts.json">Contacts</a> · <a href="{url}/acting.json">Acting</a>'
                       if asset["rig"] and reviewed else "")
        notes = "".join(f'<p>{escape(d["note"])}</p>' for d in decisions)
        cards.append(f"""<section id="{name}"><div><small>{escape(asset['profile'])} · {job['tier']} · {"Approved" if approved else "Study"}</small>
<h2>{escape(name.replace('_',' ').title())}</h2>{notes}
<p class="flag">{escape(' · '.join(issues))}</p>
<p>Keep live · {escape(', '.join(asset['dynamic']))}</p>
<table><tr><th>GLB</th><th>Faces</th><th>Draws</th><th>Size</th><th>Error</th></tr>{''.join(rows)}</table>
<p><a href="{url}/review.png">Orbit and poses</a> · <a href="{url}/porch.png">Cottage views</a>{performance}</p></div>
<a href="{url}/porch.png"><img alt="Three {name} finishes in daylight, at dusk and wet" src="{url}/porch.png"></a></section>""")
    out = ART / "out"
    sessions = out / "runs.jsonl"
    runs = [json.loads(line) for line in sessions.read_text().splitlines()] if sessions.exists() else []
    (out / "catalog.json").write_text(json.dumps(dict(assets=entries,runs=runs,
        pilot=history["pilot"]), indent=2)+"\n")
    (out / "index.html").write_text("""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Village study book</title>
<style>body{background:#faf6ea;color:#372e28;font:17px/1.55 Georgia,serif;max-width:1240px;margin:auto;padding:4vw}
h1,h2{font-weight:normal;margin:0;line-height:1.2}h1{font-size:clamp(38px,6vw,66px)}h2{font-size:36px}
small,table{font:14px/1.6 system-ui}small{letter-spacing:.11em;text-transform:uppercase;color:#616c48}
section{display:grid;grid-template-columns:2fr 3fr;gap:4%;padding:36px 0;border-top:1px solid #c9bfa7;align-items:center}
table{width:100%;text-align:right;border-collapse:collapse}th,td{padding:5px;border-bottom:1px solid #ddd3bf}th:first-child{text-align:left}
a{color:#355f58;text-underline-offset:4px}img{width:100%;display:block}.flag{color:#93452a}
@media(max-width:760px){section{display:block}}</style>
<main><small>Watercolor village &nbsp; / &nbsp; Asset review</small><h1>Village study book</h1>
<p>Compare each study with the cottage. Open the orbit sheet for the original and all three distances.
Draws include ink. Error is the worst sampled mean RGB difference on visible pixels, out of 255.</p>"""
        + "".join(cards) + "</main></html>")
    print(out / "index.html")
