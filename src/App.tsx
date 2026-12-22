import React, { useCallback, useEffect, useState } from 'react';
import {
  CloudOff,
  Database,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  Navigation,
  Route as RouteIcon,
  Sun,
  Truck,
  Users,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  AppTab,
  Customer,
  DailyStopStatus,
  DeliveryRoute,
  DeliveryStatus,
  Employee,
  EverpureDataset,
  UserRole,
  Vehicle,
  VehicleStatus,
} from './types/domain';
import { BrandMark } from './components/BrandMark';
import { AuthGate } from './components/AuthGate';
import { PWAInstallButton } from './components/PWAInstallButton';
import { DashboardView } from './components/DashboardView';
import { CustomersView } from './components/CustomersView';
import { CustomerMapView } from './components/CustomerMapView';
import { RoutesView } from './components/RoutesView';
import { VehiclesView } from './components/VehiclesView';
import { EmployeesView } from './components/EmployeesView';
import { DriverView } from './components/DriverView';
import { SetupView } from './components/SetupView';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { createInitialSeedDataset } from './data/seedData';
import { isSupabaseConfigured } from './lib/supabase';
import {
  createUserAccount,
  deleteUserAccount,
  fetchAuthStatus,
  fetchUsers,
  logoutSession,
  resetUserPassword,
  updateUserAccount,
  type AppUser,
  type AuthStatus,
} from './lib/authApi';
import {
  archiveEmployee,
  assignRouteSalesman,
  authorizeStopSkip,
  bulkUpsertCustomers,
  closeDailyRoute,
  closeServiceDay,
  createDailyTrip,
  deleteCustomer,
  deleteEmployee,
  deleteRoute,
  deleteVehicle,
  fetchDataset,
  generateTodayAssignments,
  moveCustomerToRoute,
  reassignAssignment,
  recordStopOutcome,
  reorderRouteStops,
  restoreWorkspaceBackupInSupabase,
  saveCustomer,
  saveEmployee,
  saveRoute,
  saveVehicle,
  setCustomerActive,
  setVehicleStatus,
  startRoute,
  toggleRouteActive,
  undoStopOutcome,
  updateCustomerCoords,
} from './lib/dataService';
import {
  generateMutationId,
  getTodayIsoDate,
  getTodayWeekdayShort,
} from './lib/urlSafety';
import type { ParsedCustomerImportRow } from './lib/spreadsheet';

interface SessionState {
  signedIn: boolean;
  userId: string;
  username: string;
  role: UserRole;
  userName: string;
  canManageDailyAssignments: boolean;
  employeeId: string | null;
}

const NAV_ITEMS: Array<{
  id: AppTab;
  label: string;
  shortLabel: string;
  Icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
  mobilePrimary?: boolean;
}> = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', Icon: LayoutDashboard, roles: ['admin', 'manager'], mobilePrimary: true },
  { id: 'driver', label: 'Driver Route', shortLabel: 'Route', Icon: Navigation, roles: ['admin', 'manager', 'driver'], mobilePrimary: true },
  { id: 'customers', label: 'Customers', shortLabel: 'Customers', Icon: UserCheck, roles: ['admin', 'manager'], mobilePrimary: true },
  { id: 'map', label: 'Customer Map', shortLabel: 'Map', Icon: MapIcon, roles: ['admin', 'manager'], mobilePrimary: true },
  { id: 'routes', label: 'Route Planner', shortLabel: 'Routes', Icon: RouteIcon, roles: ['admin', 'manager'], mobilePrimary: true },
  { id: 'vehicles', label: 'Vehicles', shortLabel: 'Vehicles', Icon: Truck, roles: ['admin', 'manager'] },
  { id: 'employees', label: 'Employees', shortLabel: 'Team', Icon: Users, roles: ['admin', 'manager'] },
  { id: 'setup', label: 'Database Setup', shortLabel: 'Setup', Icon: Database, roles: ['admin'] },
];

