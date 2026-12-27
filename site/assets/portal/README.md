# Images and clips on the entry page

| File | Source |
| --- | --- |
| `editor-ja.webp`, `editor-en.webp` | `docs/features/images/top-editor.png` and `docs/features/images/en/top-editor.png` in [turbowarp-plus-editor](https://github.com/kubohiroya/turbowarp-plus-editor) |
| `pura.webp`, `moko.webp` | `story/assets/pura.png` and `story/assets/moko.png` in [turbowarp-plus-guides-git](https://github.com/kubohiroya/turbowarp-plus-guides-git) (MPL-2.0; see its `NOTICE.md`) |
| `kamishibai.webp` | `.github/readme/figure.ja.png` in [turbowarp-kamishibai-app](https://github.com/kubohiroya/turbowarp-kamishibai-app) |
| `pura-*.webp`, `moko-*.webp` | `story/assets/` in [turbowarp-plus-guides-editor](https://github.com/kubohiroya/turbowarp-plus-guides-editor) (MPL-2.0; see its `NOTICE.md`) |
| `clips/editor-move-*`, `clips/editor-copy-*` | `docs/features/images/free-layout-*.mp4` (Japanese) and `docs/features/images/en/free-layout-*.mp4` (English) in the same repository |
| Other `clips/editor-*` | Screen recordings of the published Plus Editor with a small sample project made for them. The same clips are `docs/features/images/demo-*.mp4` in that repository. In `stage`, the separate window is laid over the editor; in `folder`, the dark box illustrates the outside change |
| `clips/kamishibai-urashima`, `clips/kamishibai-manju-kowai` | The four scenes in `latest/gallery/card-scenes/` of the published [Urashima Taro](https://kubohiroya.github.io/turbowarp-kamishibai-samples-urashima/) and [Afraid of Manju](https://kubohiroya.github.io/turbowarp-kamishibai-samples-manju-kowai/), cropped to 3:2, two seconds each with a crossfade. See the [terms of use](https://kubohiroya.github.io/turbowarp-kamishibai-samples/CARD_SCENES.md) |

Each clip is a silent H.264 MP4 with the last frame held for a second, plus its first frame as a WebP poster.
To add one to the tour, add a `.slide` to `site/index.html`; `data-ja` and `data-en` name the clip for each language. A clip without words can serve both.
Pick clips that make sense to a first-time visitor: finished works or real operations, not diagrams from the middle of a lesson.

All are cropped, resized or recompressed copies. The licence of each source repository applies.
