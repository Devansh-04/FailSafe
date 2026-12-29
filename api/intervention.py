def generate_intervention_plan(student_data, top_reasons):
    # Accept a list or a joined string, and strip the "num__" / "cat__" prefixes.
    if isinstance(top_reasons, str):
        top_reasons = top_reasons.replace("|", ",").split(",")
    reasons = {reason.strip().split("__", 1)[-1] for reason in top_reasons}

    absences = student_data.get("absences", 0)
    studytime = student_data.get("studytime", 4)
    failures = student_data.get("failures", 0)
    goout = student_data.get("goout", 0)
    health = student_data.get("health", 5)

    interventions = []

    if absences > 10 or ("absences" in reasons and absences > 0):
        interventions.append("Monitor attendance and contact the student if absences continue.")

    if studytime <= 2:
        interventions.append("Create a weekly study schedule and recommend extra study sessions.")

    if failures > 0:
        interventions.append("Assign academic mentoring because the student has past failures.")

    if goout >= 4 or ("goout" in reasons and goout == 3):
        interventions.append("Discuss time management and reduce non-academic distractions.")

    if "health" in reasons and health <= 2:
        interventions.append("Recommend counselling or health support if needed.")

    if not interventions:
        interventions.append("Schedule a faculty check-in and monitor performance in the next assessment.")

    return interventions