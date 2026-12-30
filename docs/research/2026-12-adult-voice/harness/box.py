#!/usr/bin/env python3
"""The 18+ voice test, the part that runs on the GPU box (docs/research/2026-12-adult-voice).

  python box.py qwen    out/   # Qwen3-TTS 1.7B: designs each palette voice once, then speaks every line in it
  python box.py kokoro  out/   # Kokoro-82M on the CPU (CUDA_VISIBLE_DEVICES is cleared for it)
  python box.py orpheus out/   # Orpheus 3B through a llama-server on 127.0.0.1:8191 (see README)

Writes out/<model>/<line id>.wav and out/<model>/results.json (seconds, audio seconds, card memory).
No line of text is printed or logged; results carry ids only.
"""
import json, os, re, sys, time, pathlib, subprocess, urllib.request

HERE = pathlib.Path(__file__).parent
LINES = json.loads((HERE / "lines.json").read_text())["lines"]
VOICES = json.loads((HERE / "voices.json").read_text())["voices"]
REF_TEXT = "Sit down a moment. I have been waiting to tell you this, and I would rather you heard it from me than from anyone else."

def vram_mb():
    try:
        return int(subprocess.check_output(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"]).split()[0])
    except Exception:
        return None

def threads():
    """VOICE_THREADS caps the CPU threads torch uses (the box's picture path needs the rest)."""
    n = int(os.environ.get("VOICE_THREADS", "0"))
    if n:
        import torch
        torch.set_num_threads(n)

def save(out, rows, model):
    (out / "results.json").write_text(json.dumps({"model": model, "rows": rows}, indent=1))

def qwen(out):
    import torch, soundfile as sf
    from qwen_tts import Qwen3TTSModel
    # VOICE_DEVICE=cpu runs it off the card (float32 unless VOICE_DTYPE says otherwise); VOICE_SKIP_DIRECT=1 skips pass 1b;
    # VOICE_MAX_LINE_SECONDS stops the run when one line takes longer than that. Results are saved after every row.
    device = os.environ.get("VOICE_DEVICE", "cuda:0")
    if device == "cpu":
        os.environ["CUDA_VISIBLE_DEVICES"] = ""
    threads()
    dtype = getattr(torch, os.environ.get("VOICE_DTYPE", "float32" if device == "cpu" else "bfloat16"))
    kw = dict(device_map=device, dtype=dtype)
    limit = float(os.environ.get("VOICE_MAX_LINE_SECONDS", "0"))
    model = f"qwen3-tts-1.7b ({device}, {dtype})"
    rows = []
    def add(row):
        rows.append(row); save(out, rows, model)
        if limit and not row["id"].startswith("load-") and row.get("seconds", 0) > limit:
            rows.append({"id": "stopped", "error": f"{row['id']} took {row['seconds']} s, over the limit of {limit} s"}); save(out, rows, model)
            sys.exit(f"stopped: {row['id']} took {row['seconds']} s")
    # 1. Design each palette voice once (our words, with the age in them); keep the clip as that voice's reference.
    t = time.time()
    design = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign", **kw)
    add({"id": "load-voicedesign", "seconds": round(time.time() - t, 1), "vramMb": vram_mb()})
    refs = {}
    for name, v in VOICES.items():
        t = time.time()
        wavs, sr = design.generate_voice_design(text=REF_TEXT, language="English", instruct=v["design"])
        sf.write(out / f"voice-{name}.wav", wavs[0], sr)
        refs[name] = (wavs[0], sr)
        add({"id": f"design-{name}", "seconds": round(time.time() - t, 1), "audioSeconds": round(len(wavs[0]) / sr, 1)})
    # 1b. The same model speaking a line directly from "voice description + acting cue" (no fixed voice: the timbre drifts).
    for l in ([] if os.environ.get("VOICE_SKIP_DIRECT") else LINES):
        t = time.time()
        wavs, sr = design.generate_voice_design(text=l["text"], language="English", instruct=f'{VOICES[l["voice"]]["design"]} Delivery: {l["cue"]}.')
        sf.write(out / f'{l["id"]}.direct.wav', wavs[0], sr)
        add({"id": l["id"] + ".direct", "seconds": round(time.time() - t, 1), "audioSeconds": round(len(wavs[0]) / sr, 1), "vramMb": vram_mb()})
    del design
    import gc; gc.collect()
    if device != "cpu": torch.cuda.empty_cache()
    # 2. The Base model speaks every line in its palette voice (a fixed voice per character; no acting cue possible here).
    t = time.time()
    base = Qwen3TTSModel.from_pretrained("Qwen/Qwen3-TTS-12Hz-1.7B-Base", **kw)
    add({"id": "load-base", "seconds": round(time.time() - t, 1), "vramMb": vram_mb()})
    prompts = {n: base.create_voice_clone_prompt(ref_audio=r, ref_text=REF_TEXT) for n, r in refs.items()}
    for l in LINES:
        t = time.time()
        wavs, sr = base.generate_voice_clone(text=l["text"], language="English", voice_clone_prompt=prompts[l["voice"]])
        sf.write(out / f'{l["id"]}.wav', wavs[0], sr)
        add({"id": l["id"], "seconds": round(time.time() - t, 1), "audioSeconds": round(len(wavs[0]) / sr, 1), "vramMb": vram_mb()})
    save(out, rows, model)

def kokoro(out):
    os.environ["CUDA_VISIBLE_DEVICES"] = ""
    import numpy as np, soundfile as sf
    from kokoro import KPipeline
    threads()
    pipes, rows = {}, []
    for l in LINES:
        voice = VOICES[l["voice"]]["kokoro"]
        pipes.setdefault(voice[0], KPipeline(lang_code=voice[0]))
        t = time.time()
        audio = np.concatenate([a for _, _, a in pipes[voice[0]](l["text"], voice=voice)])
        sf.write(out / f'{l["id"]}.wav', audio, 24000)
        rows.append({"id": l["id"], "seconds": round(time.time() - t, 1), "audioSeconds": round(len(audio) / 24000, 1)})
    save(out, rows, "kokoro-82m-cpu")

def orpheus(out):
    """Orpheus 3B (GGUF) behind llama-server: it writes <custom_token_N>, seven to a frame, which SNAC turns into sound."""
    import numpy as np, torch, soundfile as sf
    from snac import SNAC
    threads()
    snac = SNAC.from_pretrained("hubertsiuzdak/snac_24khz").eval()
    url = os.environ.get("ORPHEUS_URL", "http://127.0.0.1:8191/v1/completions")
    rows = []
    for l in LINES:
        t = time.time()
        body = {"prompt": f'<|audio|>{VOICES[l["voice"]]["orpheus"]}: {l.get("orpheus", l["text"])}<|eot_id|>', "max_tokens": 2400, "temperature": 0.6, "top_p": 0.9, "repeat_penalty": 1.1}
        req = urllib.request.Request(url, json.dumps(body).encode(), {"Content-Type": "application/json"})
        text = json.loads(urllib.request.urlopen(req, timeout=300).read())["choices"][0]["text"]
        # Tokens under 10 are control tokens (start of speech, end of speech), not sound: the model opens with 4, 5, 1.
        ids = [n for n in (int(n) for n in re.findall(r"<custom_token_(\d+)>", text)) if n >= 10]
        codes = [n - 10 - (i % 7) * 4096 for i, n in enumerate(ids)]
        codes = codes[: len(codes) // 7 * 7]
        if not codes or min(codes) < 0 or max(codes) > 4095:
            rows.append({"id": l["id"], "error": f"bad tokens ({len(ids)})"}); continue
        f = np.array(codes).reshape(-1, 7)
        layers = [torch.tensor(f[:, [0]]).reshape(1, -1), torch.tensor(f[:, [1, 4]]).reshape(1, -1), torch.tensor(f[:, [2, 3, 5, 6]]).reshape(1, -1)]
        with torch.inference_mode():
            audio = snac.decode(layers).squeeze().numpy()
        sf.write(out / f'{l["id"]}.wav', audio, 24000)
        rows.append({"id": l["id"], "seconds": round(time.time() - t, 1), "audioSeconds": round(len(audio) / 24000, 1), "vramMb": vram_mb()})
    save(out, rows, "orpheus-3b")

if __name__ == "__main__":
    which, root = sys.argv[1], pathlib.Path(sys.argv[2])
    out = root / which
    out.mkdir(parents=True, exist_ok=True)
    {"qwen": qwen, "kokoro": kokoro, "orpheus": orpheus}[which](out)
    print(f"{which}: done, {len(list(out.glob('*.wav')))} files")
