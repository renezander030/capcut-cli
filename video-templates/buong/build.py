#!/usr/bin/env python3
"""Mẫu BUÔNG — dựng nền, ghép và kiểm tra video.

  python3 build.py plan  WORK           # in bảng cảnh, giờ ra của từng cảnh (không dựng gì)
  python3 build.py base  WORK           # cắt từng đoạn đúng khung hình -> WORK/base/*.mkv, audio.wav, timeline.js
  python3 build.py final WORK out.mp4   # ghép nền + lớp chữ (WORK/ov/*.mkv) + tiếng, rồi tự kiểm tra
  python3 build.py check WORK out.mp4   # chỉ chạy kiểm tra

WORK chứa config.js (window.CFG = {JSON}), video gốc (CFG.src) và các file của mẫu.
Bài học đã gói vào đây (đừng đổi lại cách cũ):
  * KHÔNG nối các đoạn bằng concat demuxer (-f concat ... -c copy): mốc thời gian lệch, lớp chữ chạy sai cảnh.
  * Mỗi đoạn phải ra ĐÚNG số khung (trim theo frame + tpad + trim lại) và tiếng ĐÚNG bằng độ dài hình (apad+atrim).
  * Khi ghép: đưa cả nền và lớp chữ về settb=1/30,setpts=N rồi mới overlay.
  * Lớp chữ đọc từ các khúc ffv1 (WORK/ov/*.mkv), không đọc chuỗi PNG dài (ffmpeg đọc thiếu khung).
  * Không dùng loudnorm (ra NaN ở đoạn lặng cuối); đo bằng ebur128 rồi chỉnh volume + alimiter.
"""
import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

FPS = 30
INK = '0x0d0b09'


def sh(cmd, **kw):
    return subprocess.run(cmd, check=True, **kw)


def load_cfg(work):
    txt = open(os.path.join(work, 'config.js'), encoding='utf-8').read()
    j = txt[txt.index('{'):txt.rindex('}') + 1]
    return json.loads(j)


def probe_size(src):
    out = subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                                   'stream=width,height', '-of', 'csv=p=0', src]).decode().strip()
    w, h = map(int, out.split(',')[:2])
    return w, h


def looks(cfg):
    cam = cfg.get('camera', {})
    cx = cam.get('cx', 0.47)
    fx, fy, fs = cam.get('face', [604, 125, 634])
    full_x = round((1920 - 810) * cx)
    b760_x = round((1351 - 1080) * cx)
    b700_x = round((1244 - 1080) * cx)
    split_x = round((1920 - 405) * cx)
    FULL = f"crop=810:1080:{full_x}:0,scale=1080:1440"
    ZOOM = f"crop=810:1080:{full_x}:0,scale=2160:2880,zoompan=z='1+0.0012*on':d=1:x='iw/2-(iw/zoom/2)':y='ih*0.42-(ih/zoom*0.42)':s=1080x1440:fps=30"
    B760 = f"scale=1351:760,crop=1080:760:{b760_x}:0,pad=1080:1440:0:0:color={INK}"
    B700 = f"scale=1244:700,crop=1080:700:{b700_x}:0,pad=1080:1440:0:0:color={INK}"
    return {
        'zoom': ZOOM + ",eq=saturation=0.88",
        'full': FULL,
        'band760': B760,
        'band700': B700,
        'band700-gray': B700 + ",hue=s=0,eq=contrast=1.1:brightness=-0.04",
        'band700-warm': B700 + ",eq=saturation=1.08",
        'memory': ZOOM.replace("0.0012", "0.0006").replace("0.42", "0.4") +
                  ",colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131,eq=contrast=1.05:brightness=-0.04",
        'dim': FULL + ",eq=brightness=-0.12:saturation=0.45,gblur=sigma=2",
        'split': (f"crop=405:1080:{split_x}:0,scale=540:1440,split[l][r];[l]eq=saturation=1.15:gamma_r=1.05[ll];"
                  f"[r]hue=s=0,eq=brightness=-0.08:contrast=1.05[rr];[ll][rr]hstack"),
        'circle': (f"crop={fs}:{fs}:{fx}:{fy},scale=380:380,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':"
                   f"a='if(lte(hypot(X-190,Y-190),188),255,0)'[c];color=c={INK}:s=1080x1440:r=30[bg];[bg][c]overlay=350:190:shortest=1"),
    }


def timeline(cfg):
    o = 0
    segs = []
    n = len(cfg['segments'])
    hold = round(cfg.get('hold', 3) * FPS)
    for i, s in enumerate(cfg['segments']):
        fa, fb = round(s['from'] * FPS), round(s['to'] * FPS)
        nf = fb - fa + (hold if i == n - 1 else 0)
        segs.append([s['from'], s['to'], round(o / FPS, 4), nf])
        o += nf
    return segs, o


