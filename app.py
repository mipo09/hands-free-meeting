
from flask import Flask, jsonify, send_from_directory
import os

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


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
