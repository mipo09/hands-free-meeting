
import base64
import os
import threading
import time
import traceback
import uuid

import cv2
import sounddevice as sd
from flask import Flask, Response, jsonify, request, send_from_directory

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
session_lock = threading.Lock()
active_session = None


def update_session(session_id, status, message=None, result=None, error=None):
    with session_lock:
        if active_session is None or active_session["id"] != session_id:
            return

        active_session["status"] = status
        if message is not None:
            active_session["message"] = message
        if result is not None:
            active_session["result"] = result
        if error is not None:
            active_session["error"] = error


def update_session_frame(session_id, frame):
    with session_lock:
        if active_session is not None and active_session["id"] == session_id:
            active_session["frame"] = frame


def run_recording_session(session_id, session_data, stop_event):
    try:
        from main import run_session

        last_frame_time = [0.0]

        def publish_frame(frame):
            now = time.monotonic()
            if now - last_frame_time[0] < 0.5:
                return

            encoded, image = cv2.imencode(
                ".jpg",
                frame,
                [cv2.IMWRITE_JPEG_QUALITY, 75]
            )
            if not encoded:
                raise RuntimeError("カメラ映像を画面表示用に変換できませんでした。")

            last_frame_time[0] = now
            update_session_frame(session_id, image.tobytes())

        result = run_session(
            purpose_name=session_data["purpose"],
            title=session_data["title"],
            theme=session_data["theme"],
            microphone_id=session_data["microphone_id"],
            camera_id=session_data["camera_id"],
            board_roi=session_data["board_roi"],
            stop_event=stop_event,
            status_callback=lambda status: update_session(
                session_id,
                status,
                {
                    "recording": "録音・カメラ処理中です。",
                    "transcribing": "音声を文字起こししています。",
                    "summarizing": "AIが内容を要約しています。"
                }.get(status, status)
            ),
            display_window=False,
            frame_callback=publish_frame
        )
        update_session(
            session_id,
            "complete",
            "処理が完了しました。",
            result=result
        )
    except Exception as error:
        traceback.print_exc()
        update_session(
            session_id,
            "error",
            "処理に失敗しました。",
            error=str(error)
        )


@app.route("/")
def home():
    return send_from_directory(BASE_DIR, "index.html")


@app.route("/script.js")
def script():
    return send_from_directory(BASE_DIR, "script.js")


@app.route("/style.css")
def style():
    return send_from_directory(BASE_DIR, "style.css")


@app.route("/api/test", methods=["GET", "POST"])
def test_api():
    if request.method == "POST":
        payload = request.get_json()

        if not isinstance(payload, dict) or payload.get("mode") != "test":
            return jsonify({
                "status": "error",
                "message": "テストモードの開始には mode: test が必要です。"
            }), 400

    response = {
        "status": "success",
        "message": "GUIとPythonの通信に成功しました。",
        "transcript": "これはテスト用の文字起こしです。",
        "summary": "これはテスト用のAI要約です。"
    }

    if request.method == "POST":
        response["mode"] = "test"

    return jsonify(response)


# =========================
# カメラ・マイク一覧取得API
# =========================
print("devices APIにアクセスしました")
@app.route("/api/devices", methods=["GET"])
def get_devices():

    cameras = []
    microphones = []

    # カメラ一覧を取得する
    for camera_index in range(5):
        camera = cv2.VideoCapture(camera_index, cv2.CAP_DSHOW)

        try:
            if camera.isOpened():
                cameras.append({
                    "id": camera_index,
                    "name": f"カメラ {camera_index}"
                })
        finally:
            camera.release()


    # マイク一覧を取得する
    try:
        devices = sd.query_devices()

        for device_index, device in enumerate(devices):
            if device["max_input_channels"] > 0:
                microphones.append({
                    "id": device_index,
                    "name": device["name"]
                })

    except Exception as e:
        return jsonify({
            "status": "error",
            "message": f"マイク一覧の取得に失敗しました: {str(e)}"
        }), 500

    return jsonify({
        "status": "success",
        "cameras": cameras,
        "microphones": microphones
    })


@app.route("/api/camera/snapshot", methods=["POST"])
def camera_snapshot():
    payload = request.get_json(silent=True)
    camera_id = payload.get("camera_id") if isinstance(payload, dict) else None

    if isinstance(camera_id, bool) or not isinstance(camera_id, int) or camera_id < 0:
        return jsonify({
            "status": "error",
            "message": "カメラを選択してください。"
        }), 400

    camera = cv2.VideoCapture(camera_id, cv2.CAP_DSHOW)

    try:
        if not camera.isOpened():
            return jsonify({
                "status": "error",
                "message": "選択したカメラを起動できませんでした。"
            }), 503

        success, frame = camera.read()
        if not success:
            return jsonify({
                "status": "error",
                "message": "カメラ映像を取得できませんでした。"
            }), 503

        encoded, image = cv2.imencode(".jpg", frame)
        if not encoded:
            return jsonify({
                "status": "error",
                "message": "カメラ映像を画像に変換できませんでした。"
            }), 500

        height, width = frame.shape[:2]
        image_data = base64.b64encode(image.tobytes()).decode("ascii")
        return jsonify({
            "status": "success",
            "image": f"data:image/jpeg;base64,{image_data}",
            "width": width,
            "height": height
        })
    finally:
        camera.release()


