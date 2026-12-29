import os
from datetime import datetime, timezone

from dotenv import load_dotenv
from sqlalchemy import (
    JSON, Column, DateTime, Float, ForeignKey, Integer, String, create_engine
)
from sqlalchemy.orm import declarative_base, sessionmaker

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is not set")

# Hosts give "postgres://" or "postgresql://"; name the psycopg2 driver explicitly
DATABASE_URL = "postgresql+psycopg2://" + DATABASE_URL.split("://", 1)[1]

engine = create_engine(DATABASE_URL, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False)
Base = declarative_base()


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    username = Column(String(50), unique=True, index=True, nullable=False)
    password_hash = Column(String(100), nullable=False)


class Prediction(Base):
    __tablename__ = "predictions"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    student_data = Column(JSON, nullable=False)
    risk_probability = Column(Float, nullable=False)
    risk_label = Column(String(20), nullable=False)
    top_reasons = Column(JSON, nullable=False)
    intervention_plan = Column(JSON, nullable=False)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()