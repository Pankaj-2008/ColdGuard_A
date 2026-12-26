"use strict";

const BACKEND_URL = "https://coldguard-backend-x2vc.onrender.com";

let chart = null;
let timer = null;
let isStreaming = true;
let mode = "live";
let idx = 0;
let logs = [];
let alertCount = 0;
let lastEmailKey = "normal";

const $ = (id) => document.getElementById(id);

document.querySelectorAll(".tab").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(b => b.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach(c => c.classList.remove("active"));
    btn.classList.add("active");
    $(`tab-${btn.dataset.tab}`).classList.add("active");
    if (btn.dataset.tab === "monitor" && chart) chart.resize();
  });
});

function initChart() {
  const canvas = $("liveChart");
  if (!canvas || typeof Chart === "undefined") return;
  const ctx = canvas.getContext("2d");

  const tempGrad = ctx.createLinearGradient(0, 0, 0, 260);
  tempGrad.addColorStop(0, "rgba(2, 132, 199, 0.22)");
  tempGrad.addColorStop(1, "rgba(2, 132, 199, 0.01)");

  if (chart) chart.destroy();

  chart = new Chart(ctx, {
    type: "line",
    data: {
      labels: [],
      datasets: [
        { label: "Temp (°C)", data: [], borderColor: "#0284c7", backgroundColor: tempGrad, fill: true, tension: 0.35, borderWidth: 2, pointRadius: 3, pointBackgroundColor: "#0284c7" },
        { label: "Vibration (mm/s)", data: [], borderColor: "#7c3aed", tension: 0.35, borderWidth: 2, pointRadius: 3, pointBackgroundColor: "#7c3aed" },
        { label: "Current (A)", data: [], borderColor: "#f59e0b", tension: 0.35, borderWidth: 2, pointRadius: 3, pointBackgroundColor: "#f59e0b" }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          position: "top",
          labels: { color: "#334155", usePointStyle: true, pointStyle: "circle", boxWidth: 8, padding: 14, font: { size: 11, weight: "600" } }
        },
        tooltip: {
          backgroundColor: "#0f172a", titleColor: "#34d399", bodyColor: "#f8fafc",
          padding: 10, cornerRadius: 8
        }
      },
      scales: {
        x: { ticks: { color: "#64748b", maxRotation: 0, maxTicksLimit: 7 }, grid: { display: false } },
        y: { beginAtZero: true, suggestedMax: 12, ticks: { color: "#64748b" }, grid: { color: "#f1f5f9" } }
      }
    }
  });
}

function pushChart(d) {
  if (!chart) return;
  const label = new Date().toLocaleTimeString([], { hour12: false, minute: "2-digit", second: "2-digit" });
  chart.data.labels.push(label);
  chart.data.datasets[0].data.push(Number(d.internal_temp_c));
  chart.data.datasets[1].data.push(Number(d.vibration_rms_mms));
  chart.data.datasets[2].data.push(Number(d.current_amp));

  if (chart.data.labels.length > 18) {
    chart.data.labels.shift();
    chart.data.datasets.forEach(ds => ds.data.shift());
  }
  chart.update();
}

function fallbackModel(d) {
  const doorOpen = String(d.door_status) === "1";
  const vibRisk = Math.min(1, Math.max(0, (d.vibration_rms_mms - 1.4) / 2.2));
  const curRisk = Math.min(1, Math.max(0, (d.current_amp - 1.6) / 1.5));
  const risk = Math.round((vibRisk * 0.55 + curRisk * 0.45) * 100);
  const health = Math.max(5, 100 - risk);

  if (doorOpen && risk < 45) return { key: "door", title: "Door Open Spike", health: health + "%", rul: "Close Door", conf: "97%" };
  if (risk >= 45) return { key: "fault", title: "Early Compressor Wear", health: health + "%", rul: "~3.5 Hrs", conf: "93%" };
  return { key: "normal", title: "Normal Cooling Operation", health: health + "%", rul: "> 24 Hrs", conf: "98%" };
}

