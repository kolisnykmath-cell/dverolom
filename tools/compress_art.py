"""Re-encode the game's card pictures for the website.

Usage: python3 -I tools/compress_art.py <source art dir> <output art dir>
Keeps the same file names and pixel size (the game code expects them),
re-encodes WebP at a lower quality with the slowest, best method.
"""
import sys, os
from PIL import Image

QUALITY = 70

def main(src, dst):
    total_in = total_out = n = 0
    for root, _, files in os.walk(src):
        for name in sorted(files):
            if not name.endswith('.webp'):
                continue
            s = os.path.join(root, name)
            d = os.path.join(dst, os.path.relpath(s, src))
            os.makedirs(os.path.dirname(d), exist_ok=True)
            im = Image.open(s)
            im.load()
            im.save(d, 'WEBP', quality=QUALITY, method=6)
            a, b = os.path.getsize(s), os.path.getsize(d)
            if b >= a:  # never make a file bigger
                with open(s, 'rb') as fi, open(d, 'wb') as fo:
                    fo.write(fi.read())
                b = a
            total_in += a; total_out += b; n += 1
    print(f'{n} files: {total_in/1024/1024:.2f} MB -> {total_out/1024/1024:.2f} MB')

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
