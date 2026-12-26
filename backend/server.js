require("dotenv").config();
const express = require("express");
const cors = require("cors");
const nodemailer = require("nodemailer");
const os = require("os");

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 5000;

// 1. Live Relay State (ON / OFF)
let relayState = {
  isOn: false,
  updatedBy: "System (Default)",
  updatedAt: new Date().toLocaleTimeString(),
};

// लॅपटॉपचा Local Wi-Fi IP आपोआप शोधण्यासाठी (मोबाईलवरून उघडण्यासाठी)
function getLocalIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "localhost";
}
const LOCAL_IP = getLocalIP();
const BASE_URL = process.env.PUBLIC_URL || `http://${LOCAL_IP}:${PORT}`;

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

app.get("/health", (req, res) => {
  res.json({ status: "online", service: "ColdGuard Email & Relay Server", relay: relayState });
});

// 2. Get current Relay Status (Dashboard साठी)
app.get("/relay-status", (req, res) => {
  res.json(relayState);
});

// 3. Toggle Relay via POST (Dashboard वरून ON/OFF)
app.post("/relay", (req, res) => {
  const { isOn, source } = req.body;
  relayState = {
    isOn: Boolean(isOn),
    updatedBy: source || "Dashboard",
    updatedAt: new Date().toLocaleTimeString(),
  };
  console.log(`[Relay] Turned ${relayState.isOn ? "ON" : "OFF"} by ${relayState.updatedBy}`);
  res.json({ success: true, relay: relayState });
});

// 4. Mobile Direct Control Page (ईमेलमधील लिंकवरून उघडेल)
app.get("/relay/action", (req, res) => {
  const stateParam = req.query.state;
  if (stateParam === "on" || stateParam === "off") {
    relayState = {
      isOn: stateParam === "on",
      updatedBy: "Mobile Remote",
      updatedAt: new Date().toLocaleTimeString(),
    };
    console.log(`[Relay] Turned ${relayState.isOn ? "ON" : "OFF"} from MOBILE`);
  }

  const color = relayState.isOn ? "#10b981" : "#ef4444";
  const statusText = relayState.isOn ? "ON (Cooling Active)" : "OFF (Standby)";

  res.send(`
    <!DOCTYPE html>
    <html>
    <head>
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>ColdGuard Mobile Remote</title>
      <style>
        body { font-family: Arial, sans-serif; background: #f1f5f9; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 16px; }
        .card { background: #fff; padding: 24px; border-radius: 16px; width: 100%; max-width: 360px; text-align: center; box-shadow: 0 10px 25px rgba(0,0,0,0.08); }
        h2 { margin: 0 0 6px; color: #0f172a; }
        .badge { display: inline-block; padding: 8px 16px; border-radius: 99px; font-weight: bold; color: #fff; background: ${color}; margin: 14px 0; }
        .btn { display: block; width: 100%; padding: 14px; margin: 10px 0; border-radius: 10px; text-decoration: none; font-size: 16px; font-weight: bold; color: #fff; box-sizing: border-box; }
        .btn-on { background: #10b981; }
        .btn-off { background: #ef4444; }
        p { font-size: 12px; color: #64748b; }
      </style>
    </head>
    <body>
      <div class="card">
        <h2>❄️ ColdGuard AI Remote</h2>
        <p>Backup Cooling Relay Control</p>
        <div class="badge">Relay: ${statusText}</div>
        <a class="btn btn-on" href="/relay/action?state=on">🟢 Turn Relay ON</a>
        <a class="btn btn-off" href="/relay/action?state=off">🔴 Turn Relay OFF</a>
        <p>Last updated: ${relayState.updatedAt} (${relayState.updatedBy})</p>
      </div>
    </body>
    </html>
  `);
});

// 5. Send Email WITH Mobile ON/OFF Buttons
app.post("/send-alert", async (req, res) => {
  const { condition, temperature, message, sensors } = req.body;

  const sensorRows = sensors
    ? Object.entries(sensors)
        .map(([k, v]) => `<li><b>${k}:</b> ${v}</li>`)
        .join("")
    : "";

  const mailOptions = {
    from: `"ColdGuard AI" <${process.env.EMAIL_USER}>`,
    to: process.env.ALERT_RECEIVER || process.env.EMAIL_USER,
    subject: `🚨 ColdGuard AI Alert: ${condition || "Anomaly Detected"}`,
    html: `
      <div style="font-family: Arial, sans-serif; padding: 18px; border: 2px solid #0f172a; border-radius: 12px; max-width: 480px;">
        <h2 style="color: #dc2626; margin-top: 0;">ColdGuard AI — Critical Alert</h2>
        <p><b>Condition:</b> ${condition || "Unknown"}</p>
        <p><b>Internal Temperature:</b> ${temperature ?? "N/A"} °C</p>
        <p><b>Details:</b> ${message || "Sustained anomaly detected."}</p>
        ${sensorRows ? `<h3>Sensor Snapshot</h3><ul>${sensorRows}</ul>` : ""}

        <div style="margin: 20px 0; padding: 14px; background: #f8fafc; border-radius: 10px; text-align: center;">
          <p style="margin: 0 0 10px; font-weight: bold; color: #0f172a;">📱 Control Backup Cooling Relay from Mobile:</p>
          <a href="${BASE_URL}/relay/action?state=on" style="display:inline-block; background:#10b981; color:#fff; padding:10px 18px; border-radius:8px; text-decoration:none; font-weight:bold; margin:4px;">🟢 Turn Relay ON</a>
          <a href="${BASE_URL}/relay/action?state=off" style="display:inline-block; background:#ef4444; color:#fff; padding:10px 18px; border-radius:8px; text-decoration:none; font-weight:bold; margin:4px;">🔴 Turn Relay OFF</a>
          <p style="font-size: 11px; color: #64748b; margin-top: 8px;">(Make sure your phone & laptop are on the same Wi-Fi/Hotspot)</p>
        </div>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`[Email Server] Alert sent with mobile relay links for: ${condition}`);
    res.json({ success: true, message: "Email sent successfully", remoteUrl: `${BASE_URL}/relay/action` });
  } catch (err) {
    console.error("Email Error:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`ColdGuard Server running on http://localhost:${PORT}`);
  console.log(`Mobile Remote URL: ${BASE_URL}/relay/action`);
});