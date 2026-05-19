from fastapi import APIRouter, HTTPException, Header, Request
from pydantic import BaseModel
from dotenv import load_dotenv
from backend.auth import get_current_user, load_users, save_users
from datetime import datetime, timezone
import os
import stripe

load_dotenv()

router = APIRouter(prefix="/billing", tags=["billing"])

STRIPE_SECRET_KEY = os.getenv("STRIPE_SECRET_KEY")
STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET")

STRIPE_PRO_PRICE_ID = os.getenv("STRIPE_PRO_PRICE_ID")
STRIPE_ELITE_PRICE_ID = os.getenv("STRIPE_ELITE_PRICE_ID")

FRONTEND_SUCCESS_URL = os.getenv(
    "FRONTEND_SUCCESS_URL",
    "http://localhost:5173?checkout=success",
)

FRONTEND_CANCEL_URL = os.getenv(
    "FRONTEND_CANCEL_URL",
    "http://localhost:5173?checkout=cancelled",
)

if STRIPE_SECRET_KEY:
    stripe.api_key = STRIPE_SECRET_KEY


class CheckoutRequest(BaseModel):
    plan: str


def get_price_id(plan: str):
    plan = plan.lower().strip()

    if plan == "pro":
        return STRIPE_PRO_PRICE_ID

    if plan == "elite":
        return STRIPE_ELITE_PRICE_ID

    return None


def upgrade_user_subscription(email: str, plan: str, stripe_customer_id=None, stripe_subscription_id=None):
    users = load_users()

    email = email.lower().strip()
    plan = plan.lower().strip()

    if email not in users:
        return False

    if plan not in ["pro", "elite"]:
        return False

    users[email]["tier"] = plan
    users[email]["stripeCustomerId"] = stripe_customer_id
    users[email]["stripeSubscriptionId"] = stripe_subscription_id
    users[email]["subscriptionStatus"] = "active"
    users[email]["updatedAt"] = datetime.now(timezone.utc).isoformat()

    save_users(users)

    return True


def downgrade_user_subscription(email: str):
    users = load_users()

    email = email.lower().strip()

    if email not in users:
        return False

    users[email]["tier"] = "free"
    users[email]["subscriptionStatus"] = "cancelled"
    users[email]["updatedAt"] = datetime.now(timezone.utc).isoformat()

    save_users(users)

    return True


@router.post("/create-checkout-session")
async def create_checkout_session(
    data: CheckoutRequest,
    authorization: str = Header(default=None),
):
    if not STRIPE_SECRET_KEY:
        raise HTTPException(
            status_code=500,
            detail="Missing STRIPE_SECRET_KEY in .env file",
        )

    user = get_current_user(authorization)

    plan = data.plan.lower().strip()
    price_id = get_price_id(plan)

    if not price_id:
        raise HTTPException(
            status_code=400,
            detail="Invalid plan or missing Stripe price ID in .env file",
        )

    try:
        session = stripe.checkout.Session.create(
            mode="subscription",
            customer_email=user["email"],
            line_items=[
                {
                    "price": price_id,
                    "quantity": 1,
                }
            ],
            success_url=FRONTEND_SUCCESS_URL + "&session_id={CHECKOUT_SESSION_ID}",
            cancel_url=FRONTEND_CANCEL_URL,
            metadata={
                "email": user["email"],
                "plan": plan,
            },
            subscription_data={
                "metadata": {
                    "email": user["email"],
                    "plan": plan,
                }
            },
        )

        return {
            "checkoutUrl": session.url,
            "sessionId": session.id,
            "plan": plan,
        }

    except Exception as error:
        raise HTTPException(
            status_code=500,
            detail=str(error),
        )


@router.post("/webhook")
async def stripe_webhook(request: Request):
    if not STRIPE_WEBHOOK_SECRET:
        raise HTTPException(
            status_code=500,
            detail="Missing STRIPE_WEBHOOK_SECRET in .env file",
        )

    payload = await request.body()
    signature = request.headers.get("stripe-signature")

    try:
        event = stripe.Webhook.construct_event(
            payload=payload,
            sig_header=signature,
            secret=STRIPE_WEBHOOK_SECRET,
        )

    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="Invalid Stripe payload",
        )

    except stripe.error.SignatureVerificationError:
        raise HTTPException(
            status_code=400,
            detail="Invalid Stripe signature",
        )

    event_type = event.get("type")
    event_data = event.get("data", {}).get("object", {})

    if event_type == "checkout.session.completed":
        email = event_data.get("metadata", {}).get("email")
        plan = event_data.get("metadata", {}).get("plan")

        stripe_customer_id = event_data.get("customer")
        stripe_subscription_id = event_data.get("subscription")

        if email and plan:
            upgraded = upgrade_user_subscription(
                email=email,
                plan=plan,
                stripe_customer_id=stripe_customer_id,
                stripe_subscription_id=stripe_subscription_id,
            )

            return {
                "received": True,
                "event": event_type,
                "upgraded": upgraded,
                "email": email,
                "plan": plan,
            }

    if event_type == "customer.subscription.deleted":
        metadata = event_data.get("metadata", {})
        email = metadata.get("email")

        if email:
            downgraded = downgrade_user_subscription(email)

            return {
                "received": True,
                "event": event_type,
                "downgraded": downgraded,
                "email": email,
            }

    return {
        "received": True,
        "event": event_type,
    }