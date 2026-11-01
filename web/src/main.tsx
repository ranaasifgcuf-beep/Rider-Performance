import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SessionProvider, ToastProvider, useSession } from './app';
import { Layout } from './components/Layout';
import { Loading } from './components/ui';
import { HomePage } from './pages/Home';
import { LoginPage } from './pages/Login';
import { PeoplePage } from './pages/People';
import { PersonPage } from './pages/Person';
import { PayrollPage } from './pages/Payroll';
import { RunPage } from './pages/Run';
import { PayslipPage } from './pages/Payslip';
import './styles.css';

function Gate() {
  const { api, user, setUser } = useSession();
  const [checking, setChecking] = useState(true);

  // Resume an existing session (token in sessionStorage, or demo sign-in).
  useEffect(() => {
    let live = true;
    setChecking(true);
    api.me().then((u) => live && setUser(u)).catch(() => {}).finally(() => live && setChecking(false));
    return () => { live = false; };
  }, [api, setUser]);

  if (checking && !user) return <div className="boot"><Loading label="Starting…" /></div>;
  if (!user) return <LoginPage />;

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="people" element={<PeoplePage />} />
        <Route path="people/:empId" element={<PersonPage />} />
        <Route path="payroll" element={<PayrollPage />} />
        <Route path="payroll/:runId" element={<RunPage />} />
        <Route path="payslip/:lineId" element={<PayslipPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <ToastProvider>
        <SessionProvider>
          <Gate />
        </SessionProvider>
      </ToastProvider>
    </HashRouter>
  </StrictMode>,
);
