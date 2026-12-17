#!/usr/bin/env python3
"""In lời Whisper kèm giây của từng chữ, để đặt "in"/"strike"/"at" trong config.js.
   whisper src.wav --model medium --language vi --word_timestamps True --output_format json --output_dir tr
   python3 words.py tr/src.json
"""
import json, sys
d = json.load(open(sys.argv[1], encoding='utf-8'))
for s in d['segments']:
    print(f"[{s['start']:7.2f}-{s['end']:7.2f}] " + ' '.join(f"{w['word'].strip()}@{w['start']:.2f}" for w in s.get('words', [])))
