import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createBrowserRouter, Navigate, RouterProvider, type RouteObject } from 'react-router-dom';
import { ApiClient, ApiError } from './api/client';
import { AuthProvider, RequireAuth, StaffOnly, StudentOnly, useSession } from './auth/AuthContext';
import { CollegePage } from './features/admin/CollegePage';
import { PeoplePage } from './features/admin/PeoplePage';
import { RolesPage } from './features/admin/RolesPage';
import { AnalyticsPage } from './features/analytics/AnalyticsPage';
import { AuditPage } from './features/audit/AuditPage';
import { ExamsHome } from './features/exams/ExamsHome';
import { HomePage } from './features/home/HomePage';
import { LiveMonitorPage } from './features/live/LiveMonitorPage';
import { QuestionBankPage } from './features/questions/QuestionBankPage';
import { ExamResultsPage } from './features/results/ExamResultsPage';
import { SchedulePage } from './features/schedule/SchedulePage';
import { AttemptDetailPage } from './features/staff/AttemptDetailPage';
import { AttemptListPage } from './features/staff/AttemptListPage';
import { ExamEditorPage } from './features/staff/ExamEditorPage';
import { LoginPage } from './features/login/LoginPage';
import { ExamPage } from './features/student/ExamPage';
import { ExamStartPage } from './features/student/ExamStartPage';
import { ResultDetailPage } from './features/student/ResultDetailPage';
import { ResultsPage } from './features/student/ResultsPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { AppShell } from './shell/AppShell';
import { PageErrorBoundary } from './shell/PageErrorBoundary';

const Start = () => <Navigate to={useSession().isStudent ? '/exams' : '/home'} replace />;

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  // Full-screen routes without the shell.
  { path: '/attempt/:id', element: <RequireAuth keepOnExpiry><StudentOnly><PageErrorBoundary><ExamPage /></PageErrorBoundary></StudentOnly></RequireAuth> },
  {
    element: <RequireAuth><AppShell /></RequireAuth>,
    children: [
      { path: '/', element: <Start /> },
      { path: '/exams', element: <ExamsHome /> },
      { path: '/exams/new', element: <StaffOnly><ExamEditorPage /></StaffOnly> },
      { path: '/exams/:id/edit', element: <StaffOnly><ExamEditorPage /></StaffOnly> },
      { path: '/exams/:id/attempts', element: <StaffOnly><AttemptListPage /></StaffOnly> },
      { path: '/exams/:id/results', element: <StaffOnly><ExamResultsPage /></StaffOnly> },
      { path: '/exams/:id/live', element: <StaffOnly><LiveMonitorPage /></StaffOnly> },
      { path: '/attempts/:id', element: <StaffOnly><AttemptDetailPage /></StaffOnly> },
      { path: '/exams/:id/start', element: <StudentOnly><ExamStartPage /></StudentOnly> },
      { path: '/home', element: <StaffOnly><HomePage /></StaffOnly> },
      { path: '/schedule', element: <StaffOnly><SchedulePage /></StaffOnly> },
      { path: '/questions', element: <StaffOnly><QuestionBankPage /></StaffOnly> },
      { path: '/analytics', element: <StaffOnly><AnalyticsPage /></StaffOnly> },
      { path: '/people', element: <StaffOnly><PeoplePage /></StaffOnly> },
      { path: '/roles', element: <StaffOnly><RolesPage /></StaffOnly> },
      { path: '/college', element: <StaffOnly><CollegePage /></StaffOnly> },
      { path: '/audit', element: <StaffOnly><AuditPage /></StaffOnly> },
      { path: '/results', element: <StudentOnly><ResultsPage /></StudentOnly> },
      { path: '/results/:id', element: <StudentOnly><ResultDetailPage /></StudentOnly> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '*', element: <Start /> },
    ],
  },
];

const api = new ApiClient();
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      // Retry connection and server failures, not refusals (4xx).
      retry: (count, error) => count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

export function App() {
  const [router] = useState(() => createBrowserRouter(routes));
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider api={api}>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>
  );
}
