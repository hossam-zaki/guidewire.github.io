#!/usr/bin/env python3
"""Copy the icons and calculator inputs from the app repo into this site.

    python3 sync_from_app.py ../IR-Essentials-1

The app (IR-Essentials, Flutter) is the source of truth. This script:

  * copies every procedure icon in the app's assets/icons/ into assets/icons/,
    removing icons the app no longer has;
  * copies assets/icons/supply_room/ into assets/supply/;
  * copies the Supply Room device photos and their sources.json
    (assets/images/supply_room/ in the app) into assets/supply-photos/;
  * reads lib/constants/procedure_icons.dart and writes assets/icons/icons.json:
    the icon-name -> file map, the alias spellings, and the procedure-name
    overrides, so build.py picks the same icon for each guide as the app does;
  * reads lib/constants/procedure_categories.dart and writes
    static/categories.json: the seven guide categories and which guide goes
    in which, so the site files each guide where the app does;
  * compiles the app's lib/utils/pe_category_engine.dart (2026 AHA/ACC acute
    PE categories) into static/pe_category_engine.js for /calculators/pe-category/;
  * reads the calculator categories, inputs and fields from the app's
    lib/pages/calculators_page.dart and lib/utils/calculator_engine.dart and
    writes static/calculators.json, the form the /calculators/ page shows.
    The scoring itself lives in static/calculators.js; check it against the
    app with tests/calculators_vs_app.test.js.

Procedure icons are tinted with the guide's category colour on the site (a CSS
mask) and in the app (a colour filter). The app's filter keeps light areas of an
icon see-through, so the white highlights in the filled icons stay visible.
A CSS mask only uses an image's alpha, so each copied icon gets the same rule
built in: an SVG filter that sets alpha = alpha - red. Black line art (red 0)
is unchanged; white (red 1) becomes transparent.

Run it after changing icons in the app, then commit the result here.
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SITE = Path(__file__).resolve().parent
ICONS = SITE / "assets" / "icons"
SUPPLY = SITE / "assets" / "supply"
SUPPLY_PHOTOS = SITE / "assets" / "supply-photos"
MANIFEST = ICONS / "icons.json"
CALCULATORS = SITE / "static" / "calculators.json"
ENGINE_JS = SITE / "static" / "calculator_engine.js"
PE_ENGINE_JS = SITE / "static" / "pe_category_engine.js"
CATEGORIES = SITE / "static" / "categories.json"

# Entry point compiled with the app's CalculatorEngine into static/calculator_engine.js.
# It defines one global, GWEngine(name, valuesJson) -> resultJson, so the site
# scores every calculator with the app's own code. Number inputs are told apart
# from yes/no and dropdown answers by the field types in calculators.json, the
# way the app's form builds the engine's two maps.
ENGINE_ENTRY = """\
import 'dart:convert';
import 'dart:js_interop';

import '%(engine)s';

const _numberKeys = <String>{%(number_keys)s};

@JS('GWEngine')
external set _gwEngine(JSFunction f);

void main() {
  _gwEngine = ((JSString name, JSString valuesJson) {
    final values = (jsonDecode(valuesJson.toDart) as Map).cast<String, dynamic>();
    final numbers = {for (final k in _numberKeys) k: ''};
    final choices = <String, dynamic>{};
    values.forEach((k, v) {
      if (_numberKeys.contains(k)) {
        numbers[k] = v == null ? '' : '$v'.trim();
      } else {
        choices[k] = v == '' ? null : v;
      }
    });
    final r = CalculatorEngine(numberFields: numbers, choices: choices)
        .calculate(name.toDart);
    return jsonEncode({
      'ok': r.canCalculate,
      'score': r.scoreText,
      'details': r.details,
      'text': r.interpretation,
    }).toJS;
  }).toJS;
}
"""

# Entry point compiled with the app's PeCategoryEngine (2026 AHA/ACC acute PE
# categories) into static/pe_category_engine.js. It defines one global,
# GWPeCategory(inputsJson, field, valueJson) -> stateJson: it sets one answer
# through the app's own linked setters (field "" sets nothing), then returns
# the whole screen (steps shown, score line, category and recommendations).
PE_ENGINE_ENTRY = """\
import 'dart:convert';
import 'dart:js_interop';

import '%(engine)s';

@JS('GWPeCategory')
external set _gwPe(JSFunction f);

