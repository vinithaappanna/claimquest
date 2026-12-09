import React from "react";
import { Navigate, NavLink, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth";
import LoginPage from "./pages/Login";
import DashboardPage from "./pages/Dashboard";
import ClaimsExplorerPage from "./pages/ClaimsExplorer";
import ClaimDetailPage from "./pages/ClaimDetail";
import DenialsPage from "./pages/Denials";
import AuditPage from "./pages/Audit";
import DigestPage from "./pages/Digest";
import PayersPage from "./pages/Payers";
import RiskPage from "./pages/Risk";
import SimulatorPage from "./pages/Simulator";
import AssistantPage from "./pages/Assistant";
import InsightsPage from "./pages/Insights";
import { Loading } from "./components/ui";

const NAV = [
  { to: "/", label: "Dashboard", icon: "◧" },
  { to: "/claims", label: "Claims Explorer", icon: "☰" },
  { to: "/denials", label: "Denial Analytics", icon: "◔" },
  { to: "/payers", label: "Payer Scorecard", icon: "▤" },
  { to: "/digest", label: "Digest Preview", icon: "✉" },
  { to: "/risk", label: "Risk Predictions", icon: "◮" },
  { to: "/simulator", label: "What-If Simulator", icon: "⚙" },
  { to: "/assistant", label: "AI Assistant", icon: "✦" },
  { to: "/insights", label: "Product Insights", icon: "◈" },
];

function Shell({ children }: { children: React.ReactNode }) {
  const { user, role, logout } = useAuth();
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <h1>ClaimQuest</h1>
          <span>Claims intelligence · synthetic data</span>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === "/"} className={({ isActive }) => (isActive ? "active" : "")}>
              <span className="nav-icon">{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
          {role === "analyst" && (
            <NavLink to="/audit" className={({ isActive }) => (isActive ? "active" : "")}>
              <span className="nav-icon">☷</span>
              Audit Log
            </NavLink>
          )}
        </nav>
        <div className="sidebar-foot">
          Signed in as <strong>{user}</strong>{role && <span className="role-chip"> ({role})</span>}
          <button className="btn btn-secondary" onClick={logout}>
            Sign out
          </button>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

export default function App() {
  const { user, role, loading } = useAuth();
  if (loading) return <Loading label="Checking session..." />;
  if (!user)
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/claims" element={<ClaimsExplorerPage />} />
        <Route path="/claims/:claimNumber" element={<ClaimDetailPage />} />
        <Route path="/denials" element={<DenialsPage />} />
        <Route path="/audit" element={role === "analyst" ? <AuditPage /> : <Navigate to="/" replace />} />
        <Route path="/digest" element={<DigestPage />} />
        <Route path="/payers" element={<PayersPage />} />
        <Route path="/risk" element={<RiskPage />} />
        <Route path="/simulator" element={<SimulatorPage />} />
        <Route path="/assistant" element={<AssistantPage />} />
        <Route path="/insights" element={<InsightsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
