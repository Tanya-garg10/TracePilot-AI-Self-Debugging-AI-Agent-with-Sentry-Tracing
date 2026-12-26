import { useEffect, useState } from 'react';
import { api } from './api';
import { AnalyticsPage } from './components/AnalyticsPage';
import { IntelligencePage } from './components/IntelligencePage';
import { LandingPage } from './components/LandingPage';
import { OptimizationLabPage } from './components/OptimizationLabPage';
import { OverviewPage } from './components/OverviewPage';
import { PlaygroundPage } from './components/PlaygroundPage';
import { TracesPage } from './components/TracesPage';
import { WorkspaceShell } from './components/WorkspaceShell';
import type { ConfigStatus, PageId } from './types';

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('landing');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [config, setConfig] = useState<ConfigStatus | null>(null);

  useEffect(() => {
    api
      .getConfigStatus()
      .then(setConfig)
      .catch(() => {
        // Keep shell functional even if status check fails momentarily
      });
  }, []);

  const navigate = (page: PageId) => {
    setActivePage(page);
    if (page !== 'traces') {
      setSelectedRunId(null);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openTrace = (runId: string) => {
    setSelectedRunId(runId);
    setActivePage('traces');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (activePage === 'landing') {
    return <LandingPage onNavigate={navigate} />;
  }

  return (
    <WorkspaceShell activePage={activePage} onNavigate={navigate} config={config}>
      {activePage === 'overview' && (
        <OverviewPage onNavigate={navigate} onSelectTrace={openTrace} />
      )}
      {activePage === 'playground' && (
        <PlaygroundPage config={config} onSelectTrace={openTrace} />
      )}
      {activePage === 'traces' && (
        <TracesPage initialRunId={selectedRunId} onNavigate={navigate} />
      )}
      {activePage === 'intelligence' && (
        <IntelligencePage onNavigate={navigate} onSelectTrace={openTrace} />
      )}
      {activePage === 'lab' && <OptimizationLabPage onSelectTrace={openTrace} />}
      {activePage === 'analytics' && <AnalyticsPage onNavigate={navigate} />}
    </WorkspaceShell>
  );
}
