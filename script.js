const homeScreen = document.getElementById("homeScreen");
const themeScreen = document.getElementById("themeScreen");
const confirmScreen = document.getElementById("confirmScreen");
const deviceScreen = document.getElementById("deviceScreen");
const recordingScreen = document.getElementById("recordingScreen");
const transcriptScreen = document.getElementById("transcriptScreen");

const classButton = document.getElementById("classButton");
const meetingButton = document.getElementById("meetingButton");
const themeHeading = document.getElementById("themeHeading");
const themeInput = document.getElementById("themeInput");
const topicInput = document.getElementById("topicInput");

const backButton = document.getElementById("backButton");
const nextButton = document.getElementById("nextButton");
const backToThemeButton = document.getElementById("backToThemeButton");
const backToConfirmButton = document.getElementById("backToConfirmButton");
const startRecordingButton = document.getElementById("startRecordingButton");
const startDeviceRecordingButton =
    document.getElementById("startDeviceRecordingButton");
const startTestModeButton = document.getElementById("startTestModeButton");
const stopRecordingButton = document.getElementById("stopRecordingButton");
const backToInputButton = document.getElementById("backToInputButton");
const homeButton = document.getElementById("homeButton");
const previewTranscriptButton =
    document.getElementById("previewTranscriptButton");

const cameraSelect = document.getElementById("cameraSelect");
const microphoneSelect = document.getElementById("microphoneSelect");
const refreshDevicesButton = document.getElementById("refreshDevicesButton");
const previewCameraButton = document.getElementById("previewCameraButton");
const boardSelectionCanvas =
    document.getElementById("boardSelectionCanvas");
const boardSelectionStatus =
    document.getElementById("boardSelectionStatus");
const deviceStatus = document.getElementById("deviceStatus");

const confirmMode = document.getElementById("confirmMode");
const confirmTitle = document.getElementById("confirmTitle");
const confirmTopic = document.getElementById("confirmTopic");
const recordingTitle = document.getElementById("recordingTitle");
const recordingTopic = document.getElementById("recordingTopic");
const recordingTimer = document.getElementById("recordingTimer");
const recordingStatus = document.getElementById("recordingStatus");
const recordingNotice = document.getElementById("recordingNotice");
const cameraState = document.getElementById("cameraState");
const liveCameraImage = document.getElementById("liveCameraImage");
const cameraPlaceholderIcon =
    document.getElementById("cameraPlaceholderIcon");
const audioState = document.getElementById("audioState");
const transcriptionState = document.getElementById("transcriptionState");
const transcriptTitle = document.getElementById("transcriptTitle");
const transcriptTopic = document.getElementById("transcriptTopic");
const transcriptText = document.getElementById("transcriptText");
const summaryText = document.getElementById("summaryText");

let selectedMode = "";
let sessionTitle = "";
let sessionTopic = "";
let recordingStarted = false;
let recordingStartTime = 0;
let timerInterval = null;
let sessionPollInterval = null;
let framePollInterval = null;
let activeSessionId = null;
let sessionMode = "";
let testResult = null;
let previewImage = null;
let selectedBoardRoi = null;
let selectionStart = null;
let selectionEnd = null;
let liveImageUrl = null;
let frameRequestInProgress = false;

function showScreen(screenToShow) {
    homeScreen.classList.add("hidden");
    themeScreen.classList.add("hidden");
    confirmScreen.classList.add("hidden");
    deviceScreen.classList.add("hidden");
    recordingScreen.classList.add("hidden");
    transcriptScreen.classList.add("hidden");
    screenToShow.classList.remove("hidden");
}

async function readJsonBody(response) {
    let result;

    try {
        result = await response.json();
    } catch {
        throw new Error("サーバーから正しい返答を受け取れませんでした。");
    }

    if (!response.ok) {
        throw new Error(result.message || "処理に失敗しました。");
    }

    return result;
}

async function readJsonResponse(response) {
    const result = await readJsonBody(response);

    if (result.status === "error") {
        throw new Error(result.message || "処理に失敗しました。");
    }

    return result;
}

function updateStartButton() {
    startDeviceRecordingButton.disabled = !(
        cameraSelect.value &&
        microphoneSelect.value &&
        selectedBoardRoi
    );
    previewCameraButton.disabled = !cameraSelect.value;
}

function fillDeviceSelect(select, devices, placeholder) {
    select.options.length = 0;
    select.add(new Option(placeholder, ""));

    for (const device of devices) {
        select.add(new Option(device.name, String(device.id)));
    }
}