void main() {
  _gwPe = ((JSString inputsJson, JSString field, JSString valueJson) {
    final inputs = PeInputs.fromJson(
        (jsonDecode(inputsJson.toDart) as Map).cast<String, dynamic>());
    final f = field.toDart;
    if (f.isNotEmpty) inputs.set(f, jsonDecode(valueJson.toDart));
    return jsonEncode(PeCategoryEngine.stateJson(inputs)).toJS;
  }).toJS;
}
"""

TINT_FILTER = (
    '<defs><filter id="gw-tint" color-interpolation-filters="sRGB">'
    '<feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -1 0 0 1 0"/>'
    "</filter></defs>"
)


def with_tint(svg: str) -> str:
    """Wrap the drawing in the alpha = alpha - red filter (see module docstring)."""
    if 'id="gw-tint"' in svg:
        return svg
    open_tag = re.search(r"<svg\b[^>]*>", svg)
    close = svg.rfind("</svg>")
    if not open_tag or close < 0:
        raise ValueError("not an <svg> document")
    i = open_tag.end()
    return svg[:i] + TINT_FILTER + '<g filter="url(#gw-tint)">' + svg[i:close] + "</g>" + svg[close:]


def parse_procedure_icons(dart: str) -> dict:
    """Pull the icon tables out of the app's procedure_icons.dart."""
    consts = dict(re.findall(r"static const String (\w+) = '([^']*)';", dart))

    def block(name: str) -> str:
        m = re.search(rf"{name}\s*=\s*[\[{{](.*?)[\]}}];", dart, re.S)
        if not m:
            raise ValueError(f"{name} not found in procedure_icons.dart")
        return m.group(1)

    icons = {k: Path(v).name for k, v in re.findall(r"'([^']+)':\s*'\$_basePath/([^']+)'", block("_iconPaths"))}
    aliases = {k: consts[v] for k, v in re.findall(r"'([^']+)':\s*(\w+)", block("_aliases"))}
    by_name = [[m, consts[v]] for m, v in re.findall(r"\('([^']+)',\s*(\w+)\)", block("_byProcedureName"))]
    for key in [*aliases.values(), *(k for _, k in by_name)]:
        if key not in icons:
            raise ValueError(f"procedure_icons.dart refers to unknown icon {key!r}")
    return {"icons": icons, "aliases": aliases, "byProcedureName": by_name}


# --- Dart constant literals -------------------------------------------------
# Enough of Dart to read the app's const tables: strings (adjacent ones joined),
# numbers, lists, maps, identifiers and constructor calls with named arguments.

_TOKEN = re.compile(
    r"""(?P<ws>\s+|//[^\n]*|/\*.*?\*/)"""
    r"""|(?P<str>r?(?:'{3}.*?'{3}|"{3}.*?"{3}|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"))"""
    r"""|(?P<num>0x[0-9A-Fa-f]+|\d+(?:\.\d+)?)"""
    r"""|(?P<id>[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)"""
    r"""|(?P<p>[\[\]{}(),:<>])""",
    re.S,
)
_ESC = {"n": "\n", "t": "\t", "r": "\r", "'": "'", '"': '"', "\\": "\\", "$": "$"}


def _dart_str(tok: str) -> str:
    raw = tok.startswith("r")
    if raw:
        tok = tok[1:]
    q = 3 if tok[:3] in ("\'\'\'", '"""') else 1
    body = tok[q:-q]
    if raw:
        return body
    if re.search(r"(?<!\\)\$", body):
        raise ValueError(f"string interpolation not supported: {tok[:40]!r}")
    return re.sub(r"\\(u\{[0-9A-Fa-f]+\}|u[0-9A-Fa-f]{4}|.)",
                  lambda m: chr(int(m.group(1)[1:].strip("{}"), 16)) if m.group(1)[0] == "u" and len(m.group(1)) > 1
                  else _ESC.get(m.group(1), m.group(1)), body)


