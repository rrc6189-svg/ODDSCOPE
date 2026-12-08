import '@fontsource/fira-sans/400.css';
import '@fontsource/fira-sans/500.css';
import '@fontsource/fira-sans/600.css';
import '@fontsource/fira-code/400.css';
import '@fontsource/fira-code/600.css';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles.css';
import { StrictMode, Suspense, lazy, useEffect, type ComponentType } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { AdultGate, LoadingScreen, Shell } from './components/Shell';
import { useLab } from './state/lab';
import { useSettings } from './state/settings';

const lazyPage = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => lazy(() => load().then((m) => ({ default: m[name] })));
const Overview = lazyPage(() => import('./pages/Overview'), 'Overview');
const GameLab = lazyPage(() => import('./pages/GameLab'), 'GameLab');
const StrategyLab = lazyPage(() => import('./pages/StrategyLab'), 'StrategyLab');
const SimulationLab = lazyPage(() => import('./pages/SimulationLab'), 'SimulationLab');
const RiskLab = lazyPage(() => import('./pages/RiskLab'), 'RiskLab');
const Knowledge = lazyPage(() => import('./pages/Knowledge'), 'Knowledge');
const Learn = lazyPage(() => import('./pages/Learn'), 'Learn');
const Reality = lazyPage(() => import('./pages/Reality'), 'Reality');
const SettingsPage = lazyPage(() => import('./pages/Settings'), 'SettingsPage');

function App() {
  const loaded = useSettings((s) => s.loaded);
  const labLoaded = useLab((s) => s.loaded);
  const theme = useSettings((s) => s.theme);
  const locale = useSettings((s) => s.locale);
  useEffect(() => {
    void useSettings.getState().load();
    void useLab.getState().load();
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'contrast' ? 'contrast' : '';
    document.documentElement.lang = locale;
  }, [theme, locale]);
  if (!loaded || !labLoaded) return <LoadingScreen />;
  return (
    <HashRouter>
      {/* Rendered before the shell so that, once closed, keyboard navigation resumes at the top of the page. */}
      <AdultGate />
      <Shell>
        <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/games" element={<GameLab />} />
          <Route path="/strategies" element={<StrategyLab />} />
          <Route path="/simulation" element={<SimulationLab />} />
          <Route path="/risk" element={<RiskLab />} />
          <Route path="/learn" element={<Learn />} />
          <Route path="/reality" element={<Reality />} />
          <Route path="/knowledge" element={<Knowledge />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Overview />} />
        </Routes>
        </Suspense>
      </Shell>
    </HashRouter>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
