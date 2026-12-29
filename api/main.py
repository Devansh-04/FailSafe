import os
import io
import logging
from pathlib import Path

import joblib
import pandas as pd
import shap

from fastapi import Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware

from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from .auth import (
    create_token, get_current_user, get_optional_user,
    hash_password, verify_password
)
from .database import Base, Prediction, User, engine, get_db
from .schemas import StudentInput, UserCredentials
from .intervention import generate_intervention_plan


# ============================================================
# APP CONFIGURATION
# ============================================================

app = FastAPI(
    title="FAILSAFE API",
    description="Student failure-risk prediction API using XGBoost and SHAP",
    version="1.0"
)


# ============================================================
# CORS CONFIGURATION
# ============================================================


# One or more frontend addresses, separated by commas
FRONTEND_URLS = [
    url.strip().rstrip("/")
    for url in os.getenv("FRONTEND_URL", "http://localhost:5173").split(",")
    if url.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        *FRONTEND_URLS,
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ============================================================
# MODEL LOADING
# ============================================================


BASE_DIR = Path(__file__).resolve().parent.parent
MODEL_DIR = BASE_DIR / "models"

MODEL_PATH = MODEL_DIR / "failsafe_model.pkl"
THRESHOLD_PATH = MODEL_DIR / "failsafe_threshold.pkl"


# Load trained model and threshold
model = joblib.load(MODEL_PATH)
threshold = joblib.load(THRESHOLD_PATH)

preprocessor = model.named_steps["preprocessor"]
explainer = shap.TreeExplainer(model.named_steps["model"])


# ============================================================
# TOP REASONS (SHAP)
# ============================================================

def original_feature(column, input_columns):
    """Map "num__goout" to "goout" and "cat__schoolsup_no" to "schoolsup"."""
    name = column.split("__", 1)[-1]
    if name in input_columns:
        return name
    matches = [c for c in input_columns if name.startswith(f"{c}_")]
    return max(matches, key=len) if matches else name


def get_top_reasons(df, limit=5):
    """For each row, list the inputs that raise the predicted risk the most."""
    processed = preprocessor.transform(df)
    if hasattr(processed, "toarray"):
        processed = processed.toarray()

    columns = preprocessor.get_feature_names_out()
    shap_values = explainer.shap_values(pd.DataFrame(processed, columns=columns))
    if isinstance(shap_values, list):
        shap_values = shap_values[1]

    # One-hot columns such as schoolsup_yes and schoolsup_no describe a single
    # input, so add their SHAP values together before ranking.
    input_columns = list(preprocessor.feature_names_in_)
    features = [original_feature(c, input_columns) for c in columns]
    impact = pd.DataFrame(shap_values, columns=features).T.groupby(level=0).sum().T

    reasons = []
    for _, row in impact.iterrows():
        top = row[row > 0].sort_values(ascending=False).head(limit)
        reasons.append(top.index.tolist() or ["General academic monitoring"])
    return reasons


# Create the PostgreSQL tables if they do not exist yet. If the database is
# unreachable, still start so that guest predictions work.
try:
    Base.metadata.create_all(bind=engine)
except OperationalError:
    logging.getLogger("uvicorn.error").exception(
        "Database unavailable: login, register and history will not work"
    )


@app.post("/register", status_code=201)
def register(data: UserCredentials, db: Session = Depends(get_db)):
    db.add(User(
        username=data.username,
        password_hash=hash_password(data.password)
    ))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username already taken")
    return {"message": "User registered successfully"}


@app.post("/login")
def login(data: UserCredentials, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == data.username).first()
    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Wrong username or password")
    return {"access_token": create_token(user.id), "token_type": "bearer"}


@app.get("/history")
def history(
    limit: int = 50,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    rows = (
        db.query(Prediction)
        .filter(Prediction.user_id == user.id)
        .order_by(Prediction.id.desc())
        .limit(max(1, min(limit, 200)))
        .all()
    )
    return [
        {
            "id": row.id,
            "student_data": row.student_data,
            "risk_probability": row.risk_probability,
            "risk_label": row.risk_label,
            "top_reasons": row.top_reasons,
            "intervention_plan": row.intervention_plan,
            "created_at": row.created_at
        }
        for row in rows
    ]

# ============================================================
# ROOT ENDPOINT
# ============================================================

@app.get("/")
def home():
    return {
        "message": "FAILSAFE API is running",
        "status": "ok"
    }


# ============================================================
# HEALTH CHECK
# ============================================================

@app.get("/health")
def health_check():
    return {
        "status": "healthy"
    }


# ============================================================
# SINGLE STUDENT PREDICTION
# ============================================================

@app.post("/predict")
def predict_student_risk(
    student: StudentInput,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db)
):

    student_dict = student.dict()

    input_df = pd.DataFrame([student_dict])

    # --------------------------------------------------------
    # Prediction
    # --------------------------------------------------------

    risk_probability = model.predict_proba(input_df)[0][1]

    prediction = int(risk_probability >= threshold)

    # --------------------------------------------------------
    # SHAP explanation
    # --------------------------------------------------------

    top_reasons = get_top_reasons(input_df)[0]

    # --------------------------------------------------------
    # Intervention recommendations
    # --------------------------------------------------------

    interventions = generate_intervention_plan(
        student_dict,
        top_reasons
    )

    # --------------------------------------------------------
    # Response
    # --------------------------------------------------------

    if user is not None:
        db.add(Prediction(
            user_id=user.id,
            student_data=student_dict,
            risk_probability=float(risk_probability),
            risk_label="At Risk" if prediction == 1 else "Not At Risk",
            top_reasons=top_reasons,
            intervention_plan=interventions
        ))
        db.commit()
    return {
        "risk_probability": round(float(risk_probability), 3),
        "threshold": float(threshold),
        "prediction": (
            "At Risk"
            if prediction == 1
            else "Not At Risk"
        ),
        "top_reasons": top_reasons,
        "intervention_plan": interventions
    }


# ============================================================
# CSV PREDICTION
# ============================================================

@app.post("/predict-csv")
def predict_csv(
    file: UploadFile = File(...),
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db)
):

    df = pd.read_csv(file.file)

    # --------------------------------------------------------
    # Predictions
    # --------------------------------------------------------

    probabilities = model.predict_proba(df)[:, 1]

    predictions = (
        probabilities >= threshold
    ).astype(int)

    results = df.copy()

    results["risk_probability"] = probabilities

    results["predicted_fail_risk"] = predictions

    results["risk_label"] = results[
        "predicted_fail_risk"
    ].map({
        0: "Not At Risk",
        1: "At Risk"
    })

    # --------------------------------------------------------
    # Generate reasons + interventions
    # --------------------------------------------------------

    top_reasons_list = get_top_reasons(df)

    intervention_list = [
        generate_intervention_plan(student, reasons)
        for student, reasons in zip(df.to_dict(orient="records"), top_reasons_list)
    ]

    results["top_reasons"] = [", ".join(reasons) for reasons in top_reasons_list]

    results["intervention_plan"] = [" | ".join(plan) for plan in intervention_list]

    # --------------------------------------------------------
    # Response
    # --------------------------------------------------------
    if user is not None:
        students = df.to_dict(orient="records")
        db.add_all([
            Prediction(
                user_id=user.id,
                student_data=students[i],
                risk_probability=float(probabilities[i]),
                risk_label="At Risk" if predictions[i] == 1 else "Not At Risk",
                top_reasons=top_reasons_list[i],
                intervention_plan=intervention_list[i]
            )
            for i in range(len(students))
        ])
        db.commit()
    return {
        "total_students": len(results),

        "at_risk_students": int(
            results["predicted_fail_risk"].sum()
        ),

        "not_at_risk_students": int(
            (results["predicted_fail_risk"] == 0).sum()
        ),

        "students": results.to_dict(
            orient="records"
        )
    }


