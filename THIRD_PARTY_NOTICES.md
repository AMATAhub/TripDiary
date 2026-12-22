# Third-party notices

TripDiary is Copyright (c) 2026 AMATAcop. All rights reserved (see `LICENSE`).
It includes or uses the third-party materials below under their own licenses.
Full license texts for fonts, map data and photos are in `docs/licenses/`.

## Fonts (self-hosted in `public/fonts/`)

| Material | License | Notes |
| --- | --- | --- |
| Pretendard | SIL Open Font License 1.1 | Copyright (c) 2021 Kil Hyung-jin. Text: `docs/licenses/Pretendard-OFL.txt` |
| Gamja Flower | SIL Open Font License 1.1 | Copyright (c) YoonDesign Inc. Text: `docs/licenses/GamjaFlower-OFL.txt` |
| Jua | SIL Open Font License 1.1 | Copyright 2018 The Jua Project Authors (from google/fonts `ofl/jua`). Text: `docs/licenses/Jua-OFL.txt` |

## Map data

| Material | License | Notes |
| --- | --- | --- |
| Natural Earth (via the `world-atlas` package, `public/geo/`) | Public domain (Natural Earth); world-atlas packaging ISC | `docs/licenses/world-atlas.txt` |
| OpenStreetMap map data and tiles | Open Database License (ODbL) 1.0 | (c) OpenStreetMap contributors, https://www.openstreetmap.org/copyright. Tiles are loaded from OpenStreetMap at runtime. |

## Photographs (`public/bg/`)

Background photographs and their authors, sources and licenses (for example the Pexels License) are listed in
`docs/licenses/background-photos.txt`.

## Image model (`src/platform/models/scene-v1.bin`)

Weights derived from MobileNetV2 (alpha 0.35, 160×160, ImageNet) as distributed with Keras Applications / TensorFlow Models,
Copyright The TensorFlow Authors and The Keras Authors, licensed under the Apache License, Version 2.0
(full text: `docs/licenses/Apache-2.0.txt`). Changes: classification layer removed, batch normalization folded into the
convolutions, weights quantized to 8-bit integers and repacked. See `docs/photo-scene-model.md`.

## Runtime dependencies (`package.json` "dependencies")

License fields as published in each package's `package.json` (versions from the installed lockfile at the time of writing).

| Package | Version | License |
| --- | --- | --- |
| @supabase/supabase-js | 2.119.0 | MIT |
| d3-geo | 3.1.2 | ISC |
| exifr | 7.1.3 | MIT |
| idb | 8.0.4 | ISC |
| leaflet | 1.9.4 | BSD-2-Clause |
| lucide-react | 1.73.0 | ISC |
| react | 19.3.1 | MIT |
| react-dom | 19.3.1 | MIT |
| react-router | 8.5.1 | MIT |
| topojson-client | 3.1.0 | ISC |
| zod | 4.6.7 | MIT |

Transitive dependencies are covered by their own licenses; see `package-lock.json` and each package under `node_modules/`.
Development-only tools (build, test, lint) are not distributed with the app.

## Native app (`mobile/`)

The initial files of `mobile/` (`App.tsx`, `index.ts`, `tsconfig.json`, `app.json`, `.gitignore`, `AGENTS.md`, `assets/`) come from the `create-expo-app` blank-typescript template, MIT License, Copyright (c) 2015-present 650 Industries, Inc. (aka Expo). TripDiary's own code in `mobile/` is not MIT-licensed; see the root `LICENSE`.

The app's runtime dependencies are listed in `mobile/package.json` (Expo SDK and React Native packages, MIT) and covered by their own licenses; see `mobile/package-lock.json`.
