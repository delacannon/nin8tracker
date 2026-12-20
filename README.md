# NIN8TRACKER

Unofficial web tracker for [Furnace](https://github.com/tildearrow/furnace) songs.
The Furnace engine (v0.6.8.3) is compiled to WebAssembly; the UI is React + Vite.
Not affiliated with tildearrow.

**Live:** https://delacannon.github.io/nin8tracker/

![Pattern editor](docs/img/pattern.png)

| Start screen | Instruments | Chip 3D |
| --- | --- | --- |
| ![Start screen](docs/img/home.png) | ![Instrument list](docs/img/instruments.png) | ![Chip 3D drawer](docs/img/chip3d.png) |

## Tutorial

[![Tutorial video: writing a first song, 10 minutes](docs/img/tutorial.jpg)](https://delacannon.github.io/nin8tracker/tutorial.mp4)

▶ [Watch the tutorial](https://delacannon.github.io/nin8tracker/tutorial.mp4) (10 min, 1080p): a first song from an
empty project. Subtitles (`.srt`) are with the video in the
[releases](https://github.com/delacannon/nin8tracker/releases).

## Features

- Play Furnace / DefleMask / tracker module files (drag & drop or File > Open)
- PC-98 style UI (DotGothic16 pixel font, text-mode grid)
- Pattern editor with Furnace's default keyboard layout: note keys, hex entry, cursor,
  selection, copy / cut / paste, undo / redo, transpose (see the Keys menu)
- Computer keyboard plays notes with the current instrument
- Orders matrix, instrument list with FM / SSG / WAV / SID / PCM badges
- Instrument editor: type change, FM parameters with operator envelopes, macro drawing,
  rename, preview keyboard
- Chip settings: volume, panning, raw chip flags
- Exports: .fur, .wav (offline render), .vgm, .dmf, text, command stream
- Operator macros (TL, AR, MULT… per operator), samples from audio files for the ADPCM-B channel
- New songs for YM2608 / YM2203, also with extended channel 3
- Demos menu with the songs of `demos/`
- Start screen with recent projects: every song opened or made is kept in the browser
  (IndexedDB) and edits are stored as they are made; click the logo to go back to it
- Settings stored in localStorage

## Layout

- `furnace/` – upstream Furnace checkout (tag `v0.6.8.3`) + `wasm/furnace-web.patch`
- `emsdk/` – Emscripten SDK
- `wasm/bridge.cpp` – C API over `DivEngine` (load, play, render, pattern data)
- `wasm/build.sh` – builds `furnace.js` + `furnace.wasm` into `web/src/engine/wasm/`
- `demos/` – demo songs published with the app (Demos menu): one folder per group
- `web/` – Vite + React + TypeScript app
  - `src/engine/worker.ts` – runs the engine in a Web Worker, renders audio ahead
  - `src/engine/playerWorklet.js` – AudioWorklet that plays the rendered chunks
  - `src/engine/player.ts` – main-thread API + store

No threads / SharedArrayBuffer: works on any static host.

## Setup from scratch

```sh
git clone --depth 1 --branch v0.6.8.3 --recurse-submodules --shallow-submodules https://github.com/tildearrow/furnace.git
git -C furnace apply ../wasm/furnace-web.patch
git clone --depth 1 https://github.com/emscripten-core/emsdk.git
./emsdk/emsdk install latest && ./emsdk/emsdk activate latest
./wasm/build.sh
cd web && pnpm install && pnpm dev
```

## Develop

```sh
cd web
pnpm dev      # dev server (also lists furnace/demos in the sidebar)
pnpm build    # production build in web/dist
pnpm lint
```

## License

GPL-2.0-or-later, same as Furnace (see `LICENSE`). If you host this, publish the
source of this repo, including `wasm/` and the patch.

Furnace's demo songs are **not** GPL (all rights reserved by their authors). They
are only served by the dev server from the local checkout and never bundled. The build
ships only the songs in `demos/`.

The register logs in `demos/vgz/` are recordings of music from commercial games. They are
not under the GPL either: the music belongs to its composers and publishers, and is here
only to show the VGM import. Rights holders: open an issue and it is removed.

## VGM import and Chip 3D

- **File → Import VGM / S98** (or drop a `.vgm`, `.vgz`, `.s98`): a YM2203 / YM2608 register log is
  transcribed to a Furnace module in the browser and opened as a project. Save it with Save .fur.
- **Chip 3D** (top bar): a drawer with the YM2608 in 3D (package, die, registers), lit by the
  engine's register values while the song plays.

Both come from the opna-3d project (MIT): the converter is the `@opna/analysis`, `@opna/formats`
and `@opna/worklet` packages, vendored as builds in `web/vendor/opna/`; the scene in
`web/src/chip3d/` is a copy of its `scene3d.ts` and `datasheet.ts`, recoloured.

## Deploy

Pushes to `main` build `web/` and publish it to GitHub Pages (`.github/workflows/pages.yml`):
https://delacannon.github.io/nin8tracker/

The tutorial video is not in git: the workflow takes it from the release named by
`TUTORIAL_RELEASE` and serves it as `tutorial.mp4`.