# ============================================================
# CSV PREDICTION + DOWNLOAD
# ============================================================

@app.post("/predict-csv-download")
def predict_csv_download(
    file: UploadFile = File(...)
):

    df = pd.read_csv(file.file)

    # --------------------------------------------------------
    # Predictions
    # --------------------------------------------------------

    probabilities = model.predict_proba(df)[:, 1]

    predictions = (
        probabilities >= threshold
    ).astype(int)

    results = df.copy()

    results["risk_probability"] = probabilities

    results["predicted_fail_risk"] = predictions

    results["risk_label"] = results[
        "predicted_fail_risk"
    ].map({
        0: "Not At Risk",
        1: "At Risk"
    })

    # --------------------------------------------------------
    # Generate reasons + interventions
    # --------------------------------------------------------

    top_reasons_list = get_top_reasons(df)

    intervention_list = [
        generate_intervention_plan(student, reasons)
        for student, reasons in zip(df.to_dict(orient="records"), top_reasons_list)
    ]

    results["top_reasons"] = [
        ", ".join(
            f"{name}={student[name]}" if name in student else name
            for name in reasons
        )
        for student, reasons in zip(df.to_dict(orient="records"), top_reasons_list)
    ]

    results["intervention_plan"] = [" | ".join(plan) for plan in intervention_list]

    # --------------------------------------------------------
    # Convert dataframe to CSV
    # --------------------------------------------------------

    stream = io.StringIO()

    results.to_csv(
        stream,
        index=False
    )

    stream.seek(0)

    response = StreamingResponse(
        iter([stream.getvalue()]),
        media_type="text/csv"
    )

    response.headers[
        "Content-Disposition"
    ] = (
        "attachment; "
        "filename=failsafe_predictions.csv"
    )

    return response