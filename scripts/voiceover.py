"""
========================================================================================
DUAL-ENGINE VOICEOVER GENERATOR (Google Gemini Studio TTS & Microsoft Edge-TTS)
untuk AI Video Editor
========================================================================================
Skrip ini mengonversi teks menjadi audio (voiceover) berkualitas tinggi dengan:
1. PRIMARY: Google Studio / Gemini TTS (gemini-3.8-flash-tts via google-genai SDK)
2. FALLBACK / OFFLINE: Microsoft Edge Neural TTS (gratis, tanpa API key)

FITUR UTAMA:
- Dual Engine: Otomatis memakai Google Studio TTS sebagai primary jika GEMINI_API_KEY
  tersedia, dengan graceful fallback ke Edge-TTS jika API key belum disetel/kuota habis.
- Multi Karakter Suara:
  * Google Gemini: Sola, Charon, Puck, Kore, Fenrir, Aoede, Leda, Zephyr, Orus.
  * Edge-TTS: ardi, gadis, guy, jenny, dll.
- Pemetaan Otomatis Alias: 'gadis' -> Sola / GadisNeural; 'ardi' -> Charon / ArdiNeural.
- Parameter max_seconds: Menyesuaikan tempo bicara otomatis bila durasi melebihi batas.
- Timing Per Kalimat: Menghasilkan struktur timing[] (SentenceBoundary) untuk sync timeline.
- Output JSON (--json): { file, durasi_detik, voice, rate, provider, timing[] }.
========================================================================================
"""

import argparse
import asyncio
import json
import mimetypes
import os
import re
import struct
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Optional, Tuple, Dict, Any, List

# Coba import google-genai jika terpasang
try:
    from google import genai
    from google.genai import types as genai_types
    GOOGLE_GENAI_AVAILABLE = True
except Exception:
    GOOGLE_GENAI_AVAILABLE = False

import edge_tts

# -----------------------------------------------------------------------------
# KONFIGURASI SUARA & ALIAS
# -----------------------------------------------------------------------------

# Prebuilt voices Google Gemini TTS
GEMINI_VOICES = {
    "sola": "Sola",
    "charon": "Charon",
    "puck": "Puck",
    "kore": "Kore",
    "fenrir": "Fenrir",
    "aoede": "Aoede",
    "leda": "Leda",
    "zephyr": "Zephyr",
    "orus": "Orus",
    # Alias bahasa Indonesia diarahkan ke karakter yang paling cocok
    "gadis": "Sola",
    "wanita": "Sola",
    "cewek": "Sola",
    "ardi": "Charon",
    "pria": "Charon",
    "cowok": "Charon",
}

# Alias suara Microsoft Edge-TTS
EDGE_VOICE_ALIASES: Dict[str, str] = {
    "ardi": "id-ID-ArdiNeural",
    "pria": "id-ID-ArdiNeural",
    "cowok": "id-ID-ArdiNeural",
    "gadis": "id-ID-GadisNeural",
    "wanita": "id-ID-GadisNeural",
    "cewek": "id-ID-GadisNeural",
    "guy": "en-US-GuyNeural",
    "jenny": "en-US-JennyNeural",
    "aria": "en-US-AriaNeural",
    "christopher": "en-US-ChristopherNeural",
    "eric": "en-US-EricNeural",
    "ana": "en-US-AnaNeural",
    "sonia": "en-GB-SoniaNeural",
    "ryan": "en-GB-RyanNeural",
    "sola": "id-ID-GadisNeural",
    "charon": "id-ID-ArdiNeural",
}

DEFAULT_EDGE_VOICE = "id-ID-ArdiNeural"
DEFAULT_GEMINI_VOICE = "Sola"
DEFAULT_GEMINI_MODEL = "gemini-3.8-flash-tts"
DEFAULT_FPS = 30