async function loadDevices() {
    refreshDevicesButton.disabled = true;
    deviceStatus.textContent = "カメラ・マイク一覧を取得しています...";

    try {
        const response = await fetch("/api/devices");
        const result = await readJsonResponse(response);

        fillDeviceSelect(cameraSelect, result.cameras, "カメラを選択してください");
        fillDeviceSelect(
            microphoneSelect,
            result.microphones,
            "マイクを選択してください"
        );

        const deviceCountMessage =
            "カメラ " + result.cameras.length + " 台、マイク " +
            result.microphones.length + " 台を検出しました。";

        if (result.cameras.length === 0 || result.microphones.length === 0) {
            deviceStatus.textContent =
                deviceCountMessage + " 使用できる機器がない場合は接続を確認してください。";
        } else {
            deviceStatus.textContent = deviceCountMessage;
        }
    } catch (error) {
        fillDeviceSelect(
            cameraSelect,
            [],
            "カメラ一覧を取得できませんでした"
        );
        fillDeviceSelect(
            microphoneSelect,
            [],
            "マイク一覧を取得できませんでした"
        );
        previewImage = null;
        selectedBoardRoi = null;
        boardSelectionCanvas.classList.add("hidden");
        deviceStatus.textContent = "機器一覧を取得できませんでした: " + error.message;
        console.error("機器一覧の取得に失敗しました:", error);
    } finally {
        refreshDevicesButton.disabled = false;
        updateStartButton();
    }
}

function drawBoardSelection() {
    if (!previewImage) {
        return;
    }

    const context = boardSelectionCanvas.getContext("2d");
    context.clearRect(
        0,
        0,
        boardSelectionCanvas.width,
        boardSelectionCanvas.height
    );
    context.drawImage(
        previewImage,
        0,
        0,
        boardSelectionCanvas.width,
        boardSelectionCanvas.height
    );

    if (selectionStart && selectionEnd) {
        const x = Math.min(selectionStart.x, selectionEnd.x);
        const y = Math.min(selectionStart.y, selectionEnd.y);
        const width = Math.abs(selectionEnd.x - selectionStart.x);
        const height = Math.abs(selectionEnd.y - selectionStart.y);

        context.strokeStyle = "#35a853";
        context.lineWidth = Math.max(2, boardSelectionCanvas.width / 400);
        context.strokeRect(x, y, width, height);
    }
}

function getCanvasPoint(event) {
    const bounds = boardSelectionCanvas.getBoundingClientRect();

    return {
        x: Math.max(
            0,
            Math.min(
                boardSelectionCanvas.width,
                Math.round(
                    (event.clientX - bounds.left) *
                    boardSelectionCanvas.width / bounds.width
                )
            )
        ),
        y: Math.max(
            0,
            Math.min(
                boardSelectionCanvas.height,
                Math.round(
                    (event.clientY - bounds.top) *
                    boardSelectionCanvas.height / bounds.height
                )
            )
        )
    };
}

function startTimer() {
    recordingStarted = true;
    recordingStartTime = Date.now();
    recordingTimer.textContent = "00:00:00";
    timerInterval = setInterval(updateRecordingTimer, 1000);
}

