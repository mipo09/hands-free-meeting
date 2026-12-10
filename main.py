import ctypes
import json
import threading
import time
from datetime import datetime
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent


def select_microphone():
    from audio_processor import list_microphones

    available = list_microphones()

    if not available:
        raise RuntimeError("使用可能なマイクが見つかりません。")

    while True:
        try:
            selected = int(input("使用するマイクの番号を入力してください: "))

            if selected in available:
                print(f"マイク番号 {selected} を使用します。")
                return selected

            print("一覧にある番号を入力してください。")
        except ValueError:
            print("数字を入力してください。")


def prevent_sleep():
    ctypes.windll.kernel32.SetThreadExecutionState(
        0x80000000 | 0x00000001 | 0x00000002
    )


def allow_sleep():
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)


def run_session(
    purpose_name,
    title,
    theme,
    microphone_id,
    camera_id,
    board_roi,
    stop_event,
    status_callback=None,
    display_window=True,
    frame_callback=None
):
    import numpy as np
    import ollama
    import sounddevice as sd
    import soundfile as sf
    import whisper

    from camera_processor import main as camera_main

    if status_callback is None:
        status_callback = lambda status: None

    if stop_event.is_set():
        raise RuntimeError("記録の開始が取り消されました。")

    if microphone_id is None:
        microphone_id = select_microphone()

    meeting_id = datetime.now().strftime("%Y-%m-%d_%H-%M-%S_%f")
    meeting_dir = BASE_DIR / "meeting_data" / meeting_id
    audio_dir = meeting_dir / "audio"
    transcript_dir = meeting_dir / "transcript"
    camera_dir = meeting_dir / "camera"
    summary_dir = meeting_dir / "summary"
    whiteboard_dir = meeting_dir / "whiteboard"

    for directory in (
        audio_dir,
        transcript_dir,
        camera_dir,
        summary_dir,
        whiteboard_dir
    ):
        directory.mkdir(parents=True, exist_ok=True)

    recording = []

    def callback(indata, frames, time_info, status):
        if status:
            print(status)
        recording.append(indata.copy())

    prevent_sleep()

    try:
        with sd.InputStream(
            device=microphone_id,
            samplerate=16000,
            channels=1,
            callback=callback
        ):
            start_time = time.monotonic()
            status_callback("recording")
            camera_main(
                stop_event,
                meeting_dir,
                start_time,
                camera_id=camera_id,
                board_roi=board_roi,
                display_window=display_window,
                frame_callback=frame_callback
            )
    finally:
        stop_event.set()
        allow_sleep()

    if not recording:
        raise RuntimeError("録音データがありません。")

    audio_path = audio_dir / "record.wav"
    sf.write(audio_path, np.concatenate(recording, axis=0), 16000)

    status_callback("transcribing")
    model = whisper.load_model("base")
    transcription = model.transcribe(str(audio_path), language="ja")
    transcript = transcription["text"]

    transcript_path = transcript_dir / "transcript.txt"
    transcript_path.write_text(transcript, encoding="utf-8")

    events_path = meeting_dir / "events.json"
    if events_path.exists():
        events = json.loads(events_path.read_text(encoding="utf-8"))
    else:
        events = []

    meeting_data = {
        "purpose": purpose_name,
        "title": title,
        "theme": theme,
        "transcript": transcript,
        "events": events,
        "participants": [],
    }

    prompt = f"""
あなたは音声から会議や授業の内容を整理するAIです。

以下の情報をもとに、内容を正確に整理してください。

【用途】
{meeting_data['purpose']}

【タイトル】
{meeting_data['title']}

【テーマ】
{meeting_data['theme']}

【重要イベント】
{meeting_data['events']}

【文字起こし】
{meeting_data['transcript']}

重要イベントがある場合は、そのイベント付近の発言を特に重視してください。

重要イベントとして検出された情報は、通常の要約で省略してはいけない。

ただし、文字起こしに存在しない情報を推測して追加してはいけません。

挙手イベントでは、その時刻付近の発言内容を重要情報として扱う。
指さしイベントでは、指さした場所の文字・内容を重要情報として扱う。

━━━━━━━━━━━━━━━━━━
【用途による整理方法】
━━━━━━━━━━━━━━━━━━

■ 会議の場合

以下を整理してください。

【要約】
会議全体の内容を簡潔にまとめる。

【決定事項】
会議で決定した内容。

【ToDo】
誰が何をするのか。

【保留事項】
まだ決まっていないこと。

【次回までの課題】
次回までに行うこと。

━━━━━━━━━━━━━━━━━━

■ 授業の場合

以下を整理してください。

【授業の要点】
授業で説明された重要な内容。

【重要な用語】
授業で登場した重要な用語と、その意味。

【重要な説明】
先生が詳しく説明した内容。

【覚えておきたいこと】
テストや今後の学習に役立つ重要事項。

【課題・提出物】
授業中に出された課題や提出物。

【次回までにやること】
次回の授業までに必要なこと。

━━━━━━━━━━━━━━━━━━

用途が「会議」の場合は会議用の形式、
「授業」の場合は授業用の形式を使用してください。

文章は短く、ホワイトボードに書くような
簡潔な表現にしてください。
"""

    status_callback("summarizing")
    response = ollama.chat(
        model="gemma3:4b",
        messages=[{"role": "user", "content": prompt}]
    )
    summary = response.message.content

    summary_path = summary_dir / "summary.txt"
    summary_path.write_text(summary, encoding="utf-8")

    return {
        "transcript": transcript,
        "summary": summary,
        "output_directory": str(meeting_dir)
    }


def main():
    print("利用目的を選択してください")
    print("1：会議")
    print("2：授業")

    while True:
        purpose = input("番号を入力してください：")

        if purpose == "1":
            purpose_name = "会議"
            break
        if purpose == "2":
            purpose_name = "授業"
            break

        print("1 または 2 を入力してください。")

    theme = input(f"{purpose_name}のテーマを入力してください：")
    print("Enterキーを押すと録音を開始します。")
    input()
    print("録音・カメラ処理を開始します。")

    run_session(
        purpose_name=purpose_name,
        title=theme,
        theme=theme,
        microphone_id=None,
        camera_id=None,
        board_roi=None,
        stop_event=threading.Event(),
        status_callback=print,
        display_window=True
    )
    print("録音・処理が終了しました。")


if __name__ == "__main__":
    main()
