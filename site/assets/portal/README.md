# Images and clips on the entry page

| File | Source |
| --- | --- |
| `editor-ja.webp`, `editor-en.webp` | `docs/features/images/top-editor.png` and `docs/features/images/en/top-editor.png` in [turbowarp-plus-editor](https://github.com/kubohiroya/turbowarp-plus-editor) |
| `pura.webp`, `moko.webp` | `story/assets/pura.png` and `story/assets/moko.png` in [turbowarp-plus-guides-git](https://github.com/kubohiroya/turbowarp-plus-guides-git) (MPL-2.0; see its `NOTICE.md`) |
| `kamishibai.webp` | `.github/readme/figure.ja.png` in [turbowarp-kamishibai-app](https://github.com/kubohiroya/turbowarp-kamishibai-app) |
| `pura-*.webp`, `moko-*.webp` | `story/assets/` in [turbowarp-plus-guides-editor](https://github.com/kubohiroya/turbowarp-plus-guides-editor) (MPL-2.0; see its `NOTICE.md`) |
| `clips/editor-move-*`, `clips/editor-copy-*` | `docs/features/images/free-layout-*.mp4` (Japanese) and `docs/features/images/en/free-layout-*.mp4` (English) in the same repository. `editor-copy-*` is cropped to the code area, with the key label moved into view |
| `clips/editor-layout-*`, `clips/editor-function-*`, `clips/editor-map-*` | Recorded from the published Plus Editor with the `clip-*` scenes of `scripts/guide-captures/clips.mjs` in the same repository (`npm run figures:guide -- clip-layout clip-function clip-map`). The last two use the `map-filter-reduce` demo of [turbowarp-named-functions](https://github.com/kubohiroya/turbowarp-named-functions), rearranged for the recording |
| `clips/editor-table-*`, `clips/editor-lambda-*` | Recorded the same way (`npm run figures:guide -- clip-table clip-lambda`) with a small project made for the recording. Headless recording does not capture the menu that the operating system draws, so in `table` the real choices are drawn in its place |
| Other `clips/editor-*` | Screen recordings of the published Plus Editor with a small sample project made for them. The same clips are `docs/features/images/demo-*.mp4` in that repository. Each is cropped to the part of the screen that matters. In `stage`, the separate window is laid over the editor; in `folder`, the dark box illustrates the outside change. In `dsl` and `ext`, recorded with the desktop app and VS Code, the VS Code window is laid over the editor and waiting time is cut; the script and the extension are examples made for the recording. `form` uses an example extension too. In `pair`, the GitHub accounts and their connection are simulated, with no real account involved. `lesson` shows the Japanese lessons in both languages |
| `clips/kamishibai-urashima`, `clips/kamishibai-manju-kowai` | The four scenes in `latest/gallery/card-scenes/` of the published [Urashima Taro](https://kubohiroya.github.io/turbowarp-kamishibai-samples-urashima/) and [Afraid of Manju](https://kubohiroya.github.io/turbowarp-kamishibai-samples-manju-kowai/), cropped to 3:2, two seconds each with a crossfade. See the [terms of use](https://kubohiroya.github.io/turbowarp-kamishibai-samples/CARD_SCENES.md) |

Each clip is a silent H.264 MP4 with the last frame held for a second, plus its first frame as a WebP poster.
To add one to the tour, add a `.slide` to `site/index.html`; `data-ja` and `data-en` name the clip for each language. A clip without words can serve both.
Pick clips that make sense to a first-time visitor: finished works or real operations, not diagrams from the middle of a lesson.

All are cropped, resized or recompressed copies. The licence of each source repository applies.
