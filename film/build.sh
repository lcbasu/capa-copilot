#!/bin/bash
# CAPA Copilot film build: footage -> timings -> timeline -> picture -> score + effects -> mix -> captions.
#   ./build.sh draft [workers]   1080p30, NO voice: estimated timings, synth score + effects only -> out/capa-copilot-draft-1080p.mp4
#   ./build.sh voice [workers]   1080p30 with the ElevenLabs voice (PAID API, tts11.py) -> out/capa-copilot-demo-1080p.mp4
#   ./build.sh 4k [workers]      2160p60 with the voice (needs `voice` run first) -> out/capa-copilot-demo-4k.mp4
#   ./build.sh small             1080p30 two-pass ~400 kbps from the 4K master, under 10 MB -> out/capa-copilot-demo-1080p-small.mp4
# Needs: node + Playwright (node_modules -> ~/Developer/demo-video-skill/engine/node_modules), Chrome, ffmpeg,
# numpy (~/.demo-video-tts/.venv). The draft calls no paid API.
# Fonts in assets/fonts: Hedvig Letters Serif and Inter, both SIL OFL 1.1. Footage: capture/shots (real captures, see capture/README.txt).
set -e
cd "$(dirname "$0")"
PY=~/.demo-video-tts/.venv/bin/python
MODE=${1:-draft}; WK=${2:-4}
if [ "$MODE" = small ]; then
  V="scale=1920:1080:flags=lanczos,fps=30"; M=out/capa-copilot-demo-4k.mp4; (cd out && ffmpeg -y -loglevel error -i ../$M -vf "$V" -c:v libx264 -preset slower -tune stillimage -b:v 330k -pass 1 -an -f mp4 /dev/null)
  (cd out && ffmpeg -y -loglevel error -i ../$M -vf "$V" -c:v libx264 -preset slower -tune stillimage -b:v 330k -pass 2 -c:a aac -b:a 64k -ac 2 -movflags +faststart capa-copilot-demo-1080p-small.mp4)
  ls -la out/capa-copilot-demo-1080p-small.mp4; exit 0
fi
[ -e node_modules ] || ln -s ~/Developer/demo-video-skill/engine/node_modules node_modules
python3 make_narration.py
if [ "$MODE" = draft ]; then
  rm -f vo/*.wav            # a stale voice must not leak into a draft
  python3 estimate_vo.py
else
  $PY tts11.py              # PAID: ElevenLabs. Cached per line in vo11/lines.
  $PY whisper_check.py
fi
mkdir -p out stills
node -e "
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
(async () => { const b = await chromium.launch({ channel: 'chrome', headless: true }); const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.goto('file://' + path.resolve('film.html')); await p.evaluate(() => window.READY);
for (const [k, f] of [['TIMELINE','timeline'],['EVENTS','events'],['DIEGETIC','diegetic']]) fs.writeFileSync('out/'+f+'.json', JSON.stringify(await p.evaluate((k) => window[k], k), null, 1));
await b.close(); })();"
$PY audio.py
if [ "$MODE" = 4k ]; then
  node render4k.mjs $WK 2
  python3 mix.py out/video-4k.mp4 out/capa-copilot-demo-4k.mp4
else
  node render4k.mjs $WK 1
  python3 mix.py out/video-1080p.mp4 "out/capa-copilot-$([ "$MODE" = draft ] && echo draft || echo demo)-1080p.mp4"
fi
python3 srt.py
echo BUILD-DONE