def write_timeline(work, cfg):
    segs, total = timeline(cfg)
    with open(os.path.join(work, 'timeline.js'), 'w', encoding='utf-8') as f:
        f.write('window.TL = ' + json.dumps({'segs': [s[:3] for s in segs], 'total': total}) + ';\n')
    return segs, total


def cmd_plan(work):
    cfg = load_cfg(work)
    segs, total = timeline(cfg)
    hook = next((i for i, s in enumerate(cfg['segments']) if s.get('hook')), -1)

    def O(s, h=False):
        if h and hook >= 0:
            return segs[hook][2] + s - segs[hook][0]
        for i, g in enumerate(segs):
            if i != hook and g[0] - .001 <= s < g[1] - .001:
                return g[2] + max(0, s - g[0])
        for i, g in enumerate(segs):
            if i != hook and abs(s - g[1]) <= .001:
                return g[2] + g[1] - g[0]
        return None
    print(f'Tổng: {total} khung = {total / FPS:.2f} giây')
    for i, g in enumerate(segs):
        print(f'  đoạn {i}: gốc {g[0]:7.2f}–{g[1]:7.2f}  ->  ra {g[2]:7.2f}s  ({g[3]} khung)  look={cfg["segments"][i]["look"]}')
    for c in cfg['scenes']:
        o = O(c['from'], c.get('hook'))
        print(f'  cảnh {c["type"]:9s} bắt đầu gốc {c["from"]:7.2f} -> ra {o if o is None else round(o, 2)}')
        if o is None:
            print('    !! giây bắt đầu cảnh không nằm trong đoạn nào: sửa "from" cho khớp segments')


