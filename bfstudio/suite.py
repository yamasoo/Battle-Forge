"""Helpers for the local TX Suite services (NS / VN / AS / CS)."""

from __future__ import annotations

import os
import urllib.error
import urllib.parse
import urllib.request
from typing import Any




def default_suite_endpoints() -> dict[str, str]:
    return {
        "portalUrl": (os.environ.get("SUITE_URL") or "http://127.0.0.1:8700").strip().rstrip("/"),
        "nsUrl": (os.environ.get("NS_URL") or "http://127.0.0.1:8765").strip().rstrip("/"),
        "vnUrl": (os.environ.get("T2VN_URL") or "http://127.0.0.1:7866").strip().rstrip("/"),
        "asUrl": (os.environ.get("AS_URL") or "http://127.0.0.1:8030").strip().rstrip("/"),
        "csUrl": (os.environ.get("CS_URL") or "http://127.0.0.1:8020").strip().rstrip("/"),
        "comfyUrl": (os.environ.get("COMFY_URL") or "http://127.0.0.1:8188").strip().rstrip("/"),
    }


def normalize_as_songs(raw_data: Any, base_url: str) -> list[dict[str, Any]]:
    songs_raw = raw_data.get("songs") if isinstance(raw_data, dict) else raw_data
    if not isinstance(songs_raw, list):
        return []
    out: list[dict[str, Any]] = []
    for idx, item in enumerate(songs_raw):
        if not isinstance(item, dict):
            continue
        song_id = str(item.get("id") or item.get("song_id") or item.get("filename") or f"song_{idx + 1}")
        title = str(item.get("title") or item.get("name") or song_id)
        tags_raw = item.get("tags") or item.get("genre") or item.get("style") or item.get("style_ids") or []
        tags = (
            [str(t) for t in tags_raw if str(t).strip()]
            if isinstance(tags_raw, list)
            else [t.strip() for t in str(tags_raw).split(",") if t.strip()]
        )
        has_final = bool(item.get("has_final"))
        adopted_cand = str(item.get("adopted_candidate") or "").strip()
        locked_draft = str(item.get("locked_draft_id") or "").strip()
        explicit_url = str(
            item.get("audio_url")
            or item.get("url")
            or item.get("stream_url")
            or item.get("file_url")
            or ""
        ).strip()

        encoded_id = urllib.parse.quote(song_id, safe="")
        audio_path = ""
        audio_status = "none"
        if explicit_url:
            audio_path = explicit_url
            audio_status = "final" if has_final else "draft"
        elif has_final and song_id:
            audio_path = f"/api/songs/{encoded_id}/final/audio"
            audio_status = "final"
        elif adopted_cand and song_id:
            audio_path = f"/api/songs/{encoded_id}/candidates/{urllib.parse.quote(adopted_cand, safe='')}/audio"
            audio_status = "final"
        elif locked_draft and song_id:
            audio_path = f"/api/songs/{encoded_id}/candidates/{urllib.parse.quote(locked_draft, safe='')}/audio"
            audio_status = "draft"

        duration = item.get("duration") or item.get("duration_sec") or 0
        display_title = (
            f"{title}（定稿）"
            if audio_status == "final"
            else f"{title}（草稿試聽）"
            if audio_status == "draft"
            else f"{title}（尚無音檔）"
        )
        out.append(
            {
                "id": song_id,
                "title": display_title,
                "rawTitle": title,
                "duration": float(duration) if isinstance(duration, (int, float)) else 0.0,
                "tags": tags,
                "hasFinal": has_final,
                "playable": bool(audio_path),
                "audioPath": audio_path,
                "proxyAudioUrl": (
                    f"./api/integrations/as-audio?base={urllib.parse.quote(base_url, safe='')}"
                    f"&path={urllib.parse.quote(audio_path, safe='')}"
                    if audio_path
                    else ""
                ),
            }
        )
    return out