class _DartReader:
    def __init__(self, src: str, pos: int):
        self.src, self.pos, self.toks, self.i = src, pos, [], 0

    def _fill(self, n: int) -> None:
        # Tokens are read only as far as the constant goes; the code after it
        # isn't Dart this reader understands.
        while len(self.toks) < n and self.pos < len(self.src):
            m = _TOKEN.match(self.src, self.pos)
            if not m:
                raise ValueError(f"can't read Dart at {self.src[self.pos:self.pos+30]!r}")
            self.pos = m.end()
            if m.lastgroup != "ws":
                self.toks.append((m.lastgroup, m.group()))

    def peek(self, ahead: int = 0):
        self._fill(self.i + ahead + 1)
        return self.toks[self.i + ahead] if self.i + ahead < len(self.toks) else (None, None)

    def take(self, want=None):
        kind, val = self.peek()
        if want is not None and val != want:
            raise ValueError(f"expected {want!r}, got {val!r}")
        self.i += 1
        return kind, val

    def skip_type_args(self):
        if self.peek()[1] == "<":
            depth = 0
            while True:
                _, v = self.take()
                depth += {"<": 1, ">": -1}.get(v, 0)
                if depth == 0:
                    break

    def value(self):
        kind, val = self.peek()
        if val == "const":
            self.take()
            return self.value()
        if val == "<":
            self.skip_type_args()
            return self.value()
        if kind == "str":
            out = ""
            while self.peek()[0] == "str":
                out += _dart_str(self.take()[1])
            return out
        if kind == "num":
            self.take()
            return int(val, 16) if val.startswith("0x") else (float(val) if "." in val else int(val))
        if val == "[":
            self.take()
            items = []
            while self.peek()[1] != "]":
                items.append(self.value())
                if self.peek()[1] == ",":
                    self.take()
            self.take("]")
            return items
        if val == "{":
            self.take()
            out = {}
            while self.peek()[1] != "}":
                k = self.value()
                self.take(":")
                out[k] = self.value()
                if self.peek()[1] == ",":
                    self.take()
            self.take("}")
            return out
        if kind == "id":
            self.take()
            if val in ("true", "false"):
                return val == "true"
            if val == "null":
                return None
            if self.peek()[1] == "(":
                self.take()
                args, named = [], {}
                while self.peek()[1] != ")":
                    if self.peek()[0] == "id" and self.peek(1)[1] == ":":
                        name = self.take()[1]
                        self.take(":")
                        named[name] = self.value()
                    else:
                        args.append(self.value())
                    if self.peek()[1] == ",":
                        self.take()
                self.take(")")
                return {"__call__": val, "args": args, **named}
            return {"__id__": val}
        raise ValueError(f"unexpected {val!r} in Dart constant")


def dart_const(src: str, name: str):
    """The value assigned to `name` in Dart source `src`."""
    m = re.search(rf"\b{re.escape(name)}\s*=", src)
    if not m:
        raise ValueError(f"{name} not found")
    return _DartReader(src, m.end()).value()


def procedure_categories(dart: str) -> dict:
    """The category tables from the app's procedure_categories.dart."""
    names = dict(re.findall(r"static const (\w+) = '([^']*)';", dart))
    order = re.search(r"static const all = \[(.*?)\];", dart, re.S)
    if not order:
        raise ValueError("ProcedureCategories.all not found")
    all_ = [names[n] for n in re.findall(r"\w+", order.group(1))]
    by_procedure = dart_const(dart, "byProcedure")
    from_old = dart_const(dart, "fromOld")
    for cat in [*by_procedure.values(), *from_old.values()]:
        if cat not in all_:
            raise ValueError(f"procedure_categories.dart uses unknown category {cat!r}")
    return {"all": all_, "byProcedure": by_procedure, "fromOld": from_old}


def calculator_tables(page: str, engine: str) -> dict:
    """calculators.json, built the way the app's Calculators page builds its form."""
    cats = []
    for c in dart_const(page, "_categories"):
        argb = c["color"]["args"][0]
        cats.append({"name": c["name"], "color": "#%06X" % (argb & 0xFFFFFF), "calculators": c["calculators"]})
    required = dart_const(engine, "calculatorInputs")
    optional = dart_const(page, "_calculatorOptionalInputs")
    fields = {}
    for cat, defs in dart_const(page, "_fieldDefinitions").items():
        out = []
        for f in defs:
            d = {"key": f["key"], "label": f["label"], "type": f["type"]["__id__"].split(".")[-1]}
            for opt in ("options", "section", "infoText"):
                if f.get(opt) is not None:
                    d[opt] = f[opt]
            out.append(d)
        fields[cat] = out
    keys = {f["key"] for fs in fields.values() for f in fs}
    for calc, ins in [*required.items(), *optional.items()]:
        missing = [k for k in ins if k not in keys]
        if missing:
            raise ValueError(f"{calc} needs inputs with no field definition: {missing}")
    names = [n for c in cats for n in c["calculators"]]
    if sorted(names) != sorted(required):
        raise ValueError("calculator names in the categories and in the engine differ")
    return {"categories": cats, "required": required, "optional": optional, "fields": fields}


def dart_to_js(entry: str, dest: Path, source_name: str) -> bool:
    """Compile a Dart entry point to dest with dart2js (needs the Dart SDK)."""
    dart = shutil.which("dart")
    if not dart:
        print(f"skipped  {dest.relative_to(SITE)}: the Dart SDK (dart) is not on PATH")
        return False
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "engine_entry.dart"
        src.write_text(entry, encoding="utf-8")
        out = Path(tmp) / "engine.js"
        run = subprocess.run([dart, "compile", "js", "-O2", "--no-source-maps", "-o", str(out), str(src)],
                             capture_output=True, text=True)
        if run.returncode != 0:
            sys.exit("dart compile js failed:\n" + run.stdout + run.stderr)
        js = (f"/* Generated by sync_from_app.py from the app's {source_name}\n"
              "   (dart compile js). Do not edit; change the app and run the sync again. */\n"
              + out.read_text(encoding="utf-8"))
    if not dest.exists() or dest.read_text(encoding="utf-8") != js:
        dest.write_text(js, encoding="utf-8")
        print(f"wrote    {dest.relative_to(SITE)} ({len(js) // 1024} KB)")
    return True


