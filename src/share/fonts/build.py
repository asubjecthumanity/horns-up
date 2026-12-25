"""
Makes the fonts that leave the app: static TTFs for PDFs, and small web fonts for the phone dot book.

Only needed again when the app font is updated. From the project folder:
    python3 -m venv /tmp/fonts && /tmp/fonts/bin/pip install fonttools brotli
    /tmp/fonts/bin/python src/share/fonts/build.py

PDF writers cannot use the variable web font the window uses, so three weights are cut from it. Figures are
swapped for their equal-width versions, because a column of coordinates has to line up, and kerning is dropped,
so the screen preview and the paper place every letter in exactly the same spot. metrics.json holds glyph numbers and widths:
layout can then run without loading a font at all.
"""
import io
import json
import os
import tempfile

from fontTools.merge import Merger
from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, '../../../node_modules/@fontsource-variable/atkinson-hyperlegible-next/files')
WEIGHTS = {'text': 480, 'bold': 660, 'heavy': 800}


def source(part):
    return TTFont(os.path.join(SOURCE, f'atkinson-hyperlegible-next-{part}-wght-normal.woff2'))


def equal_width_figures(font):
    """Points each digit straight at its tabular form."""
    lookups = font['GSUB'].table.LookupList.Lookup
    swap = {}
    for record in font['GSUB'].table.FeatureList.FeatureRecord:
        if record.FeatureTag == 'tnum':
            for i in record.Feature.LookupListIndex:
                for table in lookups[i].SubTable:
                    swap.update(getattr(table, 'ExtSubTable', table).mapping)
    for table in font['cmap'].tables:
        for code in range(0x30, 0x3A):
            if code in table.cmap:
                table.cmap[code] = swap.get(table.cmap[code], table.cmap[code])


def trim(font, codes):
    options = Options()
    options.layout_features = []
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = ['*']
    tool = Subsetter(options)
    tool.populate(unicodes=codes)
    tool.subset(font)


def static(weight, folder):
    parts = []
    for part in ('latin', 'latin-ext'):
        font = instantiateVariableFont(source(part), {'wght': weight})
        if part == 'latin':
            equal_width_figures(font)
        trim(font, font.getBestCmap().keys())
        for tag in ('GSUB', 'GPOS', 'GDEF', 'STAT', 'DSIG'):
            if tag in font:
                del font[tag]
        path = os.path.join(folder, f'{part}-{weight}.ttf')
        font.save(path)
        parts.append(path)
    return Merger().merge(parts)


def rename(font, style):
    for record in list(font['name'].names):
        if record.nameID not in (0, 13, 14):
            font['name'].removeNames(nameID=record.nameID)
    family = 'Coverdown Print'
    for name_id, text in {1: f'{family} {style.title()}', 2: 'Regular', 3: f'{family} {style}', 4: f'{family} {style.title()}', 6: f'CoverdownPrint-{style.title()}'}.items():
        font['name'].setName(text, name_id, 3, 1, 0x409)


def main():
    metrics = {}
    with tempfile.TemporaryDirectory() as folder:
        for style, weight in WEIGHTS.items():
            font = static(weight, folder)
            rename(font, style)
            font.save(os.path.join(HERE, f'print-{style}.ttf'))
            cmap = font.getBestCmap()
            codes = sorted(cmap)
            ids = {name: i for i, name in enumerate(font.getGlyphOrder())}
            metrics['codes'] = codes
            metrics.setdefault('glyphs', [ids[cmap[c]] for c in codes])
            # All three weights come from one file, so a letter has the same glyph number in each.
            assert metrics['glyphs'] == [ids[cmap[c]] for c in codes]
            metrics[style] = [font['hmtx'][cmap[c]][0] for c in codes]
            metrics['capHeight'] = font['OS/2'].sCapHeight
            metrics['ascent'] = font['hhea'].ascent
            metrics['descent'] = font['hhea'].descent
    with open(os.path.join(HERE, 'metrics.json'), 'w') as f:
        json.dump(metrics, f, separators=(',', ':'))

    for part in ('latin', 'latin-ext'):
        limited = io.BytesIO()
        instantiateVariableFont(source(part), {'wght': (400, 800)}).save(limited)
        font = TTFont(limited)
        options = Options()
        options.layout_features = ['kern', 'tnum', 'mark', 'ccmp']
        options.hinting = False
        options.flavor = 'woff2'
        tool = Subsetter(options)
        tool.populate(unicodes=font.getBestCmap().keys())
        tool.subset(font)
        font.flavor = 'woff2'
        font.save(os.path.join(HERE, f'phone-{part}.woff2'))


main()
