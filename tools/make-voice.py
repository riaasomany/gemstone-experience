#!/usr/bin/env python3
"""Generate the installation's voice-over clips with ElevenLabs.

Reads assets/voice/narration.json and writes assets/voice/<key>.mp3 for every
line, skipping clips that already exist (pass --force to redo them).

Requires:
  ELEVENLABS_API_KEY in the environment (or a .env next to this project)
  a voice, either --voice-id XXXX or a local profile for the elevenlabs-tts
  skill (see ~/.claude/skills/elevenlabs-tts/SKILL.md)

Usage:
  python3 tools/make-voice.py --voice-id <id>            # direct voice id
  python3 tools/make-voice.py --profile default          # local profile
  python3 tools/make-voice.py --dry-run                  # show what would run
"""
import argparse, json, os, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOICE_DIR = ROOT / "assets" / "voice"
HELPER = Path.home() / ".claude" / "skills" / "elevenlabs-tts" / "scripts" / "generate_voice.py"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice-id"); ap.add_argument("--voice-name"); ap.add_argument("--profile"); ap.add_argument("--config")
    ap.add_argument("--model-id", default="eleven_multilingual_v2")
    ap.add_argument("--settings-json", default=json.dumps({"stability": 0.62, "similarity_boost": 0.9, "style": 0.15, "speed": 0.92, "use_speaker_boost": True}),
                    help="voice settings — calm, unhurried delivery by default")
    ap.add_argument("--force", action="store_true"); ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", nargs="*", help="generate just these keys")
    a = ap.parse_args()

    lines = json.loads((VOICE_DIR / "narration.json").read_text())
    lines.pop("_notes", None)
    if not HELPER.exists():
        sys.exit(f"ElevenLabs helper not found at {HELPER}")
    if not os.environ.get("ELEVENLABS_API_KEY") and not (ROOT / ".env").exists() and not a.dry_run:
        sys.exit("ELEVENLABS_API_KEY is not set (export it, or put it in a .env file in the project)")

    todo = [(k, t) for k, t in lines.items() if (not a.only or k in a.only) and (a.force or not (VOICE_DIR / f"{k}.mp3").exists())]
    print(f"{len(todo)} clip(s) to generate → {VOICE_DIR}")
    for key, text in todo:
        out = VOICE_DIR / f"{key}.mp3"
        cmd = [sys.executable, str(HELPER), "--text", text, "--output", str(out), "--model-id", a.model_id, "--settings-json", a.settings_json]
        if a.voice_id: cmd += ["--voice-id", a.voice_id]
        if a.voice_name: cmd += ["--voice-name", a.voice_name]
        if a.profile: cmd += ["--profile", a.profile]
        if a.config: cmd += ["--config", a.config]
        if a.dry_run: cmd.append("--dry-run")
        print(f"  {key}: “{text}”")
        r = subprocess.run(cmd, cwd=ROOT)
        if r.returncode != 0:
            sys.exit(f"generation failed for {key}")
    have = sorted(k for k in lines if (VOICE_DIR / f"{k}.mp3").exists())
    (VOICE_DIR / "clips.json").write_text(json.dumps(have, indent=1))
    print(f"done — {len(have)} clip(s) listed in clips.json")

if __name__ == "__main__":
    main()