async function updateUI(d) {
  let ai = fallbackModel(d);

  try {
    const res = await fetch("http://localhost:5001/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(d)
    });
    if (res.ok) {
      const pred = await res.json();
      const key = pred.condition === "Early Compressor Wear" ? "fault"
                : pred.condition === "Door Open Spike" ? "door" : "normal";
      ai = { key, title: pred.condition, health: pred.health_index, rul: pred.rul, conf: pred.confidence };
      $("mlStatus").textContent = "Connected (Online)";
    }
  } catch {
    $("mlStatus").textContent = "Offline (Using fallback)";
  }

  const pill = $("aiPill");
  pill.innerHTML = `<span class="pill-dot"></span> ${ai.title}`;
  pill.className = "ai-pill " + (ai.key === "normal" ? "normal" : ai.key === "door" ? "warning" : "danger");

  $("healthScore").textContent = ai.health;
  $("rulValue").textContent = ai.rul;
  $("confidenceVal").textContent = ai.conf;

  $("kpiHealth").textContent = ai.health;
  $("kpiHealthSub").textContent = ai.key === "normal" ? "Excellent" : ai.key === "door" ? "Door Open" : "Attention Needed";
  $("kpiRul").textContent = ai.rul;
  $("kpiConf").textContent = ai.conf;

  setBar("Temp", d.internal_temp_c, 15, 8.0, " °C", "blue");
  setBar("Vib", d.vibration_rms_mms, 5, 2.2, " mm/s", "purple");
  setBar("Cur", d.current_amp, 4.5, 2.1, " A", "orange");
  setBar("Snd", d.acoustic_db, 80, 58, " dB", "teal");

  const dOpen = String(d.door_status) === "1";
  $("doorStatusBadge").innerHTML = `Door: <b style="color:${dOpen ? '#d97706' : '#059669'}">${dOpen ? "OPEN" : "CLOSED"}</b>`;

  $("inTemp").value = d.internal_temp_c;
  $("inVib").value = d.vibration_rms_mms;
  $("inCur").value = d.current_amp;
  $("inDoor").value = dOpen ? "1" : "0";

  pushChart(d);

  if (ai.key === "normal") {
    lastEmailKey = "normal";
  } else if (lastEmailKey !== ai.key) {
    lastEmailKey = ai.key;
    alertCount++;
    $("kpiAlerts").textContent = alertCount;
    $("kpiAlertsSub").textContent = ai.title;
    addLog(ai, d);
    if (ai.key === "fault") {
      sendEmail(ai, d);
    }
  }
}

function setBar(name, val, maxVal, limitVal, unit, colorClass) {
  const num = Number(val);
  $(`val${name}`).textContent = (name === "Vib" || name === "Cur" ? num.toFixed(2) : num.toFixed(1)) + unit;
  const pct = Math.min(100, Math.max(0, (num / maxVal) * 100));
  const fill = $(`fill${name}`);
  fill.style.width = pct + "%";
  fill.className = "fill " + (num > limitVal ? "danger" : colorClass);
}

function addLog(ai, d) {
  logs.unshift({ time: new Date().toLocaleTimeString(), title: ai.title, info: `Temp: ${d.internal_temp_c}°C | Vib: ${d.vibration_rms_mms} mm/s`, danger: ai.key === "fault" });
  $("logList").innerHTML = logs.slice(0, 15).map(l => `
    <div class="log-item ${l.danger ? "danger" : ""}">
      <div><strong>${l.title}</strong> — <span style="color:var(--muted)">${l.info}</span></div>
      <span class="mono">${l.time}</span>
    </div>
  `).join("");
}

