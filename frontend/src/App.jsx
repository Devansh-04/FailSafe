import { useState } from "react";
import axios from "axios";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";

const API_BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

// The six fields shown in the single-student form.
const FORM_FIELDS = [
  { name: "age", label: "Age", hint: "15 to 22 years", min: 15, max: 22 },
  {
    name: "studytime",
    label: "Weekly study time",
    hint: "1 = under 2 h, 2 = 2-5 h, 3 = 5-10 h, 4 = over 10 h",
    min: 1,
    max: 4,
  },
  {
    name: "failures",
    label: "Past class failures",
    hint: "0 to 3, or 4 if more than 3",
    min: 0,
    max: 4,
  },
  { name: "absences", label: "Absences", hint: "0 to 93 school absences", min: 0, max: 93 },
  {
    name: "goout",
    label: "Going out with friends",
    hint: "1 = very low, 5 = very high",
    min: 1,
    max: 5,
  },
  {
    name: "health",
    label: "Current health",
    hint: "1 = very bad, 5 = very good",
    min: 1,
    max: 5,
  },
];

const EMPTY_FORM = Object.fromEntries(FORM_FIELDS.map((f) => [f.name, ""]));

// The model needs these too, but the form does not ask for them.
const ASSUMED_VALUES = {
  school: "GP",
  sex: "F",
  address: "U",
  famsize: "GT3",
  Pstatus: "T",
  Medu: 2,
  Fedu: 2,
  Mjob: "at_home",
  Fjob: "other",
  reason: "course",
  guardian: "mother",
  traveltime: 2,
  schoolsup: "yes",
  famsup: "yes",
  paid: "no",
  activities: "no",
  nursery: "yes",
  higher: "yes",
  internet: "yes",
  romantic: "no",
  famrel: 3,
  freetime: 4,
  Dalc: 2,
  Walc: 3,
};

const FEATURE_LABELS = {
  school: "School",
  sex: "Sex",
  age: "Age",
  address: "Home area (U = urban, R = rural)",
  famsize: "Family size",
  Pstatus: "Parents' living status",
  Medu: "Mother's education",
  Fedu: "Father's education",
  Mjob: "Mother's job",
  Fjob: "Father's job",
  reason: "Reason for choosing school",
  guardian: "Guardian",
  traveltime: "Travel time to school",
  studytime: "Weekly study time",
  failures: "Past class failures",
  schoolsup: "Extra school support",
  famsup: "Family study support",
  paid: "Extra paid classes",
  activities: "Extracurricular activities",
  nursery: "Attended nursery school",
  higher: "Wants higher education",
  internet: "Internet at home",
  romantic: "In a relationship",
  famrel: "Family relationship quality",
  freetime: "Free time after school",
  goout: "Going out with friends",
  Dalc: "Weekday alcohol use",
  Walc: "Weekend alcohol use",
  health: "Current health",
  absences: "Absences",
};

const toList = (value, separator) =>
  (Array.isArray(value) ? value : String(value ?? "").split(separator))
    .map((item) => String(item).trim())
    .filter(Boolean);

// "num__goout" -> "goout", "cat__reason_course" -> "reason"
const featureOf = (rawName) => {
  const name = rawName.replace(/^[a-z]+__/, "");
  if (name in FEATURE_LABELS) return name;
  const base = name.split("_")[0];
  return base in FEATURE_LABELS ? base : name;
};

// Shows the student's own value, not the model's column name: the column
// "schoolsup_no" can be a top reason even when the student has schoolsup = yes.
const formatReasons = (rawReasons, student = {}, assumed = {}) => {
  const features = new Set(toList(rawReasons, /[,|]/).map(featureOf));
  return [...features].map((feature) => {
    const label = FEATURE_LABELS[feature] || feature.replace(/_/g, " ");
    const value = student[feature];
    if (value === undefined || value === null || value === "") return label;
    const text = String(value).replace(/_/g, " ");
    return `${label}: ${text}${feature in assumed ? " (assumed)" : ""}`;
  });
};

const formatPlan = (rawPlan) => toList(rawPlan, "|");

