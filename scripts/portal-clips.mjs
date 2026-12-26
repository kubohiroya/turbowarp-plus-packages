/**
 * Draws the English kamishibai clips of the entry page tour.
 *
 *   node scripts/portal-clips.mjs <turbowarp-plus-guides-editor> <turbowarp-plus-guides-kamishibai-authoring>
 *
 * The courses are Japanese only. This runs their own diagram renderer (MPL-2.0) and translates
 * each label as it is drawn, so pictures and timing match the Japanese clips.
 * Needs the npm dependencies of the first checkout, ffmpeg and cwebp.
 */
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const CLIPS = {
  scene: 'kamishibai-authoring-scene',
  navigate: 'kamishibai-authoring-navigate',
  faces: 'faces',
  pose: 'pose',
};
const ENGLISH = {
  '昼の背景を出す': 'Show the day backdrop',
  'プラを舞台に登場させる': 'Bring Pura on stage',
  '登場したプラに言葉を話させる': 'Give Pura a line to say',
  '右を見てね！': 'Look right!',
  'シーン greet': 'scene greet',
  'シーン find': 'scene find',
  'シーン find へ移る': 'go to scene find',
  'Night　登場　セリフ': 'Night, entrance, line',
  '星を見つけた！': 'I found a star!',
  '昼のヒントを話す': 'Give a hint by day',
  'オレンジの命令がfindを指す': 'The orange block points to find',
  '紫のfindで夜の星を見せる': 'Purple find shows the night star',
  'モコが手前': 'Moko in front',
  'モコが手前　2秒待つ': 'Moko in front, wait 2 seconds',
  '驚いたモコを手前に出す': 'Put surprised Moko in front',
  '重なりを保って2秒待つ': 'Stay like this for 2 seconds',
  'モコの顔だけ笑顔に替える': 'Change only Moko’s face to a smile',
  'ひじを曲げる': 'Bend elbows',
  '腕を広げる': 'Spread arms',
  '夜へ': 'To night',
  'カメラ版ではまずひじを曲げる': 'On camera, first bend your elbows',
  '次に片腕を上げ、もう片方を横へ': 'Then one arm up, the other out',
  '二つのポーズがそろうと夜へ移る': 'Strike both poses and night falls',
};

const [editor, course] = process.argv.slice(2).map((path) => resolve(path));
if (!editor || !course) throw new Error('Usage: node scripts/portal-clips.mjs <guides-editor> <guides-kamishibai-authoring>');
const load = (path) => import(pathToFileURL(join(editor, 'scripts', path)).href);
const { parseDiagrams } = await load('diagram-index.mjs');
const { scripts, portraits } = await load('diagrams/inputs.mjs');
const specs = [...parseDiagrams(await readFile(join(course, 'story/diagrams.tsv'), 'utf8')).values()].flat();
const output = fileURLToPath(new URL('../site/assets/portal/clips/', import.meta.url));
const temporary = await mkdtemp(join(tmpdir(), 'portal-clips-'));
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const path of scripts) await page.addScriptTag({ path });
  await page.evaluate(async ({ images, english }) => {
    for (const [name, data] of Object.entries(images)) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      actors[name] = image;
    }
    const draw = label;
    label = (text, ...rest) => {
      if (!english[text] && /[^\x00-\x7f]/.test(text)) throw Error('Untranslated label: ' + text);
      draw(english[text] ?? text, ...rest);
    };
  }, { images: Object.fromEntries(Object.entries(portraits).map(([name, bytes]) => [name, bytes.toString('base64')])), english: ENGLISH });

  for (const [name, unit] of Object.entries(CLIPS)) {
    const spec = specs.find(({ src }) => src === `assets/diagram-${unit}-0.gif`);
    if (!spec) throw new Error(`Missing diagram: ${unit}`);
    const { gif } = await page.evaluate((data) => renderDiagram(data), spec);
    const source = join(temporary, 'clip.gif');
    const poster = join(temporary, 'poster.png');
    const clip = join(output, `kamishibai-${name}-en`);
    await writeFile(source, Buffer.from(gif, 'base64'));
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', source, '-an', '-vf', 'tpad=stop_mode=clone:stop_duration=1',
      '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', `${clip}.mp4`]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${clip}.mp4`, '-frames:v', '1', poster]);
    execFileSync('cwebp', ['-quiet', '-q', '75', poster, '-o', `${clip}.webp`]);
  }
} finally {
  await browser.close();
  await rm(temporary, { recursive: true, force: true });
}
