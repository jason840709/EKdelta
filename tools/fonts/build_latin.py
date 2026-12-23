"""產生論文用的內嵌英文字型：python -B tools/fonts/build_latin.py <輸出資料夾>（只能在 macOS 上執行）

字形來自 TeX Gyre Pagella（授權見 licenses/fonts/GUST-FONT-LICENSE.txt），排版用的數字對齊 macOS 內建的 Palatino。
原因：當年交給學校的論文是用 macOS 的 Palatino 排的，但別的電腦沒有這個字型。兩者字母寬度本來就相同，
差在字距、上下緣、少數符號的寬度；不對齊的話，同一份論文約有 70 行換行會改變。

只改 Pagella 自己的字形與數字，不含 Palatino 的任何字形。改過的字型依授權要求改名為 EKdelta Book。
"""
import os
import sys

from fontTools.agl import UV2AGL
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont, newTable

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../..')
PALATINO = '/System/Library/Fonts/Palatino.ttc'
FAMILY = 'EKdelta Book'
#       輸出檔尾碼、來源檔尾碼、Palatino.ttc 裡的第幾個、樣式名稱
FACES = [('', '', 0, 'Regular'), ('-italic', '-italic', 1, 'Italic'), ('-700', '-700', 2, 'Bold'), ('-700-italic', '-700-italic', 3, 'Bold Italic')]
SUBSCRIPTS = range(0x2080, 0x208A)
SMALL_CAPS = 0.7                       # Palatino 沒有真的小型大寫，Chrome 用大寫縮成 0.7 倍代替；各瀏覽器比例不同，所以做進字型


def lookups(table, tag):
    """某個排版功能（例如小型大寫 smcp）用到的所有子表。"""
    seen = set()
    for record in table.FeatureList.FeatureRecord:
        if record.FeatureTag != tag:
            continue
        for index in record.Feature.LookupListIndex:
            if index not in seen:
                seen.add(index)
                for sub in table.LookupList.Lookup[index].SubTable:
                    yield getattr(sub, 'ExtSubTable', sub)


