# DAXIL v0.6.1 Release Notes

A hotfix: mute and level whole tracks, and a way back in after emptying the timeline.

## New

- **Mute video tracks.** V1, V2… now have a speaker button next to the eye. It silences every clip on that track while its picture keeps showing. Audio tracks keep their mute button, now a speaker icon too.
- **Track volume.** Each video and audio track header shows its level in dB. Click it for a slider from −40 dB (silent) to +12 dB, with mute and reset to 0 dB. The track level applies on top of each clip's own gain, so a clip at +6 dB on a track at −6 dB plays at 0 dB, in the preview and the export.

## Fixed

- **Import media came back unclickable after removing your clips.** Once a video had been imported, deleting it (from Media or from the timeline) left an empty preview with no way to import again. The **Import media** prompt now shows whenever the timeline is empty and can be clicked. If Media is empty too, the next import sets the frame size afresh from the new video.

## Upgrade Notes

- Windows installer and Linux AppImage copies of 0.4.0 or newer update from inside the app. macOS copies show that an update is available and open the download.
- Builds remain unsigned; see [INSTALLATION.md](INSTALLATION.md) for first-launch prompts.