function stopTimer() {
    recordingStarted = false;

    if (timerInterval !== null) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

function stopCameraFramePolling() {
    if (framePollInterval !== null) {
        clearInterval(framePollInterval);
        framePollInterval = null;
    }

    if (liveImageUrl !== null) {
        URL.revokeObjectURL(liveImageUrl);
        liveImageUrl = null;
    }

    liveCameraImage.removeAttribute("src");
    liveCameraImage.classList.add("hidden");
    cameraPlaceholderIcon.classList.remove("hidden");
}

async function updateLiveCameraFrame() {
    if (!activeSessionId || frameRequestInProgress) {
        return;
    }

    frameRequestInProgress = true;

    try {
        const response = await fetch(
            "/api/session/frame?session_id=" +
            encodeURIComponent(activeSessionId),
            {cache: "no-store"}
        );

        if (response.status === 204) {
            return;
        }
        if (!response.ok) {
            throw new Error("カメラ映像を取得できませんでした。");
        }

        const imageUrl = URL.createObjectURL(await response.blob());
        const previousUrl = liveImageUrl;
        liveImageUrl = imageUrl;
        liveCameraImage.onload = function () {
            if (previousUrl !== null) {
                URL.revokeObjectURL(previousUrl);
            }
            liveCameraImage.classList.remove("hidden");
            cameraPlaceholderIcon.classList.add("hidden");
        };
        liveCameraImage.src = imageUrl;
    } catch (error) {
        recordingNotice.textContent = error.message;
        console.error("カメラ映像の更新に失敗しました:", error);
    } finally {
        frameRequestInProgress = false;
    }
}

function startCameraFramePolling() {
    stopCameraFramePolling();
    updateLiveCameraFrame();
    framePollInterval = setInterval(updateLiveCameraFrame, 500);
}

function showRecordingScreen(statusMessage) {
    stopCameraFramePolling();
    recordingTitle.textContent = sessionTitle;
    recordingTopic.textContent = sessionTopic;
    recordingStatus.textContent = statusMessage;
    cameraState.textContent = "カメラを起動しています。";
    audioState.textContent = "マイクを起動しています。";
    transcriptionState.textContent = "録音終了後に実行します。";
    recordingNotice.textContent = "カメラ・マイクを準備しています...";
    stopRecordingButton.disabled = false;
    stopRecordingButton.textContent = "■ 記録を終了する";
    startTimer();
    showScreen(recordingScreen);
}

function showResults(result) {
    stopTimer();
    stopCameraFramePolling();
    transcriptTitle.textContent = sessionTitle;
    transcriptTopic.textContent = sessionTopic;
    transcriptText.textContent = result.transcript;
    summaryText.textContent = result.summary;
    activeSessionId = null;
    sessionMode = "";
    testResult = null;
    showScreen(transcriptScreen);
}

function updateRecordingTimer() {
    if (!recordingStarted) {
        return;
    }

    const elapsedSeconds = Math.floor(
        (Date.now() - recordingStartTime) / 1000
    );
    const hours = Math.floor(elapsedSeconds / 3600);
    const minutes = Math.floor((elapsedSeconds % 3600) / 60);
    const seconds = elapsedSeconds % 60;

    recordingTimer.textContent =
        String(hours).padStart(2, "0") + ":" +
        String(minutes).padStart(2, "0") + ":" +
        String(seconds).padStart(2, "0");
}

async function startTestMode() {
    startTestModeButton.disabled = true;

    try {
        const response = await fetch("/api/test", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({mode: "test"})
        });
        testResult = await readJsonResponse(response);
        sessionMode = "test";
        showRecordingScreen("テスト記録中");
        cameraState.textContent = "テストでは使用しません。";
        audioState.textContent = "実際の録音は行いません。";
        transcriptionState.textContent = "テスト結果を表示します。";
        recordingNotice.textContent =
            "テストモードです。実機のカメラ・マイクは使用していません。";
    } catch (error) {
        deviceStatus.textContent = "テストモードを開始できませんでした: " + error.message;
        console.error("テストモードの開始に失敗しました:", error);
    } finally {
        startTestModeButton.disabled = false;
    }
}

async function startRealSession() {
    startDeviceRecordingButton.disabled = true;
    deviceStatus.textContent = "記録を準備しています...";

    try {
        const response = await fetch("/api/session/start", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                purpose: selectedMode,
                title: sessionTitle,
                theme: sessionTopic,
                camera_id: Number(cameraSelect.value),
                microphone_id: Number(microphoneSelect.value),
                board_roi: selectedBoardRoi
            })
        });
        const result = await readJsonResponse(response);

        activeSessionId = result.session_id;
        sessionMode = "real";
        showRecordingScreen("準備中");
        startCameraFramePolling();
        sessionPollInterval = setInterval(pollSessionStatus, 1000);
        pollSessionStatus();
    } catch (error) {
        deviceStatus.textContent = "記録を開始できませんでした: " + error.message;
        console.error("記録の開始に失敗しました:", error);
        updateStartButton();
    }
}

