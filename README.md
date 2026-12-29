# FailSafe

## Student Risk Prediction & Intervention System

**FailSafe** is a full-stack machine learning application that predicts whether a student is at risk of failing, explains the main reasons, and suggests interventions.

**[Live Demo](https://failsafe-frontend.onrender.com/)** (hosted on Render; the first prediction can take about a minute while the server wakes up)

---

## Features

* Single-student risk prediction with probability and risk label
* SHAP-based top risk factors for single-student predictions
* Batch prediction from a CSV file, with downloadable results
* Rule-based intervention recommendations
* Dashboard with risk distribution, top-risk students, and a high-risk priority list
* User registration and login with JWT authentication
* Prediction history for each user, stored in PostgreSQL
* Guest access: predictions work without an account but are not saved

---

## Machine Learning Model

The model is an **XGBoost** classifier trained on the mathematics data from the UCI Student Performance dataset (395 students).

* **Target:** a student is "at risk" if the final grade (G3) is below 10 out of 20
* **Input:** 30 academic, family, and behavioral features, one-hot encoded into 56 columns
* **Leakage prevention:** the grade columns G1, G2, and G3 are not used as inputs
* **Split:** 316 training and 79 test students, stratified
* **Tuning:** randomized search with 5-fold cross-validation on the training data
* **Decision threshold:** 0.30, chosen to catch more at-risk students

### Results on the test set (79 students)

| Metric | Threshold 0.30 (used by the app) | Threshold 0.50 |
|---|---|---|
| ROC-AUC | 0.747 | 0.747 |
| Recall (at risk) | 76.9% | 38.5% |
| Precision (at risk) | 51.3% | 58.8% |
| F1 score (at risk) | 0.615 | 0.465 |
| Accuracy | 68.4% | 70.9% |

The lower threshold catches more at-risk students but also flags more students who are not at risk.

### Limitations

* The dataset is small, so results can vary between splits and library versions.
* Predictions should support a teacher's judgement, not replace it.

---

## Tech Stack

| Area | Tools |
|---|---|
| Frontend | React, Vite, Axios, Recharts |
| Backend | FastAPI, Uvicorn, Pydantic, SQLAlchemy |
| Machine learning | XGBoost, scikit-learn, SHAP, pandas, NumPy, Joblib |
| Database | PostgreSQL |
| Authentication | JWT (PyJWT), bcrypt |
| Deployment | Render |

---

## Project Structure

```txt
FailSafe/
├── api/
│   ├── __init__.py
│   ├── auth.py            # Password hashing and JWT authentication
│   ├── database.py        # PostgreSQL connection and tables
│   ├── intervention.py    # Rule-based interventions
│   ├── main.py            # API routes and prediction logic
│   └── schemas.py         # Request validation
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
├── models/
│   ├── failsafe_feature_names.pkl
│   ├── failsafe_model.pkl
│   └── failsafe_threshold.pkl
├── notebooks/
│   └── failsafe_ml.ipynb  # Training, tuning, and evaluation
├── test_students.csv      # Sample file for batch prediction
├── requirements.txt
├── LICENSE
└── README.md
```

---

## Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/Devansh-04/FailSafe.git
cd FailSafe
```

### 2. Create and activate a virtual environment

```bash
python -m venv .venv
```

Windows:

```bash
.venv\Scripts\activate
```

macOS / Linux:

```bash
source .venv/bin/activate
```

### 3. Install the backend dependencies

```bash
pip install -r requirements.txt
```

### 4. Create the PostgreSQL database

```sql
CREATE DATABASE failsafe_db;
```

The tables are created automatically when the backend starts.

### 5. Create a `.env` file in the root folder

```txt
DATABASE_URL=postgresql://postgres:your_password@localhost:5432/failsafe_db
SECRET_KEY=your_generated_secret_key
ACCESS_TOKEN_EXPIRE_MINUTES=60
```

Generate a secret key with:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

### 6. Run the backend

```bash
uvicorn api.main:app --reload
```

* API: `http://127.0.0.1:8000`
* Interactive docs: `http://127.0.0.1:8000/docs`

### 7. Run the frontend

In a new terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The frontend uses `http://127.0.0.1:8000` by default. To use another backend, set `VITE_API_URL` in `frontend/.env.local`.

### 8. Retrain the model (optional)

The dataset is not included in this repository. Save the comma-separated file as `data/raw/student-mat.csv`, create a `data/processed/` folder, then install the notebook packages:

```bash
pip install matplotlib seaborn ipykernel
```

Run every cell in `notebooks/failsafe_ml.ipynb` to train the model and save it to `models/`.

---

## API Endpoints

| Method | Endpoint | Login | Purpose |
|---|---|---|---|
| GET | `/` | No | API status |
| GET | `/health` | No | Health check |
| POST | `/register` | No | Create an account |
| POST | `/login` | No | Get a JWT token |
| POST | `/predict` | Optional | Predict one student (saved if logged in) |
| POST | `/predict-csv` | Optional | Predict a CSV file (saved if logged in) |
| POST | `/predict-csv-download` | No | Download predictions as a CSV file |
| GET | `/history` | Yes | View your saved predictions |

For authenticated requests, send the token in this header:

```txt
Authorization: Bearer your_token_here
```

### Example: `POST /predict`

Request:

```json
{
  "school": "GP",
  "sex": "F",
  "age": 17,
  "address": "U",
  "famsize": "GT3",
  "Pstatus": "T",
  "Medu": 2,
  "Fedu": 2,
  "Mjob": "at_home",
  "Fjob": "other",
  "reason": "course",
  "guardian": "mother",
  "traveltime": 2,
  "studytime": 1,
  "failures": 1,
  "schoolsup": "yes",
  "famsup": "yes",
  "paid": "no",
  "activities": "no",
  "nursery": "yes",
  "higher": "yes",
  "internet": "yes",
  "romantic": "no",
  "famrel": 3,
  "freetime": 4,
  "goout": 4,
  "Dalc": 2,
  "Walc": 3,
  "health": 3,
  "absences": 15
}
```

Response format (values are illustrative):

```json
{
  "risk_probability": 0.7,
  "threshold": 0.3,
  "prediction": "At Risk",
  "top_reasons": ["num__failures", "num__goout", "num__famrel"],
  "intervention_plan": [
    "Monitor attendance and contact the student if absences continue.",
    "Create a weekly study schedule and recommend extra study sessions.",
    "Assign academic mentoring because the student has past failures.",
    "Discuss time management and reduce non-academic distractions."
  ]
}
```

For batch prediction, upload a CSV file with the same 30 columns. See `test_students.csv` for an example.

---

## How It Works

```txt
User enters student details or uploads a CSV file
        ↓
React sends the data to the FastAPI backend
        ↓
The XGBoost pipeline predicts the risk probability
        ↓
The 0.30 threshold sets the risk label
        ↓
Risk factors and interventions are generated
        ↓
If the user is logged in, the prediction is saved in PostgreSQL
        ↓
Results appear on the dashboard
```

Single-student predictions use SHAP to find the top risk factors. Batch predictions use simple rules based on failures, absences, study time, going out, and health.

---

## Database Tables

**`users`**

| Column | Description |
|---|---|
| `id` | Primary key |
| `username` | Unique username |
| `password_hash` | Password hashed with bcrypt |

**`predictions`**

| Column | Description |
|---|---|
| `id` | Primary key |
| `user_id` | User who made the prediction |
| `student_data` | The 30 input features (JSON) |
| `risk_probability` | Predicted probability of failing |
| `risk_label` | "At Risk" or "Not At Risk" |
| `top_reasons` | Main risk factors (JSON) |
| `intervention_plan` | Suggested interventions (JSON) |
| `created_at` | Time of the prediction |

---

## Future Improvements

* SHAP explanations for batch predictions
* Readable names for risk factors
* Form fields for all 30 features
* Role-based access for teachers and administrators
* Email alerts for high-risk students
* Training on a larger dataset

---

## License

Released under the [MIT License](LICENSE).

---

## Author

**Devansh Singh**

[![GitHub](https://img.shields.io/badge/GitHub-Devansh--04-181717?logo=github&logoColor=white)](https://github.com/Devansh-04)