def load_env_local() -> Optional[str]:
    """Mencari dan memuat GEMINI_API_KEY dari .env.local atau environment variable."""
    # 1. Cek environment langsung
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if key and key.strip():
        return key.strip()

    # 2. Cek file .env.local di direktori sekitar
    search_paths = [
        Path(".env.local"),
        Path("../.env.local"),
        Path(__file__).resolve().parent.parent / ".env.local",
        Path(__file__).resolve().parent / ".env.local",
    ]
    for env_path in search_paths:
        if env_path.exists():
            try:
                content = env_path.read_text(encoding="utf-8")
                for line in content.splitlines():
                    line = line.strip()
                    if line.startswith("#") or not line:
                        continue
                    if line.startswith("GEMINI_API_KEY=") or line.startswith("GOOGLE_API_KEY="):
                        val = line.split("=", 1)[1].strip().strip("'\"")
                        if val:
                            os.environ["GEMINI_API_KEY"] = val
                            return val
            except Exception:
                pass
    return None


def resolve_edge_voice(voice_input: Optional[str]) -> str:
    """Mengubah alias (misal: 'gadis' atau 'pria') menjadi nama lengkap voice Edge-TTS."""
    if not voice_input:
        return DEFAULT_EDGE_VOICE
    cleaned = voice_input.strip().lower()
    if cleaned in EDGE_VOICE_ALIASES:
        return EDGE_VOICE_ALIASES[cleaned]
    return voice_input.strip()


def resolve_gemini_voice(voice_input: Optional[str]) -> str:
    """Mengubah alias menjadi nama prebuilt voice Google Gemini TTS."""
    if not voice_input:
        return DEFAULT_GEMINI_VOICE
    cleaned = voice_input.strip().lower()
    if cleaned in GEMINI_VOICES:
        return GEMINI_VOICES[cleaned]
    # Jika sudah camelCase seperti 'Sola' atau 'Puck'
    capitalized = voice_input.strip().capitalize()
    if capitalized in ["Sola", "Charon", "Puck", "Kore", "Fenrir", "Aoede", "Leda", "Zephyr", "Orus"]:
        return capitalized
    return DEFAULT_GEMINI_VOICE


def parse_audio_mime_type(mime_type: str) -> dict:
    """Parses bits per sample and rate from an audio MIME type string."""
    bits_per_sample = 16
    rate = 24000
    parts = mime_type.split(";")
    for param in parts:
        param = param.strip()
        if param.lower().startswith("rate="):
            try:
                rate_str = param.split("=", 1)[1]
                rate = int(rate_str)
            except (ValueError, IndexError):
                pass
        elif param.startswith("audio/L"):
            try:
                bits_per_sample = int(param.split("L", 1)[1])
            except (ValueError, IndexError):
                pass
    return {"bits_per_sample": bits_per_sample, "rate": rate}


def convert_to_wav(audio_data: bytes, mime_type: str) -> bytes:
    """Generates a standard WAV (PCM) header for raw audio data."""
    parameters = parse_audio_mime_type(mime_type)
    bits_per_sample = parameters["bits_per_sample"]
    sample_rate = parameters["rate"]
    num_channels = 1
    data_size = len(audio_data)
    bytes_per_sample = bits_per_sample // 8
    block_align = num_channels * bytes_per_sample
    byte_rate = sample_rate * block_align
    chunk_size = 36 + data_size

    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        chunk_size,
        b"WAVE",
        b"fmt ",
        16,
        1,
        num_channels,
        sample_rate,
        byte_rate,
        block_align,
        bits_per_sample,
        b"data",
        data_size,
    )
    return header + audio_data


def parse_rate_percent(rate_str: str) -> int:
    """Mengurai string rate seperti '+20%' atau '-10%' menjadi integer persen."""
    if not rate_str:
        return 0
    cleaned = rate_str.strip().replace("%", "")
    try:
        return int(cleaned)
    except ValueError:
        try:
            val = float(cleaned)
            return int(round((val - 1.0) * 100))
        except ValueError:
            return 0


