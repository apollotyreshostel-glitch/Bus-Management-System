import { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Pencil,
  KeyRound,
  Search,
  Eye,
  Power,
  AlertTriangle,
  Mail,
  Hash,
  User,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api';
import { useAuth } from '../context/AuthContext';
import { useSettings } from '../context/SettingsContext';
import { useConfirm } from '../components/Confirm';
import Modal from '../components/Modal';
import { ActiveBadge, Empty, Field, PageHeader, RoleBadge, TableSkeleton } from '../components/ui';
import { fmtDateTime } from '../utils/format';

function SuperAdminFormModal({ item, isSelf, onClose, onSaved }) {
  const [f, setF] = useState({
    superAdminId: item?.superAdminId || '',
    name: item?.name || '',
    email: item?.email || '',
    username: item?.username || '',
    password: '',
    isActive: item?.isActive ?? true,
  });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (item) {
        const url = isSelf ? '/super-admins/me' : `/super-admins/${item._id}`;
        const payload = isSelf ? { name: f.name, email: f.email } : { name: f.name, email: f.email, isActive: f.isActive };
        const r = await api.put(url, payload);
        toast.success('Super Admin profile updated');
        onSaved(r.data.superAdmin);
      } else {
        const payload = {
          name: f.name,
          email: f.email,
          username: f.username,
          password: f.password,
          isActive: f.isActive,
          ...(f.superAdminId.trim() ? { superAdminId: f.superAdminId.trim().toUpperCase() } : {}),
        };
        const r = await api.post('/super-admins', payload);
        toast.success('Super Admin account created');
        onSaved(r.data.superAdmin);
      }
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={item ? (isSelf ? 'Edit My Profile' : 'Edit Super Admin') : 'Create Super Admin'} onClose={onClose}>
      <form onSubmit={submit}>
        <div className="grid2">
          <Field label="Super Admin ID" hint={item ? 'Immutable identifier' : 'Optional (auto-generated if blank)'}>
            <input
              value={f.superAdminId}
              onChange={(e) => setF({ ...f, superAdminId: e.target.value.toUpperCase() })}
              disabled={!!item}
              maxLength={32}
              placeholder="e.g. SA-0002"
            />
          </Field>
          <Field label="Username" required>
            <input
              value={f.username}
              onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase() })}
              disabled={!!item}
              required
              minLength={3}
              maxLength={40}
              autoCapitalize="none"
              placeholder="e.g. sa_ops"
            />
          </Field>
        </div>

        <Field label="Full Name" required>
          <input
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
            required
            minLength={2}
            maxLength={100}
            placeholder="Full official name"
          />
        </Field>

        <Field label="Email Address" required>
          <input
            type="email"
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value.toLowerCase() })}
            required
            maxLength={120}
            placeholder="superadmin@company.com"
          />
        </Field>

        {!item && (
          <Field label="Initial Password" hint="Min 8 characters with uppercase, lowercase and a number" required>
            <input
              type="password"
              autoComplete="new-password"
              value={f.password}
              onChange={(e) => setF({ ...f, password: e.target.value })}
              required
              minLength={8}
            />
          </Field>
        )}

        {!isSelf && (
          <label className="check" style={{ marginTop: 8 }}>
            <input
              type="checkbox"
              checked={f.isActive}
              onChange={(e) => setF({ ...f, isActive: e.target.checked })}
            />
            <span>Account Active</span>
          </label>
        )}

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : item ? 'Save Changes' : 'Create Super Admin'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SuperAdminPasswordModal({ item, isSelf, onClose, onSaved }) {
  const [f, setF] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (f.newPassword !== f.confirm) return toast.error('Passwords do not match');
    setBusy(true);
    try {
      if (isSelf) {
        const r = await api.post('/super-admins/me/change-password', {
          currentPassword: f.currentPassword,
          newPassword: f.newPassword,
        });
        if (r.data.token) localStorage.setItem('token', r.data.token);
        toast.success('Your password has been updated');
      } else {
        const r = await api.post(`/super-admins/${item._id}/change-password`, {
          newPassword: f.newPassword,
        });
        if (r.data.token) localStorage.setItem('token', r.data.token);
        toast.success(r.data.message || 'Password updated');
      }
      onSaved();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={isSelf ? 'Change My Password' : `Reset Password — ${item.superAdminId}`} onClose={onClose} small>
      <form onSubmit={submit}>
        {isSelf && (
          <Field label="Current Password" required>
            <input
              type="password"
              autoComplete="current-password"
              value={f.currentPassword}
              onChange={(e) => setF({ ...f, currentPassword: e.target.value })}
              required
            />
          </Field>
        )}
        <Field label="New Password" hint="Min 8 characters with uppercase, lowercase and a number" required>
          <input
            type="password"
            autoComplete="new-password"
            value={f.newPassword}
            onChange={(e) => setF({ ...f, newPassword: e.target.value })}
            required
            minLength={8}
          />
        </Field>
        <Field label="Confirm New Password" required>
          <input
            type="password"
            autoComplete="new-password"
            value={f.confirm}
            onChange={(e) => setF({ ...f, confirm: e.target.value })}
            required
            minLength={8}
          />
        </Field>
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Updating…' : 'Update Password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SuperAdminDetailModal({ item, tz, onClose }) {
  return (
    <Modal title={`Super Admin Details — ${item.superAdminId}`} onClose={onClose} small>
      <div style={{ display: 'grid', gap: 12, fontSize: 13.5 }}>
        <div><strong>Super Admin ID:</strong> {item.superAdminId}</div>
        <div><strong>Full Name:</strong> {item.name}</div>
        <div><strong>Username:</strong> <code>{item.username}</code></div>
        <div><strong>Email:</strong> {item.email}</div>
        <div><strong>Role:</strong> <RoleBadge role={item.role} /></div>
        <div><strong>Status:</strong> <ActiveBadge active={item.isActive} /></div>
        <div><strong>Last Login:</strong> {item.lastLoginAt ? fmtDateTime(item.lastLoginAt, tz) : 'Never'}</div>
        <div><strong>Created:</strong> {fmtDateTime(item.createdAt, tz)}</div>
        <div><strong>Updated:</strong> {fmtDateTime(item.updatedAt, tz)}</div>
      </div>
      <div className="modal-actions">
        <button type="button" className="btn btn-primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}

export default function SuperAdmins() {
  const { user, setUser } = useAuth();
  const { settings } = useSettings();
  const confirm = useConfirm();
  const tz = settings?.timezone;

  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [editItem, setEditItem] = useState(null); // null | 'new' | { ...account }
  const [pwItem, setPwItem] = useState(null);
  const [viewItem, setViewItem] = useState(null);

  const loadProfile = useCallback(async () => {
    try {
      const r = await api.get('/super-admins/me');
      setProfile(r.data.superAdmin);
      setUser((prev) => ({ ...(prev || {}), ...r.data.superAdmin }));
    } catch (err) {
      toast.error(errMsg(err));
    }
  }, [setUser]);

  const loadList = useCallback(async () => {
    try {
      const r = await api.get('/super-admins', { params: { q: q || undefined } });
      setItems(r.data.items);
    } catch (err) {
      toast.error(errMsg(err));
    }
  }, [q]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const t = setTimeout(loadList, 200);
    return () => clearTimeout(t);
  }, [loadList]);

  const refreshAll = () => {
    loadProfile();
    loadList();
  };

  const toggleStatus = async (sa) => {
    const action = sa.isActive ? 'Deactivate' : 'Activate';
    const ok = await confirm({
      title: `${action} ${sa.superAdminId}?`,
      message: sa.isActive
        ? `${sa.name} will be signed out of all devices and blocked from signing in.`
        : `${sa.name} will regain Super Admin access.`,
      danger: sa.isActive,
      confirmText: action,
    });
    if (!ok) return;

    try {
      await api.patch(`/super-admins/${sa._id}/status`, { isActive: !sa.isActive });
      toast.success(`Super Admin ${sa.isActive ? 'deactivated' : 'activated'}`);
      refreshAll();
    } catch (err) {
      toast.error(errMsg(err));
    }
  };

  const isSelf = (acc) => acc && (String(acc._id) === String(user?._id) || String(acc._id) === String(profile?._id));

  return (
    <>
      <PageHeader
        title="Super Admin Management"
        subtitle="Database-backed Super Admin accounts, profile details, and access control"
      >
        <button className="btn btn-primary" onClick={() => setEditItem('new')}>
          <UserPlus size={16} /> New Super Admin
        </button>
      </PageHeader>

      {profile?.mustChangePassword && (
        <div
          className="card"
          style={{
            borderLeft: '4px solid #f59e0b',
            background: '#fffbeb',
            marginBottom: 16,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#92400e', fontSize: 13.5 }}>
            <AlertTriangle size={18} />
            <span>You are using an initial password. Please change your password now to secure this Super Admin account.</span>
          </div>
          <button className="btn btn-primary" onClick={() => setPwItem(profile)}>
            <KeyRound size={15} /> Change Password
          </button>
        </div>
      )}

      {/* LOGGED-IN SUPER ADMIN PROFILE */}
      {profile && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 14,
                  background: 'var(--primary-soft)',
                  color: 'var(--primary)',
                  display: 'grid',
                  placeItems: 'center',
                }}
              >
                <ShieldCheck size={26} />
              </div>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <h2 style={{ margin: 0, fontSize: 18 }}>{profile.name}</h2>
                  <RoleBadge role={profile.role} />
                  <ActiveBadge active={profile.isActive} />
                </div>
                <div className="muted" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 6, fontSize: 13 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Hash size={14} /> <strong>{profile.superAdminId}</strong>
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <User size={14} /> {profile.username}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Mail size={14} /> {profile.email}
                  </span>
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={() => setEditItem(profile)}>
                <Pencil size={15} /> Edit Profile
              </button>
              <button className="btn btn-primary" onClick={() => setPwItem(profile)}>
                <KeyRound size={15} /> Change Password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DIRECTORY TABLE */}
      <div className="card">
        <div className="toolbar" style={{ marginBottom: 14 }}>
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 380 }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-light)' }} />
            <input
              placeholder="Search by ID, name, username, or email…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ paddingLeft: 36 }}
            />
          </div>
        </div>

        <div className="table-wrap">
          {!items ? (
            <TableSkeleton cols={7} rows={3} />
          ) : items.length === 0 ? (
            <Empty title="No Super Admin accounts found" />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Full Name</th>
                  <th>Username</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Last Login</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((sa) => (
                  <tr key={sa._id}>
                    <td><code>{sa.superAdminId}</code></td>
                    <td>
                      <strong>{sa.name}</strong>
                      {isSelf(sa) && <span className="muted" style={{ marginLeft: 6, fontSize: 12 }}>(You)</span>}
                    </td>
                    <td>{sa.username}</td>
                    <td>{sa.email}</td>
                    <td><ActiveBadge active={sa.isActive} /></td>
                    <td>{sa.lastLoginAt ? fmtDateTime(sa.lastLoginAt, tz) : 'Never'}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button className="btn btn-sm" title="View Details" onClick={() => setViewItem(sa)} style={{ marginRight: 6 }}>
                        <Eye size={14} />
                      </button>
                      <button className="btn btn-sm" title="Edit Profile" onClick={() => setEditItem(sa)} style={{ marginRight: 6 }}>
                        <Pencil size={14} />
                      </button>
                      <button className="btn btn-sm" title="Change / Reset Password" onClick={() => setPwItem(sa)} style={{ marginRight: 6 }}>
                        <KeyRound size={14} />
                      </button>
                      {!isSelf(sa) && (
                        <button
                          className={`btn btn-sm ${sa.isActive ? 'btn-danger' : ''}`}
                          title={sa.isActive ? 'Deactivate' : 'Activate'}
                          onClick={() => toggleStatus(sa)}
                        >
                          <Power size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {editItem && (
        <SuperAdminFormModal
          item={editItem === 'new' ? null : editItem}
          isSelf={editItem !== 'new' && isSelf(editItem)}
          onClose={() => setEditItem(null)}
          onSaved={() => {
            setEditItem(null);
            refreshAll();
          }}
        />
      )}

      {pwItem && (
        <SuperAdminPasswordModal
          item={pwItem}
          isSelf={isSelf(pwItem)}
          onClose={() => setPwItem(null)}
          onSaved={() => {
            setPwItem(null);
            refreshAll();
          }}
        />
      )}

      {viewItem && <SuperAdminDetailModal item={viewItem} tz={tz} onClose={() => setViewItem(null)} />}
    </>
  );
}
