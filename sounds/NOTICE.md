# 背景音源说明（sounds/）

本目录的 8 个环境音来自开源项目 **Moodist**（https://github.com/remvze/moodist，MIT License，Copyright (c) 2023 MAZE）。
Moodist 仓库说明：部分音效源自第三方，授权为 **CC0** 或 **Pixabay Content License**（https://pixabay.com/service/license-summary/）。

**本地处理：无。** 以下文件全部是 Moodist 仓库 `main` 分支的原始文件逐字节拷贝（未重编码、未做响度归一化），
与官网 https://moodist.mvze.net 播放的是同一份音频，音质完全一致。
（曾用 80 kbps MP3 转码 + −22 LUFS 归一化，会截掉高频且整体偏小声，已于 2026-12-15 弃用。）

| 文件 | 应用内名称 | Moodist 源路径（main 分支） | 时长 | 原始码率 / 格式 | Git blob（前 10 位） |
|---|---|---|---|---|---|
| `rain.mp3` | 雨声 | `public/sounds/rain/rain-on-window.mp3` | 33 s | ~202 kbps MP3 | `babb94786e` |
| `forest.mp3` | 森林 | `public/sounds/nature/wind-in-trees.mp3` | 58 s | ~180 kbps MP3 | `a25cfab1cc` |
| `campfire.mp3` | 篝火 | `public/sounds/nature/campfire.mp3` | 125 s | ~207 kbps MP3 | `4cb1731b6f` |
| `waves.mp3` | 海浪 | `public/sounds/nature/waves.mp3` | 99 s | ~190 kbps MP3 | `831997fcbb` |
| `cafe.mp3` | 咖啡馆 | `public/sounds/places/cafe.mp3` | 199 s | ~71 kbps MP3（源文件即如此） | `27db46d29e` |
| `keyboard.mp3` | 键盘声 | `public/sounds/things/keyboard.mp3` | 12 s | ~256 kbps MP3 | `d417c1a3cb` |
| `white.wav` | 白噪音 | `public/sounds/noise/white-noise.wav` | 10 s | 16-bit / 44.1 kHz 立体声无损 WAV | `e3a0e3d199` |
| `wind.mp3` | 风声 | `public/sounds/nature/wind.mp3` | 73 s | ~175 kbps MP3 | `572ef554ec` |

说明：各原始文件本身响度差异较大（雨声约 −16.5 LUFS、篝火约 −36.6 LUFS），
与官网表现一致——官网同样按原始音量播放，由用户用音量条自行调整。