def build(target, source, index, style):
    font, model = TTFont(source), TTFont(PALATINO, fontNumber=index)
    scale = 1000 / model['head'].unitsPerEm
    ours, theirs = font.getBestCmap(), model.getBestCmap()

    # 1. 上下緣照 Palatino，行的位置才會相同
    up, down = round(model['hhea'].ascent * scale), round(model['hhea'].descent * scale)
    font['hhea'].ascent, font['hhea'].descent, font['hhea'].lineGap = up, down, 0
    os2 = font['OS/2']
    os2.sTypoAscender, os2.sTypoDescender, os2.sTypoLineGap, os2.usWinAscent, os2.usWinDescent = up, down, 0, up, -down

    # 2. 字距照 Palatino
    letters = {}
    for code, glyph in theirs.items():
        letters.setdefault(glyph, []).append(code)
    pairs = {}
    for table in model['kern'].kernTables:
        for (left, right), value in getattr(table, 'kernTable', {}).items():
            for a in letters.get(left, []):
                for b in letters.get(right, []):
                    if a in ours and b in ours and value:
                        pairs.setdefault((ours[a], ours[b]), round(value * scale))
    del font['GPOS']
    rules = ''.join(f'  pos {a} {b} {v};\n' for (a, b), v in pairs.items())
    addOpenTypeFeaturesFromString(font, f'languagesystem DFLT dflt; languagesystem latn dflt; feature kern {{\n{rules}}} kern;', tables=['GPOS'])

    # 3. 只留 fi、fl 連字，和 Palatino 相同
    for sub in lookups(font['GSUB'].table, 'liga'):
        for first in list(sub.ligatures):
            sub.ligatures[first] = [x for x in sub.ligatures[first] if x.LigGlyph not in ('f_f', 'f_f_i', 'f_f_l')]
            if not sub.ligatures[first]:
                del sub.ligatures[first]

    # 4. 外框換成 TrueType：原本的 CFF 外框，Chrome 印成 PDF 會變成一筆一筆的圖形
    shapes, order, widths = font.getGlyphSet(), list(font.getGlyphOrder()), {g: font['hmtx'][g][0] for g in font.getGlyphOrder()}

    def draw(name, across=1.0, size=1.0, lift=0):
        pen = TTGlyphPen(None)
        shapes[name].draw(TransformPen(Cu2QuPen(pen, 0.6, reverse_direction=True), (across * size, 0, 0, size, 0, lift)))
        return pen.glyph()

    glyphs = {name: draw(name) for name in order}

    # 5. Palatino 也有、寬度卻不同的字（希臘字母、±、≈、# 等），橫向縮放到相同寬度
    done = set()
    for code, name in ours.items():
        if code not in theirs or name in done:
            continue
        width = round(model['hmtx'][theirs[code]][0] * scale)
        if widths[name] and width and abs(width - widths[name]) > 1:
            glyphs[name] = draw(name, across=width / widths[name])
            widths[name] = width
            done.add(name)

    # 6. Pagella 沒有下標數字 ₀–₉，用自己的數字縮小補上
    for offset, code in enumerate(SUBSCRIPTS):
        if code not in theirs:
            continue
        digit = ours[ord('0') + offset]
        width = round(model['hmtx'][theirs[code]][0] * scale)
        name = f'uni{code:04X}'
        glyphs[name] = draw(digit, size=width / shapes[digit].width, lift=-120)
        widths[name] = width
        order.append(name)
        for table in font['cmap'].tables:
            if table.isUnicode():
                table.cmap[code] = name

    # 7. 小型大寫
    capitals = {}
    for code in [*range(ord('a'), ord('z') + 1), *(c for c in range(0xE0, 0xFF) if c != 0xF7), 0x161]:
        upper = chr(code).upper()
        if len(upper) == 1 and code in ours and ord(upper) in ours:
            capitals[ours[code]] = ours[ord(upper)]
    small = {}
    for sub in lookups(font['GSUB'].table, 'smcp'):
        for plain, name in getattr(sub, 'mapping', {}).items():
            if plain in capitals:
                glyphs[name] = draw(capitals[plain], size=SMALL_CAPS)
                widths[name] = round(shapes[capitals[plain]].width * SMALL_CAPS)
                small[name] = plain
    table = font['GSUB'].table
    for script in table.ScriptList.ScriptRecord:
        for system in [script.Script.DefaultLangSys, *(x.LangSys for x in script.Script.LangSysRecord)]:
            if system:
                system.FeatureIndex = [i for i in system.FeatureIndex if table.FeatureList.FeatureRecord[i].FeatureTag != 'c2sc']

    # 8. 寫回 TrueType 表格
    del font['CFF ']
    font.setGlyphOrder(order)
    font['loca'], font['glyf'] = newTable('loca'), newTable('glyf')
    font['glyf'].glyphOrder, font['glyf'].glyphs = order, glyphs
    font['hmtx'].metrics = {}
    for name in order:
        glyphs[name].recalcBounds(font['glyf'])
        font['hmtx'].metrics[name] = (widths[name], getattr(glyphs[name], 'xMin', 0) or 0)
    limits = font['maxp']
    limits.tableVersion, limits.numGlyphs = 0x00010000, len(order)
    for field in ('maxTwilightPoints', 'maxStorage', 'maxFunctionDefs', 'maxInstructionDefs', 'maxStackElements', 'maxSizeOfInstructions', 'maxComponentElements'):
        setattr(limits, field, 0)
    limits.maxZones = 1
    font.sfntVersion = '\x00\x01\x00\x00'

    # 9. 字形要有標準名稱，否則 Safari 印出的 PDF 裡，小型大寫的字複製出來會是亂碼
    font['post'].formatType = 3.0
    for tag in font.keys():
        if tag != 'GlyphOrder':
            font[tag]                                  # 換名稱之前先全部讀進來
    codes = {name: code for code, name in font.getBestCmap().items()}
    path = target + '.tmp.ttf'
    font.flavor = None
    font.save(path)
    font = TTFont(path)
    names, used = [], set()
    for old, now in zip(order, font.getGlyphOrder()):
        code = codes.get(old)
        base = small.get(old)
        new = base + '.sc' if base else (UV2AGL.get(code) or f'uni{code:04X}') if code else old
        while new in used:
            new += '.alt'
        used.add(new)
        names.append(new)
    font = TTFont(path)
    font.setGlyphOrder(names)
    font['post'].formatType, font['post'].extraNames, font['post'].mapping = 2.0, [], {}
    for record in font['name'].names:
        if record.nameID in (1, 16):
            record.string = FAMILY
        elif record.nameID in (2, 17):
            record.string = style
        elif record.nameID in (3, 6):
            record.string = f'EKdeltaBook-{style.replace(" ", "")}'
        elif record.nameID == 4:
            record.string = f'{FAMILY} {style}'
    font['name'].setName('Modified from TeX Gyre Pagella 2.004 by the EKdelta project: TrueType outlines; line metrics, kerning and some advance widths adjusted; small capitals and subscript digits rebuilt. Unmodified original: https://www.gust.org.pl/projects/e-foundry/tex-gyre/pagella', 10, 3, 1, 0x409)
    font.recalcTimestamp = False
    font.flavor = 'woff2'
    font.save(target)
    os.remove(path)
    print(f'{os.path.basename(target)}　{os.path.getsize(target) / 1e3:.0f} KB　字距 {len(pairs)} 對　調寬 {len(done)} 字　小型大寫 {len(small)} 字')


if __name__ == '__main__':
    os.makedirs(sys.argv[1], exist_ok=True)
    for suffix, original, index, style in FACES:
        build(os.path.join(sys.argv[1], f'EKdelta-Book{suffix}.woff2'), os.path.join(ROOT, f'src/assets/fonts/TW-THESIS-Pagella-Embedded{original}.woff2'), index, style)
