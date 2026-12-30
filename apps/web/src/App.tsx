// Routes by role: officers/supervisors get the officer app, supervisors/managers/admins get Manage,
// property managers get the client portal.
import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Shell } from './components/Shell';
import { Button, Loading, Panel } from './components/ui';
import { isCompanyWide, isManager, isStaff, useSession, useWork } from './lib/session';
import { Portal, PortalReport } from './pages/client/Portal';
import { Login } from './pages/Login';
import { Activity } from './pages/manage/Activity';
import { BoardAdmin } from './pages/manage/BoardAdmin';
import { AlertsPage, Dashboard } from './pages/manage/Dashboard';
import { People } from './pages/manage/People';
import { ReportAdmin, ReportsAdmin } from './pages/manage/ReportsAdmin';
import { Checkpoints, Properties, Tours } from './pages/manage/Setup';
import { Templates } from './pages/manage/Templates';
import { Board, Team } from './pages/officer/Board';
import { OfficerHome } from './pages/officer/Home';
import { Passdown } from './pages/officer/Passdown';
import { Patrol } from './pages/officer/Patrol';
import { MyReport, MyReports, NewReport } from './pages/officer/Reports';
import { Panic, Watch, WatchRunner } from './pages/officer/Safety';
import { Settings } from './pages/Settings';

function Only({ when, children }: { when: boolean; children: ReactNode }) {
  return when ? <>{children}</> : <Navigate to="/" replace />;
}

function Home() {
  const { claims } = useWork();
  if (claims.role === 'client') return <Navigate to="/portal" replace />;
  if (isCompanyWide(claims.role)) return <Navigate to="/manage" replace />;
  return <OfficerHome />;
}

function SignedIn() {
  const { claims } = useWork();
  const staff = isStaff(claims.role);
  const manager = isManager(claims.role);
  const client = claims.role === 'client';
  return (
    <Shell>
      {staff && <WatchRunner />}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/patrol" element={<Only when={staff}><Patrol /></Only>} />
        <Route path="/reports" element={<Only when={staff}><MyReports /></Only>} />
        <Route path="/reports/new" element={<Only when={staff}><NewReport /></Only>} />
        <Route path="/reports/new/:templateId" element={<Only when={staff}><NewReport /></Only>} />
        <Route path="/reports/:id" element={<Only when={staff}><MyReport /></Only>} />
        <Route path="/board" element={<Only when={!client}><Board /></Only>} />
        <Route path="/team" element={<Only when={!client}><Team /></Only>} />
        <Route path="/passdown" element={<Only when={staff}><Passdown /></Only>} />
        <Route path="/panic" element={<Only when={staff}><Panic /></Only>} />
        <Route path="/watch" element={<Only when={staff}><Watch /></Only>} />
        <Route path="/settings" element={<Settings />} />

        <Route path="/manage" element={<Only when={manager}><Dashboard /></Only>} />
        <Route path="/manage/alerts" element={<Only when={manager}><AlertsPage /></Only>} />
        <Route path="/manage/reports" element={<Only when={manager}><ReportsAdmin /></Only>} />
        <Route path="/manage/reports/:id" element={<Only when={manager}><ReportAdmin /></Only>} />
        <Route path="/manage/properties" element={<Only when={manager}><Properties /></Only>} />
        <Route path="/manage/checkpoints" element={<Only when={manager}><Checkpoints /></Only>} />
        <Route path="/manage/tours" element={<Only when={manager}><Tours /></Only>} />
        <Route path="/manage/users" element={<Only when={manager}><People /></Only>} />
        <Route path="/manage/templates" element={<Only when={manager}><Templates /></Only>} />
        <Route path="/manage/board" element={<Only when={manager}><BoardAdmin /></Only>} />
        <Route path="/manage/activity" element={<Only when={manager}><Activity /></Only>} />

        <Route path="/portal" element={<Only when={client}><Portal /></Only>} />
        <Route path="/portal/reports/:id" element={<Only when={client}><PortalReport /></Only>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}

export function App() {
  const s = useSession();
  if (s.loading) return <Loading text="Starting…" />;
  if (!s.user) return <Login />;
  if (s.noAccess || !s.claims) {
    return (
      <div className="mx-auto max-w-sm p-6">
        <Panel title="No access yet">
          <p className="text-sm">This login works, but no access has been set up for it. Ask an admin to add you, then sign in again.</p>
          <Button variant="ghost" className="mt-4" onClick={() => void s.signOut()}>
            Sign out
          </Button>
        </Panel>
      </div>
    );
  }
  return <SignedIn />;
}