export default function App() {
  const isOnline = useOnlineStatus();
  const supabaseConfigured = isSupabaseConfigured();

  const [dataset, setDataset] = useState<EverpureDataset>(() => createInitialSeedDataset());
  const [dataLoading, setDataLoading] = useState(false);
  const [session, setSession] = useState<SessionState | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(supabaseConfigured);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authStatusError, setAuthStatusError] = useState<string | null>(null);
  const [authUsers, setAuthUsers] = useState<AppUser[]>([]);
  const [authUsersLoading, setAuthUsersLoading] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [previewDriverId, setPreviewDriverId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', darkMode ? '#08231B' : '#0E3B2E');
    }
  }, [darkMode]);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3500);
  }, []);

  const loadAuthStatus = useCallback(async () => {
    if (!supabaseConfigured) {
      setAuthChecking(false);
      return;
    }
    setAuthChecking(true);
    setAuthStatusError(null);
    try {
      const status = await fetchAuthStatus();
      setAuthStatus(status);
    } catch (err) {
      setAuthStatusError(
        err instanceof Error ? err.message : 'Unable to reach Supabase.'
      );
    } finally {
      setAuthChecking(false);
    }
  }, [supabaseConfigured]);

  const refreshDataset = useCallback(async () => {
    setDataLoading(true);
    try {
      const next = await fetchDataset(getTodayIsoDate());
      setDataset(next);
      setSyncError(null);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to load data from Supabase.');
    } finally {
      setDataLoading(false);
    }
  }, []);

  const loadAuthUsers = useCallback(async () => {
    setAuthUsersLoading(true);
    try {
      const users = await fetchUsers();
      setAuthUsers(users);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to load login accounts.');
    } finally {
      setAuthUsersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  const runMutation = useCallback(
    async (action: () => Promise<void>, successMessage?: string): Promise<boolean> => {
      if (!isOnline) {
        setSyncError('You are offline. Changes are not saved locally—reconnect to save in Supabase.');
        return false;
      }
      try {
        await action();
        await refreshDataset();
        if (successMessage) notify(successMessage);
        return true;
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Unable to save change in Supabase.');
        return false;
      }
    },
    [isOnline, refreshDataset, notify]
  );

  // Built-in login / logout / CEO account management
  const handleAppSignedIn = (user: AppUser) => {
    setSession({
      signedIn: true,
      userId: user.id,
      username: user.username,
      role: user.role,
      userName: user.fullName,
      canManageDailyAssignments: user.role === 'admin' || user.canManageDailyAssignments,
      employeeId: user.employeeId,
    });
    if (user.employeeId) setPreviewDriverId(user.employeeId);
    setActiveTab(user.role === 'driver' ? 'driver' : 'dashboard');
    setSyncError(null);
    void refreshDataset();
    if (user.role === 'admin') {
      void loadAuthUsers();
    } else {
      setAuthUsers([]);
    }
  };

  const handleSignOut = async () => {
    await logoutSession();
    setSession(null);
    setAuthUsers([]);
    setDataset(createInitialSeedDataset());
    setPreviewDriverId('');
    setMobileMenuOpen(false);
    setSyncError(null);
    void loadAuthStatus();
  };

  const handleCreateAccount = async (input: {
    fullName: string;
    username: string;
    password: string;
    role: UserRole;
    employeeId: string | null;
    canManageDailyAssignments: boolean;
  }) => {
    const created = await createUserAccount(input);
    setAuthUsers((prev) => [...prev, created]);
    notify(`Created login "${created.username}".`);
  };

  const handleResetAccountPassword = async (userId: string, newPassword: string) => {
    const updated = await resetUserPassword(userId, newPassword);
    notify(`Password reset for "${updated.username}".`);
  };

  const handleToggleAccountActive = async (userId: string, active: boolean) => {
    try {
      const updated = await updateUserAccount(userId, { active });
      setAuthUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      notify(active ? `Re-enabled login "${updated.username}".` : `Disabled login "${updated.username}".`);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to update account status.');
    }
  };

  const handleDeleteAccount = async (userId: string) => {
    try {
      await deleteUserAccount(userId);
      setAuthUsers((prev) => prev.filter((u) => u.id !== userId));
      notify('Deleted login account.');
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to delete account.');
    }
  };

  // --- SUPABASE-ONLY OPERATIONAL MUTATIONS ---

  const handleSaveCustomer = (payload: Omit<Customer, 'id'>, existingId?: string): Promise<boolean> =>
    runMutation(async () => {
      await saveCustomer(payload, existingId);
    }, existingId ? 'Updated customer.' : 'Saved customer.');

  const handleUpdateCustomerCoords = (customerId: string, lat: number, lng: number) => {
    void runMutation(async () => {
      await updateCustomerCoords(customerId, lat, lng);
    }, 'Saved customer map pin coordinates.');
  };

  const handleImportCustomers = async (
    rows: ParsedCustomerImportRow[]
  ): Promise<{ inserted: number; updated: number } | null> => {
    if (!isOnline) {
      setSyncError('You are offline. Reconnect to import customers into Supabase.');
      return null;
    }
    try {
      const stats = await bulkUpsertCustomers(rows);
      await refreshDataset();
      notify(`Imported ${stats.inserted} new, updated ${stats.updated} existing.`);
      return stats;
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Import failed.');
      return null;
    }
  };

  const handleSetCustomerActive = (customerId: string, active: boolean) => {
    void runMutation(async () => {
      await setCustomerActive(customerId, active);
    }, active ? 'Restored customer.' : 'Archived customer.');
  };

  const handleDeleteCustomer = (customerId: string) => {
    void runMutation(async () => {
      await deleteCustomer(customerId);
    }, 'Deleted customer.');
  };

  const handleSaveRoute = (
    payload: Omit<DeliveryRoute, 'id' | 'sequenceVersion'>,
    existingId?: string
  ): Promise<boolean> =>
    runMutation(async () => {
      await saveRoute(payload, existingId);
    }, existingId ? 'Updated route.' : 'Created route.');

  const handleReorderStops = (routeId: string, orderedCustomerIds: string[]) => {
    void runMutation(async () => {
      await reorderRouteStops(routeId, orderedCustomerIds);
    }, 'Updated stop sequence.');
  };

  const handleMoveCustomerToRoute = (
    customerId: string,
    fromRouteId: string,
    toRouteId: string
  ): Promise<boolean> => {
    const targetRoute = dataset.routes.find((r) => r.id === toRouteId);
    return runMutation(async () => {
      await moveCustomerToRoute(customerId, fromRouteId, toRouteId);
    }, `Moved customer to ${targetRoute?.routeCode || 'new route'}.`);
  };

  const handleToggleRouteActive = (
    routeId: string,
    active: boolean,
    moveCustomersToRouteId: string | null
  ): Promise<boolean> =>
    runMutation(async () => {
      await toggleRouteActive(routeId, active, moveCustomersToRouteId);
    }, active ? 'Restored route.' : 'Archived route.');

  const handleDeleteRoute = (
    routeId: string,
    moveCustomersToRouteId: string | null
  ): Promise<boolean> =>
    runMutation(async () => {
      await deleteRoute(routeId, moveCustomersToRouteId);
    }, 'Deleted route.');

  const handleCreateDailyTrip = (
    routeId: string,
    vehicleId: string | null,
    driverId: string | null,
    helperId: string | null
  ) => {
    void runMutation(async () => {
      await createDailyTrip(routeId, vehicleId, driverId, helperId, getTodayIsoDate());
    }, 'Assigned trip for today.');
  };

  const handleGenerateTodayAssignments = () => {
    const today = getTodayIsoDate();
    const weekday = getTodayWeekdayShort();
    void runMutation(async () => {
      await generateTodayAssignments(weekday, today);
    }, `Loaded daily route assignments for ${today}.`);
  };

  const handleReassignAssignment = (
    assignmentId: string,
    updates: { driverId: string | null; helperId: string | null; vehicleId: string | null }
  ) => {
    void runMutation(async () => {
      await reassignAssignment(assignmentId, updates);
    }, 'Updated daily route assignment.');
  };

  const handleAssignRouteSalesman = (routeId: string, salesmanId: string) => {
    void runMutation(async () => {
      await assignRouteSalesman(routeId, salesmanId, dataset.serviceDate);
    }, 'Updated salesman assignment for route.');
  };

  const handleAuthorizeStopSkip = (stopId: string) => {
    void runMutation(async () => {
      await authorizeStopSkip(stopId);
    }, 'Stop skipped by CEO.');
  };

  const handleCloseRoute = (assignmentId: string) => {
    void runMutation(async () => {
      await closeDailyRoute(assignmentId);
    }, 'Daily route closed and delivery statuses cleared.');
  };

  const handleCloseAllRoutesForDay = () => {
    void runMutation(async () => {
      await closeServiceDay(dataset.serviceDate);
    }, 'Delivery day closed. All daily statuses purged.');
  };

  const handleSaveVehicle = (
    payload: Omit<Vehicle, 'id'>,
    existingId?: string
  ): Promise<boolean> =>
    runMutation(async () => {
      await saveVehicle(payload, existingId);
    }, `Saved vehicle ${payload.name}.`);

  const handleSetVehicleStatus = (vehicleId: string, status: VehicleStatus) => {
    void runMutation(async () => {
      await setVehicleStatus(vehicleId, status);
    }, status === 'inactive' ? 'Archived vehicle.' : 'Restored vehicle.');
  };

  const handleDeleteVehicle = (vehicleId: string) => {
    void runMutation(async () => {
      await deleteVehicle(vehicleId);
    }, 'Deleted vehicle.');
  };

  const handleSaveEmployee = (
    payload: Omit<Employee, 'id'>,
    existingId?: string
  ): Promise<boolean> =>
    runMutation(async () => {
      await saveEmployee(payload, existingId);
    }, `Saved employee ${payload.fullName}.`);

  const handleArchiveEmployee = (
    employeeId: string,
    active: boolean,
    reassignRoutesToId: string | null
  ) => {
    void runMutation(async () => {
      await archiveEmployee(employeeId, active, reassignRoutesToId);
    }, active ? 'Restored employee.' : 'Archived employee.');
  };

  const handleDeleteEmployee = (employeeId: string, reassignRoutesToId: string | null) => {
    void runMutation(async () => {
      await deleteEmployee(employeeId, reassignRoutesToId);
    }, 'Deleted employee.');
  };

  const handleStartRoute = (assignmentId: string) => {
    void runMutation(async () => {
      await startRoute(assignmentId);
    });
  };

  const handleRecordStopOutcome = async (params: {
    stop: DailyStopStatus;
    status: DeliveryStatus;
    deliveredBottles: number;
    reason?: string;
    customerName: string;
  }): Promise<boolean> => {
    if (!isOnline) {
      setSyncError('You are offline. Reconnect to save delivery status in Supabase.');
      return false;
    }
    try {
      const res = await recordStopOutcome({
        stopId: params.stop.id,
        status: params.status,
        deliveredBottles: params.deliveredBottles,
        reason: params.reason,
        mutationId: generateMutationId(),
        expectedSequenceVersion: params.stop.sequenceVersion,
      });
      await refreshDataset();
      if (res.result === 'conflict_sequence_changed') {
        setSyncError(res.message || 'Route sequence changed. Refreshed latest order.');
        return false;
      }
      if (res.result === 'not_found') {
        setSyncError('This stop was removed or closed by the office. Refreshed route.');
        return false;
      }
      return true;
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Unable to save delivery status.');
      return false;
    }
  };

  const handleUndoStopOutcome = (stop: DailyStopStatus): Promise<boolean> =>
    runMutation(async () => {
      await undoStopOutcome(stop.id);
    }, 'Undid last stop status.');

  const handleRestoreBackup = async (nextDataset: EverpureDataset) => {
    await restoreWorkspaceBackupInSupabase(nextDataset);
    await refreshDataset();
    notify('Backup restored into Supabase.');
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#F5F8F6] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <BrandMark className="mx-auto h-10 w-10" />
          <p className="text-sm font-medium text-[#485B52]">Connecting to Supabase...</p>
        </div>
      </div>
    );
  }

  if (!supabaseConfigured || !session?.signedIn) {
    return (
      <AuthGate
        supabaseConfigured={supabaseConfigured}
        authStatus={authStatus}
        statusError={authStatusError}
        onRetryStatus={() => void loadAuthStatus()}
        onSignedIn={handleAppSignedIn}
      />
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(session.role));
  const mobilePrimaryNav = allowedNav.filter((item) => item.mobilePrimary);
  const currentTabMeta = allowedNav.find((item) => item.id === activeTab) || allowedNav[0];
  const isDriverOnly = session.role === 'driver';

  return (
    <div className="min-h-screen bg-[#F5F8F6] text-[#10231C] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      {!isDriverOnly && (
        <aside className="hidden lg:flex lg:flex-col lg:w-[248px] lg:shrink-0 bg-[#0E3B2E] text-white sticky top-0 h-screen">
          <div className="px-6 py-5 border-b border-white/10 flex items-center gap-3">
            <BrandMark className="h-8 w-8 shrink-0" inverted />
            <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap">
              Everpure
            </span>
          </div>

          <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary navigation">
            {allowedNav.map((item) => {
              const Icon = item.Icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap min-h-[42px] ${
                    active
                      ? 'bg-white/15 text-white'
                      : 'text-white/75 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-white/10 space-y-3">
            <button
              type="button"
              role="switch"
              aria-checked={darkMode}
              onClick={() => setDarkMode((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2 text-xs font-medium text-white min-h-[40px] transition-colors"
            >
              <span className="flex items-center gap-2">
                {darkMode ? <Sun className="h-4 w-4 text-[#FCD37D]" /> : <Moon className="h-4 w-4 text-white/85" />}
                <span>{darkMode ? 'Dark theme' : 'Light theme'}</span>
              </span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  darkMode ? 'bg-[#178F63]' : 'bg-white/25'
                }`}
                aria-hidden="true"
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    darkMode ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
            <PWAInstallButton variant="sidebar" />
            <div className="text-xs text-white/75 space-y-0.5 px-1">
              <p className="font-medium text-white truncate">{session.userName}</p>
              <p>
                {session.role === 'admin' ? 'CEO / Owner' : session.role === 'manager' ? 'Manager' : 'Driver'} · Supabase
              </p>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-white/20 hover:bg-white/10 px-3 py-2 text-xs font-medium text-white min-h-[40px]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-[#DCE4DE] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {!isDriverOnly && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden flex h-10 w-10 items-center justify-center rounded-lg text-[#10231C] hover:bg-[#F2F7F4]"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}
            {isDriverOnly && <BrandMark className="h-7 w-7 shrink-0" />}
            <span className="font-display text-sm sm:text-base font-semibold text-[#10231C] truncate whitespace-nowrap">
              {isDriverOnly ? 'Everpure Route' : currentTabMeta?.label || 'Everpure'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isOnline && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] whitespace-nowrap">
                <CloudOff className="h-4 w-4 shrink-0" />
                <span className="hidden sm:inline">Offline</span>
              </span>
            )}
            {dataLoading && (
              <span className="text-xs text-[#667970] whitespace-nowrap">Saving...</span>
            )}
            <PWAInstallButton variant="header" />
            {isDriverOnly && (
              <button
                type="button"
                onClick={handleSignOut}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-3 text-xs font-medium text-[#10231C] whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        </header>

        <main className={`flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto ${!isDriverOnly ? 'pb-24 lg:pb-10' : 'pb-10'}`}>
          {syncError && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
              <span>{syncError}</span>
              <button
                type="button"
                onClick={() => setSyncError(null)}
                className="text-xs font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && !isDriverOnly && (
            <DashboardView
              dataset={dataset}
              role={session.role}
              canManageAssignments={session.canManageDailyAssignments}
              onNavigate={setActiveTab}
              onReassignAssignment={handleReassignAssignment}
              onCloseRoute={handleCloseRoute}
              onCloseAllRoutesForDay={handleCloseAllRoutesForDay}
              onAuthorizeStopSkip={handleAuthorizeStopSkip}
              onGenerateTodayAssignments={handleGenerateTodayAssignments}
            />
          )}

          {activeTab === 'driver' && (
            <DriverView
              dataset={dataset}
              role={session.role}
              activeDriverId={isDriverOnly ? session.employeeId : previewDriverId}
              isOnline={isOnline}
              pendingMutations={[]}
              onStartRoute={handleStartRoute}
              onRecordStopOutcome={handleRecordStopOutcome}
              onUndoStopOutcome={handleUndoStopOutcome}
              onSyncNow={() => void refreshDataset()}
              onDismissConflict={() => void refreshDataset()}
              onSwitchPreviewDriver={!isDriverOnly ? setPreviewDriverId : undefined}
            />
          )}

          {activeTab === 'customers' && !isDriverOnly && (
            <CustomersView
              dataset={dataset}
              role={session.role}
              onSaveCustomer={handleSaveCustomer}
              onImportCustomers={handleImportCustomers}
              onDeleteCustomer={handleDeleteCustomer}
              onSetCustomerActive={handleSetCustomerActive}
            />
          )}

          {activeTab === 'map' && !isDriverOnly && (
            <CustomerMapView
              dataset={dataset}
              role={session.role}
              canManageAssignments={session.canManageDailyAssignments}
              onUpdateCoordinates={handleUpdateCustomerCoords}
              onAssignRouteSalesman={handleAssignRouteSalesman}
            />
          )}

          {activeTab === 'routes' && !isDriverOnly && (
            <RoutesView
              dataset={dataset}
              role={session.role}
              canManageAssignments={session.canManageDailyAssignments}
              onSaveRoute={handleSaveRoute}
              onReorderStops={handleReorderStops}
              onMoveCustomerToRoute={handleMoveCustomerToRoute}
              onCreateDailyTrip={handleCreateDailyTrip}
              onDeleteRoute={handleDeleteRoute}
              onToggleRouteActive={handleToggleRouteActive}
            />
          )}

          {activeTab === 'vehicles' && !isDriverOnly && (
            <VehiclesView
              dataset={dataset}
              role={session.role}
              onSaveVehicle={handleSaveVehicle}
              onSetVehicleStatus={handleSetVehicleStatus}
              onDeleteVehicle={handleDeleteVehicle}
            />
          )}

          {activeTab === 'employees' && !isDriverOnly && (
            <EmployeesView
              dataset={dataset}
              role={session.role}
              currentUserId={session.userId}
              authUsers={authUsers}
              authUsersLoading={authUsersLoading}
              onSaveEmployee={handleSaveEmployee}
              onArchiveEmployee={handleArchiveEmployee}
              onDeleteEmployee={handleDeleteEmployee}
              onCreateAccount={handleCreateAccount}
              onResetAccountPassword={handleResetAccountPassword}
              onToggleAccountActive={handleToggleAccountActive}
              onDeleteAccount={handleDeleteAccount}
            />
          )}

          {activeTab === 'setup' && session.role === 'admin' && (
            <SetupView
              dataset={dataset}
              onRestoreBackup={handleRestoreBackup}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      {!isDriverOnly && (
        <nav
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-[#DCE4DE] pb-safe"
          aria-label="Mobile navigation"
        >
          <div className="grid grid-cols-5 h-16">
            {mobilePrimaryNav.map((item) => {
              const Icon = item.Icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors min-h-[44px] ${
                    active ? 'text-[#0E3B2E]' : 'text-[#667970]'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                  <span className="truncate">{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Mobile Drawer Menu */}
      {mobileMenuOpen && !isDriverOnly && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 max-w-[82vw] bg-[#0E3B2E] text-white flex flex-col h-full">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <BrandMark className="h-7 w-7" inverted />
                <span className="font-display text-base font-bold">Everpure</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/10"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {allowedNav.map((item) => {
                const Icon = item.Icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-lg px-3.5 py-3 text-sm font-medium min-h-[44px] ${
                      active ? 'bg-white/15 text-white' : 'text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="p-4 border-t border-white/10 space-y-3">
              <button
                type="button"
                role="switch"
                aria-checked={darkMode}
                onClick={() => setDarkMode((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-2.5 text-xs font-medium text-white min-h-[42px] transition-colors"
              >
                <span className="flex items-center gap-2">
                  {darkMode ? <Sun className="h-4 w-4 text-[#FCD37D]" /> : <Moon className="h-4 w-4 text-white/85" />}
                  <span>{darkMode ? 'Dark theme' : 'Light theme'}</span>
                </span>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                    darkMode ? 'bg-[#178F63]' : 'bg-white/25'
                  }`}
                  aria-hidden="true"
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                      darkMode ? 'translate-x-4.5' : 'translate-x-1'
                    }`}
                  />
                </span>
              </button>
              <PWAInstallButton variant="sidebar" />
              <p className="text-xs text-white/75 px-1">{session.userName}</p>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 rounded-lg border border-white/20 px-3 py-2.5 text-xs font-medium text-white min-h-[42px]"
              >
                <LogOut className="h-4 w-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 lg:bottom-6 right-4 z-50 rounded-xl bg-[#0E3B2E] px-4 py-3 text-sm font-medium text-white shadow-lg max-w-sm"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
