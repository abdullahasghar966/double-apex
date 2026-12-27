"""Cuts static instances of Anybody and writes the letters we paint as outlines."""
import json, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
src, out = sys.argv[1], sys.argv[2]
def cut(wdth, wght, text):
    f = instantiateVariableFont(TTFont(src), {"wdth": wdth, "wght": wght})
    gs, cmap, upm = f.getGlyphSet(), f.getBestCmap(), f["head"].unitsPerEm
    d = {}
    for ch in sorted(set(text)):
        n = cmap[ord(ch)]; pen = DecomposingRecordingPen(gs); gs[n].draw(pen)
        ops = []
        for op, a in pen.value:
            if op == "qCurveTo" and len(a) > 2:
                pts = list(a)
                for i in range(len(pts) - 2):
                    m = ((pts[i][0]+pts[i+1][0])/2, (pts[i][1]+pts[i+1][1])/2)
                    ops.append(["Q", *pts[i], *m])
                ops.append(["Q", *pts[-2], *pts[-1]])
            else:
                k = {"moveTo":"M","lineTo":"L","qCurveTo":"Q","curveTo":"C","closePath":"Z","endPath":"Z"}[op]
                ops.append([k] + [c for p in a for c in p])
        d[ch] = {"w": gs[n].width/upm, "o": [[o[0]]+[round(c/upm,4) for c in o[1:]] for o in ops]}
    return d
data = {"wide": cut(150, 900, "DOUBLE APEX0123456789"), "slim": cut(60, 800, "DOUBLEAPEX BOX24:0123456789")}
json.dump(data, open(out, "w"), separators=(",", ":"))
print({k: len(v) for k, v in data.items()})
