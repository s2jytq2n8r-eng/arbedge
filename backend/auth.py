from fastapi import APIRouter, HTTPException, Header
from pydantic import BaseModel
from pathlib import Path
from datetime import datetime, timezone, timedelta
from backend.subscription import get_plan
import json
import os
import hmac
import hashlib
import base64

router = APIRouter(prefix="/auth", tags=["auth"])

USERS_FILE = Path("backend/users.json")
SECRET_KEY = os.getenv("AUTH_SECRET_KEY", "change-this-secret-key")


class RegisterRequest(BaseModel):
    email: str
    password: str


class LoginRequest(BaseModel):
    email: str
    password: str


def load_users():
    if not USERS_FILE.exists():
        return {}

    with USERS_FILE.open("r", encoding="utf-8") as file:
        return json.load(file)


def save_users(users):
    USERS_FILE.parent.mkdir(parents=True, exist_ok=True)

    with USERS_FILE.open("w", encoding="utf-8") as file:
        json.dump(users, file, indent=2)


def hash_password(password):
    salt = os.urandom(16)

    hashed = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        100000,
    )

    return base64.b64encode(salt + hashed).decode("utf-8")


def verify_password(password, stored_hash):
    raw = base64.b64decode(stored_hash.encode("utf-8"))
    salt = raw[:16]
    saved_hash = raw[16:]

    test_hash = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        100000,
    )

    return hmac.compare_digest(saved_hash, test_hash)


def create_token(email):
    expires_at = datetime.now(timezone.utc) + timedelta(days=7)

    payload = {
        "email": email,
        "expiresAt": expires_at.isoformat(),
    }

    payload_json = json.dumps(payload, separators=(",", ":"))
    payload_b64 = base64.urlsafe_b64encode(payload_json.encode()).decode()

    signature = hmac.new(
        SECRET_KEY.encode(),
        payload_b64.encode(),
        hashlib.sha256,
    ).hexdigest()

    return f"{payload_b64}.{signature}"


def verify_token(token):
    try:
        payload_b64, signature = token.split(".", 1)

        expected_signature = hmac.new(
            SECRET_KEY.encode(),
            payload_b64.encode(),
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(signature, expected_signature):
            return None

        payload_json = base64.urlsafe_b64decode(payload_b64.encode()).decode()
        payload = json.loads(payload_json)

        expires_at = datetime.fromisoformat(payload["expiresAt"])

        if datetime.now(timezone.utc) > expires_at:
            return None

        return payload

    except Exception:
        return None


def public_user(user):
    tier = user.get("tier", "free")
    plan = get_plan(tier)

    return {
        "email": user["email"],
        "tier": tier,
        "subscription": plan,
    }


def get_current_user(authorization):
    if not authorization:
        raise HTTPException(status_code=401, detail="Missing auth token")

    token = authorization.replace("Bearer ", "").strip()
    payload = verify_token(token)

    if not payload:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    users = load_users()
    user = users.get(payload["email"])

    if not user:
        raise HTTPException(status_code=401, detail="User not found")

    return user


@router.post("/register")
async def register(data: RegisterRequest):
    email = data.email.lower().strip()

    if not email or not data.password:
        raise HTTPException(status_code=400, detail="Email and password are required")

    users = load_users()

    if email in users:
        raise HTTPException(status_code=400, detail="User already exists")

    users[email] = {
        "email": email,
        "passwordHash": hash_password(data.password),
        "tier": "free",
        "createdAt": datetime.now(timezone.utc).isoformat(),
    }

    save_users(users)

    token = create_token(email)

    return {
        "token": token,
        "user": public_user(users[email]),
    }


@router.post("/login")
async def login(data: LoginRequest):
    email = data.email.lower().strip()

    users = load_users()
    user = users.get(email)

    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if not verify_password(data.password, user["passwordHash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    token = create_token(email)

    return {
        "token": token,
        "user": public_user(user),
    }


@router.get("/me")
async def me(authorization: str = Header(default=None)):
    user = get_current_user(authorization)

    return {
        "user": public_user(user),
    }