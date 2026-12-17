<div align="center">

<img src="resources/icon.png" alt="" width="88" />

# DAXIL

**Desktop video editor and compressor.**<br />
Trim, stack, crop, compress and export video, or paste a link from YouTube, TikTok, SoundCloud and 1,000+ other sites.<br />
Runs entirely on your machine.

[![Latest release](https://img.shields.io/github/v/release/andrewporasl/DAXIL?style=flat-square&label=release&color=8fa7ff)](https://github.com/andrewporasl/DAXIL/releases/latest)
<br />
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20Linux%20%7C%20macOS%20-555?style=flat-square)](#download)
[![Electron](https://img.shields.io/github/package-json/dependency-version/andrewporasl/DAXIL/dev/electron?style=flat-square&logo=electron&logoColor=white&color=47848f)](https://github.com/andrewporasl/DAXIL/blob/main/package.json)
[![FFmpeg](https://img.shields.io/badge/powered%20by-FFmpeg-007808?style=flat-square&logo=ffmpeg&logoColor=white)](https://ffmpeg.org)

[Download](https://github.com/andrewporasl/DAXIL/releases) · [Features](#features) · [Showcase](#showcase) · [Updates](#updates) · [Contributing](#contributing)

<br />

<img src="resources/showcase/editor.png" alt="DAXIL editor: media pool, preview with a picture-in-picture and a title, clip, layers and export panels, multi-track timeline" width="900" />

</div>

## Features

- **Import** by dropping files, `Ctrl+I`, or pasting (`Ctrl+V` anywhere): a link, files copied in Explorer or Finder, or a picture straight from the clipboard (a screenshot, or "Copy image" in a browser). Pasted and dropped pictures, link downloads and previews are kept in a temporary folder that is deleted when DAXIL closes; files you open from your own folders are never touched.
- **Drag pictures and GIFs straight from a browser**, without saving them first. Drop on a track to place it there, anywhere else to add it to the media pool. DAXIL downloads the picture itself, so a GIF stays animated (copying one in a browser gives a still); from a Google Images result it fetches the full-size original rather than the thumbnail. "Copy image" on a GIF and `Ctrl+V` also fetches the animated original. Dragging a plain link (a YouTube page, a post) asks whether to edit or convert it, like pasting one.
- **Images.** PNG, JPG, WebP and BMP go on video tracks like any clip: five seconds by default, stretch them as long as you like, and move, resize or fade them. Transparent PNGs and WebPs stay transparent, so logos and stickers sit over the video beneath.
- **GIFs.** Animated GIFs land as one play; drag the end out and they replay from the first frame, with dashed marks on the clip where each replay starts. Their transparency is kept in the preview and the export.
- **Phone and pro formats.** iPhone HEVC/HDR `.mov` (portrait handled), ProRes and Motion JPEG get a temporary preview copy automatically; export always uses the original.
- **Links** from any site [yt-dlp](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md) supports: YouTube, TikTok, Instagram, X, Reddit, Twitch, Vimeo, SoundCloud, Bandcamp and more. Each link asks: **add to media pool** to edit it, or **convert and save** it straight to MP4, MP3 or GIF. You name the file; MP4 and GIF go to the Converted links folder, MP3s to an MP3 folder you choose (handy for Spotify local files). When it's saved, a splash names the file with a button to show it in Finder (Explorer on Windows).
- **Nothing left behind.** Link downloads are deleted when you remove them, close the window, or choose **Delete** after export. Everything else DAXIL makes while you edit (pasted and dropped pictures, preview copies and renders) goes when DAXIL closes, along with the web cache; leftovers from a crash are cleared on the next start. Imported files are never touched.
- **Multi-track timeline.** Free-form video and audio tracks, gaps, snapping, trim, split, rubber-band select, undo.
- **Track controls.** Each track header can hide a video track, mute any track (on V1, V2… the picture stays and only its sound goes), and set the whole track's volume in dB (−40 to +12, on top of each clip's own gain), in the preview and the export.
- **Layers.** The Layers panel lists what's on screen at the playhead, top first; its arrows, `Ctrl+]` / `Ctrl+[` (add `Shift` for all the way) and the right-click menu (in the preview or on the timeline) bring a picture forward or send it back. Layer order is track order, so this moves the clip to the right track for you.
- **Picture-in-picture.** Higher tracks draw on top, in the preview exactly as in the export: selecting a clip never lifts it above the others. The selected picture gets an outline and handles, which show even where it is covered; other pictures have no border. Move and resize clips in the preview, or type exact values in the Clip panel.
- **Resize like Photoshop** from any of the eight handles: the opposite corner or edge stays put. Corners keep the picture's shape and edges stretch its width or height; hold `Shift` to swap that (a corner then changes width and height separately, an edge keeps the shape). Edges snap to the frame's edges and centre lines; `Alt` turns snapping off. A stretched picture shows its Stretch (height against its own shape) beside Size, and Fill gives it its own shape back.
- **Rotate** videos, pictures and GIFs: drag the handle above the selected picture (it snaps to upright and quarter turns; `Shift` turns in 15° steps, `Alt` turns freely), type an angle, or turn 90° from the Clip panel or the right-click menu. Transparency is kept around a turned picture.
- **Crop** the whole export with ratio presets (16:9, 1:1, 9:16, 4:5) or free-form, or **crop just one cut**: split where the crop should start, press `C` to open the crop box over the clip, frame it, and press `C` again. Only that clip is cropped (it fills the frame with the part you kept), the export keeps its size, and `Ctrl+Z` puts it back. Uncrop it from the Clip panel or the right-click menu.
- **Canvas** of any size: landscape, portrait, square, 4:5, match a clip, or custom. Change it any time.
- **Zoom effect.** Select a clip and press `Z` (or **Zoom** under the preview), then drag a box on the picture. The clip zooms into it: **In & out** punches in over the first 0.6 s, holds and zooms back out at the end, **Push in** creeps in over the whole clip, **Pull out** starts close and pulls back. Split first to zoom on just part of a video. It plays in the preview and exports exactly the same.
- **Compress on export.** Pick how much smaller the file should be (Off, 25 %, 50 %, 75 % or 90 %); the export panel shows the size it will come out at next to the original, and **Get exact** does a test export for the precise number.
- **Export** MP4, silent MP4, MP3 or GIF, with speed control. **Preview** renders a real 5-second sample of the export first.
- **Small install.** Bundles FFmpeg and FFprobe only; yt-dlp is fetched on first use.
- **Clip panel.** Select any clip, or one piece of a split clip, to set its own speed (multiplied by the project speed), size, stretch, position, rotation, opacity and gain in dB (−40 to +12, heard live in the preview), or mute it.
- **Text overlays.** Titles on their own text tracks with eight basic fonts, size, colour, bold/italic, alignment and shadow, outline or box styles. What you see in the preview is exactly what's exported.
- **Snapping in the preview.** Layers and text snap to the canvas edges and centre lines, with guides (hold Alt to place freely).
- **Copy and paste clips.** `Ctrl+C` / `Ctrl+X` / `Ctrl+V` on the timeline; pasted clips land at the playhead.
- **Sound-only exports.** A timeline with only audio exports as MP3, and you can start a project from a song alone.
- **Updates itself.** New versions download inside the app; see [Updates](#updates).
- **Know where things are.** Settings lists every storage location (exports, temporary downloads, settings, tools) with a button to open each.

## Showcase

<div align="center">

<img src="resources/showcase/timeline-stack.png" alt="Timeline with V2 stacked over V1, a text track and an audio track" width="900" /><br />
<sub><b>Multi-track timeline</b> · free-form video, audio and text tracks, picture-in-picture, snapping</sub>

<br /><br />

<img src="resources/showcase/text-overlay.png" alt="A title over the video with the text editing strip below the preview" width="900" /><br />
<sub><b>Text overlays</b> · eight fonts, outline, shadow or box, exported exactly as previewed</sub>

<br /><br />

<img src="resources/showcase/crop-clip.png" alt="The crop box framing a 9:16 part of one clip, with Crop clip in the crop strip" width="900" /><br />
<sub><b>Crop one cut</b> · press <code>C</code> to frame a single clip; the rest of the video is untouched</sub>

<br /><br />

<img src="resources/showcase/zoom.png" alt="The zoom tool: a box drawn over the beach, with the zoom style choices below the preview" width="900" /><br />
<sub><b>Zoom effect</b> · draw a box, and the clip punches in, pushes in or pulls out</sub>

<br /><br />

<img src="resources/showcase/snap-guides.png" alt="A picture-in-picture layer snapping to the canvas centre lines with pink guides" width="900" /><br />
<sub><b>Canvas snapping</b> · layers and text snap to the edges and centre lines</sub>

<br /><br />

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="resources/showcase/clip-properties.png" alt="Clip panel: size, stretch, position, rotation, opacity and per-clip speed" width="400" /><br />
      <sub><b>Clip panel</b><br />Each clip or split piece gets its own speed, gain and placement</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="resources/showcase/layers.png" alt="Layers panel listing a title, a picture-in-picture and the clip beneath" width="400" /><br />
      <sub><b>Layers</b><br />What's on screen, top first; bring forward or send back</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <img src="resources/showcase/inspector.png" alt="Clip, Layers and Export panels" width="400" /><br />
      <sub><b>Compress on export</b><br />MP4 / MP3 / GIF, how much smaller, and the size it comes out at</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <img src="resources/showcase/quick-gif.png" alt="Splash after converting a link: the saved file and Show in Explorer" width="400" /><br />
      <sub><b>Convert a link</b><br />Saved straight to a file, one click to find it</sub>
    </td>
  </tr>
</table>

<br />

<img src="resources/showcase/link-choice.png" alt="Link dialog: add to media pool, or convert and save as MP4, MP3 or GIF" width="760" /><br />
<sub><b>Paste a link</b> · edit it, or convert it straight to a file</sub>

<br /><br />

<img src="resources/showcase/settings-updates.png" alt="Settings showing a new version ready to download" width="620" /><br />
<sub><b>Updates</b> · new versions download and install from inside the app</sub>

<br /><br />

<img src="resources/showcase/settings-storage.png" alt="Settings listing where DAXIL stores files" width="620" /><br />
<sub><b>Storage</b> · every file location, one click to open</sub>

<br /><br />

<img src="resources/showcase/theme-light.png" alt="DAXIL in the light theme" width="720" /><br />
<sub>Slate, dark or light: the sun / moon button in the header switches.</sub>

</div>

## Download

Get the installer for your platform from [Releases](https://github.com/andrewporasl/DAXIL/releases):

- Windows: `DAXIL-<version>-win-x64.exe`
- macOS (Apple Silicon): `DAXIL-<version>-mac-arm64.dmg`
- Linux: `DAXIL-<version>-linux-x86_64.AppImage`

Builds are unsigned: on macOS use right-click → Open (or **System Settings → Privacy & Security → Open Anyway**); on Windows, confirm the SmartScreen prompt. More in [docs/INSTALLATION.md](docs/INSTALLATION.md).

You only need this page once: after that, DAXIL updates from inside the app.

## Updates

DAXIL checks for a new version a few seconds after it starts (you can turn this off) and whenever you press **Check now** in **Settings → General → Updates**. There's no need to come back to GitHub:

1. When a newer version exists, a **Update available** button appears in the top bar.
2. Click it, then **Download**. The download runs in the background while you keep editing.
3. When it's done, click **Restart and update**. DAXIL closes, installs the new version and reopens. If you'd rather not restart now, it installs the next time you quit.

| How you installed DAXIL | What happens |
|---|---|
| Windows installer (`.exe`) | Downloads and installs itself, as above. |
| Linux AppImage | Downloads and replaces the AppImage, as above. |
| macOS (`.dmg`) | Tells you a new version is out and opens the download. macOS only lets signed apps replace themselves, and DAXIL builds aren't signed yet. |
| An older Windows ZIP or Linux tarball | Tells you a new version is out and opens the download. Releases from 0.6.0 on ship only the installer, DMG and AppImage. |

**How it works.** Each release on GitHub includes two small files, `latest.yml` (Windows) and `latest-linux.yml`, that name the newest version and the checksum of its installer; macOS reads the newest version from GitHub's release list. The app reads the one for your platform with [electron-updater](https://www.electron.build/auto-update), compares versions, and downloads the new installer straight from the release. The download is checked against that checksum before anything is installed. Your projects, settings and exports are untouched by an update.

## Keyboard shortcuts

| Keys | Action |
|---|---|
| Space / click preview | Play / pause |
| I / O | Set in / out point at the playhead |
| S | Split at the playhead |
| Delete / Backspace | Remove selected clips |
| Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y | Undo / redo |
| Ctrl+D | Duplicate the selection after itself |
| ← / → (Shift: ×10) | Nudge the selection a frame, or step the playhead when nothing is selected |
| ↑ / ↓ | Move the selection up / down a track |
| Home / End | Jump to the start / end |
| Ctrl+A | Select everything on the timeline |
| Ctrl+I | Import media |
| Ctrl+] / Ctrl+[ | Bring the selected picture or text forward / send it backward (with Shift: to the front / back) |
| T | Add a text overlay at the playhead |
| C | Open the crop box; press again to crop just the selected clip to it |
| Z | Frame a zoom on the selected clip |
| Ctrl+C / Ctrl+X | Copy / cut the selected clips |
| Ctrl+V | Paste copied clips at the playhead, a video link, copied files, or a copied picture (when not typing in a field) |
| Alt while dragging | Turn off snapping |
| = / − / \ | Zoom in / out / fit |
| Ctrl+wheel, pinch | Zoom around the cursor |
| Esc | Clear selection, cancel a drag or close a menu |

## Privacy

Your media never leaves your machine. Network access is limited to fetching yt-dlp from GitHub on first use (or when you press **Update** in Settings), the links you paste, pictures you drag in from a web browser (downloaded from the site they came from), and checking GitHub Releases for a new DAXIL version (which you can turn off in Settings). The update check sends nothing about you or your files. No accounts, no telemetry.

## Contributing

Issues and pull requests are welcome. Run `npm run lint`, `npm test` and `npm run test:ui` before opening a PR; if the UI changes, regenerate the README images with `npm run screenshots`.

### Development

Requires Node.js 18 or newer.

```bash
npm install
npm run dev          # Electron with hot reload
npm run lint         # TypeScript checks for renderer and main
npm test             # unit tests, including real FFmpeg exports
npm run test:ui      # drives the built app in an offscreen Electron window
npm run screenshots  # regenerates resources/showcase/*.png from synthetic footage
```

Packaging:

```bash
npm run package          # current platform
npm run package:win      # NSIS installer
npm run package:mac      # dmg (add :arm64 for Apple Silicon)
npm run package:linux    # AppImage
```

Artifacts land in `dist/`. `npm run test:packaged` launches the unpacked Windows build with an isolated profile and verifies the bundled binaries, a real export and the preview protocol. Tagged releases are built by GitHub Actions; see [docs/RELEASE_PROCESS.md](docs/RELEASE_PROCESS.md).

### Architecture

```text
DAXIL/
├── main/
│   ├── index.ts          Electron entry, window creation, safe-file:// range-capable protocol
│   ├── ipc.ts            IPC: dialogs, metadata, thumbnails, export, measure, settings, downloads
│   ├── preload.ts        contextBridge API (window.electronAPI)
│   ├── ffmpeg.ts         Export: one seeked input per clip, timeline graph, then crop, speed, GIF palette / MP3 / MP4 encode
│   ├── ffmpegGraph.ts    Pure builder: every video track composited over black, every sounding clip mixed (unit tested)
│   ├── ffprobe.ts        Source metadata
│   ├── downloader.ts     yt-dlp acquisition, updates and link downloads with progress
│   ├── sessionTemp.ts    Per-run temp folder for everything made while editing; deleted on quit
│   ├── tempDownloads.ts  Per-window temporary download folder; deletes only files it downloaded
│   ├── downloaderCore.ts URL validation, argv construction, progress and error parsing
│   ├── binaries.ts       Bundled / user-overridden FFmpeg and FFprobe resolution
│   └── output.ts         Output path validation
├── renderer/src/
│   ├── App.tsx           Project state: clips on free tracks, media, history, import and link flows
│   ├── app.css           Theme variables and the editor shell styles
│   ├── components/
│   │   ├── Editor.tsx    The editing surface: layered preview, playback clock, ruler, drag/trim/snap, zoom, marquee
│   │   ├── Tracks.tsx    Rows of free-positioned clips for video and audio tracks
│   │   ├── MediaPool.tsx Thumbnail grid with multi-select and drag
│   │   ├── LinkBox.tsx   Paste-a-link entry and download progress
│   │   ├── ToolStrip.tsx Text and crop strips on the preview toolbar
│   │   ├── CanvasMenu.tsx Canvas size: presets, match a clip, custom
│   │   ├── PreviewModal.tsx 5-second export preview player
│   │   ├── Inspector.tsx Right panel: Clip, Layers and Export sections
│   │   ├── ClipProperties.tsx, LayersPanel.tsx
│   │   ├── ExportPanel.tsx, ProgressPanel.tsx, ResultPanel.tsx
│   │   └── SettingsModal.tsx
│   └── lib/
│       ├── edit.ts       Timeline model helpers: trim, split, move, snap, select, insert, remove
│       ├── timeline.ts   Zoom anchoring, ruler steps, drag payloads
│       └── linkSites.ts  The supported-sites list shown in the app
├── shared/               Types and the export size plan shared by both processes
├── scripts/              Icon generation and README screenshot capture (footage made from the stills in showcase-media/)
└── tests/                Node unit tests, Electron UI test, packaged smoke test
```

### Implementation notes

- Export builds one FFmpeg filter graph: a black canvas the length of the timeline, every video clip composited with `overlay` in track order (full-frame clips letterboxed with a see-through border, others scaled, `colorchannelmixer` for opacity, `rotate` onto a see-through canvas for a turned clip, `enable` for its time range), and every sounding clip delayed and mixed over silence. Crop, speed and GIF palette generation apply to the composite. Measure, preview and export share this graph, so "Get exact" is exact and the 5-second preview (the timeline sliced to that window) looks exactly like the export.
- Every clip opens its source as its own input, seeked to the clip's range (`-ss`/`-t` before `-i`), with picture and sound as separate inputs (`-an`/`-vn`). FFmpeg reads an input only when the graph needs its frames, so a clip decodes only its own range and only when the timeline reaches it. Cuts can sit in any order relative to the source, and memory grows with the number of clips, not with their length. Sharing one decoded stream per file would make every cut that comes later on the timeline hold its raw frames in memory; with 27 cuts that ran out of memory. When there are more than two video clips, each picture decoder runs on two threads, since an idle decoder keeps about one frame buffer per thread.
- A stretched clip is scaled to an exact size (`scale=W:H`) instead of keeping its shape (`scale=W:-2`). Resizing is worked out in the picture's own, unturned directions from the anchor (the opposite corner or edge), so a turned picture resizes along its sides (`resizeBox` in `renderer/src/lib/edit.ts`). The preview keeps an 8 px margin round the frame so the handles on a picture at its edge are never cut off.
- A turned clip is rotated about its picture's centre with `rotate=a=<radians>:ow:oh:c=black@0`, after its opacity, so the corners it uncovers are see-through. A picture-in-picture gets a canvas just big enough for the turned picture, placed so its centre stays put; a full-frame clip keeps a frame-sized canvas, so the frame crops it, as the preview does. The preview uses the same picture box (`shared/transform.ts`) and a CSS `rotate()`, inside a box the size of the frame that crops the layers like the export.
- A picture is a single still input looped for its clip's length (`-loop 1 -framerate <fps> -t <length>`), with no seek and no sound. Every layer is converted to `yuva420p` before compositing, so a PNG's alpha channel reaches `overlay`, and the letterbox around a full-frame clip is padded with `black@0` rather than opaque black, matching the preview's `object-fit: contain`. Stills are opened with the image reader (`-f image2`, plus `-c:v gif` for a one-frame GIF), since the GIF reader can't repeat a frame.
- An animated GIF repeats its input forever (`-stream_loop -1`), enters the loop where the clip starts (`-ss` of the start modulo the GIF's length) and is cut at the clip's length with `-t`. FFprobe reports no duration for GIFs, so their length is the sum of their frame delays, read from the packets. For the preview, a GIF gets a VP9 WebM copy with an alpha channel (Chromium can't play GIF in `<video>`, and H.264 has no alpha); the layer loops it and wraps the clock at the GIF's length.
- A clip's zoom (`Clip.zoom`) is a box in its picture's own fractions. The preview scales the picture about its corner each frame (`zoomView`); the export sizes the picture, runs `zoompan` on it at twice that size (so the whole-pixel steps stay smooth) on the source's own clock, then places it with `setpts`, since `zoompan` numbers its frames afresh. `zoomExpressions` writes the same eased curve as an FFmpeg expression, and a test checks the two agree.
- A clip's own crop (`Clip.crop`) is the part of its source it shows, as fractions of the source. The export runs `crop` on that input before scaling, and both the export and the preview size the clip from the crop's shape (`croppedAspect`), so a cropped full-frame clip is letterboxed to fill the frame like any other picture. `cropClipTo` maps the frame crop box onto the clip's picture and composes it with any crop it already has. The step that hands the box to a clip keeps the box in its undo snapshot, so undo brings both back.
- A drop from a browser carries the picture's address in its HTML (`<img src>`), the link around it in `text/uri-list`, and often the browser's own copy as a temporary file. `renderer/src/lib/drop.ts` orders these, best first: the original named by a Google `/imgres` link, the browser's copy (copied out of the temp folder, which the browser may clear), then the address. A WebP copy goes after the address, since GIF hosts hand browsers WebP for a `.gif` address and FFmpeg can't decode animated WebP. Addresses are downloaded in the main process with `net.fetch` (no CORS), asking for GIF first, capped at 200 MB and 30 seconds, and kept only if the bytes really are a PNG, JPG, WebP, GIF or BMP. The window also refuses to navigate, so a drop nothing handles can't replace the editor.
- Pasting is handled in the `paste` event, which carries files and pictures as well as text. Copied clips paste only while DAXIL's marker is still on the system clipboard; a picture, files or a link copied afterwards wins.
- Playback is driven by a single clock; each visible clip is its own `<video>` layer (an `<img>` for pictures) kept within a fraction of a second of that clock, so stacked clips and gaps preview exactly as they export.
- Compression percentages are bitrate targets derived from the source size, subject to the encoder's 200 kb/s video floor. CRF and GIF outputs have content-dependent sizes.
- Local preview streams through a custom `safe-file://` protocol with HTTP range support so seeking works on large files and paths with spaces or `%` characters.
- Zoom keeps an anchor time fixed on screen by correcting the scroll position in a layout effect after the new width has been committed.
- Links are validated to `http(s)` before anything is spawned, and are passed to yt-dlp as a single argument after `--`.

## License

MIT — see [LICENSE](LICENSE).
