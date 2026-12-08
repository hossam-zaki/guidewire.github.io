import json, numpy as np, sys
from PIL import Image, ImageDraw, ImageFont
B = json.load(open(sys.argv[1] if len(sys.argv) > 1 else 'branches_raw.json'))
colors = {}
def proj(p, view):
    x, y, z = p
    if view == 'ap':  return (x, -z)
    return (y, -z)
def render(view, fn, labels=True, color_by=None, scale=2.0):
    allp = np.concatenate([np.array(b['pts']) for b in B])
    P = np.array([proj(p, view) for p in allp])
    mn = P.min(0) - 20; mx = P.max(0) + 20
    W, H = ((mx - mn) * scale).astype(int)
    im = Image.new('RGB', (W, H), (12, 12, 16)); dr = ImageDraw.Draw(im)
    for b in B:
        pp = [((proj(p, view)[0] - mn[0]) * scale, (proj(p, view)[1] - mn[1]) * scale) for p in b['pts']]
        col = (color_by(b) if color_by else (220, 220, 220))
        for a_, c_, r in zip(pp[:-1], pp[1:], b['r']):
            dr.line([a_, c_], fill=col, width=max(1, int(r * 2 * scale * 0.8)))
    if labels:
        for b in B:
            p = b['pts'][len(b['pts']) // 2]
            q = ((proj(p, view)[0] - mn[0]) * scale, (proj(p, view)[1] - mn[1]) * scale)
            if len(b['pts']) > 6:
                dr.text(q, str(b.get('name', b['id'])), fill=(255, 200, 60))
    im.save(fn)
    print(fn, im.size)
if __name__ == '__main__':
    render('ap', 'ap.png'); render('lat', 'lat.png')
