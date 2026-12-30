import React, { useEffect, useState } from 'react';
import {
  AccesoUsuarioModal,
  mapAuthResponseToUserSession,
  type UserSession,
} from './components/AccesoUsuarioModal';
import { ForcePasswordChangeModal } from './components/ForcePasswordChangeModal';
import { LegalDocumentView, type LegalRoutePath } from './components/LegalDocumentView';
import { LegalReacceptanceModal } from './components/LegalReacceptanceModal';
import { type WorkspaceSectionId } from './config/integration';
import { authService, persistenceService } from './services/persistence';
import ExistingAppWorkspace from './ExistingAppWorkspace';

const VALID_WORKSPACE_SECTIONS: WorkspaceSectionId[] = [
  'dashboard',
  'chat',
  'investigacion',
  'biblioteca',
  'documentos',
  'redactor',
  'expedientes',
  'herramientas',
  'automatizaciones',
  'agentes',
  'modulos',
  'configuracion',
  'audit',
];

const LEGAL_PATHS: LegalRoutePath[] = ['/legal', '/privacidad', '/terminos', '/aviso-ia'];

function parseLegalRouteFromLocation(): LegalRoutePath | null {
  if (typeof window === 'undefined') return null;
  const pathname = window.location.pathname.replace(/\/+$/, '');
  if (LEGAL_PATHS.includes(pathname as LegalRoutePath)) {
    return pathname as LegalRoutePath;
  }
  return null;
}

function parseSectionFromLocation(): WorkspaceSectionId {
  if (typeof window === 'undefined') {
    return 'dashboard';
  }
  const pathname = window.location.pathname.replace(/\/+$/, '');
  if (pathname === '/audit' || pathname === '/docs' || pathname === '/auditoria') {
    return 'audit';
  }
  const hash = window.location.hash;
  if (!hash || hash === '#/' || hash === '#/inicio' || hash === '#/app-existente') {
    return 'dashboard';
  }
  if (hash.startsWith('#/plataforma/')) {
    const seg = hash.replace('#/plataforma/', '') as WorkspaceSectionId;
    if (VALID_WORKSPACE_SECTIONS.includes(seg)) {
      return seg;
    }
    return 'dashboard';
  }
  if (hash.startsWith('#/')) {
    const seg = hash.replace('#/', '') as WorkspaceSectionId;
    if (VALID_WORKSPACE_SECTIONS.includes(seg)) {
      return seg;
    }
  }
  return 'dashboard';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = persistenceService.readSync<'light' | 'dark'>('theme', 'light');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [currentUser, setCurrentUser] = useState<UserSession | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [legalRoute, setLegalRoute] = useState<LegalRoutePath | null>(() =>
    parseLegalRouteFromLocation()
  );
  const [workspaceSection, setWorkspaceSection] = useState<WorkspaceSectionId>(() =>
    parseSectionFromLocation()
  );

  useEffect(() => {
    let active = true;
    void authService.me().then(async (res) => {
      if (!active) return;
      const mapped = mapAuthResponseToUserSession(res);
      setCurrentUser(mapped);
      if (mapped && !mapped.mustChangePassword) {
        const remoteTheme = await persistenceService.hydrate<'light' | 'dark'>('theme');
        if (active && (remoteTheme === 'dark' || remoteTheme === 'light')) {
          setTheme(remoteTheme);
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    void persistenceService.write('theme', theme);
  }, [theme]);

  useEffect(() => {
    const onRouteChange = () => {
      const nextLegal = parseLegalRouteFromLocation();
      setLegalRoute(nextLegal);
      if (nextLegal) return;

      const hash = window.location.hash;
      const next = parseSectionFromLocation();
      setWorkspaceSection(next);
      if (hash && !hash.startsWith('#/')) {
        const targetId = hash.replace('#', '');
        setTimeout(() => {
          document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth' });
        }, 50);
      }
    };
    window.addEventListener('hashchange', onRouteChange);
    window.addEventListener('popstate', onRouteChange);
    return () => {
      window.removeEventListener('hashchange', onRouteChange);
      window.removeEventListener('popstate', onRouteChange);
    };
  }, []);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleOpenLegalRoute = (path: LegalRoutePath) => {
    setShowAuthModal(false);
    setLegalRoute(path);
    window.history.pushState(null, '', path);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCloseLegalRoute = () => {
    setLegalRoute(null);
    window.history.pushState(null, '', '/#/inicio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectSection = (section: WorkspaceSectionId) => {
    setLegalRoute(null);
    setWorkspaceSection(section);
    if (section === 'audit') {
      window.history.pushState(null, '', '/audit');
    } else {
      const targetHash = section === 'dashboard' ? '#/inicio' : `#/${section}`;
      if (window.location.pathname !== '/') {
        window.history.pushState(null, '', `/${targetHash}`);
      } else {
        window.location.hash = targetHash;
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLogout = async () => {
    await authService.logout();
    setCurrentUser(null);
  };

  if (legalRoute) {
    return (
      <LegalDocumentView
        routePath={legalRoute}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onNavigateRoute={handleOpenLegalRoute}
        onBackHome={handleCloseLegalRoute}
      />
    );
  }

  return (
    <>
      <ExistingAppWorkspace
        activeSection={workspaceSection}
        onSelectSection={handleSelectSection}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        currentUser={currentUser}
        onOpenAuthModal={() => setShowAuthModal(true)}
        onOpenLegalRoute={handleOpenLegalRoute}
        onLogout={() => void handleLogout()}
      />

      {showAuthModal && (
        <AccesoUsuarioModal
          theme={theme}
          onLoginSuccess={(user) => {
            setCurrentUser(user);
            setShowAuthModal(false);
          }}
          onOpenLegalRoute={handleOpenLegalRoute}
          onClose={() => setShowAuthModal(false)}
        />
      )}

      {currentUser?.mustChangePassword && (
        <ForcePasswordChangeModal
          userEmail={currentUser.email}
          onPasswordChanged={(updated) => setCurrentUser(updated)}
          onLogout={() => void handleLogout()}
        />
      )}

      {currentUser && !currentUser.mustChangePassword && currentUser.termsUpToDate === false && (
        <LegalReacceptanceModal
          requiredVersion={currentUser.requiredTermsVersion}
          onAccepted={(updated) => setCurrentUser(updated)}
          onOpenLegalRoute={handleOpenLegalRoute}
          onLogout={() => void handleLogout()}
        />
      )}
    </>
  );
}