async function pollSessionStatus() {
    if (!activeSessionId) {
        return;
    }

    try {
        const response = await fetch(
            "/api/session/status?session_id=" +
            encodeURIComponent(activeSessionId)
        );
        const result = await readJsonBody(response);

        recordingStatus.textContent = result.message;
        recordingNotice.textContent = result.message;

        if (result.status === "recording") {
            cameraState.textContent = "カメラ処理中";
            audioState.textContent = "録音中";
            transcriptionState.textContent = "録音終了後に実行します。";
        } else if (result.status === "stopping") {
            stopRecordingButton.disabled = true;
            stopRecordingButton.textContent = "終了処理中...";
            audioState.textContent = "録音を終了しています。";
        } else if (result.status === "transcribing") {
            stopTimer();
            stopRecordingButton.disabled = true;
            stopRecordingButton.textContent = "処理中...";
            audioState.textContent = "録音終了";
            transcriptionState.textContent = "文字起こし中";
        } else if (result.status === "summarizing") {
            stopTimer();
            stopRecordingButton.disabled = true;
            stopRecordingButton.textContent = "処理中...";
            transcriptionState.textContent = "文字起こし完了";
            recordingNotice.textContent = "AIが内容を要約しています...";
        } else if (result.status === "complete") {
            clearInterval(sessionPollInterval);
            sessionPollInterval = null;

            if (
                !result.result ||
                typeof result.result.transcript !== "string" ||
                typeof result.result.summary !== "string"
            ) {
                stopTimer();
                stopCameraFramePolling();
                activeSessionId = null;
                sessionMode = "";
                deviceStatus.textContent =
                    "記録処理が完了しましたが、結果を読み取れませんでした。";
                showScreen(deviceScreen);
                updateStartButton();
                return;
            }

            showResults(result.result);
        } else if (result.status === "error") {
            clearInterval(sessionPollInterval);
            sessionPollInterval = null;
            stopTimer();
            stopCameraFramePolling();
            activeSessionId = null;
            sessionMode = "";
            deviceStatus.textContent =
                "記録・処理に失敗しました: " +
                (result.error || result.message);
            showScreen(deviceScreen);
            updateStartButton();
        }
    } catch (error) {
        recordingNotice.textContent =
            "サーバーから状態を取得できません: " + error.message;
        console.error("記録状態の取得に失敗しました:", error);
    }
}

async function stopRecording() {
    stopTimer();

    if (sessionMode === "test") {
        recordingStatus.textContent = "テスト記録終了";
        showResults(testResult);
        return;
    }

    if (sessionMode !== "real" || !activeSessionId) {
        return;
    }

    stopRecordingButton.disabled = true;
    stopRecordingButton.textContent = "終了処理中...";
    recordingStatus.textContent = "録音を終了しています...";
    recordingNotice.textContent =
        "録音を終了し、文字起こしと要約を作成しています。";

    try {
        const response = await fetch("/api/session/stop", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({session_id: activeSessionId})
        });
        await readJsonResponse(response);
    } catch (error) {
        recordingNotice.textContent =
            "録音終了を指示できませんでした: " + error.message;
        stopRecordingButton.disabled = false;
        stopRecordingButton.textContent = "■ 記録を終了する";
        console.error("録音終了に失敗しました:", error);
    }
}

classButton.addEventListener("click", function () {
    selectedMode = "授業";
    themeHeading.textContent = "授業のテーマを設定する";
    themeInput.placeholder = "例：機械設計";
    topicInput.placeholder = "例：歯車の設計について";
    showScreen(themeScreen);
});

meetingButton.addEventListener("click", function () {
    selectedMode = "会議";
    themeHeading.textContent = "会議のテーマを設定する";
    themeInput.placeholder = "例：新製品開発会議";
    topicInput.placeholder = "例：新製品の設計方針について";
    showScreen(themeScreen);
});

backButton.addEventListener("click", function () {
    showScreen(homeScreen);
});

nextButton.addEventListener("click", function () {
    const title = themeInput.value.trim();
    const topic = topicInput.value.trim();

    if (title === "") {
        alert("授業名・会議名を入力してください。");
        themeInput.focus();
        return;
    }

    if (topic === "") {
        alert("今回のテーマ・議題を入力してください。");
        topicInput.focus();
        return;
    }

    sessionTitle = title;
    sessionTopic = topic;
    confirmMode.textContent = selectedMode;
    confirmTitle.textContent = sessionTitle;
    confirmTopic.textContent = sessionTopic;
    showScreen(confirmScreen);
});

backToThemeButton.addEventListener("click", function () {
    showScreen(themeScreen);
});

startRecordingButton.addEventListener("click", function () {
    showScreen(deviceScreen);
});

backToConfirmButton.addEventListener("click", function () {
    showScreen(confirmScreen);
});

refreshDevicesButton.addEventListener("click", loadDevices);
cameraSelect.addEventListener("change", function () {
    previewImage = null;
    selectedBoardRoi = null;
    selectionStart = null;
    selectionEnd = null;
    boardSelectionCanvas.classList.add("hidden");
    boardSelectionStatus.textContent =
        "カメラ映像を表示すると範囲を選択できます。";
    updateStartButton();
});
microphoneSelect.addEventListener("change", updateStartButton);

