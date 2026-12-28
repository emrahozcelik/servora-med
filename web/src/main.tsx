import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';

import { App } from './App';
import { UnsavedChangesProvider } from './navigation/unsaved-changes';
import { applyDocumentBuildIdentity } from './build-identity';
import {
  createInstallOpportunityController,
  InstallOpportunityProvider,
} from './install/InstallOpportunity';
import { ServoraAntProvider } from './ui/antd/ServoraAntProvider';
import '@fontsource-variable/source-sans-3';
import './styles.css';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element not found');
}

applyDocumentBuildIdentity(document.documentElement);

// UI-GUARD-001: a data-router shell with one splat route. The existing <Routes>
// tree inside App is unchanged; the data router only enables the shared
// unsaved-changes blocker (useBlocker).
const router = createBrowserRouter([
  { path: '*', element: <UnsavedChangesProvider><App /></UnsavedChangesProvider> },
]);

const installOpportunityController = createInstallOpportunityController(window);
installOpportunityController.start();

createRoot(rootElement).render(
  <StrictMode>
    <InstallOpportunityProvider controller={installOpportunityController}>
      <ServoraAntProvider>
        <RouterProvider router={router} />
      </ServoraAntProvider>
    </InstallOpportunityProvider>
  </StrictMode>,
);