def format_rate_percent(percent: int) -> str:
    """Memformat integer persen menjadi string rate Edge-TTS, misal '+15%' atau '-5%'."""
    return f"{'+' if percent >= 0 else ''}{percent}%"


def normalize_rate(rate_input: Optional[str]) -> str:
    """Menormalkan parameter rate (kecepatan)."""
    if not rate_input:
        return "+0%"
    rate_input = rate_input.strip()
    try:
        val = float(rate_input)
        percent = int(round((val - 1.0) * 100))
        return format_rate_percent(percent)
    except ValueError:
        pass
    if not rate_input.endswith("%"):
        rate_input = f"{rate_input}%"
    if not rate_input.startswith(("+", "-")):
        rate_input = f"+{rate_input}"
    return rate_input


def normalize_pitch(pitch_input: Optional[str]) -> str:
    """Menormalkan parameter pitch (nada suara). Contoh: '+0Hz', '+5Hz', '-10Hz'."""
    if not pitch_input:
        return "+0Hz"
    pitch_input = pitch_input.strip()
    if not pitch_input.endswith("Hz"):
        pitch_input = f"{pitch_input}Hz"
    if not pitch_input.startswith(("+", "-")):
        pitch_input = f"+{pitch_input}"
    return pitch_input


def normalize_volume(volume_input: Optional[str]) -> str:
    """Menormalkan parameter volume. Contoh: '+0%', '-20%', '+10%'."""
    if not volume_input:
        return "+0%"
    volume_input = volume_input.strip()
    if not volume_input.endswith("%"):
        volume_input = f"{volume_input}%"
    if not volume_input.startswith(("+", "-")):
        volume_input = f"+{volume_input}"
    return volume_input


def get_audio_duration_seconds(file_path: str) -> float:
    """Mendapatkan durasi file audio secara akurat menggunakan ffmpeg / ffprobe."""
    try:
        import imageio_ffmpeg
        ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        ffmpeg_exe = "ffmpeg"

    import subprocess
    try:
        res = subprocess.run(
            [ffmpeg_exe, "-i", file_path],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            timeout=10,
        )
        match = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", res.stderr)
        if match:
            h, m, s = match.groups()
            return round(int(h) * 3600 + int(m) * 60 + float(s), 3)
    except Exception:
        pass

    # Fallback jika ffmpeg gagal: estimasi ukuran file WAV/MP3
    try:
        size = os.path.getsize(file_path)
        if file_path.lower().endswith(".wav"):
            # 24000 Hz, 16-bit mono = 48000 bytes/sec
            return round(max(0.5, (size - 44) / 48000.0), 3)
        return round(max(0.5, size / 16000.0), 3)
    except Exception:
        return 3.0


def split_text_into_sentences(text: str) -> List[str]:
    """Memecah teks menjadi potongan kalimat logis untuk penentuan timing."""
    # Split berdasarkan tanda titik, tanda seru, tanda tanya, atau newline
    raw_parts = re.split(r"(?<=[.!?\n])\s+", text.strip())
    sentences = [p.strip() for p in raw_parts if p.strip()]
    if not sentences:
        sentences = [text.strip()]
    return sentences


def generate_synthesized_timings(text: str, total_duration: float) -> List[Dict[str, Any]]:
    """
    Menghasilkan array timing kalimat (SentenceBoundary) proporsional
    berdasarkan panjang karakter/kata per kalimat.
    """
    sentences = split_text_into_sentences(text)
    total_chars = sum(max(1, len(s)) for s in sentences)
    timings = []
    current_time = 0.05  # pembuka 50ms

    for idx, sentence in enumerate(sentences):
        char_ratio = len(sentence) / total_chars
        dur = round(max(0.8, total_duration * char_ratio), 3)
        # Jangan sampai melebihi total durasi
        if current_time + dur > total_duration and idx == len(sentences) - 1:
            dur = max(0.5, round(total_duration - current_time, 3))
        
        timings.append({
            "type": "SentenceBoundary",
            "text": sentence,
            "start": round(current_time, 3),
            "end": round(current_time + dur, 3),
            "duration": dur,
        })
        current_time = round(current_time + dur, 3)

    return timings


