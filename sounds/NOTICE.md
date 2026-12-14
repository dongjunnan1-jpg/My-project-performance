# 背景音源说明（sounds/）

本目录的 29 个环境音来自开源项目 **Moodist**（https://github.com/remvze/moodist，MIT License，Copyright (c) 2023 MAZE）。
Moodist 仓库说明：部分音效源自第三方，授权为 **CC0** 或 **Pixabay Content License**（https://pixabay.com/service/license-summary/）。

**本地处理：无。** 以下文件全部是 Moodist 仓库 `main` 分支的原始文件逐字节拷贝（未重编码、未做响度归一化），
与官网 https://moodist.mvze.net 播放的是同一份音频，音质完全一致。
（曾用 80 kbps MP3 转码 + −22 LUFS 归一化，会截掉高频且整体偏小声，已于 2026-12-15 弃用。）

前 8 个为最初内置音效；后 21 个是 2026-12-15 用户在勾选清单里选中的音效（含 5 个双耳节拍）。

| 文件 | 应用内名称 | Moodist 源路径（main 分支） | 时长 | 原始码率 / 格式 | Git blob（前 10 位） |
|---|---|---|---|---|---|
| `rain.mp3` | 雨声 | `public/sounds/rain/rain-on-window.mp3` | 33 s | ~202 kbps MP3 | `babb94786e` |
| `light-rain.mp3` | 小雨 | `public/sounds/rain/light-rain.mp3` | 150 s | ~201 kbps MP3 | `91f6cc3ea6` |
| `heavy-rain.mp3` | 大雨 | `public/sounds/rain/heavy-rain.mp3` | 22 s | ~198 kbps MP3 | `d9cfb1f615` |
| `rain-on-car-roof.mp3` | 雨打车顶 | `public/sounds/rain/rain-on-car-roof.mp3` | 10 s | ~195 kbps MP3 | `6082e804ea` |
| `rain-on-umbrella.mp3` | 雨打伞 | `public/sounds/rain/rain-on-umbrella.mp3` | 27 s | ~313 kbps MP3 | `d847ccb962` |
| `rain-on-tent.mp3` | 雨打帐篷 | `public/sounds/rain/rain-on-tent.mp3` | 83 s | ~144 kbps MP3 | `c6ca1a4550` |
| `rain-on-leaves.mp3` | 雨打树叶 | `public/sounds/rain/rain-on-leaves.mp3` | 42 s | ~132 kbps MP3 | `8318caedfe` |
| `forest.mp3` | 森林 | `public/sounds/nature/wind-in-trees.mp3` | 58 s | ~179 kbps MP3 | `a25cfab1cc` |
| `campfire.mp3` | 篝火 | `public/sounds/nature/campfire.mp3` | 125 s | ~207 kbps MP3 | `4cb1731b6f` |
| `waves.mp3` | 海浪 | `public/sounds/nature/waves.mp3` | 99 s | ~190 kbps MP3 | `831997fcbb` |
| `river.mp3` | 溪流 | `public/sounds/nature/river.mp3` | 113 s | ~274 kbps MP3 | `31513b5fce` |
| `waterfall.mp3` | 瀑布 | `public/sounds/nature/waterfall.mp3` | 23 s | ~187 kbps MP3 | `ac14211548` |
| `droplets.mp3` | 雨滴 | `public/sounds/nature/droplets.mp3` | 52 s | ~123 kbps MP3 | `c14c2965f2` |
| `wind.mp3` | 风声 | `public/sounds/nature/wind.mp3` | 73 s | ~175 kbps MP3 | `572ef554ec` |
| `cafe.mp3` | 咖啡馆 | `public/sounds/places/cafe.mp3` | 199 s | ~71 kbps MP3 | `27db46d29e` |
| `temple.mp3` | 寺庙 | `public/sounds/places/temple.mp3` | 92 s | ~136 kbps MP3 | `fc1f6f1476` |
| `keyboard.mp3` | 键盘声 | `public/sounds/things/keyboard.mp3` | 12 s | ~255 kbps MP3 | `d417c1a3cb` |
| `typewriter.mp3` | 打字机 | `public/sounds/things/typewriter.mp3` | 22 s | ~125 kbps MP3 | `bd3ee8fc53` |
| `singing-bowl.mp3` | 颂钵 | `public/sounds/things/singing-bowl.mp3` | 49 s | ~70 kbps MP3 | `7b7b92c875` |
| `train.mp3` | 火车 | `public/sounds/transport/train.mp3` | 61 s | ~167 kbps MP3 | `46e97ccc09` |
| `inside-a-train.mp3` | 火车车厢内 | `public/sounds/transport/inside-a-train.mp3` | 67 s | ~173 kbps MP3 | `23d94f4436` |
| `airplane.mp3` | 飞机舱内 | `public/sounds/transport/airplane.mp3` | 60 s | ~111 kbps MP3 | `03be198fc5` |
| `rowing-boat.mp3` | 划船 | `public/sounds/transport/rowing-boat.mp3` | 26 s | ~187 kbps MP3 | `3ddbccdf1b` |
| `white.wav` | 白噪音 | `public/sounds/noise/white-noise.wav` | 10 s | 16-bit / 44.1 kHz 立体声无损 WAV | `e3a0e3d199` |
| `binaural-delta.wav` | Delta | `public/sounds/binaural/binaural-delta.wav` | 15 s | 16-bit / 44.1 kHz 立体声无损 WAV | `9a7f21edf9` |
| `binaural-theta.wav` | Theta | `public/sounds/binaural/binaural-theta.wav` | 15 s | 16-bit / 44.1 kHz 立体声无损 WAV | `ea91512086` |
| `binaural-alpha.wav` | Alpha | `public/sounds/binaural/binaural-alpha.wav` | 15 s | 16-bit / 44.1 kHz 立体声无损 WAV | `6264a521b9` |
| `binaural-beta.wav` | Beta | `public/sounds/binaural/binaural-beta.wav` | 15 s | 16-bit / 44.1 kHz 立体声无损 WAV | `99f8a34e74` |
| `binaural-gamma.wav` | Gamma | `public/sounds/binaural/binaural-gamma.wav` | 15 s | 16-bit / 44.1 kHz 立体声无损 WAV | `cfed7179d7` |

说明：
- 各原始文件本身响度差异较大（雨声约 −16.5 LUFS、篝火约 −36.6 LUFS），与官网表现一致——官网同样按原始音量播放，由用户用音量条自行调整。
- 双耳节拍（`binaural-*.wav`）是声学节拍而非环境录音，设计上需要戴耳机收听；每个仅 15 秒，靠 `loop` 循环。