function BulletList({ items }) {
  if (items.length === 0) return "-";
  return (
    <ul style={{ margin: "6px 0", paddingLeft: 20, textAlign: "left", lineHeight: 1.5 }}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function App() {
  const [credentials, setCredentials] = useState({ username: "", password: "" });
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [history, setHistory] = useState([]);

  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {};

  const logout = () => {
    localStorage.removeItem("token");
    setToken("");
    setHistory([]);
  };

  const showError = (error, fallback) => {
    console.error(error);
    if (error.response?.status === 401 && token) logout();
    const detail = error.response?.data?.detail;
    alert(typeof detail === "string" ? detail : fallback);
  };

  const login = async () => {
    try {
      const response = await axios.post(`${API_BASE}/login`, credentials);
      localStorage.setItem("token", response.data.access_token);
      setToken(response.data.access_token);
      setCredentials({ username: "", password: "" });
    } catch (error) {
      showError(error, "Login failed.");
    }
  };

  const register = async () => {
    try {
      await axios.post(`${API_BASE}/register`, credentials);
      await login();
    } catch (error) {
      showError(error, "Username needs 3+ characters and password 8+.");
    }
  };

  const loadHistory = async () => {
    try {
      const response = await axios.get(`${API_BASE}/history`, {
        headers: authHeaders,
      });
      setHistory(response.data);
    } catch (error) {
      showError(error, "Could not load history.");
    }
  };

  const [file, setFile] = useState(null);
  const [summary, setSummary] = useState(null);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [singlePrediction, setSinglePrediction] = useState(null);

  const [studentForm, setStudentForm] = useState(EMPTY_FORM);

  const handleFileUpload = async () => {
    if (!file) {
      alert("Please select a CSV file first.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    try {
      setLoading(true);

      const response = await axios.post(`${API_BASE}/predict-csv`, formData, {
        headers: {
          ...authHeaders,
          "Content-Type": "multipart/form-data",
        },
      });

      setSummary({
        total_students: response.data.total_students,
        at_risk_students: response.data.at_risk_students,
        not_at_risk_students: response.data.not_at_risk_students,
      });

      setStudents(response.data.students);
    } catch (error) {
      showError(error, "Error while predicting CSV. Check FastAPI server.");
    } finally {
      setLoading(false);
    }
  };

  const downloadPredictions = async () => {
    if (!file) {
      alert("Please select a CSV file first.");
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    try {
      const response = await axios.post(
        `${API_BASE}/predict-csv-download`,
        formData,
        {
          headers: {
            "Content-Type": "multipart/form-data",
          },
          responseType: "blob",
        }
      );

      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "failsafe_predictions.csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error(error);
      alert("Error while downloading predictions.");
    }
  };

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    // Keep the raw text so the box can be empty; convert to numbers on submit.
    setStudentForm({ ...studentForm, [name]: value });
  };

  const predictSingleStudent = async (e) => {
    e.preventDefault();

    const student = { ...ASSUMED_VALUES };
    FORM_FIELDS.forEach(({ name }) => {
      student[name] = Number(studentForm[name]);
    });

    try {
      const response = await axios.post(`${API_BASE}/predict`, student, {
        headers: authHeaders,
      });
      setSinglePrediction({ ...response.data, student });
    } catch (error) {
      showError(error, "Error while predicting single student. Check FastAPI server.");
    }
  };

  const chartData = summary
    ? [
        { name: "At Risk", value: summary.at_risk_students },
        { name: "Not At Risk", value: summary.not_at_risk_students },
      ]
    : [];

  const topRiskStudents = [...students]
    .sort((a, b) => b.risk_probability - a.risk_probability)
    .slice(0, 10);

  const highRiskStudents = [...students]
    .filter((student) => student.risk_label === "At Risk")
    .sort((a, b) => b.risk_probability - a.risk_probability)
    .slice(0, 5);

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>FAILSAFE</h1>
          <p>Early student failure-risk prediction dashboard</p>
        </div>
        <span className="badge">XGBoost + React + FastAPI</span>
      </header>

      <section className="upload-card">
        <h2>Account</h2>
        <p>Log in to save your predictions. Guests can still try the demo.</p>

        {token ? (
          <div className="upload-row">
            <button onClick={loadHistory}>Show History</button>
            <button className="secondary-btn" onClick={logout}>
              Log Out
            </button>
          </div>
        ) : (
          <div className="form-grid">
            <input
              placeholder="Username"
              value={credentials.username}
              onChange={(e) =>
                setCredentials({ ...credentials, username: e.target.value })
              }
            />
            <input
              type="password"
              placeholder="Password (8+ characters)"
              value={credentials.password}
              onChange={(e) =>
                setCredentials({ ...credentials, password: e.target.value })
              }
            />
            <div className="upload-row">
              <button onClick={login}>Log In</button>
              <button className="secondary-btn" onClick={register}>
                Register
              </button>
            </div>
          </div>
        )}

        {history.length > 0 && (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Age</th>
                  <th>Risk Probability</th>
                  <th>Risk Label</th>
                  <th>Intervention Plan</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item.id}>
                    <td>{new Date(item.created_at).toLocaleString()}</td>
                    <td>{item.student_data.age}</td>
                    <td>{item.risk_probability.toFixed(3)}</td>
                    <td>{item.risk_label}</td>
                    <td>
                      <BulletList items={formatPlan(item.intervention_plan)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="upload-card">
        <h2>Upload Student CSV</h2>
        <p>
          Upload a CSV containing student attendance, academic background, and
          behavioural features.
        </p>

        <div className="upload-row">
          <input
            type="file"
            accept=".csv"
            onChange={(e) => setFile(e.target.files[0])}
          />

          <button onClick={handleFileUpload} disabled={loading}>
            {loading ? "Predicting..." : "Predict Risk"}
          </button>

          <button className="secondary-btn" onClick={downloadPredictions}>
            Download CSV
          </button>
        </div>
      </section>

      <section className="upload-card">
        <h2>Single Student Prediction</h2>
        <p>
          Enter one student's details to get individual failure-risk prediction,
          reasons, and intervention plan.
        </p>

        <form onSubmit={predictSingleStudent}>
          <div className="form-grid">
            {FORM_FIELDS.map(({ name, label, hint, min, max }) => (
              <div key={name}>
                <label
                  htmlFor={name}
                  style={{ display: "block", marginBottom: 6, fontWeight: 600 }}
                >
                  {label}
                </label>
                <input
                  id={name}
                  name={name}
                  type="number"
                  min={min}
                  max={max}
                  required
                  value={studentForm[name]}
                  onChange={handleFormChange}
                  placeholder={`${min} to ${max}`}
                  aria-describedby={`${name}-hint`}
                  style={{ width: "100%", boxSizing: "border-box" }}
                />
                <small
                  id={`${name}-hint`}
                  style={{ display: "block", marginTop: 4, color: "#64748b" }}
                >
                  {hint}
                </small>
              </div>
            ))}
          </div>

          <button type="submit">Predict Single Student</button>
        </form>

        {singlePrediction && (
          <div className="single-result">
            <h3>Prediction Result</h3>

            <p>
              <strong>Risk Probability:</strong>{" "}
              {Number(singlePrediction.risk_probability).toFixed(3)}
            </p>

            <p>
              <strong>Prediction:</strong>{" "}
              <span
                className={
                  singlePrediction.prediction === "At Risk"
                    ? "risk-label danger-label"
                    : "risk-label safe-label"
                }
              >
                {singlePrediction.prediction}
              </span>
            </p>

            <div>
              <strong>Top Reasons:</strong>
              <BulletList
                items={formatReasons(
                  singlePrediction.top_reasons,
                  singlePrediction.student,
                  ASSUMED_VALUES
                )}
              />
            </div>

            <div>
              <strong>Intervention Plan:</strong>
              <BulletList items={formatPlan(singlePrediction.intervention_plan)} />
            </div>
          </div>
        )}
      </section>

      {summary && (
        <>
          <section className="stats-grid">
            <div className="stat-card">
              <p>Total Students</p>
              <h2>{summary.total_students}</h2>
            </div>

            <div className="stat-card danger">
              <p>At Risk</p>
              <h2>{summary.at_risk_students}</h2>
            </div>

            <div className="stat-card safe">
              <p>Not At Risk</p>
              <h2>{summary.not_at_risk_students}</h2>
            </div>
          </section>

          <section className="charts-grid">
            <div className="chart-card">
              <h2>Risk Distribution</h2>

              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    outerRadius={90}
                    label
                  >
                    {chartData.map((entry, index) => (
                      <Cell
                        key={entry.name}
                        fill={index === 0 ? "#ef4444" : "#22c55e"}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div className="chart-card">
              <h2>Top Risk Students</h2>

              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={topRiskStudents}>
                  <XAxis dataKey="age" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="risk_probability" fill="#3b82f6" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="table-card priority-card">
            <h2>High-Risk Priority Students</h2>
            <p className="section-desc">
              These students should be reviewed first by faculty or mentors.
            </p>

            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>Priority</th>
                    <th>Age</th>
                    <th>Study Time</th>
                    <th>Failures</th>
                    <th>Absences</th>
                    <th>Risk Probability</th>
                    <th>Top Reasons</th>
                    <th>Suggested Intervention</th>
                  </tr>
                </thead>

                <tbody>
                  {highRiskStudents.map((student, index) => (
                    <tr key={index}>
                      <td>#{index + 1}</td>
                      <td>{student.age}</td>
                      <td>{student.studytime}</td>
                      <td>{student.failures}</td>
                      <td>{student.absences}</td>
                      <td>{Number(student.risk_probability).toFixed(3)}</td>
                      <td>
                        <BulletList items={formatReasons(student.top_reasons, student)} />
                      </td>
                      <td>
                        <BulletList items={formatPlan(student.intervention_plan)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="table-card">
            <h2>Student Risk Table</h2>

            <div className="table-wrapper">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Age</th>
                    <th>Study Time</th>
                    <th>Failures</th>
                    <th>Absences</th>
                    <th>Risk Probability</th>
                    <th>Risk Label</th>
                    <th>Top Reasons</th>
                    <th>Intervention Plan</th>
                  </tr>
                </thead>

                <tbody>
                  {students.map((student, index) => (
                    <tr key={index}>
                      <td>{index + 1}</td>
                      <td>{student.age}</td>
                      <td>{student.studytime}</td>
                      <td>{student.failures}</td>
                      <td>{student.absences}</td>
                      <td>{Number(student.risk_probability).toFixed(3)}</td>
                      <td>
                        <span
                          className={
                            student.risk_label === "At Risk"
                              ? "risk-label danger-label"
                              : "risk-label safe-label"
                          }
                        >
                          {student.risk_label}
                        </span>
                      </td>
                      <td>
                        <BulletList items={formatReasons(student.top_reasons, student)} />
                      </td>
                      <td>
                        <BulletList items={formatPlan(student.intervention_plan)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default App;