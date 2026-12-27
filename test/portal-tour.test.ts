import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('every slide of the entry page tour has its clips, posters and characters', async () => {
  const site = new URL('../site/', import.meta.url);
  const portal = await readFile(new URL('index.html', site), 'utf8');
  const slides = portal.match(/<figure class="slide"[\s\S]*?<\/figure>/g) ?? [];
  assert.ok(slides.length > 1);
  for (const slide of slides) {
    for (const lang of ['ja', 'en']) {
      const clip = slide.match(new RegExp(` data-${lang}="([^"]+)"`))?.[1];
      assert.ok(clip, `Missing ${lang} clip: ${slide.slice(0, 100)}`);
      assert.doesNotMatch(clip, lang === 'ja' ? /-en$/ : /-ja$/);
      for (const type of ['mp4', 'webp']) await access(new URL(`assets/portal/clips/${clip}.${type}`, site));
    }
    const images = [...slide.matchAll(/<img [^>]*src="([^"]+)"/g)];
    assert.equal(images.length, 2);
    for (const [, image] of images) await access(new URL(image!, site));
  }
});
