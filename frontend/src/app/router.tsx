import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  createBrowserRouter,
  createHashRouter,
  Navigate,
  Outlet,
  RouterProvider,
  useLocation,
  useRouteError,
  type RouteObject,
} from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Scissors } from "lucide-react";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";

import { getHomePath, getProfilePath, hasRoleAccess } from "@/lib/access/roles";
import {
  APP_ROUTES,
  permissionKeyForPath,
  resolvePageMeta,
  type AppRoute,
} from "@/app/route-registry";
import { useAuth } from "@/context/AuthContext";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";
import MobileNav from "@/components/layout/MobileNav";
import CommandPalette from "@/components/layout/CommandPalette";
import ShortcutsHelp from "@/components/layout/ShortcutsHelp";
import DynamicBackground from "@/components/layout/DynamicBackground";
import { cn } from "@/lib/core/utils";
import { BRAND_NAME } from "@/lib/core/brand";
import { RootErrorBoundary } from "@/components/shared/RootErrorBoundary";
import {
  ENROLLMENT_PATH,
  ENROLLMENT_ROUTE,
  needsTwoFactorEnrollment,
} from "@/lib/auth/twoFactorEnrollment";

// Electron يشغّل الواجهة عبر file:// — BrowserRouter يعتمد على history API
// الخاص بالسيرفر ويفشل هناك، لذلك نستخدم HashRouter داخل تطبيق الويندوز.
function isElectronEnv(): boolean {
  try {
    if (typeof window === "undefined") return false;
    if ((window as unknown as { electronAPI?: unknown }).electronAPI) return true;
    if (
      typeof navigator !== "undefined" &&
      navigator.userAgent.includes("Electron")
    )
      return true;
    if (window.location.protocol === "file:") return true;
    const proc = (
      window as unknown as { process?: { versions?: { electron?: string } } }
    ).process;
    if (proc?.versions?.electron) return true;
  } catch {
    /* ignore */
  }
  return false;
}

function RouteLoader() {
  // The loader is on screen in the reader's language too: an English user
  // watching an Arabic "securing the session" while the app boots reads it as
  // a stuck screen rather than a wait.
  const { t } = useTranslation("common");
  // Covers the full viewport (100dvh) so no bare canvas shows during:
  // - initial auth check (RequireAuth loading)
  // - lazy route chunk load (Suspense fallback)
  // - theme/layout recalculation between route transitions
  // The previous `calc(100dvh-4rem)` assumed a fixed header height which
  // does not exist on the login page or during the first paint.
  return (
    <div
      className="flex min-h-[100dvh] w-full flex-col items-center justify-center bg-raised animate-fade-in"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex flex-col items-center gap-4 text-accent">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-line bg-raised shadow-soft">
          <Scissors className="h-8 w-8 animate-pulse" />
        </div>
        <div className="space-y-1 text-center">
          <p className="text-sm font-black text-content">{BRAND_NAME}</p>
          <p className="text-xs font-bold tracking-widest text-content-secondary uppercase">
            {t("actions.securingSession")}
          </p>
        </div>
      </div>
    </div>
  );
}

function RequireAuth({
  allowedRoles = [],
  children,
}: {
  allowedRoles?: readonly string[];
  children?: React.ReactNode;
}) {
  const { user, loading, isAuthenticated } = useAuth();
  const location = useLocation();

  if (loading) return <RouteLoader />;

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (user.is_active === false) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ error: "account_disabled", from: location }}
      />
    );
  }

  // Mandatory two-factor enrolment.
  //
  // The backend already refuses every other route for this session with 403, so
  // without this the user lands on a dashboard that fails every single request
  // and shows a wall of errors. Redirecting here turns that into one clear
  // instruction. Placed after the `is_active` check, because a disabled account
  // must reach the login screen and nothing else.
  //
  // The enrolment screen is the "security" tab of Settings, which sits behind
  // this same guard -- every route does. Redirecting unconditionally therefore
  // made the guard send the user to a path it then refused, over and over:
  // "Maximum update depth exceeded" plus "Throttling navigation to prevent the
  // browser from hanging", on the one screen the user cannot get past. Stopping
  // once already there breaks the cycle without weakening the gate, since the
  // backend 403 still holds on every other route.
  if (needsTwoFactorEnrollment() && location.pathname !== ENROLLMENT_PATH) {
    // Compared on the pathname only: ENROLLMENT_ROUTE carries `?tab=security`,
    // and the query string is what selects the panel, so it must not be part of
    // the equality test or a user who opened the tab directly would be bounced
    // back into the loop.
    return (
      <Navigate to={ENROLLMENT_ROUTE} replace state={{ from: location }} />
    );
  }

  if (
    allowedRoles?.length &&
    // Resolve the registry pattern first: a per-user override stored under
    // "/customers/:id" must apply to "/customers/42". Looking up the raw
    // pathname silently missed every param route.
    !hasRoleAccess(
      user,
      allowedRoles as string[],
      permissionKeyForPath(location.pathname),
    )
  ) {
    return <Navigate to={getHomePath(user.role)} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}

function HomeRedirect() {
  const { user, loading } = useAuth();

  if (loading) return <RouteLoader />;
  if (!user) return <Navigate to="/login" replace />;

  return <Navigate to={getHomePath(user.role)} replace />;
}

function ProfileRedirect() {
  const { user, loading } = useAuth();

  if (loading) return <RouteLoader />;
  if (!user) return <Navigate to="/login" replace />;

  return <Navigate to={getProfilePath(user.role)} replace />;
}