async function sendEmail(ai, d) {
  $("emailStatus").textContent = "Sending...";
  try {
    const res = await fetch(`${BACKEND_URL}/send-alert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        condition: ai.title,
        temperature: d.internal_temp_c,
        message: `ColdGuard AI detected ${ai.title}.`,
        sensors: { "Health": ai.health, "RUL": ai.rul, "Temp": `${d.internal_temp_c} °C`, "Vibration": `${d.vibration_rms_mms} mm/s` }
      })
    });
    if (!res.ok) throw new Error();
    $("emailStatus").textContent = `Sent (${new Date().toLocaleTimeString()})`;
  } catch {
    $("emailStatus").textContent = "Offline / Waking up...";
    lastEmailKey = "normal";
  }
}

function nextReading() {
  idx++;
  return {
    internal_temp_c: +(4.2 + Math.sin(idx * 0.4) * 0.5).toFixed(1),
    ambient_temp_c: 29,
    vibration_rms_mms: +(1.09 + Math.cos(idx * 0.5) * 0.12).toFixed(2),
    acoustic_db: +(48 + Math.sin(idx * 0.3) * 1.2).toFixed(1),
    current_amp: +(1.6 + Math.cos(idx * 0.4) * 0.12).toFixed(2),
    door_status: "0"
  };
}

function startStream() {
  clearInterval(timer);
  isStreaming = true;
  mode = "live";
  $("modeBadge").textContent = "LIVE";
  $("streamBtn").textContent = "⏸ Pause";
  timer = setInterval(() => {
    if (isStreaming && mode === "live") updateUI(nextReading());
  }, 1800);
}

$("streamBtn").addEventListener("click", () => {
  if (isStreaming) { isStreaming = false; $("streamBtn").textContent = "▶ Resume"; }
  else startStream();
});

document.querySelectorAll(".preset").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".preset").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    mode = "manual";
    $("modeBadge").textContent = "MANUAL";
    const p = btn.dataset.preset;
    if (p === "normal") updateUI({ internal_temp_c: 4.2, ambient_temp_c: 29, vibration_rms_mms: 1.09, acoustic_db: 49, current_amp: 1.65, door_status: "0" });
    if (p === "door") updateUI({ internal_temp_c: 9.2, ambient_temp_c: 30, vibration_rms_mms: 1.15, acoustic_db: 49, current_amp: 1.55, door_status: "1" });
    if (p === "fault") updateUI({ internal_temp_c: 8.8, ambient_temp_c: 30, vibration_rms_mms: 3.45, acoustic_db: 68, current_amp: 2.95, door_status: "0" });
  });
});

["inTemp", "inVib", "inCur", "inDoor"].forEach(id => {
  $(id).addEventListener("input", () => {
    mode = "manual";
    $("modeBadge").textContent = "MANUAL";
    updateUI({
      internal_temp_c: parseFloat($("inTemp").value),
      ambient_temp_c: 29,
      vibration_rms_mms: parseFloat($("inVib").value),
      current_amp: parseFloat($("inCur").value),
      acoustic_db: 48 + parseFloat($("inVib").value) * 5,
      door_status: $("inDoor").value
    });
  });
});

$("clearLogsBtn").addEventListener("click", () => {
  logs = [];
  alertCount = 0;
  $("kpiAlerts").textContent = "0";
  $("kpiAlertsSub").textContent = "No Active Alerts";
  $("logList").innerHTML = `<p class="empty-msg">No anomalies detected yet.</p>`;
});

$("testEmailBtn").addEventListener("click", () => {
  lastEmailKey = "normal";
  sendEmail({ key: "fault", title: "Test Alert — Early Compressor Wear", health: "42%", rul: "~3.5 Hrs" }, { internal_temp_c: 8.8, vibration_rms_mms: 3.45 });
});

initChart();
updateUI(nextReading());
startStream();

// ==========================================
// 5. BACKUP COOLING RELAY (DASHBOARD + MOBILE SYNC)
// ==========================================
let currentRelayOn = false;

function renderRelayButton(isOn, source) {
  currentRelayOn = Boolean(isOn);
  const btn = $("relayToggleBtn");
  if (!btn) return;
  if (currentRelayOn) {
    btn.textContent = "❄️ Relay: ON";
    btn.style.background = "#10b981";
    btn.style.color = "#ffffff";
    btn.style.borderColor = "#059669";
  } else {
    btn.textContent = "❄️ Relay: OFF";
    btn.style.background = "#ffffff";
    btn.style.color = "#047857";
    btn.style.borderColor = "#10b981";
  }
  if (source) btn.title = `Last updated by: ${source}`;
}

async function syncRelayFromServer() {
  try {
    const res = await fetch(`${BACKEND_URL}/relay-status`);
    if (res.ok) {
      const data = await res.json();
      renderRelayButton(data.isOn, data.updatedBy);
    }
  } catch {
    // Render server offline किंवा sleep mode मध्ये असल्यास काही करू नको
  }
}

const relayBtn = $("relayToggleBtn");
if (relayBtn) {
  relayBtn.addEventListener("click", async () => {
    const nextState = !currentRelayOn;
    renderRelayButton(nextState, "Dashboard");
    try {
      await fetch(`${BACKEND_URL}/relay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isOn: nextState, source: "Dashboard" }),
      });
    } catch {
      alert("Render backend offline आहे किंवा सुरू होत आहे (काही सेकंदांनी पुन्हा ट्राय कर).");
    }
  });
}

setInterval(syncRelayFromServer, 2000);
syncRelayFromServer();