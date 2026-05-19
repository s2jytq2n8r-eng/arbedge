import { useState, useCallback, useEffect, useRef } from "react";


const API_BASE = import.meta.env.VITE_API_BASE || "http://127.0.0.1:8000";
function calcArb(odds) {
  if (!odds || odds.length < 2) {
    return { isArb: false, sum: 1, margin: "0.000" };
  }

  const sum = odds.reduce((a, o) => a + 1 / Number(o), 0);

  return {
    isArb: sum < 1,
    sum,
    margin: ((1 - sum) * 100).toFixed(3),
  };
}

function calcStakes(odds, total) {
  const implied = odds.map(o => 1 / Number(o));
  const sum = implied.reduce((a, b) => a + b, 0);

  return implied.map((imp, i) => ({
    stake: ((imp / sum) * total).toFixed(2),
    payout: (((imp / sum) * total) * Number(odds[i])).toFixed(2),
  }));
}

function getBookmakerLink(bookmaker) {
  const name = String(bookmaker || "").toLowerCase();

  if (name.includes("draftkings")) return "https://sportsbook.draftkings.com/";
  if (name.includes("fanduel")) return "https://sportsbook.fanduel.com/";
  if (name.includes("betmgm")) return "https://sports.betmgm.com/";
  if (name.includes("caesars")) return "https://www.caesars.com/sportsbook-and-casino";
  if (name.includes("pointsbet")) return "https://pointsbet.com/";
  if (name.includes("betrivers")) return "https://www.betrivers.com/";
  if (name.includes("william hill")) return "https://www.caesars.com/sportsbook-and-casino";

  return "https://www.google.com/search?q=" + encodeURIComponent(`${bookmaker} sportsbook`);
}

const SPORTS = [
  { id: "nba", label: "NBA", icon: "🏀" },
  { id: "nfl", label: "NFL", icon: "🏈" },
  { id: "mlb", label: "MLB", icon: "⚾" },
  { id: "nhl", label: "NHL", icon: "🏒" },
  { id: "soccer", label: "Soccer", icon: "⚽" },
  { id: "tennis", label: "Tennis", icon: "🎾" },
  { id: "mma", label: "MMA/UFC", icon: "🥊" },
];

async function fetchLiveOdds(sport, token) {
  const headers = {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}/api/arbs?sport=${sport}`, {
    headers,
  });

  if (!response.ok) {
    throw new Error(`Backend error: ${response.status}`);
  }

  const data = await response.json();

  if (!data || !Array.isArray(data.events)) {
    throw new Error(data?.error || "Invalid backend response");
  }

  return data;
}

async function authRequest(path, body) {
  const response = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.detail || "Authentication failed");
  }

  return data;
}

async function fetchCurrentUser(token) {
  const response = await fetch(`${API_BASE}/auth/me`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.detail || "Could not load user");
  }

  return data.user;
}

async function createCheckoutSession(plan, token) {
  if (!token) {
    throw new Error("Log in before upgrading.");
  }

  const response = await fetch(`${API_BASE}/billing/create-checkout-session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ plan }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data?.detail || "Could not start checkout.");
  }

  if (!data.checkoutUrl) {
    throw new Error("Stripe checkout URL was not returned.");
  }

  window.location.href = data.checkoutUrl;

  return data;
}

function Spinner() {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 16, padding: "48px 0" }}>
      <div
        style={{
          width: 40,
          height: 40,
          border: "3px solid rgba(200,245,66,0.15)",
          borderTop: "3px solid #c8f542",
          borderRadius: "50%",
          animation: "spin 0.8s linear infinite",
        }}
      />
      <div style={{ fontSize: 13, color: "#888", letterSpacing: "0.06em" }}>
        SCANNING LIVE ODDS…
      </div>
    </div>
  );
}

