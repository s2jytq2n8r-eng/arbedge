PLANS = {
    "free": {
        "name": "Free",
        "max_scans_per_hour": 25,
        "live_alerts": False,
        "steam_moves": False,
        "priority_speed": False,
    },
    "pro": {
        "name": "Pro",
        "max_scans_per_hour": 500,
        "live_alerts": True,
        "steam_moves": True,
        "priority_speed": False,
    },
    "elite": {
        "name": "Elite",
        "max_scans_per_hour": 5000,
        "live_alerts": True,
        "steam_moves": True,
        "priority_speed": True,
    },
}


def get_plan(plan_name: str):
    return PLANS.get(plan_name, PLANS["free"])