previewCameraButton.addEventListener("click", async function () {
    if (!cameraSelect.value) {
        deviceStatus.textContent = "先にカメラを選択してください。";
        return;
    }

    previewCameraButton.disabled = true;
    boardSelectionStatus.textContent = "カメラ映像を取得しています...";

    try {
        const response = await fetch("/api/camera/snapshot", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({camera_id: Number(cameraSelect.value)})
        });
        const result = await readJsonResponse(response);
        const image = new Image();

        await new Promise(function (resolve, reject) {
            image.onload = resolve;
            image.onerror = function () {
                reject(new Error("カメラ画像を表示できませんでした。"));
            };
            image.src = result.image;
        });

        previewImage = image;
        boardSelectionCanvas.width = result.width;
        boardSelectionCanvas.height = result.height;
        boardSelectionCanvas.classList.remove("hidden");
        selectedBoardRoi = null;
        selectionStart = null;
        selectionEnd = null;
        drawBoardSelection();
        boardSelectionStatus.textContent =
            "ホワイトボードをドラッグして範囲を指定してください。";
    } catch (error) {
        boardSelectionStatus.textContent =
            "カメラ映像を取得できませんでした: " + error.message;
        console.error("カメラプレビューの取得に失敗しました:", error);
    } finally {
        updateStartButton();
    }
});

boardSelectionCanvas.addEventListener("pointerdown", function (event) {
    if (!previewImage) {
        return;
    }

    event.preventDefault();
    selectionStart = getCanvasPoint(event);
    selectionEnd = selectionStart;
    selectedBoardRoi = null;
    boardSelectionCanvas.setPointerCapture(event.pointerId);
    drawBoardSelection();
    updateStartButton();
});

boardSelectionCanvas.addEventListener("pointermove", function (event) {
    if (!selectionStart) {
        return;
    }

    selectionEnd = getCanvasPoint(event);
    drawBoardSelection();
});

boardSelectionCanvas.addEventListener("pointerup", function (event) {
    if (!selectionStart) {
        return;
    }

    selectionEnd = getCanvasPoint(event);
    const x = Math.min(selectionStart.x, selectionEnd.x);
    const y = Math.min(selectionStart.y, selectionEnd.y);
    const width = Math.abs(selectionEnd.x - selectionStart.x);
    const height = Math.abs(selectionEnd.y - selectionStart.y);
    selectionStart = null;

    if (width === 0 || height === 0) {
        selectedBoardRoi = null;
        boardSelectionStatus.textContent =
            "範囲が小さすぎます。もう一度ドラッグしてください。";
    } else {
        selectedBoardRoi = {x, y, width, height};
        boardSelectionStatus.textContent =
            "範囲を選択しました。内容を確認して記録を開始してください。";
    }

    drawBoardSelection();
    updateStartButton();
});

startDeviceRecordingButton.addEventListener("click", startRealSession);
startTestModeButton.addEventListener("click", startTestMode);
stopRecordingButton.addEventListener("click", stopRecording);

window.addEventListener("pagehide", function () {
    stopCameraFramePolling();

    if (sessionMode !== "real" || !activeSessionId) {
        return;
    }

    const body = new Blob(
        [JSON.stringify({session_id: activeSessionId})],
        {type: "application/json"}
    );

    if (!navigator.sendBeacon("/api/session/stop", body)) {
        fetch("/api/session/stop", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({session_id: activeSessionId}),
            keepalive: true
        });
    }
});

previewTranscriptButton.addEventListener("click", function () {
    transcriptTitle.textContent = themeInput.value.trim() || "テスト記録";
    transcriptTopic.textContent = topicInput.value.trim() || "テストテーマ";
    transcriptText.textContent =
        "本日の授業では、人工知能について説明します。\n" +
        "人工知能は、データを利用して学習する技術です。\n" +
        "今後は、さまざまな分野で活用されると考えられます。";
    summaryText.textContent =
        "人工知能の基本と、今後の活用分野について説明しました。";
    showScreen(transcriptScreen);
});

backToInputButton.addEventListener("click", function () {
    stopTimer();
    showScreen(themeScreen);
});

homeButton.addEventListener("click", function () {
    stopTimer();

    if (sessionPollInterval !== null) {
        clearInterval(sessionPollInterval);
        sessionPollInterval = null;
    }

    themeInput.value = "";
    topicInput.value = "";
    sessionTitle = "";
    sessionTopic = "";
    selectedMode = "";
    testResult = null;
    activeSessionId = null;
    sessionMode = "";
    showScreen(homeScreen);
});
