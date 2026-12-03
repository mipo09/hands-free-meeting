
from flask import Flask, jsonify, send_from_directory
import os
import cv2
import sounddevice as sd

app = Flask(__name__)

BASE_DIR = os.path.dirname(os.path.abspath(__file__))


@app.route("/")
def home():
    return send_from_directory(BASE_DIR, "index.html")


@app.route("/script.js")
def script():
    return send_from_directory(BASE_DIR, "script.js")


@app.route("/style.css")
def style():
    return send_from_directory(BASE_DIR, "style.css")


@app.route("/api/test", methods=["GET"])
def test_api():
    return jsonify({
        "status": "success",
        "message": "GUIとPythonの通信に成功しました。",
        "transcript": "これはテスト用の文字起こしです。",
        "summary": "これはテスト用のAI要約です。"
    })


# =========================
# カメラ・マイク一覧取得API
# =========================

@app.route("/api/devices", methods=["GET"])
def get_devices():

    cameras = []
    microphones = []

    # カメラ一覧を取得する
    for camera_index in range(5):
        camera = cv2.VideoCapture(camera_index)

        if camera.isOpened():
            cameras.append({
                "id": camera_index,
                "name": f"カメラ {camera_index}"
            })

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


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
