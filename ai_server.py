from pathlib import Path
import joblib
import pandas as pd
from flask import Flask, jsonify, request
from flask_cors import CORS
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.model_selection import train_test_split

app = Flask(__name__)
CORS(app)

DATA_FILE = "coldguard_sensor_data.csv"
MODEL_FILE = "coldguard_agent_model.pkl"

FEATURES = [
    "internal_temp_c",
    "ambient_temp_c",
    "vibration_rms_mms",
    "acoustic_db",
    "current_amp",
    "door_status",
]


def load_or_train():
    if Path(MODEL_FILE).exists():
        artifact = joblib.load(MODEL_FILE)
        return artifact["model"], artifact["accuracy"]

    df = pd.read_csv(DATA_FILE)
    X = df[FEATURES]
    y = df["condition"]

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )

    model = RandomForestClassifier(
        n_estimators=120, max_depth=12, random_state=42
    )
    model.fit(X_train, y_train)

    acc = round(accuracy_score(y_test, model.predict(X_test)) * 100, 2)
    joblib.dump({"model": model, "features": FEATURES, "accuracy": acc}, MODEL_FILE)
    print(f"[AI Server] Model trained & saved! Test Accuracy: {acc}%")
    return model, acc


model, MODEL_ACCURACY = load_or_train()

PERSISTENCE_LIMIT = 3
wear_streak = 0


@app.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "online",
        "model": "Random Forest Classifier",
        "accuracy": f"{MODEL_ACCURACY}%",
        "persistence_limit": PERSISTENCE_LIMIT,
    })


@app.route("/predict", methods=["POST"])
def predict():
    global wear_streak
    data = request.get_json(force=True)

    row = pd.DataFrame([{
        "internal_temp_c": float(data.get("internal_temp_c", 4.5)),
        "ambient_temp_c": float(data.get("ambient_temp_c", 29.0)),
        "vibration_rms_mms": float(data.get("vibration_rms_mms", 1.1)),
        "acoustic_db": float(data.get("acoustic_db", 48.0)),
        "current_amp": float(data.get("current_amp", 1.5)),
        "door_status": int(data.get("door_status", 0)),
    }])

    pred = model.predict(row)[0]
    proba = model.predict_proba(row)[0]
    classes = list(model.classes_)
    confidence = round(max(proba) * 100, 1)

    wear_prob = 0.0
    if "Early Compressor Wear" in classes:
        wear_prob = round(proba[classes.index("Early Compressor Wear")] * 100, 1)

    health_pct = max(5, min(100, round(100 - wear_prob)))

    if pred == "Early Compressor Wear":
        wear_streak += 1
        rul = "~3.5 Hrs" if wear_streak >= PERSISTENCE_LIMIT else "Monitoring..."
    elif pred == "Door Open Spike":
        wear_streak = 0
        rul = "Close Door"
    else:
        wear_streak = 0
        rul = "> 24 Hrs"

    return jsonify({
        "condition": pred,
        "confidence": f"{confidence}%",
        "wear_probability": wear_prob,
        "health_index": f"{health_pct}%",
        "rul": rul,
        "model_accuracy": f"{MODEL_ACCURACY}%",
        "wear_streak": wear_streak,
        "alert_confirmed": wear_streak >= PERSISTENCE_LIMIT,
    })


if __name__ == "__main__":
    print(
        f"ColdGuard Random Forest API running on http://localhost:5001 (Accuracy: {MODEL_ACCURACY}%)"
    )
    app.run(host="0.0.0.0", port=5001, debug=False)