def piece(args):
    i, cfg, work, L, src_fix = args
    s = cfg['segments'][i]
    n = len(cfg['segments'])
    last = i == n - 1
    fa, fb = round(s['from'] * FPS), round(s['to'] * FPS)
    nf = fb - fa
    hold = round(cfg.get('hold', 3) * FPS) if last else 0
    tot = nf + hold
    look = L[s['look']]
    v = f"[0:v]{src_fix}trim=start_frame={fa}:end_frame={fb},setpts=PTS-STARTPTS,{look}"
    v += f",fps=30,setpts=N/30/TB,tpad=stop_mode=clone:stop_duration={(hold if last else 3) / FPS},trim=end_frame={tot},setsar=1,format=yuv420p[v]"
    a = (f"[0:a]atrim=start={fa / FPS:.6f}:end={fb / FPS:.6f},asetpts=PTS-STARTPTS,aresample=48000,"
         f"afade=t=in:d=0.03,afade=t=out:st={nf / FPS - 0.04:.4f}:d=0.04")
    if last:
        a += f",afade=t=out:st={nf / FPS - 0.8:.4f}:d=0.8"
    a += f",apad=whole_dur={tot / FPS:.6f},atrim=end={tot / FPS:.6f}[a]"
    out = os.path.join(work, 'base', f'p{i:02d}.mkv')
    sh(['ffmpeg', '-v', 'error', '-y', '-i', os.path.join(work, cfg['src']), '-filter_complex', v + ';' + a,
        '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '15', '-preset', 'fast', '-c:a', 'pcm_s16le', out])
    got = int(subprocess.check_output(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v',
                                       '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out]))
    return i, tot, got


def cmd_base(work):
    cfg = load_cfg(work)
    src = os.path.join(work, cfg['src'])
    w, h = probe_size(src)
    if h > w:
        print('!! Video gốc quay dọc: mẫu BUÔNG cần video ngang 16:9. Hỏi lại người dùng.')
    src_fix = '' if (w, h) == (1920, 1080) else 'scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,'
    L = looks(cfg)
    for s in cfg['segments']:
        if s['look'] not in L:
            sys.exit(f'look không có: {s["look"]} (chọn: {", ".join(L)})')
    os.makedirs(os.path.join(work, 'base'), exist_ok=True)
    for f in os.listdir(os.path.join(work, 'base')):
        os.remove(os.path.join(work, 'base', f))
    segs, total = write_timeline(work, cfg)
    with ThreadPoolExecutor(5) as ex:
        res = sorted(ex.map(piece, [(i, cfg, work, L, src_fix) for i in range(len(cfg['segments']))]))
    bad = False
    for i, tot, got in res:
        flag = '' if got >= tot - 1 else '  <-- THIẾU KHUNG'
        bad |= bool(flag)
        print(f'  p{i:02d}: cần {tot} khung, có {got}{flag}')
    if bad:
        sys.exit('Có đoạn thiếu khung. Kiểm tra "to" có vượt quá độ dài video gốc không.')
    # tiếng: nối các đoạn, đo độ to
    n = len(cfg['segments'])
    ins = sum([['-i', os.path.join(work, 'base', f'p{i:02d}.mkv')] for i in range(n)], [])
    sh(['ffmpeg', '-v', 'error', '-y', *ins, '-filter_complex', ''.join(f'[{i}:a]' for i in range(n)) +
        f'concat=n={n}:v=0:a=1[a]', '-map', '[a]', '-c:a', 'pcm_s16le', os.path.join(work, 'base', 'audio.wav')])
    print(f'Xong nền: {total} khung ({total / FPS:.2f}s). Đã ghi timeline.js. Tiếp: node frames.cjs WORK')


def loudness(path):
    err = subprocess.run(['ffmpeg', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    summ = err[err.rfind('Summary:'):]
    I = float(re.search(r'I:\s+(-?[\d.]+) LUFS', summ).group(1))
    P = float(re.search(r'Peak:\s+(-?[\d.]+) dBFS', summ).group(1))
    return I, P


def cmd_final(work, out):
    cfg = load_cfg(work)
    n = len(cfg['segments'])
    _, total = timeline(cfg)
    ovdir = os.path.join(work, 'ov')
    chunks = sorted(f for f in os.listdir(ovdir) if f.endswith('.mkv'))
    if not chunks:
        sys.exit('Chưa có lớp chữ: chạy node frames.cjs WORK trước.')
    I, P = loudness(os.path.join(work, 'base', 'audio.wav'))
    gain = round(-14 - I, 2)
    print(f'Tiếng gốc: {I} LUFS, đỉnh {P} dBFS -> chỉnh {gain:+} dB')
    ins = sum([['-i', os.path.join(work, 'base', f'p{i:02d}.mkv')] for i in range(n)], [])
    ins += sum([['-i', os.path.join(ovdir, c)] for c in chunks], [])
    ins += ['-i', os.path.join(work, 'base', 'audio.wav')]
    m = len(chunks)
    fc = (''.join(f'[{i}:v]' for i in range(n)) + f'concat=n={n}:v=1:a=0,settb=1/30,setpts=N[b];' +
          ''.join(f'[{n + j}:v]' for j in range(m)) + f'concat=n={m}:v=1:a=0,settb=1/30,setpts=N[o];' +
          '[b][o]overlay=0:0:eof_action=pass,format=yuv420p[vo];' +
          f'[{n + m}:a]volume={gain}dB,alimiter=limit=0.84,aresample=48000[ao]')
    sh(['ffmpeg', '-v', 'error', '-y', *ins, '-filter_complex', fc, '-map', '[vo]', '-map', '[ao]',
        '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-r', '30', '-c:a', 'aac', '-b:a', '192k',
        '-movflags', '+faststart', out])
    cmd_check(work, out)


def cmd_check(work, out):
    cfg = load_cfg(work)
    _, total = timeline(cfg)
    info = subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'stream=codec_type,duration,nb_frames',
                                    '-of', 'json', out]).decode()
    st = {s['codec_type']: s for s in json.loads(info)['streams']}
    vf, vd, ad = int(st['video']['nb_frames']), float(st['video']['duration']), float(st['audio']['duration'])
    ok = True
    print(f'Khung hình: {vf} (cần {total}) | hình {vd:.2f}s | tiếng {ad:.2f}s')
    if abs(vf - total) > 2 or abs(vd - ad) > 0.15:
        ok = False
        print('!! LỖI: số khung hoặc độ dài hình/tiếng không khớp')
    err = subprocess.run(['ffmpeg', '-v', 'error', '-i', out, '-f', 'null', '-'], capture_output=True, text=True).stderr
    if err.strip():
        ok = False
        print('!! LỖI giải mã:', err[:300])
    # màu nghệ phủ kín giữa khung chỉ được chớp (<= 10 khung) ở chỗ chuyển cảnh
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', out, '-vf', 'scale=27:36,format=rgb24', '-f', 'rawvideo', '-'])
    fs = 27 * 36 * 3
    runs, cur = [], None
    for i in range(len(raw) // fs):
        o = i * fs + (18 * 27 + 13) * 3
        r, g, b = raw[o], raw[o + 1], raw[o + 2]
        org = r > 220 and 140 < g < 190 and b < 80
        if org and cur is None:
            cur = i
        if not org and cur is not None:
            runs.append((round(cur / FPS, 2), i - cur))
            cur = None
    long_runs = [r for r in runs if r[1] > 10]
    print(f'Chớp màu nghệ: {len(runs)} lần {runs}')
    if long_runs:
        ok = False
        print('!! LỖI: màu nghệ đứng quá lâu ở', long_runs)
    I, P = loudness(out)
    print(f'Âm lượng: {I} LUFS, đỉnh {P} dBFS')
    print('KIỂM TRA: ĐẠT' if ok else 'KIỂM TRA: CHƯA ĐẠT — sửa trước khi gửi người dùng')
    if not ok:
        sys.exit(1)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    step, work = sys.argv[1], os.path.abspath(sys.argv[2])
    if step == 'plan':
        cmd_plan(work)
    elif step == 'base':
        cmd_base(work)
    elif step == 'final':
        cmd_final(work, sys.argv[3])
    elif step == 'check':
        cmd_check(work, sys.argv[3])
    else:
        sys.exit(__doc__)
