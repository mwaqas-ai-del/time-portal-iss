import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Clock3,
  Edit3,
  Filter,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Mail,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import {
  datetimeLocalToIso,
  dateToMonth,
  displayDate,
  displayTime,
  localDateTimeValue,
  minutesToLabel
} from './lib/time';
import {
  listAttendanceRecords,
  listDepartments,
  updateAttendanceRecord
} from './lib/attendanceApi';
import {
  approveUser,
  getCurrentAuth,
  listenForAuthChanges,
  listPendingApprovals,
  registerUser,
  rejectUser,
  sendPasswordReset,
  signIn,
  signOut
} from './lib/authApi';
import { isSupabaseConfigured, supabaseConfigState } from './lib/supabaseClient';

function emptyFilters(records) {
  const latestMonth = [...new Set(records.map((row) => dateToMonth(row.work_date)))].sort().pop() || '';
  return { month: latestMonth, date: '', department: 'all', status: 'all', search: '', sort: 'desc', actionableOnly: false };
}

function todayYmd() {
  return new Date().toLocaleDateString('en-CA');
}

function isToday(workDate) {
  return workDate === todayYmd();
}

function isActionableMissedCheckout(row) {
  return row.status === 'missing_check_out' && row.work_date < todayYmd();
}

export default function App() {
  const [auth, setAuth] = useState({ user: null, profile: null });
  const [authLoading, setAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [records, setRecords] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [filters, setFilters] = useState({ month: '', date: '', department: 'all', status: 'all', search: '', sort: 'desc', actionableOnly: false });
  const [editing, setEditing] = useState(null);
  const [toast, setToast] = useState(null);
  const [loading, setLoading] = useState(true);
  const [approvalsLoading, setApprovalsLoading] = useState(false);

  function showToast(message, type = 'success') {
    setToast({ message, type });
    window.setTimeout(() => setToast(null), 3200);
  }

  async function refreshDashboard() {
    setLoading(true);
    try {
      const [recordRows, departmentRows] = await Promise.all([listAttendanceRecords(), listDepartments()]);
      setRecords(recordRows);
      setDepartments(departmentRows);
      setFilters((current) => current.month ? current : emptyFilters(recordRows));
    } catch (error) {
      showToast(error.message || 'Could not load attendance records.', 'error');
    } finally {
      setLoading(false);
    }
  }

  async function refreshApprovals() {
    setApprovalsLoading(true);
    try {
      setApprovals(await listPendingApprovals());
    } catch (error) {
      showToast(error.message || 'Could not load approvals.', 'error');
    } finally {
      setApprovalsLoading(false);
    }
  }

  useEffect(() => {
    getCurrentAuth()
      .then(setAuth)
      .catch((error) => showToast(error.message || 'Could not read auth session.', 'error'))
      .finally(() => setAuthLoading(false));

    return listenForAuthChanges((nextAuth) => {
      setAuth(nextAuth);
      setAuthLoading(false);
    });
  }, []);

  const isApproved = auth.profile?.approval_status === 'approved';

  useEffect(() => {
    if (!isApproved) return;
    refreshDashboard();
    refreshApprovals();
  }, [isApproved]);

  const months = useMemo(() => {
    return [...new Set(records.map((row) => dateToMonth(row.work_date)))].sort().reverse();
  }, [records]);

  const filteredRecords = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    return records
      .filter((row) => filters.date ? row.work_date === filters.date : (!filters.month || dateToMonth(row.work_date) === filters.month))
      .filter((row) => filters.department === 'all' || row.department_slug === filters.department)
      .filter((row) => filters.status === 'all' || row.status === filters.status)
      .filter((row) => !filters.actionableOnly || isActionableMissedCheckout(row))
      .filter((row) => !query || row.agent_name.toLowerCase().includes(query))
      .sort((a, b) => filters.sort === 'asc'
        ? a.work_date.localeCompare(b.work_date) || a.agent_name.localeCompare(b.agent_name)
        : b.work_date.localeCompare(a.work_date) || a.agent_name.localeCompare(b.agent_name));
  }, [records, filters]);

  const missedCheckoutRecords = useMemo(() => filteredRecords.filter(isActionableMissedCheckout), [filteredRecords]);
  const todayPendingRecords = useMemo(() => filteredRecords.filter((row) => row.status === 'missing_check_out' && isToday(row.work_date)), [filteredRecords]);

  const stats = useMemo(() => {
    const agents = new Set(filteredRecords.map((row) => row.agent_id || row.agent_name));
    return {
      agents: agents.size,
      days: filteredRecords.length,
      missed: missedCheckoutRecords.length,
      pendingToday: todayPendingRecords.length,
      totalMinutes: filteredRecords.reduce((sum, row) => sum + Number(row.total_minutes || 0), 0),
      overtime: filteredRecords.reduce((sum, row) => sum + Number(row.overtime_minutes || 0), 0)
    };
  }, [filteredRecords, missedCheckoutRecords, todayPendingRecords]);

  async function handleAuthSubmit(payload) {
    try {
      if (payload.mode === 'login') {
        const nextAuth = await signIn(payload.email, payload.password);
        setAuth(nextAuth);
        showToast('Signed in.');
      } else if (payload.mode === 'register') {
        const nextAuth = await registerUser(payload);
        setAuth(nextAuth);
        showToast('Registration submitted for approval.');
      } else {
        await sendPasswordReset(payload.email);
        showToast(isSupabaseConfigured ? 'Password reset email sent.' : 'Reset token flow is ready for Supabase email setup.');
      }
    } catch (error) {
      showToast(error.message || 'Authentication failed.', 'error');
    }
  }

  async function handleSignOut() {
    await signOut();
    setAuth({ user: null, profile: null });
    setRecords([]);
    setApprovals([]);
  }

  async function saveRecord(form) {
    try {
      await updateAttendanceRecord(editing, form);
      setEditing(null);
      await refreshDashboard();
      showToast('Attendance record saved.');
    } catch (error) {
      showToast(error.message || 'Save failed.', 'error');
    }
  }

  async function handleApprove(userId) {
    try {
      await approveUser(userId, auth.profile?.id || auth.user?.id);
      await refreshApprovals();
      showToast('User approved.');
    } catch (error) {
      showToast(error.message || 'Approval failed.', 'error');
    }
  }

  async function handleReject(userId) {
    try {
      await rejectUser(userId);
      await refreshApprovals();
      showToast('User rejected.');
    } catch (error) {
      showToast(error.message || 'Reject failed.', 'error');
    }
  }

  if (authLoading) {
    return <main><div className="center-panel">Loading secure session...</div></main>;
  }

  if (!auth.user) {
    return (
      <main className="auth-layout">
        <AuthPanel onSubmit={handleAuthSubmit} />
        {supabaseConfigState.isUsingServiceRoleInBrowser && (
          <div className="config-warning">
            Supabase URL is set, but the frontend key is a service-role key. Replace it with the anon public key to enable Supabase login.
          </div>
        )}
        {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
      </main>
    );
  }

  if (!isApproved) {
    return (
      <main className="auth-layout">
        <section className="approval-panel">
          <ShieldCheck size={34} />
          <h1>Approval pending</h1>
          <p>Your registration has been received. An HR admin needs to approve this account before the dashboard opens.</p>
          <button className="ghost-button" onClick={handleSignOut}>Use another account</button>
        </section>
        {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
      </main>
    );
  }

  return (
    <main className="portal-shell">
      <aside className="side-nav">
        <div className="brand-row">
          <div className="brand-mark">H</div>
          <div>
            <h1>HR Portal</h1>
            <p>System Online</p>
          </div>
        </div>
        <nav className="nav-stack" aria-label="Portal tabs">
          <button className={activeTab === 'dashboard' ? 'active' : ''} onClick={() => setActiveTab('dashboard')}>
            <LayoutDashboard size={19} /> Dashboard
          </button>
          <button className={activeTab === 'approval' ? 'active' : ''} onClick={() => setActiveTab('approval')}>
            <UserCheck size={19} /> Approval
            {approvals.length > 0 && <span>{approvals.length}</span>}
          </button>
        </nav>
        <div className="side-note">
          <ShieldCheck size={18} />
          <strong>HR console</strong>
          <p>Attendance records, approvals, and corrections live in one focused workspace.</p>
        </div>
      </aside>

      <section className="portal-content">
        <header className="app-topbar">
          <div className="top-search">
            <Search size={17} />
            <input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder="Search agents..." />
          </div>
          <div className="status-pill live">
            HR Administrator (admin)
          </div>
          <button className="ghost-button signout-button" onClick={handleSignOut}>
            <LogOut size={17} /> Sign out
          </button>
        </header>

        {activeTab === 'dashboard' ? (
          <DashboardView
            departments={departments}
            editing={editing}
            filteredRecords={filteredRecords}
            filters={filters}
            loading={loading}
            missedCheckoutRecords={missedCheckoutRecords}
            months={months}
            onEdit={setEditing}
            onFilters={setFilters}
            onSave={saveRecord}
            stats={stats}
          />
        ) : (
          <ApprovalView
            approvals={approvals}
            loading={approvalsLoading}
            onApprove={handleApprove}
            onReject={handleReject}
            onRefresh={refreshApprovals}
          />
        )}
      </section>

      {editing && (
        <EditDialog
          record={editing}
          departments={departments}
          onCancel={() => setEditing(null)}
          onSave={saveRecord}
        />
      )}

      {toast && <div className={`toast ${toast.type}`}>{toast.message}</div>}
    </main>
  );
}

function DashboardView({ departments, filteredRecords, filters, loading, missedCheckoutRecords, months, onEdit, onFilters, stats }) {
  function showMissedCheckouts() {
    onFilters({ ...filters, status: 'missing_check_out', actionableOnly: true, sort: 'desc' });
  }

  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <h2>Attendance Dashboard</h2>
          <p>Monitor department-wise attendance, missed checkouts, and HR corrections.</p>
        </div>
      </div>

      {missedCheckoutRecords.length > 0 && (
        <button className="alert-strip blink-alert alert-button" type="button" onClick={showMissedCheckouts}>
          <AlertTriangle size={22} />
          <div>
            <strong>{missedCheckoutRecords.length} previous-day missed checkout alert{missedCheckoutRecords.length === 1 ? '' : 's'}</strong>
            <span>Click to show missed checkout records.</span>
          </div>
        </button>
      )}

      <section className="metrics">
        <Metric icon={<Users />} label="Agents" value={stats.agents} />
        <Metric icon={<Clock3 />} label="Records" value={stats.days} />
        <Metric icon={<AlertTriangle />} label="Missed Checkouts" value={stats.missed} tone="danger" />
        <Metric icon={<Clock3 />} label="Today Pending" value={stats.pendingToday} />
        <Metric icon={<CheckCircle2 />} label="Net Hours" value={minutesToLabel(stats.totalMinutes)} />
        <Metric icon={<Clock3 />} label="Overtime" value={minutesToLabel(stats.overtime)} />
      </section>

      <section className="toolbar" aria-label="Attendance filters">
        <div className="field">
          <Filter size={17} />
          <select value={filters.month} onChange={(event) => onFilters({ ...filters, month: event.target.value, date: '', actionableOnly: false })}>
            {months.map((month) => <option key={month} value={month}>{month}</option>)}
          </select>
        </div>
        <div className="field">
          <input
            aria-label="Specific date"
            type="date"
            value={filters.date}
            onChange={(event) => onFilters({
              ...filters,
              date: event.target.value,
              month: event.target.value ? dateToMonth(event.target.value) : filters.month,
              actionableOnly: false
            })}
          />
        </div>
        <div className="field">
          <select value={filters.department} onChange={(event) => onFilters({ ...filters, department: event.target.value, actionableOnly: false })}>
            <option value="all">All departments</option>
            {departments.map((department) => (
              <option key={department.slug} value={department.slug}>{department.name}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <select value={filters.status} onChange={(event) => onFilters({ ...filters, status: event.target.value, actionableOnly: false })}>
            <option value="all">All statuses</option>
            <option value="complete">Complete</option>
            <option value="missing_check_out">Missed checkout</option>
            <option value="missing_check_in">Missed check-in</option>
            <option value="off_day">Off day</option>
          </select>
        </div>
        <button className="ghost-button" onClick={() => onFilters({ ...filters, sort: filters.sort === 'asc' ? 'desc' : 'asc' })}>
          Date {filters.sort === 'asc' ? 'oldest first' : 'newest first'}
        </button>
        {filters.actionableOnly && (
          <button className="ghost-button clear-filter-button" onClick={() => onFilters({ ...filters, status: 'all', actionableOnly: false })}>
            Clear missed filter
          </button>
        )}
      </section>

      <section className="table-shell">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Agent</th>
              <th>Department</th>
              <th>Check-In</th>
              <th>Check-Out</th>
              <th>Net Hours</th>
              <th>Overtime</th>
              <th>Status</th>
              <th aria-label="Actions"></th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan="9" className="empty-cell">Loading attendance records...</td></tr>}
            {!loading && filteredRecords.length === 0 && <tr><td colSpan="9" className="empty-cell">No records match these filters.</td></tr>}
            {!loading && filteredRecords.map((row) => (
              <tr key={row.id} className={isActionableMissedCheckout(row) ? 'needs-action' : isToday(row.work_date) ? 'today-row' : ''}>
                <td>{displayDate(row.work_date)}</td>
                <td>
                  <strong>{row.agent_name}</strong>
                  {row.is_edited && <span className="mini-badge">edited</span>}
                </td>
                <td>{row.department_name}</td>
                <td>{displayTime(row.check_in)}</td>
                <td>{displayTime(row.check_out)}</td>
                <td>{minutesToLabel(row.total_minutes)}</td>
                <td>{row.overtime_minutes ? minutesToLabel(row.overtime_minutes) : '-'}</td>
                <td><StatusBadge status={row.status} workDate={row.work_date} /></td>
                <td>
                  <button className="icon-button" onClick={() => onEdit(row)} title="Edit attendance record">
                    <Edit3 size={18} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function ApprovalView({ approvals, loading, onApprove, onReject, onRefresh }) {
  return (
    <div className="page-content">
      <div className="page-heading">
        <div>
          <p className="eyebrow green-eyebrow">Access Control</p>
          <h2>User approvals</h2>
          <p>Approve registered users before they can access the attendance dashboard.</p>
        </div>
        <button className="ghost-button signout-button" onClick={onRefresh}><RotateCcw size={17} /> Refresh</button>
      </div>

      <section className="table-shell approval-table-shell">
        <table className="approval-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Company</th>
              <th>Status</th>
              <th>Purpose</th>
              <th className="actions-column">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan="6" className="empty-table-cell">Loading approval queue...</td></tr>}
            {!loading && approvals.length === 0 && <tr><td colSpan="6" className="empty-table-cell">No pending registrations.</td></tr>}
            {!loading && approvals.map((user) => (
              <tr key={user.id}>
                <td><strong>{user.display_name}</strong></td>
                <td>{user.email}</td>
                <td>{user.company || '-'}</td>
                <td><span className="badge pending_badge">Pending</span></td>
                <td className="purpose-cell">{user.purpose || '-'}</td>
                <td>
                  <div className="approval-actions">
                    <button className="primary-button compact-button" onClick={() => onApprove(user.id)}><CheckSquare size={16} /> Approve</button>
                    <button className="danger-button compact-button" onClick={() => onReject(user.id)}><X size={16} /> Reject</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Metric({ icon, label, value, tone = '' }) {
  return (
    <article className={`metric ${tone}`}>
      {icon}
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function StatusBadge({ status, workDate }) {
  if (status === 'missing_check_out' && isToday(workDate)) {
    return <span className="badge pending_today">Checked in today</span>;
  }

  const labels = {
    complete: 'Complete',
    missing_check_in: 'Missing check-in',
    missing_check_out: 'Missed checkout',
    off_day: 'Off day'
  };
  return <span className={`badge ${status}`}>{labels[status] || status}</span>;
}

function AuthPanel({ onSubmit }) {
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({
    email: '',
    password: '',
    displayName: '',
    company: '',
    purpose: '',
    resetToken: '',
    newPassword: ''
  });

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function submit(event) {
    event.preventDefault();
    onSubmit({ ...form, mode });
  }

  return (
    <section className={`auth-panel auth-mode-${mode}`}>
      <div className="auth-brand">
        <div className="auth-logo">H</div>
        <div>
          <h1>HR Portal</h1>
          <p>Secure Portal Access</p>
        </div>
      </div>

      <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
        {['login', 'register', 'forgot'].map((item) => (
          <button key={item} className={mode === item ? 'active' : ''} type="button" onClick={() => setMode(item)}>
            {item === 'login' ? 'Login' : item === 'register' ? 'Register' : 'Forgot'}
          </button>
        ))}
      </div>

      <form className="auth-form" onSubmit={submit}>
        <div className="auth-form-body">
          {mode === 'register' && (
            <>
              <label>
                Full name
                <input value={form.displayName} onChange={(event) => update('displayName', event.target.value)} required />
              </label>
              <label>
                Company
                <input value={form.company} onChange={(event) => update('company', event.target.value)} />
              </label>
              <label>
                Purpose
                <textarea value={form.purpose} onChange={(event) => update('purpose', event.target.value)} placeholder="Tell the admin why you need portal access" rows="4" />
              </label>
            </>
          )}

          <label>
            Email
            <input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} required />
          </label>

          {mode === 'forgot' && (
            <>
              <button className="secondary-auth-button" type="button" onClick={() => onSubmit({ ...form, mode })}>
                <RotateCcw size={17} /> Create reset token
              </button>
              <label>
                Reset token
                <input value={form.resetToken} onChange={(event) => update('resetToken', event.target.value)} />
              </label>
              <label>
                New password
                <input type="password" value={form.newPassword} onChange={(event) => update('newPassword', event.target.value)} />
              </label>
            </>
          )}

          {mode !== 'forgot' && (
            <label>
              Password
              <input type="password" value={form.password} onChange={(event) => update('password', event.target.value)} required minLength="6" />
            </label>
          )}
        </div>

        <button className="primary-button auth-submit" type="submit">
          {mode === 'login' ? <LockKeyhole size={17} /> : mode === 'register' ? <UserPlus size={17} /> : <CheckSquare size={17} />}
          {mode === 'login' ? 'Login' : mode === 'register' ? 'Request Access' : 'Reset Password'}
        </button>
      </form>

      <p className="auth-note">
        {mode === 'login' && 'Only approved accounts can access the console.'}
        {mode === 'register' && 'Your account lands in the admin approval queue before login is enabled.'}
        {mode === 'forgot' && 'Until email delivery is connected, the reset flow is handled by Supabase Auth.'}
      </p>
    </section>
  );
}

function EditDialog({ record, departments, onCancel, onSave }) {
  const [form, setForm] = useState({
    agent_name: record.agent_name,
    department_id: record.department_id,
    check_in: localDateTimeValue(record.check_in),
    check_out: localDateTimeValue(record.check_out),
    adjustment_minutes: record.adjustment_minutes || 0,
    notes: record.notes || '',
    edited_by: 'HR Admin'
  });

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function submit(event) {
    event.preventDefault();
    onSave({
      ...form,
      check_in: datetimeLocalToIso(form.check_in),
      check_out: datetimeLocalToIso(form.check_out)
    });
  }

  function setCheckoutNow() {
    const value = localDateTimeValue(new Date().toISOString());
    update('check_out', value);
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <form className="modal" onSubmit={submit}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">Edit attendance</p>
            <h2>{displayDate(record.work_date)}</h2>
          </div>
          <button type="button" className="ghost-button" onClick={onCancel}>Cancel</button>
        </div>

        <label>
          Agent name
          <input value={form.agent_name} onChange={(event) => update('agent_name', event.target.value)} />
        </label>

        <label>
          Department
          <select value={form.department_id} onChange={(event) => update('department_id', event.target.value)}>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>{department.name}</option>
            ))}
          </select>
        </label>

        <div className="two-col">
          <label>
            Check-in
            <input type="datetime-local" value={form.check_in} onChange={(event) => update('check_in', event.target.value)} />
          </label>
          <label>
            Check-out
            <input type="datetime-local" value={form.check_out} onChange={(event) => update('check_out', event.target.value)} />
          </label>
        </div>

        {record.status === 'missing_check_out' && (
          <button type="button" className="alert-action" onClick={setCheckoutNow}>
            <Clock3 size={17} /> Create checkout for current time
          </button>
        )}

        <label>
          Manual adjustment minutes
          <input type="number" value={form.adjustment_minutes} onChange={(event) => update('adjustment_minutes', event.target.value)} />
        </label>

        <label>
          Notes
          <textarea value={form.notes} onChange={(event) => update('notes', event.target.value)} rows="3" />
        </label>

        <div className="modal-actions">
          <button type="submit" className="primary-button"><Save size={17} /> Save changes</button>
        </div>
      </form>
    </div>
  );
}