@app.route("/api/session/start", methods=["POST"])
def start_session():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({
            "status": "error",
            "message": "開始内容を読み取れませんでした。"
        }), 400

    purpose = payload.get("purpose")
    title = payload.get("title")
    theme = payload.get("theme")
    camera_id = payload.get("camera_id")
    microphone_id = payload.get("microphone_id")
    board_roi = payload.get("board_roi")

    if purpose not in ("授業", "会議"):
        return jsonify({"status": "error", "message": "利用モードを選択してください。"}), 400
    if not isinstance(title, str) or not title.strip():
        return jsonify({"status": "error", "message": "タイトルを入力してください。"}), 400
    if not isinstance(theme, str) or not theme.strip():
        return jsonify({"status": "error", "message": "テーマを入力してください。"}), 400
    if isinstance(camera_id, bool) or not isinstance(camera_id, int) or camera_id < 0:
        return jsonify({"status": "error", "message": "カメラを選択してください。"}), 400
    if isinstance(microphone_id, bool) or not isinstance(microphone_id, int) or microphone_id < 0:
        return jsonify({"status": "error", "message": "マイクを選択してください。"}), 400
    if not isinstance(board_roi, dict):
        return jsonify({"status": "error", "message": "ホワイトボードの範囲を指定してください。"}), 400

    roi_keys = ("x", "y", "width", "height")
    if any(
        key not in board_roi
        or isinstance(board_roi[key], bool)
        or not isinstance(board_roi[key], int)
        for key in roi_keys
    ):
        return jsonify({
            "status": "error",
            "message": "ホワイトボードの範囲が正しくありません。"
        }), 400
    roi = tuple(board_roi[key] for key in roi_keys)

    x, y, width, height = roi
    if x < 0 or y < 0 or width <= 0 or height <= 0:
        return jsonify({
            "status": "error",
            "message": "ホワイトボードの範囲が正しくありません。"
        }), 400

    session_id = uuid.uuid4().hex
    stop_event = threading.Event()
    session_data = {
        "purpose": purpose,
        "title": title.strip(),
        "theme": theme.strip(),
        "camera_id": camera_id,
        "microphone_id": microphone_id,
        "board_roi": roi
    }

    global active_session
    with session_lock:
        if active_session is not None and active_session["status"] in (
            "starting", "recording", "stopping", "transcribing", "summarizing"
        ):
            return jsonify({
                "status": "error",
                "message": "別の記録が進行中です。"
            }), 409

        active_session = {
            "id": session_id,
            "status": "starting",
            "message": "カメラ・マイクを準備しています。",
            "event": stop_event,
            "frame": None,
            "result": None,
            "error": None
        }

        worker = threading.Thread(
            target=run_recording_session,
            args=(session_id, session_data, stop_event),
            daemon=True
        )
        active_session["worker"] = worker
        worker.start()

    return jsonify({
        "status": "success",
        "session_id": session_id
    }), 202


@app.route("/api/session/stop", methods=["POST"])
def stop_session():
    payload = request.get_json(silent=True)
    session_id = payload.get("session_id") if isinstance(payload, dict) else None

    with session_lock:
        if active_session is None or active_session["id"] != session_id:
            return jsonify({
                "status": "error",
                "message": "記録中のセッションが見つかりません。"
            }), 404

        if active_session["status"] in ("starting", "recording"):
            active_session["status"] = "stopping"
            active_session["message"] = "録音を終了しています。"
            active_session["event"].set()

        return jsonify({
            "status": "success",
            "session_status": active_session["status"]
        })


@app.route("/api/session/frame", methods=["GET"])
def session_frame():
    session_id = request.args.get("session_id")

    with session_lock:
        if active_session is None or active_session["id"] != session_id:
            return jsonify({
                "status": "error",
                "message": "セッションが見つかりません。"
            }), 404

        frame = active_session["frame"]

    if frame is None:
        return "", 204

    return Response(
        frame,
        mimetype="image/jpeg",
        headers={"Cache-Control": "no-store"}
    )


@app.route("/api/session/status", methods=["GET"])
def session_status():
    session_id = request.args.get("session_id")

    with session_lock:
        if active_session is None or active_session["id"] != session_id:
            return jsonify({
                "status": "error",
                "message": "セッションが見つかりません。"
            }), 404

        response = {
            "status": active_session["status"],
            "message": active_session["message"]
        }
        if active_session["result"] is not None:
            response["result"] = active_session["result"]
        if active_session["error"] is not None:
            response["error"] = active_session["error"]

        return jsonify(response)


print("起動中のapp.py:", os.path.abspath(__file__))

print("登録されているURL一覧:")
print(app.url_map)


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)