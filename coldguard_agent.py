import time
from pathlib import Path
import joblib
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.model_selection import train_test_split

DATA_FILE = "coldguard_sensor_data.csv"
MODEL_FILE = "coldguard_agent_model.pkl"
LOG_FILE = "agent_compliance_log.csv"

FEATURES = [
    "internal_temp_c",
    "ambient_temp_c",
    "vibration_rms_mms",
    "acoustic_db",
    "current_amp",
    "door_status",
]

PERSISTENCE_LIMIT = 3

LIMITS = {
    "internal_temp_c": 8.0,
    "vibration_rms_mms": 2.2,
    "acoustic_db": 58.0,
    "current_amp": 2.1,
}


def load_or_train_model():
    if Path(MODEL_FILE).exists():
        artifact = joblib.load(MODEL_FILE)
        print(f"[AGENT] Loaded trained model (Test Accuracy: {artifact['accuracy']}%)")
        return artifact["model"]

    print(f"[AGENT] Training AI Agent from '{DATA_FILE}'...")
    df = pd.read_csv(DATA_FILE)
    X = df[FEATURES]
    y = df["condition"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    model = RandomForestClassifier(n_estimators=120, max_depth=12, random_state=42)
    model.fit(X_train, y_train)

    acc = round(accuracy_score(y_test, model.predict(X_test)) * 100, 2)
    joblib.dump({"model": model, "features": FEATURES, "accuracy": acc}, MODEL_FILE)
    print(f"[AGENT] Model trained & saved! Test Accuracy: {acc}%")
    return model


class ColdGuardAgent:
    def __init__(self, model, persistence_limit=PERSISTENCE_LIMIT):
        self.model = model
        self.persistence_limit = persistence_limit
        self.wear_streak = 0
        self.door_streak = 0
        self.relay_on = False
        self.alert_active = False
        self.logs = []

    def analyze_reasons(self, reading):
        reasons = []
        if reading["internal_temp_c"] > LIMITS["internal_temp_c"]:
            reasons.append(f"High Temp ({reading['internal_temp_c']}°C > {LIMITS['internal_temp_c']}°C)")
        if reading["vibration_rms_mms"] > LIMITS["vibration_rms_mms"]:
            reasons.append(f"High Vibration ({reading['vibration_rms_mms']} mm/s)")
        if reading["acoustic_db"] > LIMITS["acoustic_db"]:
            reasons.append(f"High Noise ({reading['acoustic_db']} dB)")
        if reading["current_amp"] > LIMITS["current_amp"]:
            reasons.append(f"High Current ({reading['current_amp']} A)")
        return ", ".join(reasons) if reasons else "Combined multi-sensor anomaly drift"

    def process_reading(self, reading, timestamp=None):
        ts = timestamp or pd.Timestamp.now().strftime("%Y-%m-%d %H:%M:%S")
        row = pd.DataFrame([{col: reading[col] for col in FEATURES}])

        prediction = self.model.predict(row)[0]
        proba = self.model.predict_proba(row)[0]
        confidence = round(max(proba) * 100, 1)

        if prediction == "Early Compressor Wear":
            self.wear_streak += 1
            self.door_streak = 0
            reason = self.analyze_reasons(reading)

            if self.wear_streak < self.persistence_limit:
                action = f"MONITORING ({self.wear_streak}/{self.persistence_limit}) — Waiting to confirm persistence"
                status = "WARNING (Pending)"
            else:
                self.relay_on = True
                self.alert_active = True
                action = f"CRITICAL ALERT SENT + BACKUP RELAY ON | Reason: {reason}"
                status = "ALERT TRIGGERED"

        elif prediction == "Door Open Spike":
            self.door_streak += 1
            self.wear_streak = 0

            if self.door_streak < self.persistence_limit:
                action = f"Door open ({self.door_streak}/{self.persistence_limit}) — False alarm suppressed"
                status = "DOOR OPEN (Ignored)"
            else:
                action = "REMINDER: Door left open too long! Please close the door."
                status = "DOOR REMINDER"

        else:
            self.wear_streak = 0
            self.door_streak = 0
            self.relay_on = False
            self.alert_active = False
            action = "Safe — Continue monitoring"
            status = "NORMAL"

        event = {
            "timestamp": ts,
            "temp_c": reading["internal_temp_c"],
            "vib_mms": reading["vibration_rms_mms"],
            "current_a": reading["current_amp"],
            "acoustic_db": reading["acoustic_db"],
            "door": "OPEN" if int(reading["door_status"]) == 1 else "CLOSED",
            "ml_prediction": prediction,
            "confidence_%": confidence,
            "streak": self.wear_streak if prediction == "Early Compressor Wear" else self.door_streak,
            "status": status,
            "relay": "ON" if self.relay_on else "OFF",
            "action": action,
        }

        if status in ("ALERT TRIGGERED", "DOOR REMINDER", "WARNING (Pending)"):
            self.logs.append(event)

        return event

    def save_logs(self):
        if self.logs:
            pd.DataFrame(self.logs).to_csv(LOG_FILE, index=False)
            print(f"\n[AGENT] Saved {len(self.logs)} important events to '{LOG_FILE}'.")


def run_dataset_replay(agent, max_rows=50):
    print(f"\n--- Replaying historical sensor stream (Persistence Limit = {PERSISTENCE_LIMIT} readings) ---\n")
    df = pd.read_csv(DATA_FILE)
    fault_idx = df[df["condition"] == "Early Compressor Wear"].index
    start = max(0, fault_idx[0] - 5) if len(fault_idx) > 0 else 0
    sample = df.iloc[start : start + max_rows]

    for _, row in sample.iterrows():
        event = agent.process_reading(row.to_dict(), timestamp=row["timestamp"])
        print(
            f"[{event['timestamp']}] Temp:{event['temp_c']:>5}C | Vib:{event['vib_mms']:>4} | "
            f"Cur:{event['current_a']:>4}A | Door:{event['door']:<6} -> "
            f"{event['status']} | Relay:{event['relay']} | {event['action']}"
        )
        time.sleep(0.15)

    agent.save_logs()


def run_manual_input(agent):
    print("\n--- Manual Sensor Testing Mode (type 'q' to quit) ---")
    while True:
        val = input("\nEnter Internal Temp °C (or 'q' to exit): ").strip()
        if val.lower() == "q":
            break
        try:
            reading = {
                "internal_temp_c": float(val),
                "ambient_temp_c": float(input("Enter Ambient Temp °C (default 29): ") or 29),
                "vibration_rms_mms": float(input("Enter Vibration mm/s (default 1.1): ") or 1.1),
                "acoustic_db": float(input("Enter Acoustic dB (default 48): ") or 48),
                "current_amp": float(input("Enter Current A (default 1.5): ") or 1.5),
                "door_status": int(input("Enter Door Status 0=Closed, 1=Open (default 0): ") or 0),
            }
            event = agent.process_reading(reading)
            print("\n>>> AGENT DECISION:")
            print(f"    ML Prediction : {event['ml_prediction']} ({event['confidence_%']}%)")
            print(f"    Status        : {event['status']} (Streak: {event['streak']}/{PERSISTENCE_LIMIT})")
            print(f"    Backup Relay  : {event['relay']}")
            print(f"    Action/Reason : {event['action']}")
        except ValueError:
            print("Invalid number! Please try again.")

    agent.save_logs()


if __name__ == "__main__":
    model = load_or_train_model()
    agent = ColdGuardAgent(model, persistence_limit=PERSISTENCE_LIMIT)

    print("\nChoose Mode:")
    print("1. Replay from 'coldguard_sensor_data.csv' (Auto Demo)")
    print("2. Enter manual sensor readings step-by-step (Test Persistence)")
    choice = input("Enter 1 or 2: ").strip()

    if choice == "2":
        run_manual_input(agent)
    else:
        run_dataset_replay(agent)