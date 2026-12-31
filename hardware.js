document.addEventListener("DOMContentLoaded", () => {
    const empty = document.querySelector("#hardwareSection .empty-state");
    if (empty) empty.outerHTML = `
        <div class="hw-grid">
            <div class="hw-card">
                <h3>📟 Device</h3>
                <p id="hwStatus">Checking...</p>
                <p id="hwInfo"></p>
                <button id="hwRefresh" class="hw-alt">Refresh</button>
                <button id="hwRemove" class="hw-alt" hidden>Remove device</button>
            </div>
            <div class="hw-card">
                <h3>🎤 Microphone</h3>
                <p id="hwMic">INMP441 voice input</p>
                <p id="hwMsg">Click record and wait for "Speak now".</p>
                <button id="hwRecord" class="hw-main">Record</button>
            </div>
            <div class="hw-card">
                <h3>🔊 Speaker</h3>
                <p>MAX98357A voice output</p>
                <p>Coming soon</p>
                <button class="hw-alt" disabled>Test speaker</button>
            </div>
            <div class="hw-card">
                <h3>🔗 Pairing</h3>
                <p>Connect a new ESP32-S3. The code lasts 10 minutes.</p>
                <p id="hwCode"></p>
                <button id="hwPair" class="hw-main">Generate code</button>
                <button id="hwCopy" class="hw-alt" hidden>Copy</button>
            </div>
        </div>`;
    document.head.insertAdjacentHTML("beforeend", `<style>
        .hw-grid { width: 100%; max-width: 1000px; margin: 0 auto; display: grid; gap: 14px;
                   grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
        .hw-card { background: #15151a; border: 1px solid #292930; border-radius: 12px; padding: 18px; }
        .hw-card:hover { border-color: rgba(0, 229, 255, 0.45); }
        .hw-card h3 { font-size: 16px; margin-bottom: 8px; }
        .hw-card p { color: #92929c; font-size: 13px; line-height: 1.6; margin-bottom: 8px; }
        .hw-card button { padding: 10px 16px; border-radius: 9px; font-weight: 600; cursor: pointer; margin-right: 6px; }
        .hw-main { border: none; color: #06110d; background: linear-gradient(135deg, #00e5ff, #39ff8c); }
        .hw-alt { border: 1px solid #35353e; color: #dddde3; background: #202027; }
        .hw-card button:disabled { opacity: 0.45; cursor: not-allowed; }
        #hwStatus { color: #39ff8c; font-weight: 700; }
        #hwCode { color: #00e5ff; user-select: all; word-break: break-all; }
    </style>`);

    const el = id => document.getElementById(id);
    const say = text => el("hwMsg").textContent = text;

    async function api(path, method = "GET", body) {
        const token = await getAccessToken();
        const res = await fetch(BACKEND_URL + path, {
            method,
            headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
            body: body && JSON.stringify(body)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Request failed");
        return data;
    }

    let deviceId = null;

    async function refresh() {
        if (!currentUserId || !el("hardwareSection").classList.contains("active")) return;
        try {
            const data = await api("/hardware/status");
            const device = data.device;
            deviceId = device ? device.device_id : null;
            el("hwStatus").textContent = data.status === "online" ? "🟢 Online" : data.status === "offline" ? "🔴 Offline" : "⚪ Not paired";
            el("hwStatus").style.color = data.status === "online" ? "#39ff8c" : data.status === "offline" ? "#ff7474" : "#92929c";
            el("hwInfo").textContent = device
                ? device.device_name + ", last seen " + (device.last_seen ? new Date(device.last_seen).toLocaleTimeString() : "never")
                : "No device paired.";
            el("hwMic").textContent = "INMP441: " + (data.components.microphone?.status || "unknown");
            el("hwRemove").hidden = !device;
        } catch (e) { el("hwStatus").textContent = e.message; }
    }
    setInterval(refresh, 4000);
    el("hwRefresh").onclick = refresh;

    el("hwRemove").onclick = async () => {
        if (!confirm("Remove this device? You will need to pair it again.")) return;
        try { await api("/hardware/devices/" + deviceId, "DELETE"); refresh(); }
        catch (e) { say(e.message); }
    };

    el("hwPair").onclick = async () => {
        try {
            const data = await api("/hardware/pairing-code", "POST", { device_name: "ESP32-S3" });
            el("hwCode").textContent = data.pairing_code;
            el("hwCopy").hidden = false;
        } catch (e) { el("hwCode").textContent = e.message; }
    };
    el("hwCopy").onclick = () => navigator.clipboard.writeText(el("hwCode").textContent);

    el("hwRecord").onclick = async () => {
        el("hwRecord").disabled = true;
        const user = currentUserId;
        try {
            const { device_id } = await api("/hardware/record", "POST");
            say("Get ready...");
            for (let i = 0; i < 420; i++) {
                await new Promise(r => setTimeout(r, 1000));
                const job = await api("/hardware/result?device_id=" + device_id);
                if (currentUserId !== user) return;
                if (job.state === "recording") say("Speak now");
                if (job.state !== "done") continue;
                if (!job.transcript) return say("No speech heard. Try again.");
                addMessage("user", job.transcript);
                addMessage("assistant", job.reply);
                currentMessages.push(
                    { role: "user", content: job.transcript },
                    { role: "assistant", content: job.reply });
                if (currentConversationId) await updateCloudConversation();
                else await createConversation(job.transcript);
                say("Done");
                showSection("chat");
                return;
            }
            say("No response from the device.");
        } catch (e) {
            say(e.message);
        } finally {
            el("hwRecord").disabled = false;
        }
    };
});
