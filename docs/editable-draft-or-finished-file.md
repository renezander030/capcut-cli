# Editable CapCut draft or finished video?

Choose the deliverable before choosing the command. An editable CapCut project
keeps video and caption segments separate for someone to finish in the editor.
An FFmpeg encode produces a video file that plays immediately, with captions
burned into its frames.

| Delivery | Use | What the recipient can change |
| --- | --- | --- |
| CapCut draft from capcut-cli | A person will finish the edit in CapCut | Caption text, timing, tracks and styling |
| MP4 from FFmpeg or ffmpeg-skill | The agent delivers the final playback file | A further edit requires another render |

capcut-cli also uses FFmpeg for preview rendering and scene detection. These
tools can share a workflow: the distinction is the delivered artifact.

## Run the same captioned vertical clip through both paths

Prerequisites: Node.js 18+, FFmpeg with libx264 and the subtitles filter, and
ffprobe. From a source checkout:

```sh
npm ci --ignore-scripts
npm run build
node scripts/captioned-delivery-comparison.mjs ./captioned-comparison
```

Use a fresh output directory for each run. The script generates a three-second,
360×640 silent test pattern and one SRT file with two cues. Both paths use that
same source and those same cue times. It creates:

- `drafts/Editable vertical/`: a CapCut draft with one video segment and two
  independently editable caption segments.
- `finished.mp4`: an H.264 MP4 with the captions burned in.
- `verification.json`: measured dimensions, duration and draft segment counts.

The checks inspect the actual draft JSON and probe the rendered file. They do
not assert pixel-identical typography between CapCut and libass. Opening the
draft in a particular CapCut release remains a separate editor compatibility
check; this fixture does not launch or validate the CapCut application.

## Adapt it to footage

```sh
capcut init "Captioned short" --drafts ./drafts --ratio 9:16
capcut add-video "./drafts/Captioned short" ./clip.mp4 0s 3s
capcut import-srt "./drafts/Captioned short" ./captions.srt
ffmpeg -i clip.mp4 -vf subtitles=captions.srt -c:a copy finished.mp4
```

The example assumes the source is already vertical and the SRT uses that clip's
clock. For other footage, agree the crop and clip interval first. Verify caption
timing and playback before delivering a final file.

[ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) offers an agent-oriented
FFmpeg workflow. This example exercises FFmpeg directly so it runs without
installing another agent skill. Its measurements describe the commands above,
rather than claiming a separate ffmpeg-skill benchmark.