/** Renders one registry entry: a redirect, or the page behind a role guard. */
function RegistryRoute({ route }: { route: AppRoute }) {
  if (route.redirectTo) {
    return <Navigate to={route.redirectTo} replace />;
  }

  const Component = route.component;
  if (!Component) return null;

  if (route.public) return <Component />;

  return (
    <RequireAuth allowedRoles={route.roles}>
      <Component />
    </RequireAuth>
  );
}

function TitleUpdater() {
  const location = useLocation();
  const { t } = useTranslation("routes");
  const meta = resolvePageMeta(location.pathname);

  useEffect(() => {
    const title = t(`page.${meta.key}`, { defaultValue: meta.title });
    document.title = `${title} | ${BRAND_NAME}`;
  }, [meta.key, meta.title, t]);

  return null;
}

function MainLayout() {
  // Pinned rail: collapsed by default, expanded only when the user pins
  // it open via the sidebar toggle. Hover-expand was removed -- a layout
  // that reshapes itself under the cursor on every pass-by fights the
  // content it is trying to reveal.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("sidebarCollapsed") !== "false";
    } catch {
      return true;
    }
  });
  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem("sidebarCollapsed", String(next));
      } catch {
        /* private mode: the toggle still works for this session */
      }
      return next;
    });
  }, []);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setMobileSidebarOpen(false);
  }, [location.pathname]);

  const toggleSidebar = useCallback(() => {
    setMobileSidebarOpen((current) => !current);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth >= 1024) {
        setMobileSidebarOpen(false);
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const { t } = useTranslation("routes");
  const meta = resolvePageMeta(location.pathname);
  const pageTitle = t(`page.${meta.key}`, { defaultValue: meta.title });
  // POS owns its own bottom bar (POSBottomNav); the global pill nav would
  // stack underneath it and clutter the till screen.
  const hideMobileNav = location.pathname.startsWith("/pos");

  return (
    <div
      dir={i18n.dir() as "rtl" | "ltr"}
      className="app-shell relative flex h-dvh w-full overflow-hidden bg-slate-100 dark:bg-slate-950"
    >
      <DynamicBackground />

      <aside
        className={cn(
          "app-shell__sidebar-slot relative z-40 hidden lg:flex h-full shrink-0 transition-[width] duration-300 ease-out",
          sidebarCollapsed ? "w-20" : "w-72",
        )}
      >
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapsed={toggleSidebarCollapsed}
          onNavigate={() => setMobileSidebarOpen(false)}
        />
      </aside>

      <div className="app-shell__body relative z-20 flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* The Header component renders the single banner landmark;
            wrapping it in another <header> made axe report nested and
            duplicate banners on every page. */}
        <div className="z-30 shrink-0 border-b border-line/40 bg-white/90 dark:bg-slate-900/90">
          <Header
            title={pageTitle}
            onOpenSidebar={toggleSidebar}
          />
        </div>

        <main
          className="app-shell__main mobile-bottom-safe flex-1 min-h-0 relative h-full w-full overflow-y-auto scroll-smooth bg-slate-50/50 dark:bg-transparent"
          id="main-content"
        >
          <div className="app-shell__content min-h-full w-full px-4 py-4 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
            <Suspense fallback={<RouteLoader />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>

      {!hideMobileNav && <MobileNav />}
      <CommandPalette />
      <ShortcutsHelp />

      <AnimatePresence>
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-100 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={() => setMobileSidebarOpen(false)}
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="absolute inset-y-0 right-0 z-101 w-[min(88vw,22rem)] p-3 shadow-2xl"
            >
              <Sidebar
                collapsed={false}
                onToggleCollapsed={() => setMobileSidebarOpen(false)}
                onNavigate={() => setMobileSidebarOpen(false)}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

const LoginPage = lazy(() => import("@/pages/common/Login"));

/** Root shell: document-title tracking for every matched route. */
function RootShell() {
  return (
    <>
      <TitleUpdater />
      <Outlet />
    </>
  );
}

/** Re-throws the router error so the shared RootErrorBoundary renders its
 *  familiar Arabic fallback (retry / clear-cache actions) for route-level
 *  failures instead of a second, divergent error UI. */
function ThrowRouteError(): never {
  throw useRouteError();
}

function RouteErrorElement() {
  return (
    <RootErrorBoundary>
      <ThrowRouteError />
    </RootErrorBoundary>
  );
}

/**
 * Data-router route tree (createBrowserRouter / createHashRouter in the
 * Electron shell). The tree mirrors the previous declarative <Routes>
 * exactly — same paths, same guards, same public-route handling — but as
 * route objects, which is what unlocks navigation blocking (`useBlocker`
 * for unsaved-changes guards) and future loaders/scroll restoration.
 */
const routes: RouteObject[] = [
  {
    element: <RootShell />,
    errorElement: <RouteErrorElement />,
    children: [
      {
        path: "/login",
        element: (
          <Suspense fallback={<RouteLoader />}>
            <LoginPage />
          </Suspense>
        ),
      },
      { path: "/", element: <HomeRedirect /> },
      {
        element: <RequireAuth />,
        children: [
          {
            element: <MainLayout />,
            children: APP_ROUTES.filter((route) => !route.public).map((route) => ({
              path: route.path,
              element: <RegistryRoute route={route} />,
            })),
          },
        ],
      },
      { path: "*", element: <HomeRedirect /> },
    ],
  },
];

const router = isElectronEnv() ? createHashRouter(routes) : createBrowserRouter(routes);

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