function EventCard({ ev, stake }) {
  const odds = (ev.outcomes || []).map(o => o.odds);
  const arb = calcArb(odds);
  const stakes = arb.isArb ? calcStakes(odds, stake) : null;
  const profit = arb.isArb ? (stake * parseFloat(arb.margin) / 100).toFixed(2) : null;

  return (
    <div
      style={{
        background: arb.isArb ? "rgba(200,245,66,0.04)" : "rgba(255,255,255,0.02)",
        border: `1px solid ${arb.isArb ? "rgba(200,245,66,0.35)" : "rgba(255,255,255,0.07)"}`,
        borderRadius: 12,
        padding: 18,
        position: "relative",
        overflow: "hidden",
      }}
    >
      {arb.isArb && (
        <>
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: 2,
              background: "linear-gradient(90deg, #c8f542, transparent)",
            }}
          />
          <div
            style={{
              position: "absolute",
              top: 8,
              right: 10,
              background: "#c8f542",
              color: "#0a0a0a",
              fontWeight: 800,
              fontSize: 10,
              padding: "3px 10px",
              borderRadius: 4,
              letterSpacing: "0.1em",
            }}
          >
            ⚡ ARB +{arb.margin}%
          </div>
        </>
      )}

      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 12, color: "#666", marginBottom: 4 }}>
          <span
            style={{
              display: "inline-block",
              background: "rgba(255,255,255,0.06)",
              borderRadius: 3,
              padding: "1px 7px",
              fontSize: 10,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              marginRight: 8,
            }}
          >
            {ev.sport}
          </span>
          {ev.time}
        </div>

        <div
          style={{
            fontSize: 17,
            fontWeight: 700,
            color: "#f0ede8",
            fontFamily: "'Syne', sans-serif",
          }}
        >
          {ev.event}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        {(ev.outcomes || []).map((o, i) => {
          const bookLink = o.link || getBookmakerLink(o.bookmaker);

          return (
            <div
              key={`${o.bookmaker}-${o.label}-${i}`}
              style={{
                background: "rgba(0,0,0,0.3)",
                borderRadius: 8,
                padding: 12,
                borderLeft: `3px solid ${arb.isArb ? "#c8f542" : "rgba(255,255,255,0.15)"}`,
              }}
            >
              <div style={{ fontSize: 11, color: "#777", marginBottom: 2 }}>{o.bookmaker}</div>

              <div style={{ fontSize: 13, fontWeight: 600, color: "#ccc", marginBottom: 6 }}>{o.label}</div>

              <div style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
                <span
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    color: arb.isArb ? "#c8f542" : "#f0ede8",
                  }}
                >
                  {typeof o.odds === "number" ? o.odds.toFixed(2) : o.odds}
                </span>

                {o.americanOdds && <span style={{ fontSize: 12, color: "#666" }}>{o.americanOdds}</span>}
              </div>

              <a
                href={bookLink}
                target="_blank"
                rel="noreferrer"
                style={{
                  display: "inline-block",
                  marginTop: 10,
                  fontSize: 11,
                  color: "#c8f542",
                  textDecoration: "none",
                  fontWeight: 800,
                }}
              >
                Open book →
              </a>

              {stakes && (
                <div
                  style={{
                    marginTop: 10,
                    paddingTop: 8,
                    borderTop: "1px solid rgba(255,255,255,0.07)",
                  }}
                >
                  <div style={{ fontSize: 10, color: "#888", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                    Stake
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: "#fff" }}>${stakes[i].stake}</div>
                  <div style={{ fontSize: 11, color: "#c8f542" }}>→ return ${stakes[i].payout}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {arb.isArb && (
        <div
          style={{
            marginTop: 14,
            display: "flex",
            justifyContent: "space-between",
            background: "rgba(200,245,66,0.07)",
            borderRadius: 8,
            padding: "10px 14px",
          }}
        >
          <span style={{ fontSize: 12, color: "#aaa" }}>Guaranteed profit on ${stake} stake</span>
          <span style={{ fontSize: 14, fontWeight: 800, color: "#c8f542" }}>+${profit}</span>
        </div>
      )}
    </div>
  );
}

function AuthModal({
  mode,
  setMode,
  email,
  setEmail,
  password,
  setPassword,
  authError,
  authLoading,
  onSubmit,
  onClose,
}) {
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.72)",
        backdropFilter: "blur(10px)",
        zIndex: 100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 18,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 420,
          background: "#101010",
          border: "1px solid rgba(255,255,255,0.1)",
          borderRadius: 16,
          padding: 22,
          boxShadow: "0 20px 70px rgba(0,0,0,0.45)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div>
            <div style={{ fontFamily: "'Syne', sans-serif", fontSize: 22, fontWeight: 800 }}>
              {mode === "login" ? "Log in" : "Create account"}
            </div>
            <div style={{ marginTop: 4, fontSize: 12, color: "#777" }}>
              Access your ARBEDGE subscription profile.
            </div>
          </div>

          <button
            onClick={onClose}
            style={{
              background: "rgba(255,255,255,0.05)",
              border: "1px solid rgba(255,255,255,0.08)",
              color: "#aaa",
              borderRadius: 8,
              padding: "7px 10px",
              cursor: "pointer",
              fontFamily: "inherit",
            }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={onSubmit}>
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 10, color: "#666", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>
              Email
            </div>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@example.com"
              style={{
                width: "100%",
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 8,
                padding: "11px 12px",
                color: "#f0ede8",
                fontFamily: "inherit",
                outline: "none",
              }}
            />
          </div>

          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 10, color: "#666", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 8 }}>
              Password
            </div>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Password"
              style={{
                width: "100%",
                background: "rgba(255,255,255,0.05)",
                border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 8,
                padding: "11px 12px",
                color: "#f0ede8",
                fontFamily: "inherit",
                outline: "none",
              }}
            />
          </div>

          {authError && (
            <div
              style={{
                background: "rgba(255,80,80,0.08)",
                border: "1px solid rgba(255,80,80,0.22)",
                color: "#ff8d8d",
                borderRadius: 8,
                padding: "10px 12px",
                fontSize: 12,
                marginBottom: 14,
              }}
            >
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={authLoading}
            style={{
              width: "100%",
              background: authLoading ? "rgba(200,245,66,0.35)" : "#c8f542",
              color: "#0a0a0a",
              border: "none",
              borderRadius: 9,
              padding: "12px 14px",
              fontFamily: "inherit",
              fontWeight: 900,
              cursor: authLoading ? "not-allowed" : "pointer",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
            }}
          >
            {authLoading ? "Working…" : mode === "login" ? "Log in" : "Create account"}
          </button>
        </form>

        <div style={{ marginTop: 16, fontSize: 12, color: "#777", textAlign: "center" }}>
          {mode === "login" ? "No account yet?" : "Already have an account?"}{" "}
          <button
            onClick={() => setMode(mode === "login" ? "register" : "login")}
            style={{
              background: "transparent",
              border: "none",
              color: "#c8f542",
              fontFamily: "inherit",
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            {mode === "login" ? "Register" : "Log in"}
          </button>
        </div>
      </div>
    </div>
  );
}

function SetupStatusCard({ setupStatus }) {
  if (!setupStatus || setupStatus.oddsApiConfigured) {
    return null;
  }

  return (
    <div
      style={{
        background: "rgba(255,165,0,0.06)",
        border: "1px solid rgba(255,165,0,0.16)",
        borderRadius: 12,
        padding: "15px 16px",
        marginBottom: 18,
      }}
    >
      <div
        style={{
          fontSize: 10,
          color: "#ffb55c",
          letterSpacing: "0.1em",
          textTransform: "uppercase",
          fontWeight: 900,
          marginBottom: 6,
        }}
      >
        Setup Status
      </div>

      <div
        style={{
          fontSize: 15,
          color: "#f0ede8",
          fontWeight: 800,
          marginBottom: 6,
        }}
      >
        Odds API not connected yet
      </div>

      <div
        style={{
          fontSize: 12,
          color: "#aaa",
          lineHeight: 1.6,
        }}
      >
        {setupStatus.oddsApiMessage ||
          "Live odds are intentionally disabled until you add ODDS_API_KEY later. The app can still be built and tested without live data."}
      </div>
    </div>
  );
}
export default function App() {
  const [sport, setSport] = useState("nba");
  const [stake, setStake] = useState(500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const [events, setEvents] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [meta, setMeta] = useState(null);
  const [lastFetched, setLastFetched] = useState(null);

  const [token, setToken] = useState(() => localStorage.getItem("arbedge_token") || "");
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("arbedge_user") || "null");
    } catch {
      return null;
    }
  });

  const [backendSubscription, setBackendSubscription] = useState(null);
  const [usage, setUsage] = useState(null);
  const [backendTier, setBackendTier] = useState(null);
  const [wasCached, setWasCached] = useState(false);
  const [setupStatus, setSetupStatus] = useState(null);
  const [setupRequired, setSetupRequired] = useState(false);

  const [showAuth, setShowAuth] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [billingLoading, setBillingLoading] = useState(null);
  const [billingError, setBillingError] = useState("");

  const seenAlertsRef = useRef(new Set());

  const saveSession = useCallback((nextToken, nextUser) => {
    setToken(nextToken);
    setUser(nextUser);
    localStorage.setItem("arbedge_token", nextToken);
    localStorage.setItem("arbedge_user", JSON.stringify(nextUser));
  }, []);

  const logout = useCallback(() => {
    setToken("");
    setUser(null);
    setBackendSubscription(null);
    setBackendTier(null);
    localStorage.removeItem("arbedge_token");
    localStorage.removeItem("arbedge_user");
  }, []);

  const loadMe = useCallback(async () => {
    if (!token) return;

    try {
      const currentUser = await fetchCurrentUser(token);
      setUser(currentUser);
      setBackendSubscription(currentUser?.subscription || null);
      setBackendTier(currentUser?.tier || null);
      localStorage.setItem("arbedge_user", JSON.stringify(currentUser));
    } catch {
      logout();
    }
  }, [token, logout]);

  const handleAuthSubmit = useCallback(
    async e => {
      e.preventDefault();
      setAuthError("");
      setAuthLoading(true);

      try {
        const path = authMode === "login" ? "/auth/login" : "/auth/register";

        const data = await authRequest(path, {
          email: authEmail,
          password: authPassword,
        });

        saveSession(data.token, data.user);
        setBackendSubscription(data.user?.subscription || null);
        setBackendTier(data.user?.tier || null);
        setShowAuth(false);
        setAuthEmail("");
        setAuthPassword("");
      } catch (err) {
        setAuthError(err.message || "Authentication failed");
      } finally {
        setAuthLoading(false);
      }
    },
    [authMode, authEmail, authPassword, saveSession]
  );

  const handleUpgrade = useCallback(
    async plan => {
      setBillingError("");

      if (!token) {
        setAuthMode("login");
        setShowAuth(true);
        setBillingError("Log in before upgrading.");
        return;
      }

      setBillingLoading(plan);

      try {
        await createCheckoutSession(plan, token);
      } catch (err) {
        setBillingError(err.message || "Could not start checkout.");
        setBillingLoading(null);
      }
    },
    [token]
  );

  const scan = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const parsed = await fetchLiveOdds(sport, token);

      setEvents(parsed.events || []);
      setMeta({
        source: parsed.source,
        lastUpdated: parsed.lastUpdated,
      });
      setLastFetched(new Date().toLocaleTimeString());

      setBackendSubscription(parsed.subscription || null);
      setUsage(parsed.usage || null);
      setBackendTier(parsed.userTier || null);
      setWasCached(Boolean(parsed.cached));
      setSetupStatus(parsed.setupStatus || null);
      setSetupRequired(Boolean(parsed.setupRequired));

      if (parsed.error) {
        setError(parsed.error);
      }

      const freshAlerts = (parsed.alerts || []).filter(alert => {
        if (!alert?.id) return false;
        if (seenAlertsRef.current.has(alert.id)) return false;

        seenAlertsRef.current.add(alert.id);
        return true;
      });

      if (freshAlerts.length > 0) {
        setAlerts(prev => [...freshAlerts, ...prev].slice(0, 10));

        if ("Notification" in window && Notification.permission === "granted") {
          freshAlerts.forEach(alert => {
            new Notification("⚡ New Arbitrage Opportunity", {
              body: `${alert.event} • +${alert.arbPercent}%`,
            });
          });
        }
      }
    } catch (e) {
      setError(e.message || "Scan failed");
    } finally {
      setLoading(false);
    }
  }, [sport, token]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    scan();

    const interval = setInterval(() => {
      scan();
    }, 15000);

    return () => clearInterval(interval);
  }, [scan]);

  const arbEvents = events.filter(e => e?.outcomes?.length >= 2 && calcArb(e.outcomes.map(o => o.odds)).isArb);

  const totalPotentialProfit = arbEvents.reduce((sum, e) => {
    const arb = calcArb(e.outcomes.map(o => o.odds));
    return sum + stake * parseFloat(arb.margin) / 100;
  }, 0);

  const displayedTier = user?.tier || backendTier || "guest";
  const displayedSubscription = user?.subscription || backendSubscription;

  return (
    <div
      style={{
        minHeight: "100vh",
        background: "#0b0b0b",
        fontFamily: "'DM Mono', 'Courier New', monospace",
        color: "#f0ede8",
      }}
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=DM+Mono:ital,wght@0,400;0,500;1,400&family=Syne:wght@700;800&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:0.4; } }
        @keyframes fadeIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-thumb { background: #2a2a2a; border-radius: 2px; }
        input[type=number]::-webkit-inner-spin-button { opacity: 0.3; }
      `}</style>

      {showAuth && (
        <AuthModal
          mode={authMode}
          setMode={setAuthMode}
          email={authEmail}
          setEmail={setAuthEmail}
          password={authPassword}
          setPassword={setAuthPassword}
          authError={authError}
          authLoading={authLoading}
          onSubmit={handleAuthSubmit}
          onClose={() => setShowAuth(false)}
        />
      )}

      <header
        style={{
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          padding: "14px 24px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "rgba(0,0,0,0.5)",
          backdropFilter: "blur(16px)",
          position: "sticky",
          top: 0,
          zIndex: 20,
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            style={{
              width: 30,
              height: 30,
              background: "#c8f542",
              borderRadius: 6,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 15,
              fontWeight: 800,
            }}
          >
            ⚡
          </div>

          <div>
            <div
              style={{
                fontFamily: "'Syne', sans-serif",
                fontSize: 16,
                fontWeight: 800,
                letterSpacing: "-0.02em",
                lineHeight: 1,
              }}
            >
              ARB<span style={{ color: "#c8f542" }}>EDGE</span>
              <span
                style={{
                  fontSize: 9,
                  background: "rgba(200,245,66,0.15)",
                  color: "#c8f542",
                  borderRadius: 3,
                  padding: "1px 5px",
                  marginLeft: 6,
                  verticalAlign: "middle",
                  letterSpacing: "0.08em",
                }}
              >
                LIVE
              </span>
            </div>
            <div style={{ fontSize: 9, color: "#555", letterSpacing: "0.1em" }}>
              REAL-TIME ARBITRAGE SCANNER
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {lastFetched && <div style={{ fontSize: 11, color: "#555" }}>updated {lastFetched}</div>}

          <div
            style={{
              background: displayedTier === "guest" ? "rgba(255,255,255,0.05)" : "rgba(200,245,66,0.1)",
              color: displayedTier === "guest" ? "#aaa" : "#c8f542",
              border: `1px solid ${displayedTier === "guest" ? "rgba(255,255,255,0.08)" : "rgba(200,245,66,0.25)"}`,
              borderRadius: 7,
              padding: "6px 10px",
              fontSize: 11,
              fontWeight: 800,
              textTransform: "uppercase",
            }}
          >
            {displayedTier}
          </div>

          {user ? (
            <>
              <div style={{ fontSize: 11, color: "#777", maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis" }}>
                {user.email}
              </div>
              <button
                onClick={logout}
                style={{
                  background: "rgba(255,255,255,0.05)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  color: "#aaa",
                  borderRadius: 7,
                  padding: "6px 10px",
                  fontFamily: "inherit",
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                Logout
              </button>
            </>
          ) : (
            <button
              onClick={() => {
                setAuthMode("login");
                setShowAuth(true);
              }}
              style={{
                background: "#c8f542",
                color: "#0a0a0a",
                border: "none",
                borderRadius: 7,
                padding: "7px 12px",
                fontFamily: "inherit",
                fontSize: 11,
                fontWeight: 900,
                cursor: "pointer",
              }}
            >
              Login
            </button>
          )}

          {arbEvents.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                background: "rgba(200,245,66,0.08)",
                borderRadius: 6,
                padding: "5px 10px",
              }}
            >
              <div
                style={{
                  width: 5,
                  height: 5,
                  background: "#c8f542",
                  borderRadius: "50%",
                  animation: "pulse 1.2s infinite",
                }}
              />
              <span style={{ fontSize: 11, color: "#c8f542", fontWeight: 700 }}>{arbEvents.length} ARB</span>
            </div>
          )}
        </div>
      </header>

      <div style={{ maxWidth: 800, margin: "0 auto", padding: "24px 18px" }}>
        <SetupStatusCard setupStatus={setupStatus} />

        <div
          style={{
            background: "rgba(255,255,255,0.025)",
            border: "1px solid rgba(255,255,255,0.07)",
            borderRadius: 14,
            padding: 20,
            marginBottom: 20,
          }}
        >
          <div style={{ marginBottom: 18 }}>
            <div
              style={{
                fontSize: 10,
                color: "#666",
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                marginBottom: 10,
              }}
            >
              Sport
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {SPORTS.map(s => (
                <button
                  key={s.id}
                  onClick={() => setSport(s.id)}
                  style={{
                    background: sport === s.id ? "rgba(200,245,66,0.15)" : "rgba(255,255,255,0.04)",
                    border: `1px solid ${sport === s.id ? "rgba(200,245,66,0.4)" : "rgba(255,255,255,0.08)"}`,
                    borderRadius: 8,
                    padding: "7px 14px",
                    color: sport === s.id ? "#c8f542" : "#888",
                    fontFamily: "inherit",
                    fontSize: 12,
                    fontWeight: sport === s.id ? 700 : 400,
                    cursor: "pointer",
                  }}
                >
                  {s.icon} {s.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: 1 }}>
              <div
                style={{
                  fontSize: 10,
                  color: "#666",
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  marginBottom: 8,
                }}
              >
                Total Stake ($)
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[100, 250, 500, 1000, 2500].map(v => (
                  <button
                    key={v}
                    onClick={() => setStake(v)}
                    style={{
                      background: stake === v ? "#c8f542" : "rgba(255,255,255,0.05)",
                      color: stake === v ? "#0a0a0a" : "#888",
                      border: "none",
                      borderRadius: 6,
                      padding: "6px 12px",
                      fontFamily: "inherit",
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    ${v}
                  </button>
                ))}

                <input
                  type="number"
                  value={stake}
                  onChange={e => setStake(Math.max(1, parseInt(e.target.value, 10) || 100))}
                  style={{
                    background: "rgba(255,255,255,0.05)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 6,
                    color: "#f0ede8",
                    padding: "6px 10px",
                    width: 90,
                    fontSize: 13,
                    fontFamily: "inherit",
                    outline: "none",
                    textAlign: "center",
                  }}
                />
              </div>
            </div>

            <button
              onClick={scan}
              disabled={loading}
              style={{
                background: loading ? "rgba(200,245,66,0.3)" : "#c8f542",
                color: "#0a0a0a",
                border: "none",
                borderRadius: 8,
                padding: "10px 28px",
                fontFamily: "inherit",
                fontWeight: 800,
                fontSize: 13,
                cursor: loading ? "not-allowed" : "pointer",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                whiteSpace: "nowrap",
              }}
            >
              {loading ? "Scanning…" : setupRequired ? "⚡ Check Setup" : "⚡ Scan Live Odds"}
            </button>
          </div>
        </div>

        {displayedSubscription && (
          <div
            style={{
              background: "rgba(200,245,66,0.055)",
              border: "1px solid rgba(200,245,66,0.16)",
              borderRadius: 12,
              padding: "13px 15px",
              marginBottom: 18,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <div>
                <div style={{ fontSize: 10, color: "#c8f542", letterSpacing: "0.1em", textTransform: "uppercase", fontWeight: 900 }}>
                  Subscription
                </div>
                <div style={{ marginTop: 6, fontSize: 14, color: "#f0ede8", fontWeight: 800 }}>
                  {displayedSubscription.name} Plan
                </div>
                <div style={{ marginTop: 5, fontSize: 11, color: "#888", lineHeight: 1.6 }}>
                  Live alerts: {displayedSubscription.live_alerts ? "Yes" : "No"} · Priority speed:{" "}
                  {displayedSubscription.priority_speed ? "Yes" : "No"}
                </div>
              </div>

              {usage && (
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 10, color: "#777", letterSpacing: "0.08em", textTransform: "uppercase" }}>
                    Hourly usage
                  </div>
                  <div style={{ marginTop: 6, fontSize: 15, fontWeight: 900, color: "#f0ede8" }}>
                    {usage.scansRemaining} left
                  </div>
                  <div style={{ marginTop: 5, fontSize: 11, color: "#888" }}>
                    {usage.scansUsed}/{usage.maxScansPerHour} scans used
                  </div>
                </div>
              )}
            </div>

            {usage && (
              <div
                style={{
                  marginTop: 12,
                  height: 7,
                  background: "rgba(255,255,255,0.06)",
                  borderRadius: 999,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, Math.max(0, (usage.scansUsed / usage.maxScansPerHour) * 100))}%`,
                    height: "100%",
                    background: "#c8f542",
                    borderRadius: 999,
                  }}
                />
              </div>
            )}

            <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                onClick={() => handleUpgrade("pro")}
                disabled={billingLoading !== null}
                style={{
                  background: "rgba(200,245,66,0.12)",
                  color: "#c8f542",
                  border: "1px solid rgba(200,245,66,0.3)",
                  borderRadius: 8,
                  padding: "8px 12px",
                  fontFamily: "inherit",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: billingLoading ? "not-allowed" : "pointer",
                }}
              >
                {billingLoading === "pro" ? "Opening…" : "Upgrade Pro"}
              </button>

              <button
                onClick={() => handleUpgrade("elite")}
                disabled={billingLoading !== null}
                style={{
                  background: "#c8f542",
                  color: "#0a0a0a",
                  border: "none",
                  borderRadius: 8,
                  padding: "8px 12px",
                  fontFamily: "inherit",
                  fontSize: 11,
                  fontWeight: 900,
                  cursor: billingLoading ? "not-allowed" : "pointer",
                }}
              >
                {billingLoading === "elite" ? "Opening…" : "Upgrade Elite"}
              </button>
            </div>

            {billingError && (
              <div style={{ marginTop: 10, fontSize: 11, color: "#ff8d8d" }}>
                {billingError}
              </div>
            )}

            <div style={{ marginTop: 8, fontSize: 10, color: "#666" }}>
              Cache: {wasCached ? "served from Redis" : "fresh scan"} · Redis limits:{" "}
              {usage?.redisAvailable === false ? "not enforcing" : usage?.counted === false ? "not counted yet" : "active"}
            </div>
          </div>
        )}

        {error && !setupRequired && (
          <div
            style={{
              background: "rgba(255,80,80,0.07)",
              border: "1px solid rgba(255,80,80,0.2)",
              borderRadius: 10,
              padding: "14px 18px",
              marginBottom: 20,
              fontSize: 13,
              color: "#ff8080",
            }}
          >
            ⚠ {error}
          </div>
        )}

        {loading && <Spinner />}

        {alerts.length > 0 && (
          <div style={{ marginBottom: 18, display: "flex", flexDirection: "column", gap: 10 }}>
            {alerts.map(alert => (
              <div
                key={alert.id}
                style={{
                  background: "rgba(200,245,66,0.08)",
                  border: "1px solid rgba(200,245,66,0.25)",
                  borderRadius: 10,
                  padding: "12px 14px",
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    color: "#c8f542",
                    fontWeight: 800,
                    letterSpacing: "0.08em",
                    marginBottom: 4,
                  }}
                >
                  ⚡ NEW ARB DETECTED
                </div>

                <div style={{ fontSize: 14, color: "#f0ede8", fontWeight: 700 }}>{alert.event}</div>

                <div style={{ marginTop: 4, fontSize: 12, color: "#aaa" }}>Profit Edge: +{alert.arbPercent}%</div>
              </div>
            ))}
          </div>
        )}

        {!loading && events.length > 0 && (
          <div style={{ animation: "fadeIn 0.3s ease" }}>
            <div style={{ display: "flex", gap: 12, marginBottom: 18, flexWrap: "wrap" }}>
              {[
                { label: "Events scanned", value: events.length, color: "#f0ede8" },
                { label: "Arbs found", value: arbEvents.length, color: arbEvents.length > 0 ? "#c8f542" : "#666" },
                {
                  label: "Potential profit",
                  value: `$${totalPotentialProfit.toFixed(2)}`,
                  color: totalPotentialProfit > 0 ? "#c8f542" : "#666",
                },
              ].map(stat => (
                <div
                  key={stat.label}
                  style={{
                    flex: 1,
                    minWidth: 120,
                    background: "rgba(255,255,255,0.03)",
                    border: "1px solid rgba(255,255,255,0.07)",
                    borderRadius: 10,
                    padding: "12px 16px",
                    textAlign: "center",
                  }}
                >
                  <div style={{ fontSize: 22, fontWeight: 800, color: stat.color, fontFamily: "'Syne', sans-serif" }}>
                    {stat.value}
                  </div>
                  <div
                    style={{
                      fontSize: 10,
                      color: "#666",
                      textTransform: "uppercase",
                      letterSpacing: "0.08em",
                      marginTop: 2,
                    }}
                  >
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            {meta?.source && (
              <div style={{ fontSize: 11, color: "#555", marginBottom: 14, fontStyle: "italic" }}>
                📡 {meta.source}
              </div>
            )}

            {arbEvents.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <div
                  style={{
                    fontSize: 10,
                    color: "#c8f542",
                    letterSpacing: "0.1em",
                    textTransform: "uppercase",
                    marginBottom: 10,
                    fontWeight: 700,
                  }}
                >
                  ⚡ Arbitrage Opportunities ({arbEvents.length})
                </div>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {arbEvents.map(ev => (
                    <EventCard key={ev.id} ev={ev} stake={stake} />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!loading && events.length === 0 && !error && !setupRequired && (
          <div style={{ textAlign: "center", padding: "64px 24px", color: "#444" }}>
            <div style={{ fontSize: 40, marginBottom: 16 }}>⚡</div>
            <div
              style={{
                fontFamily: "'Syne', sans-serif",
                fontSize: 18,
                fontWeight: 800,
                color: "#555",
                marginBottom: 8,
              }}
            >
              Ready to scan
            </div>
            <div style={{ fontSize: 13, color: "#444", maxWidth: 320, margin: "0 auto" }}>
              Select a sport and click <strong style={{ color: "#888" }}>Scan Live Odds</strong> to search for
              real-time arbitrage opportunities across major bookmakers.
            </div>
          </div>
        )}

        <div
          style={{
            marginTop: 32,
            padding: "12px 16px",
            background: "rgba(255,165,0,0.05)",
            border: "1px solid rgba(255,165,0,0.12)",
            borderRadius: 8,
          }}
        >
          <div style={{ fontSize: 10, color: "#666", lineHeight: 1.7 }}>
            ⚠ <strong style={{ color: "#888" }}>Disclaimer:</strong> Odds may not reflect exact current bookmaker
            prices — always verify before placing bets. Arbitrage betting may violate bookmaker terms of service. This
            tool is for informational purposes only. Gamble responsibly.
          </div>
        </div>
      </div>
    </div>
  );
}