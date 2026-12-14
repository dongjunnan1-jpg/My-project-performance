# 背景音源说明（sounds/）

本目录的 8 个环境音来自开源项目 **Moodist**（https://github.com/remvze/moodist，MIT License，Copyright (c) 2023 MAZE）。
Moodist 仓库说明：部分音效源自第三方，授权为 **CC0** 或 **Pixabay Content License**（https://pixabay.com/service/license-summary/）。

| 文件 | 应用内名称 | Moodist 源路径（main 分支） | 时长 |
|---|---|---|---|
| `rain.mp3` | 雨声 | `public/sounds/rain/rain-on-window.mp3` | 33 s |
| `forest.mp3` | 森林 | `public/sounds/nature/wind-in-trees.mp3` | 58 s |
| `campfire.mp3` | 篝火 | `public/sounds/nature/campfire.mp3` | 125 s |
| `waves.mp3` | 海浪 | `public/sounds/nature/waves.mp3` | 99 s |
| `cafe.mp3` | 咖啡馆 | `public/sounds/places/cafe.mp3` | 199 s |
| `keyboard.mp3` | 键盘声 | `public/sounds/things/keyboard.mp3` | 12 s |
| `white.mp3` | 白噪音 | `public/sounds/noise/white-noise.wav` | 10 s |
| `wind.mp3` | 风声 | `public/sounds/nature/wind.mp3` | 73 s |

本地处理（仅转码与响度统一，未改动内容）：FFmpeg 转 44.1 kHz 立体声 80 kbps MP3，响度约 −22 LUFS，
避免切换音效时音量忽大忽小。原始文件未随仓库分发，需要时可按上表路径从 Moodist 仓库获取。