def compile_engine(engine: Path, calcs: dict) -> bool:
    """Compile the app's CalculatorEngine to static/calculator_engine.js."""
    number_keys = sorted({f["key"] for fs in calcs["fields"].values() for f in fs if f["type"] == "number"})
    entry = ENGINE_ENTRY % {"engine": engine.resolve().as_uri(),
                            "number_keys": ", ".join(f"'{k}'" for k in number_keys)}
    return dart_to_js(entry, ENGINE_JS, "lib/utils/calculator_engine.dart")


def compile_pe_engine(engine: Path) -> bool:
    """Compile the app's PeCategoryEngine to static/pe_category_engine.js."""
    entry = PE_ENGINE_ENTRY % {"engine": engine.resolve().as_uri()}
    return dart_to_js(entry, PE_ENGINE_JS, "lib/utils/pe_category_engine.dart")


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    app = Path(sys.argv[1]).expanduser().resolve()
    app_icons = app / "assets" / "icons"
    dart = app / "lib" / "constants" / "procedure_icons.dart"
    if not app_icons.is_dir() or not dart.is_file():
        sys.exit(f"{app} doesn't look like the IR-Essentials app repo")

    manifest = parse_procedure_icons(dart.read_text(encoding="utf-8"))
    wanted = set(manifest["icons"].values())
    missing = [f for f in wanted if not (app_icons / f).is_file()]
    if missing:
        sys.exit(f"icons listed in procedure_icons.dart but missing from the app: {missing}")

    ICONS.mkdir(parents=True, exist_ok=True)
    for old in ICONS.glob("*.svg"):
        if old.name not in wanted:
            old.unlink()
            print(f"removed  {old.name}")
    for name in sorted(wanted):
        src = (app_icons / name).read_text(encoding="utf-8")
        out = with_tint(src)
        dest = ICONS / name
        if not dest.exists() or dest.read_text(encoding="utf-8") != out:
            dest.write_text(out, encoding="utf-8")
            print(f"updated  {name}")
    MANIFEST.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"wrote    {MANIFEST.relative_to(SITE)} ({len(wanted)} icons)")

    cats = procedure_categories((app / "lib" / "constants" / "procedure_categories.dart").read_text(encoding="utf-8"))
    out = json.dumps(cats, indent=1, ensure_ascii=False) + "\n"
    if not CATEGORIES.exists() or CATEGORIES.read_text(encoding="utf-8") != out:
        CATEGORIES.write_text(out, encoding="utf-8")
        print(f"wrote    {CATEGORIES.relative_to(SITE)} ({len(cats['byProcedure'])} guides in {len(cats['all'])} categories)")

    page = app / "lib" / "pages" / "calculators_page.dart"
    engine = app / "lib" / "utils" / "calculator_engine.dart"
    calcs = calculator_tables(page.read_text(encoding="utf-8"), engine.read_text(encoding="utf-8"))
    out = json.dumps(calcs, indent=1, ensure_ascii=False) + "\n"
    if not CALCULATORS.exists() or CALCULATORS.read_text(encoding="utf-8") != out:
        CALCULATORS.write_text(out, encoding="utf-8")
        print(f"wrote    {CALCULATORS.relative_to(SITE)} ({sum(len(c['calculators']) for c in calcs['categories'])} calculators)")
    compile_engine(engine, calcs)
    pe_engine = app / "lib" / "utils" / "pe_category_engine.dart"
    if pe_engine.is_file():
        compile_pe_engine(pe_engine)

    supply_src = app_icons / "supply_room"
    if supply_src.is_dir():
        if SUPPLY.exists():
            shutil.rmtree(SUPPLY)
        shutil.copytree(supply_src, SUPPLY)
        print(f"copied   {len(list(SUPPLY.glob('*.svg')))} Supply Room icons")

    photos_src = app / "assets" / "images" / "supply_room"
    if (photos_src / "sources.json").is_file():
        if SUPPLY_PHOTOS.exists():
            shutil.rmtree(SUPPLY_PHOTOS)
        shutil.copytree(photos_src, SUPPLY_PHOTOS)
        print(f"copied   {len(list(SUPPLY_PHOTOS.glob('*.jpg')))} Supply Room photos")


if __name__ == "__main__":
    main()
