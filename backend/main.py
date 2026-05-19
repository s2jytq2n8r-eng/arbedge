from fastapi import FastAPI, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
from backend.auth import router as auth_router, get_current_user
from backend.billing import router as billing_router
from backend.subscription import get_plan
import os
import requests
import redis
import json
from datetime import datetime, timezone, timedelta

load_dotenv()

app = FastAPI(title="ARB Finder API")

app.include_router(auth_router)
app.include_router(billing_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ODDS_API_KEY = os.getenv("ODDS_API_KEY")

redis_client = redis.Redis(
    host="localhost",
    port=6379,
    decode_responses=True,
)

SPORT_MAP = {
    "nba": "basketball_nba",
    "nfl": "americanfootball_nfl",
    "mlb": "baseball_mlb",
    "nhl": "icehockey_nhl",
    "soccer": "soccer_epl",
    "tennis": "tennis_atp_french_open",
    "mma": "mma_mixed_martial_arts",
}

BOOKMAKER_NAMES = {
    "draftkings": "DraftKings",
    "fanduel": "FanDuel",
    "betmgm": "BetMGM",
    "caesars": "Caesars",
    "pointsbetus": "PointsBet",
    "betrivers": "BetRivers",
    "williamhill_us": "William Hill",
}

BOOKMAKER_LINKS = {
    "DraftKings": "https://sportsbook.draftkings.com/",
    "FanDuel": "https://sportsbook.fanduel.com/",
    "BetMGM": "https://sports.betmgm.com/",
    "Caesars": "https://www.caesars.com/sportsbook-and-casino",
    "PointsBet": "https://pointsbet.com/",
    "BetRivers": "https://www.betrivers.com/",
    "William Hill": "https://www.caesars.com/sportsbook-and-casino",
}


def normalize_text(value):
    if not value:
        return ""

    return (
        str(value)
        .lower()
        .replace(".", "")
        .replace("-", " ")
        .replace("_", " ")
        .replace("&", "and")
        .replace("  ", " ")
        .strip()
    )


def normalize_team_name(name):
    text = normalize_text(name)

    aliases = {
        "la lakers": "los angeles lakers",
        "los angeles lakers": "los angeles lakers",
        "lakers": "los angeles lakers",
        "la clippers": "los angeles clippers",
        "los angeles clippers": "los angeles clippers",
        "clippers": "los angeles clippers",
        "ny knicks": "new york knicks",
        "new york knicks": "new york knicks",
        "knicks": "new york knicks",
        "gs warriors": "golden state warriors",
        "golden state warriors": "golden state warriors",
        "warriors": "golden state warriors",
    }

    return aliases.get(text, text)


def normalize_bookmaker(bookmaker):
    key = bookmaker.get("key", "")
    title = bookmaker.get("title", "")

    if key in BOOKMAKER_NAMES:
        return BOOKMAKER_NAMES[key]

    return title or key


def decimal_to_american(decimal_odds):
    try:
        decimal_odds = float(decimal_odds)
    except (TypeError, ValueError):
        return ""

    if decimal_odds >= 2:
        return f"+{round((decimal_odds - 1) * 100)}"

    return str(round(-100 / (decimal_odds - 1)))


def verify_arb(outcomes):
    if len(outcomes) < 2:
        return None

    odds = []

    for outcome in outcomes:
        try:
            price = float(outcome["odds"])
        except (KeyError, TypeError, ValueError):
            return None

        if price <= 1:
            return None

        odds.append(price)

    implied_sum = sum(1 / price for price in odds)

    if implied_sum >= 1:
        return None

    return {
        "isArb": True,
        "impliedProbabilitySum": round(implied_sum, 6),
        "arbPercent": round((1 - implied_sum) * 100, 3),
    }


def get_optional_user(authorization):
    if not authorization:
        return None

    try:
        return get_current_user(authorization)
    except Exception:
        return None


def get_hour_reset(now_utc):
    next_hour = now_utc.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
    seconds_until_reset = int((next_hour - now_utc).total_seconds())

    return next_hour, max(seconds_until_reset, 60)


def preview_usage(plan, now_utc):
    max_scans = int(plan.get("max_scans_per_hour", 25))
    reset_at, _ = get_hour_reset(now_utc)

    return {
        "allowed": True,
        "scansUsed": 0,
        "scansRemaining": max_scans,
        "maxScansPerHour": max_scans,
        "resetAt": reset_at.isoformat(),
        "redisAvailable": True,
        "counted": False,
    }


def enforce_scan_limit(user_key, tier, plan, now_utc):
    max_scans = int(plan.get("max_scans_per_hour", 25))
    reset_at, ttl_seconds = get_hour_reset(now_utc)

    usage_key = f"scan_usage:{tier}:{user_key}:{now_utc.strftime('%Y%m%d%H')}"

    try:
        scans_used = redis_client.incr(usage_key)

        if scans_used == 1:
            redis_client.expire(usage_key, ttl_seconds)

        scans_remaining = max(max_scans - scans_used, 0)
        allowed = scans_used <= max_scans

        return {
            "allowed": allowed,
            "scansUsed": scans_used,
            "scansRemaining": scans_remaining,
            "maxScansPerHour": max_scans,
            "resetAt": reset_at.isoformat(),
            "redisAvailable": True,
            "counted": True,
        }

    except Exception:
        return {
            "allowed": True,
            "scansUsed": 0,
            "scansRemaining": max_scans,
            "maxScansPerHour": max_scans,
            "resetAt": reset_at.isoformat(),
            "redisAvailable": False,
            "counted": False,
        }


def build_subscription_context(request, authorization, now_utc, count_scan=True):
    user = get_optional_user(authorization)

    if user:
        tier = user.get("tier", "free")
        user_key = user.get("email", "unknown-user")
    else:
        tier = "free"
        client_host = request.client.host if request.client else "guest"
        user_key = f"guest:{client_host}"

    plan = get_plan(tier)

    if count_scan:
        usage = enforce_scan_limit(user_key, tier, plan, now_utc)
    else:
        usage = preview_usage(plan, now_utc)

    return {
        "user": user,
        "tier": tier,
        "plan": plan,
        "usage": usage,
    }


def attach_subscription(payload, subscription_context, cached=False):
    payload["subscription"] = subscription_context["plan"]
    payload["userTier"] = subscription_context["tier"]
    payload["usage"] = subscription_context["usage"]
    payload["cached"] = cached

    return payload


def setup_status():
    return {
        "oddsApiConfigured": bool(ODDS_API_KEY),
        "oddsApiStatus": "connected" if ODDS_API_KEY else "not_connected",
        "oddsApiMessage": (
            "Odds API connected."
            if ODDS_API_KEY
            else "Odds API is not connected yet. Add ODDS_API_KEY later when the app is ready for live data."
        ),
    }


@app.get("/api/arbs")
async def get_arbs(
    request: Request,
    sport: str = "nba",
    authorization: str = Header(default=None),
):
    now_utc = datetime.now(timezone.utc)

    if not ODDS_API_KEY:
        subscription_context = build_subscription_context(
            request=request,
            authorization=authorization,
            now_utc=now_utc,
            count_scan=False,
        )

        return attach_subscription(
            {
                "events": [],
                "alerts": [],
                "source": "Setup",
                "lastUpdated": now_utc.isoformat(),
                "setupRequired": True,
                "message": "Odds API is not connected yet.",
                "setupStatus": setup_status(),
            },
            subscription_context,
            cached=False,
        )

    subscription_context = build_subscription_context(
        request=request,
        authorization=authorization,
        now_utc=now_utc,
        count_scan=True,
    )

    if not subscription_context["usage"]["allowed"]:
        return attach_subscription(
            {
                "events": [],
                "alerts": [],
                "source": "Subscription limit",
                "lastUpdated": now_utc.isoformat(),
                "setupRequired": False,
                "setupStatus": setup_status(),
                "error": (
                    f"Scan limit reached for {subscription_context['tier'].upper()} plan. "
                    f"Limit: {subscription_context['usage']['maxScansPerHour']} scans/hour."
                ),
            },
            subscription_context,
            cached=False,
        )

    cache_key = f"arb_cache:{sport}"

    try:
        cached = redis_client.get(cache_key)

        if cached:
            cached_payload = json.loads(cached)
            cached_payload["setupStatus"] = setup_status()

            return attach_subscription(
                cached_payload,
                subscription_context,
                cached=True,
            )

    except Exception:
        pass

    odds_sport = SPORT_MAP.get(sport, "basketball_nba")

    url = f"https://api.the-odds-api.com/v4/sports/{odds_sport}/odds"

    params = {
        "apiKey": ODDS_API_KEY,
        "regions": "us",
        "markets": "h2h",
        "oddsFormat": "decimal",
        "bookmakers": "draftkings,fanduel,betmgm,caesars,pointsbetus,betrivers,williamhill_us",
    }

    response = requests.get(url, params=params, timeout=20)

    if response.status_code != 200:
        return attach_subscription(
            {
                "events": [],
                "alerts": [],
                "source": "The Odds API",
                "lastUpdated": now_utc.isoformat(),
                "setupRequired": False,
                "setupStatus": setup_status(),
                "error": response.text,
            },
            subscription_context,
            cached=False,
        )

    raw_events = response.json()
    verified_arbs = []
    alerts = []

    STALE_SECONDS = 20

    for event in raw_events:
        home_team = event.get("home_team")
        away_team = event.get("away_team")

        if not home_team or not away_team:
            continue

        normalized_home = normalize_team_name(home_team)
        normalized_away = normalize_team_name(away_team)

        best_home = None
        best_away = None

        for bookmaker in event.get("bookmakers", []):
            book_name = normalize_bookmaker(bookmaker)
            book_link = (
                bookmaker.get("link")
                or bookmaker.get("url")
                or BOOKMAKER_LINKS.get(book_name, "")
            )

            for market in bookmaker.get("markets", []):
                if market.get("key") != "h2h":
                    continue

                last_update = (
                    market.get("last_update")
                    or bookmaker.get("last_update")
                    or event.get("last_update")
                )

                if last_update:
                    try:
                        updated_at = datetime.fromisoformat(
                            last_update.replace("Z", "+00:00")
                        )

                        age = (now_utc - updated_at).total_seconds()

                        if age > STALE_SECONDS:
                            continue

                    except Exception:
                        pass

                for outcome in market.get("outcomes", []):
                    outcome_name = outcome.get("name")
                    price = outcome.get("price")

                    if not outcome_name or not price:
                        continue

                    normalized_outcome = normalize_team_name(outcome_name)

                    if normalized_outcome == normalized_home:
                        if best_home is None or price > best_home["odds"]:
                            best_home = {
                                "label": home_team,
                                "bookmaker": book_name,
                                "odds": price,
                                "americanOdds": decimal_to_american(price),
                                "link": book_link,
                            }

                    if normalized_outcome == normalized_away:
                        if best_away is None or price > best_away["odds"]:
                            best_away = {
                                "label": away_team,
                                "bookmaker": book_name,
                                "odds": price,
                                "americanOdds": decimal_to_american(price),
                                "link": book_link,
                            }

        if not best_home or not best_away:
            continue

        outcomes = [best_home, best_away]
        verification = verify_arb(outcomes)

        if not verification:
            continue

        arb_id = str(event.get("id"))
        alert_key = f"alerted_arb:{arb_id}"

        already_alerted = None

        try:
            already_alerted = redis_client.get(alert_key)
        except Exception:
            already_alerted = None

        if not already_alerted:
            alerts.append({
                "id": arb_id,
                "event": f"{away_team} vs {home_team}",
                "arbPercent": verification["arbPercent"],
                "detectedAt": now_utc.isoformat(),
            })

            try:
                redis_client.setex(alert_key, 300, "1")
            except Exception:
                pass

        verified_arbs.append({
            "id": arb_id,
            "staleProtection": True,
            "maxAgeSeconds": STALE_SECONDS,
            "scannedAt": now_utc.isoformat(),
            "sport": sport.upper(),
            "event": f"{away_team} vs {home_team}",
            "time": event.get("commence_time"),
            "outcomes": outcomes,
            "verified": True,
            "isArb": True,
            "arbPercent": verification["arbPercent"],
            "arbMargin": verification["arbPercent"],
            "impliedProbabilitySum": verification["impliedProbabilitySum"],
        })

    verified_arbs.sort(
        key=lambda item: item.get("arbPercent", 0),
        reverse=True,
    )

    base_payload = {
        "events": verified_arbs,
        "alerts": alerts,
        "source": "The Odds API",
        "lastUpdated": datetime.now(timezone.utc).isoformat(),
        "setupRequired": False,
        "setupStatus": setup_status(),
    }

    try:
        redis_client.setex(
            cache_key,
            15,
            json.dumps(base_payload),
        )
    except Exception:
        pass

    return attach_subscription(
        base_payload,
        subscription_context,
        cached=False,
    )