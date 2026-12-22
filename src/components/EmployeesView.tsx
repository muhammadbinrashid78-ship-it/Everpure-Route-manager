import React, { useMemo, useState } from 'react';
import {
  Archive,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { Employee, EmployeeRole, EverpureDataset, UserRole } from '../types/domain';
import type { AppUser } from '../lib/authApi';
import { buildSalesmanColorMap, getSalesmanColor } from '../lib/salesmanColors';
import { sanitizePhoneForTel } from '../lib/urlSafety';
import { ConfirmDialog } from './ConfirmDialog';

interface EmployeesViewProps {
  dataset: EverpureDataset;
  role: UserRole;
  currentUserId: string;
  authUsers: AppUser[];
  authUsersLoading: boolean;
  onSaveEmployee: (employee: Omit<Employee, 'id'>, existingId?: string) => Promise<boolean>;
  onArchiveEmployee: (employeeId: string, active: boolean, reassignRoutesToId: string | null) => void;
  onDeleteEmployee: (employeeId: string, reassignRoutesToId: string | null) => void;
  onCreateAccount: (input: {
    fullName: string;
    username: string;
    password: string;
    role: UserRole;
    employeeId: string | null;
    canManageDailyAssignments: boolean;
  }) => Promise<void>;
  onResetAccountPassword: (userId: string, newPassword: string) => Promise<void>;
  onToggleAccountActive: (userId: string, active: boolean) => Promise<void>;
  onDeleteAccount: (userId: string) => Promise<void>;
}

interface EmployeeDraft {
  id?: string;
  employeeCode: string;
  fullName: string;
  phone: string;
  role: EmployeeRole;
  active: boolean;
  notes: string;
}

interface AccountDraft {
  fullName: string;
  username: string;
  password: string;
  role: UserRole;
  employeeId: string;
  canManageDailyAssignments: boolean;
}

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  dataset,
  role,
  currentUserId,
  authUsers,
  authUsersLoading,
  onSaveEmployee,
  onArchiveEmployee,
  onDeleteEmployee,
  onCreateAccount,
  onResetAccountPassword,
  onToggleAccountActive,
  onDeleteAccount,
}) => {
  const isAdmin = role === 'admin';
  const [draft, setDraft] = useState<EmployeeDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [empAction, setEmpAction] = useState<{ mode: 'archive' | 'delete'; employee: Employee } | null>(null);
  const [reassignToId, setReassignToId] = useState<string>('');
  const [simpleDeleteTarget, setSimpleDeleteTarget] = useState<Employee | null>(null);

  // CEO-only login account management state
  const [accountDraft, setAccountDraft] = useState<AccountDraft | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountSaving, setAccountSaving] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetTarget, setResetTarget] = useState<AppUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSaving, setResetSaving] = useState(false);
  const [deleteAccountTarget, setDeleteAccountTarget] = useState<AppUser | null>(null);

  const salesmanColorMap = useMemo(
    () => buildSalesmanColorMap(dataset.employees),
    [dataset.employees]
  );

  const openNew = () => {
    setFormError(null);
    setDraft({
      employeeCode: `EP-${String(dataset.employees.length + 101).slice(-3)}`,
      fullName: '',
      phone: '',
      role: 'driver',
      active: true,
      notes: '',
    });
  };

  const openEdit = (e: Employee) => {
    setFormError(null);
    setDraft({
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      phone: e.phone,
      role: e.role,
      active: e.active,
      notes: e.notes || '',
    });
  };

  const getAssignedRouteCount = (employeeId: string) =>
    dataset.routes.filter((r) => r.defaultDriverId === employeeId).length;

  const openActionModal = (mode: 'archive' | 'delete', employee: Employee) => {
    const assignedCount = getAssignedRouteCount(employee.id);
    if (mode === 'delete' && assignedCount === 0) {
      setSimpleDeleteTarget(employee);
      return;
    }
    if (mode === 'archive' && assignedCount === 0) {
      onArchiveEmployee(employee.id, false, null);
      return;
    }
    const replacement = dataset.employees.find(
      (e) => e.active && e.role === 'driver' && e.id !== employee.id
    );
    setEmpAction({ mode, employee });
    setReassignToId(replacement?.id || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    if (draft.id) {
      const assignedCount = getAssignedRouteCount(draft.id);
      const losingSalesmanStatus = !draft.active || draft.role !== 'driver';
      if (assignedCount > 0 && losingSalesmanStatus) {
        setFormError(
          `This salesman still has ${assignedCount} assigned route(s). Use the Archive button to reassign those routes first.`
        );
        return;
      }
    }
    const ok = await onSaveEmployee(
      {
        employeeCode: draft.employeeCode.trim().toUpperCase(),
        fullName: draft.fullName.trim(),
        phone: draft.phone.trim(),
        role: draft.role,
        active: draft.active,
        notes: draft.notes.trim() || undefined,
      },
      draft.id
    );
    if (ok) {
      setDraft(null);
    }
  };

  const actionRouteCount = empAction ? getAssignedRouteCount(empAction.employee.id) : 0;
  const replacementOptions = empAction
    ? dataset.employees.filter((e) => e.active && e.role === 'driver' && e.id !== empAction.employee.id)
    : [];

  const confirmEmpAction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!empAction) return;
    if (actionRouteCount > 0 && !reassignToId) return;
    const destId = actionRouteCount > 0 ? reassignToId : null;
    if (empAction.mode === 'archive') {
      onArchiveEmployee(empAction.employee.id, false, destId);
    } else {
      onDeleteEmployee(empAction.employee.id, destId);
    }
    setEmpAction(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#10231C]">
            Employees &amp; Roles
          </h1>
          <p className="mt-1 text-sm text-[#485B52]">
            All routes and customer locations stay owned by Everpure even when staff changes.
          </p>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={openNew}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 text-sm font-medium text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Employee</span>
          </button>
        )}
      </div>

      <div className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm min-w-[680px]">
            <thead>
              <tr className="border-b border-[#DCE4DE] bg-[#F9FBFA] text-xs font-medium text-[#485B52]">
                <th className="py-3 px-4">Code</th>
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Phone</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Notes</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7EDE8]">
              {dataset.employees.map((emp) => {
                const assignedRoutes = getAssignedRouteCount(emp.id);
                const dotColor = emp.role === 'driver' ? getSalesmanColor(salesmanColorMap, emp.id) : null;
                return (
                  <tr key={emp.id} className="hover:bg-[#F9FBFA]">
                    <td className="py-3 px-4 font-mono text-xs font-medium text-[#115E43]">
                      {emp.employeeCode}
                    </td>
                    <td className="py-3 px-4 font-medium text-[#10231C]">
                      <span className="inline-flex items-center gap-2">
                        {dotColor && (
                          <span
                            className="h-2.5 w-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: dotColor }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{emp.fullName}</span>
                      </span>
                      {assignedRoutes > 0 && (
                        <p className="text-xs font-normal text-[#667970] tabular-nums">
                          {assignedRoutes} assigned route{assignedRoutes === 1 ? '' : 's'}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#485B52]">
                      {emp.role === 'driver'
                        ? 'Salesman / Driver'
                        : emp.role === 'admin'
                          ? 'CEO / Owner'
                          : emp.role === 'manager'
                            ? 'Manager'
                            : 'Helper'}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-[#10231C]">{emp.phone}</td>
                    <td className="py-3 px-4 text-xs font-medium">
                      <span className={emp.active ? 'text-[#0D7A53]' : 'text-[#667970]'}>
                        {emp.active ? 'Active' : 'Archived'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#667970] max-w-[260px] truncate">
                      {emp.notes || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <a
                          href={sanitizePhoneForTel(emp.phone)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] hover:bg-[#F2F7F4] text-[#10231C]"
                          aria-label={`Call ${emp.fullName}`}
                        >
                          <Phone className="h-4 w-4" />
                        </a>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEdit(emp)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] hover:bg-[#F2F7F4] text-[#10231C]"
                              title="Edit employee"
                              aria-label={`Edit ${emp.fullName}`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                emp.active
                                  ? openActionModal('archive', emp)
                                  : onArchiveEmployee(emp.id, true, null)
                              }
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4DE] hover:bg-[#F2F7F4] text-[#485B52]"
                              title={emp.active ? 'Archive employee (CEO / Owner only)' : 'Restore employee'}
                              aria-label={emp.active ? `Archive ${emp.fullName}` : `Restore ${emp.fullName}`}
                            >
                              {emp.active ? (
                                <Archive className="h-4 w-4" />
                              ) : (
                                <RotateCcw className="h-4 w-4 text-[#115E43]" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openActionModal('delete', emp)}
                              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#B91C1C]"
                              title="Delete employee (CEO / Owner only)"
                              aria-label={`Delete ${emp.fullName}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {draft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                {draft.id ? 'Edit Employee' : 'Add Employee'}
              </h3>
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#667970] hover:bg-[#F2F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                {formError}
              </div>
            )}

            <div className="space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Employee Code</label>
                  <input
                    required
                    value={draft.employeeCode}
                    onChange={(e) => setDraft({ ...draft, employeeCode: e.target.value })}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono uppercase text-[#10231C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Role</label>
                  <select
                    value={draft.role}
                    onChange={(e) => setDraft({ ...draft, role: e.target.value as EmployeeRole })}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                  >
                    <option value="driver">Driver</option>
                    <option value="helper">Helper</option>
                    <option value="manager">Manager</option>
                    <option value="admin">Admin / Owner</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Full Name</label>
                <input
                  required
                  value={draft.fullName}
                  onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Phone</label>
                <input
                  required
                  value={draft.phone}
                  onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Notes</label>
                <input
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="emp-active"
                  type="checkbox"
                  checked={draft.active}
                  onChange={(e) => setDraft({ ...draft, active: e.target.checked })}
                  className="h-4 w-4 accent-[#115E43]"
                />
                <label htmlFor="emp-active" className="text-sm text-[#10231C]">
                  Active employee
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-[#E7EDE8]">
              <button
                type="button"
                onClick={() => setDraft(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-medium text-white"
              >
                Save Employee
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reassign Routes Before Archiving / Deleting a Salesman */}
      {empAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={confirmEmpAction}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div>
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                {empAction.mode === 'archive' ? 'Archive' : 'Delete'} {empAction.employee.fullName}?
              </h3>
              <p className="mt-1 text-xs text-[#485B52]">
                {actionRouteCount} route(s) are assigned to this salesman. Select a replacement salesman so no route or customer is ever left unassigned.
              </p>
            </div>

            {replacementOptions.length === 0 ? (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs font-medium text-[#991B1B]">
                Add another active salesman first before you can {empAction.mode} {empAction.employee.fullName}.
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-[#485B52]">
                  Reassign all {actionRouteCount} route(s) to
                </label>
                <select
                  required
                  value={reassignToId}
                  onChange={(e) => setReassignToId(e.target.value)}
                  className="mt-1 w-full min-h-[44px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                >
                  {replacementOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEmpAction(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={replacementOptions.length === 0}
                className={`min-h-[42px] rounded-lg px-5 text-sm font-medium text-white disabled:opacity-50 ${
                  empAction.mode === 'delete'
                    ? 'bg-[#B91C1C] hover:bg-[#991B1B]'
                    : 'bg-[#115E43] hover:bg-[#0E3B2E]'
                }`}
              >
                {empAction.mode === 'archive' ? 'Reassign & Archive' : 'Reassign & Delete'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(simpleDeleteTarget)}
        title={`Delete ${simpleDeleteTarget?.fullName || 'employee'}?`}
        description="CEO / Owner action: this permanently deletes this employee record. No routes are assigned to them."
        confirmLabel="Delete Permanently"
        destructive
        onCancel={() => setSimpleDeleteTarget(null)}
        onConfirm={() => {
          if (simpleDeleteTarget) {
            onDeleteEmployee(simpleDeleteTarget.id, null);
          }
          setSimpleDeleteTarget(null);
        }}
      />

      {/* CEO-only Built-in Login Accounts & Password Management */}
      {isAdmin && (
        <section className="space-y-4 pt-4 border-t border-[#DCE4DE]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#115E43]" />
                <h2 className="font-display text-xl font-bold tracking-tight text-[#10231C]">
                  Login Accounts &amp; Passwords
                </h2>
              </div>
              <p className="mt-1 text-sm text-[#485B52]">
                Create usernames and passwords for staff, reset forgotten passwords, or disable access when someone leaves. Stored safely in Supabase with salted bcrypt hashing.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setAccountError(null);
                setShowNewPassword(false);
                setAccountDraft({
                  fullName: '',
                  username: '',
                  password: '',
                  role: 'driver',
                  employeeId: '',
                  canManageDailyAssignments: false,
                });
              }}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-4 text-sm font-medium text-white whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-4 w-4" />
              <span>Create Login</span>
            </button>
          </div>

          <div className="rounded-xl border border-[#DCE4DE] bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm min-w-[680px]">
                <thead>
                  <tr className="border-b border-[#DCE4DE] bg-[#F9FBFA] text-xs font-medium text-[#485B52]">
                    <th className="py-3 px-4">Username</th>
                    <th className="py-3 px-4">Name</th>
                    <th className="py-3 px-4">Access Role</th>
                    <th className="py-3 px-4">Linked Employee</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EDE8]">
                  {authUsersLoading && authUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 px-4 text-center text-sm text-[#667970]">
                        Loading login accounts...
                      </td>
                    </tr>
                  ) : authUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 px-4 text-center text-sm text-[#667970]">
                        No login accounts found.
                      </td>
                    </tr>
                  ) : (
                    authUsers.map((acct) => {
                      const linkedEmp = acct.employeeId
                        ? dataset.employees.find((e) => e.id === acct.employeeId)
                        : undefined;
                      const isSelf = acct.id === currentUserId;
                      return (
                        <tr key={acct.id} className="hover:bg-[#F9FBFA]">
                          <td className="py-3 px-4 font-mono text-xs font-medium text-[#115E43]">
                            {acct.username}
                            {isSelf && (
                              <span className="ml-2 text-[10px] uppercase tracking-wide text-[#0D7A53]">
                                You
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-medium text-[#10231C]">{acct.fullName}</td>
                          <td className="py-3 px-4 text-[#485B52]">
                            {acct.role === 'admin'
                              ? 'CEO / Owner'
                              : acct.role === 'manager'
                                ? acct.canManageDailyAssignments
                                  ? 'Manager (Can Reassign)'
                                  : 'Manager (View Only)'
                                : 'Salesman / Driver'}
                          </td>
                          <td className="py-3 px-4 text-xs text-[#485B52]">
                            {linkedEmp ? `${linkedEmp.fullName} (${linkedEmp.employeeCode})` : '—'}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium">
                            <span className={acct.active ? 'text-[#0D7A53]' : 'text-[#B91C1C]'}>
                              {acct.active ? 'Active' : 'Disabled'}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setResetTarget(acct);
                                  setResetPassword('');
                                  setResetConfirm('');
                                  setResetError(null);
                                }}
                                title="Reset password"
                                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-2.5 text-xs font-medium text-[#10231C] whitespace-nowrap"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                <span>Reset</span>
                              </button>
                              <button
                                type="button"
                                disabled={isSelf}
                                onClick={() => void onToggleAccountActive(acct.id, !acct.active)}
                                title={
                                  isSelf
                                    ? 'You cannot disable your own active account'
                                    : acct.active
                                      ? 'Disable login'
                                      : 'Re-enable login'
                                }
                                className="min-h-[34px] rounded-lg border border-[#DCE4DE] bg-white hover:bg-[#F2F7F4] px-2.5 text-xs font-medium text-[#485B52] disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                              >
                                {acct.active ? 'Disable' : 'Enable'}
                              </button>
                              <button
                                type="button"
                                disabled={isSelf}
                                onClick={() => setDeleteAccountTarget(acct)}
                                aria-label={`Delete login ${acct.username}`}
                                title={
                                  isSelf
                                    ? 'You cannot delete your own active account'
                                    : 'Delete login account'
                                }
                                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-lg border border-[#FECACA] bg-white hover:bg-[#FEF2F2] text-[#B91C1C] disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Create Login Account Modal */}
      {accountDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setAccountError(null);
              const cleanUser = accountDraft.username.trim().toLowerCase();
              if (!/^[a-z0-9._-]{3,40}$/.test(cleanUser)) {
                setAccountError('Username must be 3-40 characters (letters, numbers, dot, dash, underscore).');
                return;
              }
              if (accountDraft.password.length < 6) {
                setAccountError('Password must be at least 6 characters.');
                return;
              }
              setAccountSaving(true);
              try {
                await onCreateAccount({
                  fullName: accountDraft.fullName.trim(),
                  username: cleanUser,
                  password: accountDraft.password,
                  role: accountDraft.role,
                  employeeId: accountDraft.employeeId || null,
                  canManageDailyAssignments:
                    accountDraft.role === 'admin' ||
                    (accountDraft.role === 'manager' && accountDraft.canManageDailyAssignments),
                });
                setAccountDraft(null);
              } catch (err) {
                setAccountError(err instanceof Error ? err.message : 'Unable to create login.');
              } finally {
                setAccountSaving(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <h3 className="font-display text-lg font-semibold text-[#10231C]">
                Create Login Account
              </h3>
              <button
                type="button"
                onClick={() => setAccountDraft(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#667970] hover:bg-[#F2F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {accountError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                {accountError}
              </div>
            )}

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Link to Employee (optional)</label>
                <select
                  value={accountDraft.employeeId}
                  onChange={(e) => {
                    const selectedId = e.target.value;
                    const emp = dataset.employees.find((x) => x.id === selectedId);
                    setAccountDraft((prev) => {
                      if (!prev) return prev;
                      if (!emp) return { ...prev, employeeId: '' };
                      const suggestedRole: UserRole =
                        emp.role === 'admin' ? 'admin' : emp.role === 'manager' ? 'manager' : 'driver';
                      const suggestedUsername = emp.fullName
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '.')
                        .replace(/^\.+|\.+$/g, '')
                        .slice(0, 32);
                      return {
                        ...prev,
                        employeeId: selectedId,
                        fullName: prev.fullName || emp.fullName,
                        username: prev.username || suggestedUsername,
                        role: suggestedRole,
                        canManageDailyAssignments: suggestedRole !== 'driver',
                      };
                    });
                  }}
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                >
                  <option value="">No linked employee</option>
                  {dataset.employees
                    .filter((e) => e.active)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName} ({e.employeeCode})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Full Name</label>
                <input
                  required
                  value={accountDraft.fullName}
                  onChange={(e) => setAccountDraft({ ...accountDraft, fullName: e.target.value })}
                  placeholder="e.g., Ali Hassan"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Username</label>
                  <input
                    required
                    autoCapitalize="none"
                    spellCheck={false}
                    value={accountDraft.username}
                    onChange={(e) => setAccountDraft({ ...accountDraft, username: e.target.value })}
                    placeholder="ali.driver"
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm font-mono text-[#10231C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#485B52]">Access Role</label>
                  <select
                    value={accountDraft.role}
                    onChange={(e) => {
                      const nextRole = e.target.value as UserRole;
                      setAccountDraft({
                        ...accountDraft,
                        role: nextRole,
                        canManageDailyAssignments: nextRole === 'admin' || nextRole === 'manager',
                      });
                    }}
                    className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] bg-white px-3 text-sm text-[#10231C]"
                  >
                    <option value="driver">Salesman / Driver</option>
                    <option value="manager">Manager</option>
                    <option value="admin">CEO / Owner</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Initial Password</label>
                <div className="relative mt-1">
                  <input
                    required
                    minLength={6}
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={accountDraft.password}
                    onChange={(e) => setAccountDraft({ ...accountDraft, password: e.target.value })}
                    placeholder="Minimum 6 characters"
                    className="w-full min-h-[42px] rounded-lg border border-[#DCE4DE] pl-3 pr-10 text-sm text-[#10231C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[#667970] hover:bg-[#F2F7F4]"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              {accountDraft.role === 'manager' && (
                <label className="flex items-center gap-2 text-xs text-[#10231C]">
                  <input
                    type="checkbox"
                    checked={accountDraft.canManageDailyAssignments}
                    onChange={(e) =>
                      setAccountDraft({
                        ...accountDraft,
                        canManageDailyAssignments: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-[#115E43]"
                  />
                  <span>Allow this manager to reassign daily routes and vehicles</span>
                </label>
              )}
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-[#E7EDE8]">
              <button
                type="button"
                onClick={() => setAccountDraft(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={accountSaving}
                className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-medium text-white disabled:opacity-60"
              >
                {accountSaving ? 'Creating...' : 'Create Account'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setResetError(null);
              if (resetPassword.length < 6) {
                setResetError('New password must be at least 6 characters.');
                return;
              }
              if (resetPassword !== resetConfirm) {
                setResetError('Passwords do not match.');
                return;
              }
              setResetSaving(true);
              try {
                await onResetAccountPassword(resetTarget.id, resetPassword);
                setResetTarget(null);
              } catch (err) {
                setResetError(err instanceof Error ? err.message : 'Unable to reset password.');
              } finally {
                setResetSaving(false);
              }
            }}
            className="w-full max-w-md rounded-2xl border border-[#DCE4DE] bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#10231C]">
                  Reset Password
                </h3>
                <p className="text-xs text-[#485B52]">
                  Set a new password for <span className="font-mono text-[#10231C]">{resetTarget.username}</span> ({resetTarget.fullName}). Existing devices will be signed out.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#667970] hover:bg-[#F2F7F4]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {resetError && (
              <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
                {resetError}
              </div>
            )}

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#485B52]">New Password</label>
                <input
                  required
                  minLength={6}
                  type="password"
                  autoComplete="new-password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#485B52]">Confirm New Password</label>
                <input
                  required
                  minLength={6}
                  type="password"
                  autoComplete="new-password"
                  value={resetConfirm}
                  onChange={(e) => setResetConfirm(e.target.value)}
                  placeholder="Re-enter new password"
                  className="mt-1 w-full min-h-[42px] rounded-lg border border-[#DCE4DE] px-3 text-sm text-[#10231C]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2 border-t border-[#E7EDE8]">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="min-h-[42px] rounded-lg border border-[#DCE4DE] px-4 text-sm font-medium text-[#10231C]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resetSaving}
                className="min-h-[42px] rounded-lg bg-[#115E43] hover:bg-[#0E3B2E] px-5 text-sm font-medium text-white disabled:opacity-60"
              >
                {resetSaving ? 'Resetting...' : 'Save New Password'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteAccountTarget)}
        title={`Delete login "${deleteAccountTarget?.username || ''}"?`}
        description="CEO / Owner action: this permanently deletes this login account and immediately signs out all of its devices. The employee record and routes are kept."
        confirmLabel="Delete Login"
        destructive
        onCancel={() => setDeleteAccountTarget(null)}
        onConfirm={() => {
          if (deleteAccountTarget) {
            void onDeleteAccount(deleteAccountTarget.id);
          }
          setDeleteAccountTarget(null);
        }}
      />
    </div>
  );
};
