
document.addEventListener("DOMContentLoaded", () => {
    const section = document.getElementById("hardwareSection");
    if (!section) return;

    const empty = section.querySelector(".empty-state");

    if (empty) {
        empty.outerHTML = `
        <div class="hw-dashboard">

            <style>
                .hw-dashboard {
                    display: grid;
                    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
                    gap: 18px;
                    margin-top: 20px;
                }

                .hw-card {
                    background: var(--card-bg, rgba(255,255,255,0.045));
                    border: 1px solid var(--border-color, rgba(255,255,255,0.1));
                    border-radius: 16px;
                    padding: 22px;
                    min-width: 0;
                }

                .hw-card h3 {
                    margin: 0 0 10px;
                    font-size: 18px;
                }

                .hw-card p {
                    color: var(--text-secondary, #aaa);
                    font-size: 13px;
                    line-height: 1.5;
                }

                .hw-card button {
                    border: 0;
                    border-radius: 9px;
                    padding: 10px 15px;
                    cursor: pointer;
                    font-weight: 600;
                    margin: 5px 5px 0 0;
                    background: linear-gradient(135deg, #6366f1, #8b5cf6);
                    color: white;
                }

                .hw-card button:disabled {
                    opacity: .5;
                    cursor: not-allowed;
                }

                .hw-card button.hw-secondary {
                    background: rgba(255,255,255,.10);
                    border: 1px solid rgba(255,255,255,.12);
                }

                .hw-card button.hw-stop {
                    background: linear-gradient(135deg, #dc2626, #ef4444);
                }

                .hw-status {
                    font-weight: 700;
                    margin: 12px 0;
                }

                .hw-message {
                    margin-top: 14px;
                    min-height: 22px;
                    font-size: 13px;
                    color: var(--text-secondary, #aaa);
                }

                .hw-code {
                    font-size: 22px;
                    letter-spacing: 3px;
                    font-weight: 700;
                    margin: 15px 0;
                    overflow-wrap: anywhere;
                }

                .hw-recording-indicator {
                    color: #ef4444;
                    font-weight: 700;
                }
            </style>

            <div class="hw-card">
                <h3>📟 Device</h3>
                <div class="hw-status" id="hwStatus">Checking...</div>
                <p id="hwInfo">Checking ESP32-S3 connection.</p>
                <p id="hwMic">INMP441: unknown</p>

                <button id="hwRefresh">Refresh</button>
                <button id="hwRemove" class="hw-secondary" hidden>
                    Remove device
                </button>
            </div>

            <div class="hw-card">
                <h3>🎤 Microphone</h3>
                <p>INMP441 wireless voice input</p>
                <p>Maximum recording duration: 2 minutes.</p>

                <button id="hwRecord">Record</button>
                <button id="hwStop" class="hw-stop" disabled>
                    Stop recording
                </button>

                <div class="hw-message" id="hwMsg" aria-live="polite">
                    Ready when your ESP32 is online.
                </div>
            </div>

            <div class="hw-card">
                <h3>🔊 Speaker</h3>
                <p>MAX98357A audio output</p>
                <p>Speaker integration will be completed separately.</p>
                <button disabled>Coming soon</button>
            </div>

            <div class="hw-card">
                <h3>🔗 Pairing</h3>
                <p>Connect a new ESP32-S3 to your account.</p>
                <button id="hwPair">Generate code</button>
                <div class="hw-code" id="hwCode">------</div>
                <button id="hwCopy" class="hw-secondary" hidden>
                    Copy code
                </button>
            </div>

        </div>`;
    }

    const el = id => document.getElementById(id);

    const say = message => {
        const target = el("hwMsg");
        if (target) target.textContent = message;
    };

    async function api(path, method = "GET", body) {
        const token = await getAccessToken();

        if (!token) {
            throw new Error("Please sign in again.");
        }

        const options = {
            method,
            headers: {
                "Authorization": "Bearer " + token,
                "Content-Type": "application/json"
            }
        };

        if (body !== undefined) {
            options.body = JSON.stringify(body);
        }

        const response = await fetch(BACKEND_URL + path, options);

        let data;

        try {
            data = await response.json();
        } catch {
            throw new Error("The backend returned an invalid response.");
        }

        if (!response.ok) {
            throw new Error(
                data.detail || data.message || "Backend request failed."
            );
        }

        return data;
    }

    let deviceId = null;
    let recordingActive = false;
    let polling = false;
    let refreshInProgress = false;

    // ================= DEVICE STATUS =================

    async function refresh() {
        if (
            !currentUserId ||
            !section.classList.contains("active") ||
            refreshInProgress
        ) {
            return;
        }

        refreshInProgress = true;

        try {
            const data = await api("/hardware/status");

            const device = data.device;

            deviceId = device ? device.device_id : null;

            const status = data.status || "unknown";

            el("hwStatus").textContent =
                status === "online" ? "🟢 Online" :
                status === "offline" ? "🔴 Offline" :
                "⚪ Not paired";

            el("hwInfo").textContent = device
                ? device.device_name +
                  ", last seen " +
                  (device.last_seen
                    ? new Date(device.last_seen).toLocaleTimeString()
                    : "never")
                : "No device paired.";

            el("hwMic").textContent =
                "INMP441: " +
                (data.components?.microphone?.status || "unknown");

            el("hwRemove").hidden = !device;

        } catch (error) {
            el("hwStatus").textContent = error.message;
        } finally {
            refreshInProgress = false;
        }
    }

    setInterval(refresh, 4000);

    el("hwRefresh").onclick = refresh;

    // ================= REMOVE DEVICE =================

    el("hwRemove").onclick = async () => {
        if (!deviceId) return;

        if (!confirm(
            "Remove this device? You will need to pair it again."
        )) {
            return;
        }

        try {
            await api(
                "/hardware/devices/" + encodeURIComponent(deviceId),
                "DELETE"
            );

            deviceId = null;
            say("Device removed.");
            await refresh();

        } catch (error) {
            say(error.message);
        }
    };

    // ================= PAIRING =================

    el("hwPair").onclick = async () => {
        el("hwPair").disabled = true;

        try {
            const data = await api(
                "/hardware/pairing-code",
                "POST",
                { device_name: "ESP32-S3" }
            );

            el("hwCode").textContent = data.pairing_code;
            el("hwCopy").hidden = false;

        } catch (error) {
            el("hwCode").textContent = error.message;

        } finally {
            el("hwPair").disabled = false;
        }
    };

    el("hwCopy").onclick = async () => {
        try {
            await navigator.clipboard.writeText(
                el("hwCode").textContent
            );

            say("Pairing code copied.");

        } catch {
            say("Could not copy the pairing code.");
        }
    };

    // ================= SAVE VOICE CHAT =================

    async function saveVoiceConversation(job) {
        if (!job.transcript) {
            say("No speech heard. Please try again.");
            return;
        }

        addMessage("user", job.transcript);
        addMessage("assistant", job.reply || "");

        currentMessages.push(
            { role: "user", content: job.transcript },
            { role: "assistant", content: job.reply || "" }
        );

        if (currentConversationId) {
            await updateCloudConversation();
        } else {
            await createConversation(job.transcript);
        }

        say("Voice response received.");
        showSection("chat");
    }

    // ================= RECORD =================

    el("hwRecord").onclick = async () => {
        if (recordingActive || polling) return;

        if (!currentUserId) {
            say("Please sign in first.");
            return;
        }

        recordingActive = true;
        polling = true;

        el("hwRecord").disabled = true;
        el("hwStop").disabled = false;

        let activeDeviceId = null;
        const user = currentUserId;

        try {
            const started = await api("/hardware/record", "POST");

            activeDeviceId = started.device_id;

            if (!activeDeviceId) {
                throw new Error("Backend did not return a device ID.");
            }

            say("Waiting for ESP32 to start recording...");

            const maximumWait = 480;
            let stopWasRequested = false;

            for (let i = 0; i < maximumWait; i++) {
                await new Promise(resolve => setTimeout(resolve, 1000));

                if (currentUserId !== user) return;

                const job = await api(
                    "/hardware/result?device_id=" +
                    encodeURIComponent(activeDeviceId)
                );

                if (job.state === "pending") {
                    say("Waiting for the device...");
                    continue;
                }

                if (job.state === "recording") {
                    say("🔴 Speak now — recording...");
                    continue;
                }

                if (job.state === "stop_requested") {
                    stopWasRequested = true;
                    say("Stopping recording...");
                    continue;
                }

                if (job.state === "uploading") {
                    say("Uploading audio and waiting for transcription...");
                    continue;
                }

                if (job.state === "failed") {
                    throw new Error(
                        job.error || "Recording failed."
                    );
                }

                if (job.state === "cancelled") {
                    say("Recording cancelled.");
                    return;
                }

                if (job.state === "done") {
                    say("Processing completed.");

                    await saveVoiceConversation(job);
                    return;
                }
            }

            say("Timed out waiting for the recording result.");

        } catch (error) {
            say(error.message);

        } finally {
            recordingActive = false;
            polling = false;

            el("hwRecord").disabled = false;
            el("hwStop").disabled = true;
        }
    };

    // ================= STOP =================

    el("hwStop").onclick = async () => {
        if (!recordingActive) return;

        el("hwStop").disabled = true;

        try {
            const result = await api("/hardware/stop", "POST");

            if (result.state === "cancelled") {
                say("Recording request cancelled.");
            } else {
                say("Stop requested. Waiting for audio upload...");
            }

        } catch (error) {
            say(error.message);
            el("hwStop").disabled = false;
        }
    };

    refresh();
});
