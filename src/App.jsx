import { lazy, Suspense } from "react";
import { Navigate, Routes, Route } from "react-router-dom";

import ProtectedRoute from "./routes/ProtectedRoute";
import PublicOnlyRoute from "./routes/PublicOnlyRoute";
import CapabilityRoute from "./routes/CapabilityRoute";
import AppLayout from "./components/Layout/AppLayout";
import { CAPABILITIES } from "./config/capabilities";

// Auth
import Login from "./auth/Login";
import ResetPassword from "./auth/ResetPassword";

// Pages
import Dashboard from "./app/Dashboard";
import Clients from "./app/Clients";
import ClientProfile from "./app/ClientProfile";
import DiscoveryBuilder from "./app/Discovery";
import DiscoveryExecution, { DiscoveryResult, DiscoveryRunner } from "./app/DiscoveryExecution";
import Projects from "./app/Projects";
import ProjectPage from "./app/ProjectPage";
import Score from "./app/Score";
import SettingsHub, { AccountSettings, CompanySettings, DivisionsSettings, MembersSettingsPage } from "./app/SettingsHub";
import Calendar from "./app/Calendar";
import Brain from "./app/Brain";
import ScoreBuilder from "./app/ScoreBuilder";
import BusinessScore from "./app/BusinessScore";
import { useAuth } from "./Context/AuthContext";
import { isAuthorizedBusiness } from "./features/organization-onboarding/businessExperience";

const Orb = lazy(() => import("./app/Orb"));
const BuilderHub = lazy(() => import("./app/BuilderHub"));
const BuilderWorkspace = lazy(() => import("./features/builder/pages/BuilderWorkspace"));
const BuilderAssetWorkspace = lazy(() => import("./features/builder/pages/BuilderAssetWorkspace"));


export default function App() {
  return (
    <Routes>

      {/* AUTH */}
      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Login />} />
      </Route>

      <Route path="/reset-password" element={<ResetPassword />} />


      {/* APP PROTEGIDA */}
      <Route element={<ProtectedRoute />}>
        <Route path="/discovery/evaluaciones/:assessmentId" element={<DiscoveryRunner />} />

        <Route path="/discovery/evaluaciones/:assessmentId/resultado" element={<DiscoveryResult />} />

        <Route element={<AppLayout />}>

        <Route
          path="/"
          element={<Dashboard />}
        />

        <Route
          path="/clientes"
          element={<CapabilityRoute moduleKey="clients"><Clients /></CapabilityRoute>}
        />

        <Route path="/clientes/:id" element={<CapabilityRoute moduleKey="clients"><ClientProfile /></CapabilityRoute>} />

        <Route
          path="/discovery"
          element={<CapabilityRoute moduleKey="discovery"><DiscoveryExecution /></CapabilityRoute>}
        />

        <Route path="/discovery/builder" element={<CapabilityRoute capability={CAPABILITIES.accessBuilderHub}><DiscoveryBuilder /></CapabilityRoute>} />

        <Route
          path="/proyectos"
          element={<CapabilityRoute moduleKey="projects"><Projects /></CapabilityRoute>}
        />

        <Route path="/proyectos/:projectId" element={<CapabilityRoute moduleKey="projects"><ProjectPage /></CapabilityRoute>} />

        <Route
          path="/orvesen-score"
          element={<InternalOnly><Score /></InternalOnly>}
        />

        <Route path="/business-score" element={<BusinessOnly><BusinessScore /></BusinessOnly>} />

        <Route path="/configuracion" element={<SettingsHub />} />

        <Route path="/configuracion/cuenta" element={<AccountSettings />} />

        <Route path="/configuracion/empresa" element={<CapabilityRoute capability={CAPABILITIES.manageOrganization}><CompanySettings /></CapabilityRoute>} />

        <Route path="/configuracion/miembros" element={<CapabilityRoute capability={CAPABILITIES.manageMembers}><MembersSettingsPage /></CapabilityRoute>} />

        <Route path="/configuracion/divisiones" element={<CapabilityRoute capability={CAPABILITIES.manageDivisions}><DivisionsSettings /></CapabilityRoute>} />

        <Route path="/calendario" element={<Calendar />} />

        <Route path="/cerebro" element={<Brain />} />

        <Route path="/orvesen-ia" element={<Suspense fallback={<OrbRouteLoading />}><Orb /></Suspense>} />

        <Route path="/construir" element={<CapabilityRoute capability={CAPABILITIES.accessBuilderHub}><Suspense fallback={<BuilderRouteLoading />}><BuilderHub /></Suspense></CapabilityRoute>} />

        <Route path="/construir/sistemas/:systemId" element={<CapabilityRoute capability={CAPABILITIES.accessBuilderHub}><Suspense fallback={<BuilderRouteLoading />}><BuilderWorkspace /></Suspense></CapabilityRoute>} />

        <Route path="/construir/assets/:assetType/:assetId" element={<CapabilityRoute capability={CAPABILITIES.accessBuilderHub}><Suspense fallback={<BuilderRouteLoading />}><BuilderAssetWorkspace /></Suspense></CapabilityRoute>} />

        <Route path="/score-builder" element={<CapabilityRoute capability={CAPABILITIES.accessBuilderHub}><ScoreBuilder /></CapabilityRoute>} />

        </Route>
      </Route>


      {/* RUTA NO ENCONTRADA */}
      <Route
        path="*"
        element={
          <div className="min-h-screen bg-[#09090B] flex items-center justify-center text-white">
            Página no encontrada
          </div>
        }
      />

    </Routes>
  );
}

function OrbRouteLoading() {
  return <div className="flex min-h-[50vh] items-center justify-center text-sm text-zinc-500">Cargando Orb…</div>;
}

function BuilderRouteLoading() {
  return <div className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500">Cargando Builder…</div>;
}

function InternalOnly({ children }) {
  const auth = useAuth();
  if (auth.isInternalOrganization) return children;
  return <Navigate to={isAuthorizedBusiness(auth) ? "/business-score" : "/"} replace />;
}

function BusinessOnly({ children }) {
  const auth = useAuth();
  if (isAuthorizedBusiness(auth)) return children;
  return <Navigate to={auth.isInternalOrganization ? "/orvesen-score" : "/"} replace />;
}
