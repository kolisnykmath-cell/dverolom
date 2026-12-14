"""Build the website page (index.html) from the Claude artifact page.

    python3 -I tools/build.py            # src/game.html -> index.html

src/game.html is an exact copy of the artifact's index.html. This script
only adds the website adapter and a few small text changes, so the game
code itself stays the same in both places. Every patch must match exactly
once; if the game changes so that a patch no longer fits, the build stops
with an error instead of producing a broken page.
"""
import os, re, sys, hashlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'src', 'game.html')
OUT = os.path.join(ROOT, 'index.html')
SITE_URL = 'https://kolisnykmath-cell.github.io/dverolom/'

HEAD_ADD = f'''<meta name="description" content="Дверолом: весела карткова гра для 1–6 гравців. Відчиняй двері, бийся з монстрами, збирай спорядження. Грай з друзями за кодом столу.">
<meta property="og:title" content="Дверолом">
<meta property="og:description" content="Карткова гра з друзями: відчиняй двері, бийся з монстрами, дійди до 10 рівня.">
<meta property="og:type" content="website">
<meta property="og:url" content="{SITE_URL}">
<meta property="og:image" content="{SITE_URL}art/c/borsch.webp">
<meta name="theme-color" content="#16110e">
<link rel="icon" href="art/c/hen.webp" type="image/webp">
<script src="web/peerjs.min.js"></script>
<script src="web/claude-shim.js?v=__SHIM__"></script>
<script type="module" src="web/account.js?v=__ACC__"></script>
</head>'''

SW_REG = '''<script>
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
</script>
</body>'''

# (old, new, count) — each must match exactly `count` times
PATCHES = [
    ('</head>', HEAD_ADD, 1),
    ('</body>', SW_REG, 1),
    ('У цьому перегляді гра з друзями недоступна. Відкрий сторінку в Claude, увійшовши в акаунт. Гра на одному пристрої працює.',
     'Гра з друзями зараз недоступна: потрібен інтернет. Гра на одному пристрої працює.', 1),
    # the site has no "Share" button and no public list of tables
    ('Друг має бути в Claude, і ти маєш поділитися з ним цією сторінкою через кнопку «Поділитися» вгорі. Тоді він побачить твій стіл тут або введе код.',
     'Скинь другу посилання на цей сайт і код столу. Друг відкриє сайт, введе код і зайде за стіл.', 1),
    ('Вони побачать стіл у списку на головній або введуть код вручну.',
     'Вони відкриють цей сайт і введуть код.', 1),
    # the site's network adapter says why a join failed (server unreachable / no link to the table)
    ("catch(e){return toast('Не вдалося сісти за стіл. Спробуй ще раз')}",
     "catch(e){return toast(e&&e.uaMsg||'Не вдалося сісти за стіл. Спробуй ще раз')}", 1),
    ('<img class="fi"', '<img loading="lazy" decoding="async" class="fi"', 1),
    ('<img class="mf"', '<img loading="lazy" decoding="async" class="mf"', 1),
]


def main():
    with open(SRC, encoding='utf-8') as f:
        html = f.read()
    with open(os.path.join(ROOT, 'web', 'claude-shim.js'), 'rb') as f:
        shim_v = hashlib.sha256(f.read()).hexdigest()[:10]
    with open(os.path.join(ROOT, 'web', 'account.js'), 'rb') as f, open(os.path.join(ROOT, 'web', 'firebase-config.js'), 'rb') as g:
        acc_v = hashlib.sha256(f.read() + g.read()).hexdigest()[:10]
    errors = []
    for old, new, count in PATCHES:
        n = html.count(old)
        if n != count:
            errors.append(f'patch expected {count}x, found {n}x: {old[:70]!r}')
            continue
        html = html.replace(old, new.replace('__SHIM__', shim_v).replace('__ACC__', acc_v))
    if errors:
        sys.exit('BUILD FAILED\n' + '\n'.join(errors))
    # every picture the game names must exist on the site
    missing = sorted({p for p in re.findall(r'art/[A-Za-z0-9_/]+\.webp', html)
                      if not os.path.exists(os.path.join(ROOT, p))})
    # painted avatar layers are named in a set, not as full paths
    m = re.search(r"const AVR=new Set\(\[([^\]]*)\]\)", html)
    if m:
        missing += sorted(f'art/av/{n}.webp' for n in re.findall(r"'([^']+)'", m.group(1))
                          if not os.path.exists(os.path.join(ROOT, 'art', 'av', n + '.webp')))
    # wardrobe kit layers and hand items
    RACES=('elf','gnome','cat','stone');CLS=('knight','mage','archer','bard','alch');HER=('lada','captain','reader')
    RACEK=['b0','h0','f0']+[f'h{i}' for i in range(1,9)]+[f'b{i}' for i in range(9,17)]+[f'f{i}' for i in range(17,21)]+[f'class_{c}' for c in CLS]+[f'mood_{m}' for m in ('happy','fierce','scared','dead')]+[f'mh{i}' for i in (1,2,3,4,7,8)]+['pose_cheer','pose_down']
    for n in ['b0']+[f'b{i}' for i in range(9,17)]+[f'h{i}' for i in range(9)]+['f0']+[f'f{i}' for i in range(17,21)]+[str(i) for i in range(21,44)]+[f'human_class_{c}' for c in CLS]+[f'{h}_h' for h in HER]+[f'{h}_{r}_{k}' for h in HER for r in RACES for k in 'bfh']+[f'{r}_{k}' for r in RACES for k in RACEK]:
        if not os.path.exists(os.path.join(ROOT, 'art', 'kit', n + '.webp')):
            missing.append(f'art/kit/{n}.webp')
    if missing:
        sys.exit('BUILD FAILED: missing pictures: ' + ', '.join(missing))
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(html)
    # service worker cache name follows the content, so updates reach players
    ver = hashlib.sha256(html.encode()).hexdigest()[:10]
    sw = os.path.join(ROOT, 'sw.js')
    with open(sw, encoding='utf-8') as f:
        s = f.read()
    s = re.sub(r"const VERSION = '[^']*';", f"const VERSION = '{ver}';", s)
    with open(sw, 'w', encoding='utf-8') as f:
        f.write(s)
    print(f'index.html built ({len(html)//1024} KB), version {ver}')


if __name__ == '__main__':
    main()
