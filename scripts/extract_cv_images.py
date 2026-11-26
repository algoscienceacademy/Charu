import fitz
import os

os.makedirs('public/assets', exist_ok=True)
doc = fitz.open(r'c:\Users\shahrear\Downloads\charu\pdf\CV (Charu New with Logo).pdf')
page = doc[0]
images = page.get_images()
print('Number of images on page:', len(images))
for i, img in enumerate(images):
    xref = img[0]
    base = doc.extract_image(xref)
    ext = base['ext']
    fname = f'public/assets/cv_logo_{i}.{ext}'
    with open(fname, 'wb') as f:
        f.write(base['image'])
    print('Extracted:', fname, base['width'], 'x', base['height'])
