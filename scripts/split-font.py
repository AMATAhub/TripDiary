"""
글꼴 조각을 더 잘게 나눠요 (홈 첫 화면 서체 예산 400KB, regression P6).
fontsource 조각은 한 조각에 한글 약 100자라서, 고유명사 몇 글자만 써도 조각 여러 개(각 15~22KB)를 받아요.
각 조각을 PER자씩 다시 나눠 필요한 글자 근처만 받게 해요. 띄어쓰기·문장부호는 범위에서 빼서 본문 글꼴로 그려요.

쓰는 법 (fonttools·brotli 필요, 저장소 의존성은 아니에요):
  python3 -m venv /tmp/ft && /tmp/ft/bin/pip install fonttools brotli
  /tmp/ft/bin/python scripts/split-font.py public/fonts/gamja-flower.css 25
원래 CSS·woff2를 읽어 같은 폴더에 `<이름>-<조각>-<번호>.woff2`와 새 CSS를 써요. 원래 조각 파일은 지워요.
"""
import os, re, sys
from fontTools.ttLib import TTFont
from fontTools import subset

css_path, per = sys.argv[1], int(sys.argv[2])
root = os.path.dirname(os.path.dirname(os.path.abspath(css_path)))  # public/
css = open(css_path, encoding='utf-8').read()
header = css[:css.index('/*', css.index('*/') + 2)] if css.startswith('/*') else ''
faces = re.findall(r'(/\*[^*]*\*/\s*)?@font-face \{(.*?)\}', css, re.S)

def parse_range(text):
    out = []
    for part in text.split(','):
        part = part.strip().replace('U+', '')
        if not part: continue
        if '-' in part:
            a, b = part.split('-'); out.extend(range(int(a, 16), int(b, 16) + 1))
        else:
            out.append(int(part, 16))
    return out

def to_range(cps):
    cps = sorted(cps); parts = []; start = prev = cps[0]
    for cp in cps[1:]:
        if cp == prev + 1: prev = cp; continue
        parts.append(f'U+{start:x}' if start == prev else f'U+{start:x}-{prev:x}'); start = prev = cp
    parts.append(f'U+{start:x}' if start == prev else f'U+{start:x}-{prev:x}')
    return ','.join(parts)

def PUNCT(cp):
    return cp <= 0x2F or 0x3A <= cp <= 0x40 or 0x5B <= cp <= 0x60 or 0x7B <= cp <= 0xBF or 0x2000 <= cp <= 0x206F or 0x3000 <= cp <= 0x303F or cp in (0xFEFF, 0xFFFD)

blocks = []
removed = []
for comment, body in faces:
    url = re.search(r"url\((/fonts/[^)]+\.woff2)\)", body).group(1)
    rng = re.search(r'unicode-range: ([^;]+);', body).group(1)
    path = os.path.join(root, url.lstrip('/'))
    font = TTFont(path)
    cmap = set(font.getBestCmap().keys())
    # 띄어쓰기·문장부호는 본문 글꼴로 그려요: 고유명사의 띄어쓰기·쉼표 하나 때문에 조각을 받지 않게
    cps = [cp for cp in parse_range(rng) if cp in cmap and not PUNCT(cp)]
    if not cps:
        removed.append(path)
        continue
    hangul = sum(1 for cp in cps if 0xAC00 <= cp <= 0xD7A3)
    if hangul <= per:  # 한글 조각이 아니거나 이미 작으면 범위만 정리해서 그대로
        blocks.append((comment or '') + '@font-face {' + re.sub(r'unicode-range: [^;]+;', f'unicode-range: {to_range(cps)};', body) + '}')
        continue
    stem = os.path.basename(path)[:-len('.woff2')]
    for k in range(0, len(cps), per):
        part = cps[k:k + per]
        options = subset.Options(); options.flavor = 'woff2'; options.layout_features = ['*']; options.name_IDs = ['*']; options.notdef_outline = True
        sub = subset.Subsetter(options); sub.populate(unicodes=part)
        f = TTFont(path); sub.subset(f)
        name = f'{stem}-{k // per}.woff2'
        f.flavor = 'woff2'; f.save(os.path.join(os.path.dirname(path), name))
        new_body = re.sub(r'url\(/fonts/[^)]+\.woff2\)', f'url({os.path.dirname(url)}/{name})', body)
        new_body = re.sub(r'unicode-range: [^;]+;', f'unicode-range: {to_range(part)};', new_body)
        blocks.append(f'/* {stem}-{k // per} */\n@font-face {{' + new_body + '}')
    removed.append(path)
for path in removed: os.remove(path)
open(css_path, 'w', encoding='utf-8').write(header + '\n\n'.join(blocks) + '\n')
print(f'faces {len(faces)} -> {len(blocks)}, split {len(removed)} files')