# -----------------------------------------------------------------------------
# ENGINE 1: GOOGLE STUDIO / GEMINI TTS (PRIMARY)
# -----------------------------------------------------------------------------

def generate_voiceover_gemini(
    text: str,
    voice: str = "Sola",
    model: str = DEFAULT_GEMINI_MODEL,
    api_key: Optional[str] = None,
    output_audio: str = "voiceover.wav",
    speech_style: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Menghasilkan audio voiceover menggunakan Google GenAI SDK (gemini-3.8-flash-tts).
    """
    if not GOOGLE_GENAI_AVAILABLE:
        raise RuntimeError("Library google-genai belum terpasang. Jalankan: pip install google-genai")

    resolved_api_key = api_key or load_env_local()
    if not resolved_api_key:
        raise RuntimeError("GEMINI_API_KEY tidak ditemukan di environment atau .env.local")

    resolved_voice = resolve_gemini_voice(voice)
    client = genai.Client(api_key=resolved_api_key)

    style_instruction = speech_style or "Natural, expressive, clear Indonesian pronunciation with engaging pacing."
    contents = [
        genai_types.Content(
            role="user",
            parts=[
                genai_types.Part(
                    text=f"## Transcript:\n{text}",
                    speech_metadata=genai_types.SpeechMetadata(
                        style=style_instruction,
                    ),
                ),
            ],
        ),
    ]

    config = genai_types.GenerateContentConfig(
        temperature=1.0,
        response_modalities=["audio"],
        speech_config=genai_types.SpeechConfig(
            voice_config=genai_types.VoiceConfig(
                prebuilt_voice_config=genai_types.PrebuiltVoiceConfig(
                    voice_name=resolved_voice
                )
            )
        ),
    )

    audio_bytes = bytearray()
    mime_type = "audio/L16;rate=24000"

    # Streaming chunks dari model
    for chunk in client.models.generate_content_stream(
        model=model,
        contents=contents,
        config=config,
    ):
        if chunk.parts is None:
            continue
        part = chunk.parts[0]
        if part.inline_data and part.inline_data.data:
            audio_bytes.extend(part.inline_data.data)
            if part.inline_data.mime_type:
                mime_type = part.inline_data.mime_type

    if not audio_bytes:
        raise RuntimeError("Google Gemini TTS tidak mengembalikan data audio.")

    # Bungkus raw PCM ke header WAV standar
    wav_buffer = convert_to_wav(bytes(audio_bytes), mime_type)
    out_path = Path(output_audio).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    with open(out_path, "wb") as f:
        f.write(wav_buffer)

    durasi_detik = get_audio_duration_seconds(str(out_path))
    timings = generate_synthesized_timings(text, durasi_detik)

    # Buat file subtitle SRT sederhana
    srt_path = out_path.with_suffix(".srt")
    try:
        srt_lines = []
        for i, t in enumerate(timings, 1):
            s_sec, s_ms = divmod(int(t["start"] * 1000), 1000)
            e_sec, e_ms = divmod(int(t["end"] * 1000), 1000)
            sh, s_rem = divmod(s_sec, 3600)
            sm, ss = divmod(s_rem, 60)
            eh, e_rem = divmod(e_sec, 3600)
            em, es = divmod(e_rem, 60)
            start_fmt = f"{sh:02d}:{sm:02d}:{ss:02d},{s_ms:03d}"
            end_fmt = f"{eh:02d}:{em:02d}:{es:02d},{e_ms:03d}"
            srt_lines.append(f"{i}\n{start_fmt} --> {end_fmt}\n{t['text']}\n")
        srt_path.write_text("\n".join(srt_lines), encoding="utf-8")
    except Exception:
        pass

    return {
        "status": "success",
        "provider": "google-gemini",
        "model": model,
        "file": str(out_path),
        "durasi_detik": durasi_detik,
        "voice": resolved_voice,
        "rate": "+0%",
        "timing": timings,
        "audio_path": str(out_path),
        "duration_seconds": durasi_detik,
        "duration_frames": int(round(durasi_detik * DEFAULT_FPS)),
        "fps": DEFAULT_FPS,
        "subtitles_path": str(srt_path) if srt_path.exists() else None,
        "text_char_count": len(text),
        "text_snippet": text[:80] + ("..." if len(text) > 80 else ""),
    }


# -----------------------------------------------------------------------------
# ENGINE 2: MICROSOFT EDGE-TTS (FALLBACK / OFFLINE)
# -----------------------------------------------------------------------------

async def _run_stream_edge_tts(
    text: str,
    voice: str,
    rate: str,
    pitch: str,
    volume: str,
    out_path: Path,
    srt_path: Optional[Path],
    retries: int = 3,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """Helper internal streaming Edge-TTS ke file dan mengumpulkan boundary timings."""
    last_error = None
    for attempt in range(1, retries + 1):
        try:
            communicate = edge_tts.Communicate(
                text=text,
                voice=voice,
                rate=rate,
                pitch=pitch,
                volume=volume,
            )

            submaker = edge_tts.SubMaker() if srt_path else None
            timings: List[Dict[str, Any]] = []

            with open(out_path, "wb") as f:
                async for chunk in communicate.stream():
                    if chunk["type"] == "audio":
                        f.write(chunk["data"])
                    elif chunk["type"] in ("WordBoundary", "SentenceBoundary"):
                        offset_sec = chunk["offset"] / 10_000_000.0
                        dur_sec = chunk["duration"] / 10_000_000.0
                        timings.append({
                            "type": chunk["type"],
                            "text": chunk.get("text", "").strip(),
                            "start": round(offset_sec, 3),
                            "end": round(offset_sec + dur_sec, 3),
                            "duration": round(dur_sec, 3),
                        })
                        if submaker:
                            try:
                                submaker.feed(chunk)
                            except Exception:
                                pass

            srt_content = None
            if submaker and srt_path:
                srt_content = submaker.get_srt()
                with open(srt_path, "w", encoding="utf-8") as f_srt:
                    f_srt.write(srt_content)

            return timings, srt_content

        except Exception as e:
            last_error = e
            if attempt < retries:
                await asyncio.sleep(1.0 * attempt)

    raise RuntimeError(f"Gagal Edge-TTS setelah {retries} percobaan: {last_error}")


async def generate_voiceover_edge(
    text: str,
    voice: str,
    rate: str = "+0%",
    pitch: str = "+0Hz",
    volume: str = "+0%",
    output_audio: str = "voiceover.mp3",
    max_seconds: Optional[float] = None,
    generate_subtitles: bool = True,
    fps: int = DEFAULT_FPS,
    retries: int = 3,
) -> Dict[str, Any]:
    """Menghasilkan voiceover dengan Edge-TTS dengan penyesuaian rate otomatis."""
    resolved_voice = resolve_edge_voice(voice)
    norm_rate = normalize_rate(rate)
    norm_pitch = normalize_pitch(pitch)
    norm_volume = normalize_volume(volume)

    out_path = Path(output_audio).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    srt_path = out_path.with_suffix(".srt") if generate_subtitles else None

    # Percobaan 1: Render audio awal
    timings, srt_content = await _run_stream_edge_tts(
        text=text,
        voice=resolved_voice,
        rate=norm_rate,
        pitch=norm_pitch,
        volume=norm_volume,
        out_path=out_path,
        srt_path=srt_path,
        retries=retries,
    )

    duration_sec = get_audio_duration_seconds(str(out_path))

    # Jika ada max_seconds dan durasi melebihi batas, auto-sesuaikan rate (maks +50%)
    if max_seconds and max_seconds > 0 and duration_sec > max_seconds:
        current_rate_pct = parse_rate_percent(norm_rate)
        speedup_ratio = duration_sec / max_seconds
        needed_increase_pct = int(round((speedup_ratio - 1.0) * 100))
        new_rate_pct = min(50, current_rate_pct + needed_increase_pct)

        if new_rate_pct > current_rate_pct:
            adjusted_rate = format_rate_percent(new_rate_pct)
            norm_rate = adjusted_rate
            timings, srt_content = await _run_stream_edge_tts(
                text=text,
                voice=resolved_voice,
                rate=norm_rate,
                pitch=norm_pitch,
                volume=norm_volume,
                out_path=out_path,
                srt_path=srt_path,
                retries=retries,
            )
            duration_sec = get_audio_duration_seconds(str(out_path))

    duration_frames = int(round(duration_sec * fps))

    # Filter boundary: prioritaskan SentenceBoundary
    sentence_timings = [t for t in timings if t["type"] == "SentenceBoundary"]
    final_timings = sentence_timings if sentence_timings else timings
    if not final_timings:
        final_timings = generate_synthesized_timings(text, duration_sec)

    return {
        "status": "success",
        "provider": "edge-tts",
        "file": str(out_path),
        "durasi_detik": duration_sec,
        "voice": resolved_voice,
        "rate": norm_rate,
        "pitch": norm_pitch,
        "volume": norm_volume,
        "timing": final_timings,
        "audio_path": str(out_path),
        "duration_seconds": duration_sec,
        "duration_frames": duration_frames,
        "fps": fps,
        "subtitles_path": str(srt_path) if srt_path and srt_path.exists() else None,
        "text_char_count": len(text),
        "text_snippet": text[:80] + ("..." if len(text) > 80 else ""),
    }


# -----------------------------------------------------------------------------
# FUNGSI DISPATCH UTAMA (PRIMARY: GEMINI -> FALLBACK: EDGE-TTS)
# -----------------------------------------------------------------------------

async def generate_voiceover(
    text: str,
    voice: Optional[str] = None,
    rate: str = "+0%",
    pitch: str = "+0Hz",
    volume: str = "+0%",
    output_audio: str = "voiceover.mp3",
    max_seconds: Optional[float] = None,
    provider: str = "auto",
    gemini_model: str = DEFAULT_GEMINI_MODEL,
    gemini_api_key: Optional[str] = None,
    generate_subtitles: bool = True,
    fps: int = DEFAULT_FPS,
) -> Dict[str, Any]:
    """
    Pintu masuk utama pembuatan voiceover:
    - Provider 'auto': Coba Google Gemini TTS dulu sebagai Primary.
      Jika API key tidak ada atau gagal, beralih otomatis ke Microsoft Edge-TTS.
    - Provider 'gemini': Paksa Google Gemini TTS.
    - Provider 'edge': Paksa Microsoft Edge-TTS.
    """
    key = gemini_api_key or load_env_local()
    should_try_gemini = provider in ("auto", "gemini") and GOOGLE_GENAI_AVAILABLE and bool(key)

    if provider == "gemini" and not key:
        raise RuntimeError("Provider 'gemini' dipilih tetapi GEMINI_API_KEY tidak ditemukan!")

    if should_try_gemini:
        try:
            # Gunakan Google Gemini TTS sebagai PRIMARY
            res = generate_voiceover_gemini(
                text=text,
                voice=voice or DEFAULT_GEMINI_VOICE,
                model=gemini_model,
                api_key=key,
                output_audio=output_audio,
            )
            return res
        except Exception as gemini_err:
            if provider == "gemini":
                raise gemini_err
            # Log peringatan dan lanjutkan ke fallback Edge-TTS
            print(f"[VOICEOVER NOTICE] Google Gemini TTS terkendala ({gemini_err}). Beralih ke fallback Edge-TTS...", file=sys.stderr)

    # Jalankan Edge-TTS sebagai fallback / primary lokal
    res = await generate_voiceover_edge(
        text=text,
        voice=voice or DEFAULT_EDGE_VOICE,
        rate=rate,
        pitch=pitch,
        volume=volume,
        output_audio=output_audio,
        max_seconds=max_seconds,
        generate_subtitles=generate_subtitles,
        fps=fps,
    )
    return res


# -----------------------------------------------------------------------------
# DAFTAR SUARA & CLI
# -----------------------------------------------------------------------------

async def list_available_voices(filter_locale: Optional[str] = None, json_output: bool = False):
    """Menampilkan daftar suara yang didukung (Google Gemini + Microsoft Edge-TTS)."""
    voices_data = []

    # 1. Google Gemini prebuilt voices
    gemini_voices_list = [
        {"name": "Sola", "friendlyName": "Sola (Google Gemini)", "gender": "Female", "locale": "id-ID / Multi", "alias": "gadis, wanita"},
        {"name": "Charon", "friendlyName": "Charon (Google Gemini)", "gender": "Male", "locale": "id-ID / Multi", "alias": "ardi, pria"},
        {"name": "Puck", "friendlyName": "Puck (Google Gemini)", "gender": "Male", "locale": "en-US / Multi", "alias": "puck"},
        {"name": "Kore", "friendlyName": "Kore (Google Gemini)", "gender": "Female", "locale": "id-ID / Multi", "alias": "kore"},
        {"name": "Fenrir", "friendlyName": "Fenrir (Google Gemini)", "gender": "Male", "locale": "en-US / Multi", "alias": "fenrir"},
        {"name": "Aoede", "friendlyName": "Aoede (Google Gemini)", "gender": "Female", "locale": "en-US / Multi", "alias": "aoede"},
    ]
    voices_data.extend(gemini_voices_list)

    # 2. Edge-TTS voices
    try:
        edge_voices = await edge_tts.list_voices()
        for v in edge_voices:
            short = v.get("ShortName", "")
            alias = None
            for a, full in EDGE_VOICE_ALIASES.items():
                if full == short:
                    alias = a
                    break
            voices_data.append({
                "name": short,
                "friendlyName": v.get("FriendlyName", short),
                "gender": v.get("Gender", "Unknown"),
                "locale": v.get("Locale", "Unknown"),
                "alias": alias,
            })
    except Exception:
        pass

    if filter_locale:
        f_lower = filter_locale.lower()
        voices_data = [v for v in voices_data if f_lower in v["locale"].lower() or f_lower in v["name"].lower() or (v.get("alias") and f_lower in v["alias"].lower())]

    if json_output:
        print(json.dumps(voices_data, indent=2, ensure_ascii=False))
    else:
        print(f"\nTotal Suara Tersedia: {len(voices_data)}")
        for v in voices_data:
            alias_info = f" [Alias: {v['alias']}]" if v.get("alias") else ""
            print(f"- {v['name']} | {v['friendlyName']} | {v['gender']} | {v['locale']}{alias_info}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Dual-Engine Voiceover Generator (Google Studio / Gemini TTS & Edge-TTS)",
    )
    parser.add_argument("-t", "--text", type=str, help="Teks narasi untuk dibacakan.")
    parser.add_argument("-f", "--file", type=str, help="Path ke file teks yang berisi naskah.")
    parser.add_argument(
        "-v",
        "--voice",
        type=str,
        default=None,
        help="Karakter suara. Gemini: 'Sola', 'Charon', 'Puck'. Edge: 'ardi', 'gadis', 'guy', 'jenny'.",
    )
    parser.add_argument("-r", "--rate", type=str, default="+0%", help="Kecepatan bicara, misal '+15%', '-10%'.")
    parser.add_argument("-p", "--pitch", type=str, default="+0Hz", help="Nada bicara, misal '+5Hz', '-5Hz'.")
    parser.add_argument("--vol", "--volume", dest="volume", type=str, default="+0%", help="Volume suara, misal '+0%'.")
    parser.add_argument("-o", "--output", type=str, default=None, help="Path file output audio (.wav atau .mp3).")
    parser.add_argument("-m", "--max-seconds", type=float, default=None, help="Batas maksimal durasi audio (detik).")
    parser.add_argument(
        "--provider",
        choices=["auto", "gemini", "edge"],
        default="auto",
        help="Engine TTS: 'auto' (Gemini primary jika ada API key, fallback Edge), 'gemini', atau 'edge'.",
    )
    parser.add_argument("--gemini-model", type=str, default=DEFAULT_GEMINI_MODEL, help="Model Google Gemini TTS.")
    parser.add_argument("--gemini-api-key", type=str, default=None, help="API Key Gemini / Google AI Studio.")
    parser.add_argument("--fps", type=int, default=DEFAULT_FPS, help="Frame rate untuk kalkulasi frame (default: 30).")
    parser.add_argument("--subtitles", action="store_true", default=True, help="Otomatis buat file subtitle .srt.")
    parser.add_argument("--json", action="store_true", help="Output hasil dalam format JSON murni.")
    parser.add_argument("--list-voices", nargs="?", const="", type=str, help="Tampilkan daftar suara di terminal.")
    parser.add_argument("--list-voices-json", nargs="?", const="", type=str, help="Tampilkan daftar suara dalam JSON.")
    return parser


def main():
    parser = build_parser()
    args = parser.parse_args()

    if args.list_voices_json is not None:
        asyncio.run(list_available_voices(args.list_voices_json, json_output=True))
        return

    if args.list_voices is not None:
        asyncio.run(list_available_voices(args.list_voices, json_output=False))
        return

    text_content = ""
    if args.file:
        file_path = Path(args.file)
        if not file_path.exists():
            print(json.dumps({"status": "error", "message": f"File tidak ditemukan: {args.file}"}))
            sys.exit(1)
        text_content = file_path.read_text(encoding="utf-8").strip()
    elif args.text:
        text_content = args.text.strip()
    else:
        text_content = "Halo! Ini adalah contoh narasi voiceover otomatis menggunakan Google Gemini Studio dan Edge-TTS."

    if not args.output:
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        args.output = f"voiceover_{timestamp}.mp3"

    try:
        result = asyncio.run(
            generate_voiceover(
                text=text_content,
                voice=args.voice,
                rate=args.rate,
                pitch=args.pitch,
                volume=args.volume,
                output_audio=args.output,
                max_seconds=args.max_seconds,
                provider=args.provider,
                gemini_model=args.gemini_model,
                gemini_api_key=args.gemini_api_key,
                generate_subtitles=True,
                fps=args.fps,
            )
        )

        if args.json:
            print(json.dumps(result, indent=2, ensure_ascii=False))
        else:
            print("\n" + "=" * 55)
            print(f"VOICEOVER BERHASIL DIBUAT ({result.get('provider', 'tts').upper()})!")
            print("=" * 55)
            print(f"Provider         : {result.get('provider', 'unknown')}")
            print(f"File Audio       : {result['file']}")
            print(f"Durasi Detik     : {result['durasi_detik']} s")
            print(f"Karakter Suara   : {result['voice']}")
            print(f"Kecepatan (Rate) : {result.get('rate', '+0%')}")
            print(f"Jumlah Timing    : {len(result['timing'])} bagian")
            print("=" * 55 + "\n")

    except Exception as exc:
        err_data = {"status": "error", "message": str(exc)}
        if args.json:
            print(json.dumps(err_data, ensure_ascii=False))
        else:
            print(f"[ERROR] {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
