import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useEffect } from "react";
import Landing from "./pages/Landing.tsx";
import { LoginPage, RegisterPage } from "./pages/AuthPages.tsx";
import { AppShell, DashboardPage } from "./pages/Dashboard.tsx";
import CoursePage from "./pages/CoursePage.tsx";
import AssignmentPage from "./pages/AssignmentPage.tsx";
import ReportPage from "./pages/ReportPage.tsx";
import CorpusPage from "./pages/CorpusPage.tsx";
import SettingsPage from "./pages/SettingsPage.tsx";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/app" element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="courses/:id" element={<CoursePage />} />
          <Route path="assignments/:id" element={<AssignmentPage />} />
          <Route path="submissions/:id" element={<ReportPage />} />
          <Route path="corpus" element={<CorpusPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
