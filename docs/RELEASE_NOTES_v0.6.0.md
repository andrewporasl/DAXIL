# DAXIL v0.6.0 Release Notes

Zoom into a shot, crop a single cut, stack pictures and GIFs, drag them in straight from your browser, and a cleaner, quieter editor to do it in.

## New

- **Zoom effect.** Select a clip, press **Z** (or **Zoom** under the preview) and drag a box on the picture. The clip zooms into it: **In & out** punches in over the first 0.6 s, holds, and zooms back out at the end; **Push in** creeps in over the whole clip; **Pull out** starts close and pulls back. Split first to zoom on just part of a video. Move the box by dragging inside it, resize it from a corner. It plays in the preview and exports exactly the same.
- **Crop one cut.** Press **C** to open the crop box over the selected clip, frame it, and press **C** again: only that clip is cropped, and the part you kept fills the frame. The rest of the video and the export size stay as they are. **Ctrl+Z** brings back the uncropped clip and the crop box. Uncrop from the Clip panel or the right-click menu.
- **Pictures on the timeline.** PNG, JPG, WebP and BMP go on video tracks like any clip: five seconds by default, stretch them as long as you like. Transparent PNGs and WebPs stay transparent, so logos and stickers sit over the video beneath.
- **GIFs.** Animated GIFs play once and replay from the first frame when you drag them longer, with a mark on the clip at each replay. Transparency is kept.
- **Paste anything.** **Ctrl+V** outside a text field pastes a screenshot, a picture from "Copy image" in a browser (for a GIF, DAXIL fetches the animated original instead of the still copy), files copied in Explorer or Finder, a link, or copied clips.
- **Drag pictures and GIFs from your browser.** No need to save them first. Drop on a track to place them there, anywhere else to add them to the media pool. From a Google Images result, DAXIL fetches the full-size original, not the thumbnail. Dragging a plain link asks whether to edit or convert it, like pasting one.
- **Resize like Photoshop.** Eight handles on the selected picture. Corners keep its shape and edges stretch one side; hold **Shift** to swap that, **Alt** to turn off snapping. The opposite corner or edge stays put. A new **Stretch** value shows how far a picture is stretched from its own shape.
- **Rotate** videos, pictures and GIFs: drag the handle above the selected picture (it snaps to upright and quarter turns; **Shift** turns in 15° steps), type an angle, or turn 90° at a time.
- **Layers panel.** Lists what's on screen at the playhead, top first. Its arrows, **Ctrl+]** / **Ctrl+[** (add **Shift** to go all the way) and the right-click menu bring a picture forward or send it back. Right-clicking a picture in the preview now opens the same menu as the timeline.
- **Saved splash for link conversions.** When **Convert and save** finishes, a splash names the file and offers **Show in Finder** (**Show in Explorer** on Windows), which opens the folder with the file selected.
- **Light theme.** The sun / moon button in the top bar switches between dark and light.

## Changed

- **A new look.** A slate palette, a bundled IBM Plex typeface, edge-to-edge panels and far less text. If you'd picked one of the old light themes you start in light, otherwise in dark.
- **The right panel is now Clip, Layers and Export.** The Clip section shows only controls: size, stretch, position, rotation, opacity, speed and volume. Compression is part of Export.
- **Compress on export.** Pick **Off, 25 %, 50 %, 75 % or 90 %** smaller; the panel shows the size the file will come out at, and **Get exact** does a test export for the precise number.
- **The link box is a single field.** Paste a link or press Enter. The **Add** and **GIF** buttons are gone; choose GIF in the link dialog's **Convert and save**.
- **One Import button** on the empty screen instead of three ways to say the same thing.
- **The Transform strip under the preview is gone.** Its controls are in the Clip panel, and resizing and rotating happen right on the picture.
- **Selecting a picture no longer lifts it** above the tracks above it, and unselected pictures no longer have a border.
- **Show file** after an export now opens the folder with the file selected.
- **Smaller release page.** Each release now has just the Windows installer, the macOS DMG and the Linux AppImage (plus two small files the in-app updater reads). The Windows ZIP, Linux tarball and checksum file are no longer published.

## Fixed

- **Exports with many cuts no longer run out of memory.** Each cut now reads its own part of the file instead of every cut sharing one decoder. Twelve one-second 1080p60 cuts used to peak at 12 GB of memory and now take 1.4 GB; a 27-cut project that failed with "Cannot allocate memory" now exports.
- **Compressed exports stay under the size they promise.** On detailed footage (grain, noise, foliage) a "50 % smaller" export could come out larger than the original. The bitrate is now capped every second.
- The preview crops pictures at the frame edge, like the export.

## Privacy

Your media never leaves your machine. Network activity is limited to fetching yt-dlp on first use, the links you paste, pictures you drag in from a browser (downloaded from the site they came from), and the update check, which you can turn off in Settings.

## Upgrade Notes

- Windows installer and Linux AppImage copies of 0.4.0 or newer update from inside the app. macOS, older versions, and the Windows ZIP and Linux tarball builds need a manual download: use the installer on Windows and the AppImage on Linux from now on.
- Settings are kept. Your theme becomes dark or light as described above.
- Builds remain unsigned; see [INSTALLATION.md](INSTALLATION.md) for first-launch prompts.
