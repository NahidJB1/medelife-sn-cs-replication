'use strict';

let currentSectionId = 'section-dashboard';
let verifyStatusFilter = 'pending';
let moderationTab = 'pending';
let familyAngelTab = 'family';
let logsTab = 'admin';

let masterVerifications = [];
let masterUsers = [];
let masterDoctors = [];
let masterPharmacies = [];
let masterModeration = [];
let masterAppointments = [];
let masterFamilyAngel = { family_connections: [], angel_connections: [], emergency_requests: [] };
let masterRxShares = [];
let masterLogs = [];

let activeReviewUid = null;
let activeReviewRole = null;
let currentTargetUid = null;
let isActivationMode = false;
let resetTargetUid = null;
let pendingConfirmAction = null;

const SECTION_META = {
    'section-dashboard': {
        title: 'Overview Analytics',
        subtitle: 'Platform health, verification queues, and clinical governance',
    },
    'section-verifications': {
        title: 'Verification Center',
        subtitle: 'Review identity, council, and pharmacy license credentials',
    },
    'section-moderation': {
        title: 'Community Moderation',
        subtitle: 'Review reported content and manage public posts',
    },
    'section-appointments': {
        title: 'Appointments & QR',
        subtitle: 'Track scheduled consultations and QR walk-in registrations',
    },
    'section-users': {
        title: 'All Users Management',
        subtitle: 'Search platform accounts, enforce discipline, or reset credentials',
    },
    'section-doctors': {
        title: 'Doctor Management',
        subtitle: 'Verify medical licenses and inspect clinician directories',
    },
    'section-pharmacies': {
        title: 'Pharmacy Directory',
        subtitle: 'Inspect pharmacy establishment profiles and license verification',
    },
    'section-family-angel': {
        title: 'Family & Angel Protocol',
        subtitle: 'Oversee caregiver permissions, Angel links, and emergencies',
    },
    'section-rx-shares': {
        title: 'Pharmacy Rx Shares',
        subtitle: 'Monitor patient prescription barcode shares and revocations',
    },
    'section-logs': {
        title: 'System Audit Logs',
        subtitle: 'Immutable administrative actions and clinical access records',
    },
};

document.addEventListener('DOMContentLoaded', () => {
    setupNavigation();
    bindFilters();
    bindModals();
    loadDashboardData();
    loadVerificationQueue('pending', true);
    loadPendingModerationBadge();
});

function esc(v) {
    return typeof escapeHTML === 'function' ? escapeHTML(v ?? '') : String(v ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function escAttr(v) {
    return typeof escapeJsAttr === 'function' ? escapeJsAttr(v ?? '') : String(v ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function fmtDate(val) {
    if (!val) return '-';
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? String(val) : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function fmtDateTime(val) {
    if (!val) return '-';
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? String(val) : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
        toast.classList.add('fade-out');
        setTimeout(() => toast.remove(), 260);
    }, 3200);
}

function toggleAdminSidebar() {
    const sidebar = document.getElementById('adminSidebar');
    const overlay = document.getElementById('sidebarOverlay');
    if (!sidebar) return;
    const open = !sidebar.classList.contains('active');
    sidebar.classList.toggle('active', open);
    if (overlay) overlay.classList.toggle('active', open);
}

function toggleAdminTheme() {
    const dark = !document.body.classList.contains('dark-mode');
    document.body.classList.toggle('dark-mode', dark);
    localStorage.setItem('darkMode', dark ? 'true' : 'false');
}

function setupNavigation() {
    document.querySelectorAll('.nav-links li[data-target]').forEach(item => {
        item.addEventListener('click', () => {
            activateSection(item.getAttribute('data-target'));
            if (window.innerWidth <= 768) {
                const sidebar = document.getElementById('adminSidebar');
                if (sidebar?.classList.contains('active')) toggleAdminSidebar();
            }
        });
    });
}

function activateSection(targetId) {
    if (!targetId) return;
    currentSectionId = targetId;

    document.querySelectorAll('.nav-links li[data-target]').forEach(li => {
        li.classList.toggle('active', li.getAttribute('data-target') === targetId);
    });
    document.querySelectorAll('.content-section').forEach(sec => {
        sec.classList.toggle('active', sec.id === targetId);
    });

    const meta = SECTION_META[targetId] || { title: 'Overview Analytics', subtitle: '' };
    const h1 = document.querySelector('.top-bar h1');
    const sub = document.getElementById('pageSubtitle');
    if (h1) h1.textContent = meta.title;
    if (sub) sub.textContent = meta.subtitle;

    refreshCurrentSection();
}

function refreshCurrentSection() {
    switch (currentSectionId) {
        case 'section-dashboard':
            loadDashboardData();
            break;
        case 'section-verifications':
            loadVerificationQueue(verifyStatusFilter);
            break;
        case 'section-moderation':
            loadModerationSection();
            break;
        case 'section-appointments':
            loadAppointmentsSection();
            break;
        case 'section-users':
            loadAllUsers();
            break;
        case 'section-doctors':
            loadAllDoctors();
            break;
        case 'section-pharmacies':
            loadAllPharmacies();
            break;
        case 'section-family-angel':
            loadFamilyAngelSection();
            break;
        case 'section-rx-shares':
            loadRxSharesSection();
            break;
        case 'section-logs':
            loadAuditLogsSection();
            break;
    }
}

function bindFilters() {
    document.getElementById('search-verifications')?.addEventListener('input', applyVerificationFilter);
    document.getElementById('search-moderation')?.addEventListener('input', renderModerationList);
    document.getElementById('filter-appt-status')?.addEventListener('change', loadAppointmentsSection);
    document.getElementById('filter-appt-channel')?.addEventListener('change', loadAppointmentsSection);
    document.getElementById('search-appointments')?.addEventListener('input', loadAppointmentsSection);
    document.getElementById('search-all-users')?.addEventListener('input', applyUserFilters);
    document.getElementById('filter-role')?.addEventListener('change', applyUserFilters);
    document.getElementById('filter-status')?.addEventListener('change', applyUserFilters);
    document.getElementById('search-all-doctors')?.addEventListener('input', applyDoctorFilters);
    document.getElementById('filter-doctor-verify')?.addEventListener('change', applyDoctorFilters);
    document.getElementById('search-all-pharmacies')?.addEventListener('input', applyPharmacyFilters);
    document.getElementById('filter-pharmacy-verify')?.addEventListener('change', applyPharmacyFilters);
    document.getElementById('search-family-angel')?.addEventListener('input', loadFamilyAngelSection);
    document.getElementById('filter-rx-status')?.addEventListener('change', loadRxSharesSection);
    document.getElementById('search-rx-shares')?.addEventListener('input', loadRxSharesSection);
    document.getElementById('search-audit-logs')?.addEventListener('input', loadAuditLogsSection);
}

// Overview Analytics & Inline Bar Charts
async function loadDashboardData() {
    try {
        const res = await fetch('get_dashboard_metrics.php', { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') {
            showToast(result.message || 'Failed to load dashboard metrics.', 'error');
            return;
        }
        updateDashboardUI(result.data);
    } catch (_) {
        showToast('Network error loading dashboard metrics.', 'error');
    }
}

function updateDashboardUI(data) {
    const appts = data.appointments_today || {};
    const summary = data.platform_summary || {};
    const sec = data.security_metrics || {};
    const social = data.social_engagement || {};

    let totalUsers = 0;
    (data.user_growth || []).forEach(r => { totalUsers += parseInt(r.total_users || 0, 10); });

    let pendingEmerg = 0;
    (data.emergencies || []).forEach(e => { if (e.status === 'pending') pendingEmerg = parseInt(e.total_requests || 0, 10); });

    const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };

    setText('kpi-appointments', parseInt(appts.total_booked || 0, 10));
    setText('kpi-appointments-meta', `Total all-time: ${parseInt(summary.total_appointments || 0, 10)}`);

    setText('kpi-users', totalUsers);
    const verifiedProviders = parseInt(summary.verified_doctors || 0, 10) + parseInt(summary.verified_pharmacies || 0, 10);
    setText('kpi-users-meta', `Verified providers: ${verifiedProviders}`);

    setText('kpi-secured', parseInt(sec.secured_documents || 0, 10));
    setText('kpi-secured-meta', `Clinical access events: ${parseInt(summary.clinical_access_total || 0, 10)}`);

    setText('kpi-emergencies', pendingEmerg);
    setText('kpi-queues-meta', `Verifications: ${parseInt(summary.pending_verifications || 0, 10)} | Reports: ${parseInt(summary.pending_community_reports || 0, 10)}`);

    setText('snap-qr-walkins', parseInt(summary.total_qr_walkins || 0, 10));
    setText('snap-family-links', parseInt(summary.active_family_links || 0, 10));
    setText('snap-rx-shares', parseInt(summary.active_rx_shares || 0, 10));
    setText('snap-community-posts', parseInt(social.total_posts || 0, 10));

    const rawDocs = (data.documents || []).map((d, idx) => ({
        label: d.doc_category || 'Uncategorized',
        value: parseInt(d.total_uploads || 0, 10),
        tone: idx === 0 ? 'accent' : 'dark',
    }));
    const docSum = rawDocs.reduce((s, x) => s + x.value, 0);
    const docs = rawDocs.slice(0, 6);
    if (rawDocs.length > 6) {
        const otherSum = rawDocs.slice(6).reduce((s, x) => s + x.value, 0);
        docs.push({ label: 'Other categories', value: otherSum, tone: 'muted' });
    }
    setText('chart-docs-total', `${docSum} total`);
    renderBarChart('documentChartBars', docs, 'No uploaded documents recorded yet.');

    const funnel = [
        { label: 'Booked', value: parseInt(appts.total_booked || 0, 10), tone: 'dark' },
        { label: 'Pending', value: parseInt(appts.total_pending || 0, 10), tone: 'muted' },
        { label: 'Accepted', value: parseInt(appts.total_accepted || 0, 10), tone: 'dark' },
        { label: 'Declined', value: parseInt(appts.total_declined || 0, 10), tone: 'accent' },
    ];
    renderBarChart('appointmentChartBars', funnel, 'No appointment activity today.');
}

function renderBarChart(containerId, items, emptyText) {
    const wrap = document.getElementById(containerId);
    if (!wrap) return;
    if (!items.length || items.every(i => i.value === 0)) {
        wrap.innerHTML = `<p class="empty-panel" style="padding:18px;">${esc(emptyText)}</p>`;
        return;
    }
    const maxVal = Math.max(1, ...items.map(i => i.value));
    wrap.innerHTML = items.map(i => {
        const pct = Math.max(4, Math.round((i.value / maxVal) * 100));
        const toneCls = i.tone === 'accent' ? 'is-accent' : (i.tone === 'muted' ? 'is-muted' : '');
        return `
            <div class="bar-row">
                <span class="bar-row-label" title="${esc(i.label)}">${esc(i.label)}</span>
                <div class="bar-track" aria-hidden="true">
                    <div class="bar-fill ${toneCls}" style="width: ${pct}%;"></div>
                </div>
                <span class="bar-val">${i.value}</span>
            </div>`;
    }).join('');
}

async function loadPendingModerationBadge() {
    try {
        const res = await fetch('../api/moderation.php', { cache: 'no-store' });
        const list = await res.json();
        const pill = document.getElementById('badge-reports-count');
        if (!pill) return;
        const count = Array.isArray(list) ? list.length : 0;
        pill.textContent = String(count);
        pill.style.display = count > 0 ? 'inline-flex' : 'none';
    } catch (_) {}
}

// Verification Center
function switchVerificationTab(status, btn) {
    verifyStatusFilter = status;
    btn?.parentElement?.querySelectorAll('.inner-tab').forEach(b => b.classList.remove('active'));
    btn?.classList.add('active');
    loadVerificationQueue(status);
}

async function loadVerificationQueue(status = 'pending', badgeOnly = false) {
    const tbody = document.getElementById('master-verify-table');
    if (tbody && !badgeOnly) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading submissions...</td></tr>';
    }
    try {
        const res = await fetch(`../api/get_verification_queue.php?status=${encodeURIComponent(status)}`, { cache: 'no-store' });
        const result = await res.json();
        if (result.status !== 'success') throw new Error(result.message || 'Load failed');
        const rows = result.data || [];

        if (status === 'pending') {
            const badge = document.getElementById('badge-verify-count');
            if (badge) {
                badge.textContent = String(rows.length);
                badge.style.display = rows.length > 0 ? 'inline-flex' : 'none';
            }
        }
        if (badgeOnly) return;
        masterVerifications = rows;
        applyVerificationFilter();
    } catch (err) {
        if (tbody && !badgeOnly) {
            tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--primary);padding:24px;">${esc(err.message || 'Unable to load verification queue.')}</td></tr>`;
        }
    }
}

function applyVerificationFilter() {
    const tbody = document.getElementById('master-verify-table');
    if (!tbody) return;
    const roleFilter = (document.getElementById('filter-verify-role')?.value || 'all').toLowerCase();
    const q = (document.getElementById('search-verifications')?.value || '').trim().toLowerCase();
    const list = masterVerifications.filter(req => {
        if (roleFilter !== 'all' && String(req.role || '').toLowerCase() !== roleFilter) return false;
        return !q ||
            (req.name || '').toLowerCase().includes(q) ||
            (req.email || '').toLowerCase().includes(q) ||
            (req.uid || '').toLowerCase().includes(q) ||
            (req.reg_num || '').toLowerCase().includes(q);
    });
    tbody.innerHTML = '';
    if (!list.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--gray);">No verification submissions in this view.</td></tr>';
        return;
    }

    list.forEach(req => {
        const vStatus = req.verification_status || 'pending';
        const roleLabel = req.role === 'clinic' ? 'Clinic' : (req.role === 'doctor' ? 'Doctor' : (req.role === 'pharmacy' ? 'Pharmacy' : 'Patient'));
        const credLine = [req.reg_num ? `Reg: ${req.reg_num}` : '', req.specialist || ''].filter(Boolean).join(' · ') || `${req.doc_count || 0} document(s)`;
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${esc(fmtDate(req.submitted_at))}</td>
            <td class="mono-uid">${esc((req.uid || '').slice(0, 10))}</td>
            <td>
                <div class="cell-primary">${esc(req.name)}</div>
                <div class="cell-sub">${esc(req.email || '')}</div>
            </td>
            <td>
                <span class="role-label">${esc(roleLabel)}</span>
                <div class="cell-sub">${esc(credLine)}</div>
            </td>
            <td><span class="badge ${esc(vStatus)}">${esc(vStatus.toUpperCase())}</span></td>
            <td>
                <div class="table-actions-group">
                    <button type="button" class="btn-secondary" onclick="openDocModal('${escAttr(req.uid)}', '${escAttr(req.name)}', '${escAttr(req.role)}', true)">Review</button>
                </div>
            </td>`;
        tbody.appendChild(tr);
    });
}

async function openDocModal(uid, name, role, includeAll = false) {
    activeReviewUid = uid;
    activeReviewRole = role;
    document.getElementById('doc-modal-title').textContent = `Reviewing: ${name}`;
    document.getElementById('doc-modal-subtitle').textContent = `Role: ${String(role || '').toUpperCase()} · UID: ${uid}`;
    const reasonInput = document.getElementById('verify-rejection-reason');
    if (reasonInput) reasonInput.value = '';

    const credsEl = document.getElementById('doc-user-credentials');
    const grid = document.getElementById('document-grid');
    if (credsEl) credsEl.innerHTML = '';
    if (grid) grid.innerHTML = '<div class="empty-panel" style="grid-column:1/-1;">Loading documents...</div>';

    document.getElementById('document-modal').classList.add('active');

    try {
        const res = await fetch(`../api/get_user_documents.php?uid=${encodeURIComponent(uid)}${includeAll ? '&all=1' : ''}`, { cache: 'no-store' });
        const result = await res.json();
        if (result.status !== 'success') throw new Error(result.message || 'Unable to load documents');

        const user = result.user || {};
        const isVerified = Number(user.is_verified) === 1;
        const docs = result.data || [];
        const hasPendingDocs = docs.some(d => d.status === 'pending');

        const approveBtn = document.getElementById('doc-approve-btn');
        const rejectBtn = document.getElementById('doc-reject-btn');
        const revokeBtn = document.getElementById('doc-revoke-btn');
        if (approveBtn) approveBtn.style.display = hasPendingDocs ? 'inline-flex' : 'none';
        if (rejectBtn) rejectBtn.style.display = hasPendingDocs ? 'inline-flex' : 'none';
        if (revokeBtn) revokeBtn.style.display = isVerified ? 'inline-flex' : 'none';

        if (credsEl) {
            const credPairs = [
                ['Email', user.email || '-'],
                ['Verification Status', String(user.verification_status || 'unverified').toUpperCase()],
                ['Registration / License #', user.reg_num || 'Not supplied'],
                [role === 'doctor' ? 'Specialty & Degrees' : 'Contact & Hours', role === 'doctor' ? ([user.specialist, user.degrees].filter(Boolean).join(' · ') || '-') : ([user.phone, user.time].filter(Boolean).join(' · ') || '-')],
                [role === 'doctor' ? 'Institution' : 'Address', role === 'doctor' ? (user.institute || '-') : (user.address || '-')],
                ['Phone', user.phone || '-'],
            ];
            if (role === 'clinic') {
                credPairs.push(['Area / Location', user.location || user.specialist || '-']);
                credPairs.push(['Website', Number(user.no_website) === 1 ? 'No website' : (user.website || '-')]);
            }
            credsEl.innerHTML = credPairs.map(([k, v]) => `<div class="detail-kv-card"><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join('');
        }

        if (!docs.length) {
            grid.innerHTML = '<div class="empty-panel" style="grid-column:1/-1;">No verification documents uploaded for this account yet.</div>';
            return;
        }

        grid.innerHTML = '';
        docs.forEach(doc => {
            const isPdf = /\.pdf(?:\.enc)?(?:$|%)/i.test(doc.file_path);
            const cleanType = String(doc.document_type || '').replace(/^doc_/, '').replace(/_/g, ' ');
            const docUrl = typeof safeUrl === 'function' ? safeUrl(doc.file_path) : doc.file_path;
            const statusPill = `<span class="badge ${esc(doc.status || 'pending')}">${esc((doc.status || 'pending').toUpperCase())}</span>`;

            const card = document.createElement('div');
            card.className = 'doc-preview-card';
            const previewEl = isPdf
                ? `<div class="doc-pdf-placeholder"><i class="fas fa-file-pdf" style="font-size:2.4rem;" aria-hidden="true"></i><span>PDF Document</span></div>`
                : `<img src="${esc(docUrl)}" alt="${esc(cleanType)}" class="doc-preview-img" onclick="window.open(this.src, '_blank', 'noopener')">`;
            card.innerHTML = `
                <div class="doc-preview-header"><span>${esc(cleanType)}</span>${statusPill}</div>
                ${previewEl}
                <a href="${esc(docUrl)}" target="_blank" rel="noopener noreferrer" class="btn-view-doc">Open Full Document</a>`;
            grid.appendChild(card);
        });
    } catch (err) {
        if (grid) grid.innerHTML = `<div class="alert-banner" style="grid-column:1/-1;">${esc(err.message || 'Failed to load documents.')}</div>`;
    }
}

function closeDocModal() {
    document.getElementById('document-modal')?.classList.remove('active');
    activeReviewUid = null;
}

async function processVerification(action, btn) {
    if (!activeReviewUid) return;
    const orig = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Processing...'; }

    const fd = new FormData();
    fd.append('uid', activeReviewUid);
    fd.append('action', action);
    const reason = document.getElementById('verify-rejection-reason')?.value.trim() || '';
    if (reason) fd.append('reason', reason);

    try {
        const res = await fetch('../api/verify_user_action.php', { method: 'POST', body: fd });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Verification update failed.');
        showToast(action === 'approve' ? 'Account verified.' : (action === 'revoke' ? 'Verification revoked.' : 'Submission rejected.'));
        closeDocModal();
        loadVerificationQueue(verifyStatusFilter);
        if (verifyStatusFilter !== 'pending') loadVerificationQueue('pending', true);
        if (currentSectionId === 'section-doctors') loadAllDoctors();
        if (currentSectionId === 'section-pharmacies') loadAllPharmacies();
        if (currentSectionId === 'section-dashboard') loadDashboardData();
    } catch (err) {
        showToast(err.message || 'Network error.', 'error');
    } finally {
        if (btn) { btn.innerHTML = orig; btn.disabled = false; }
    }
}

// Community Moderation
function switchModerationTab(tab, btn) {
    moderationTab = tab;
    btn?.parentElement?.querySelectorAll('.inner-tab').forEach(b => b.classList.remove('active'));
    btn?.classList.add('active');
    loadModerationSection();
}

async function loadModerationSection() {
    const wrap = document.getElementById('moderation-content-list');
    if (wrap) wrap.innerHTML = '<p class="empty-panel">Loading community moderation data...</p>';

    try {
        let url = '../api/moderation.php?scope=reports&status=pending';
        if (moderationTab === 'resolved') url = '../api/moderation.php?scope=reports&status=all';
        else if (moderationTab === 'posts') url = '../api/moderation.php?scope=posts&status=all';

        const res = await fetch(url, { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Unable to load moderation queue.');

        if (result.counts) {
            const pCount = parseInt(result.counts.pending || 0, 10);
            const pill = document.getElementById('badge-reports-count');
            if (pill) {
                pill.textContent = String(pCount);
                pill.style.display = pCount > 0 ? 'inline-flex' : 'none';
            }
        }

        let items = result.data || [];
        if (moderationTab === 'resolved') {
            items = items.filter(i => i.status !== 'pending');
        }
        masterModeration = items;
        renderModerationList();
    } catch (err) {
        if (wrap) wrap.innerHTML = `<p class="alert-banner">${esc(err.message || 'Unable to load moderation data.')}</p>`;
    }
}

function renderModerationList() {
    const wrap = document.getElementById('moderation-content-list');
    if (!wrap) return;
    const q = (document.getElementById('search-moderation')?.value || '').trim().toLowerCase();
    const list = masterModeration.filter(item =>
        !q ||
        (item.title || '').toLowerCase().includes(q) ||
        (item.content || '').toLowerCase().includes(q) ||
        (item.author_name || '').toLowerCase().includes(q) ||
        (item.reason || '').toLowerCase().includes(q)
    );

    wrap.replaceChildren();
    if (!list.length) {
        wrap.innerHTML = '<p class="empty-panel">No items in this moderation view.</p>';
        return;
    }

    list.forEach(item => {
        const card = document.createElement('article');
        card.className = 'panel-card';
        const isPostMode = moderationTab === 'posts';
        const statusText = isPostMode ? (item.moderation_status || 'visible') : (item.status || 'pending');
        const bodyPreview = String(item.content || 'Post content unavailable').replace(/<[^>]*>/g, '').slice(0, 240);

        const actionBtns = [];
        if (isPostMode) {
            if (item.moderation_status === 'removed') {
                actionBtns.push(`<button type="button" class="btn-secondary" onclick="moderateTarget('restore_post', ${Number(item.id)}, true)">Restore Post</button>`);
            } else {
                actionBtns.push(`<button type="button" class="btn-primary-solid" onclick="moderateTarget('remove_post', ${Number(item.id)}, true)">Remove Post</button>`);
            }
        } else {
            if (item.status === 'pending') {
                actionBtns.push(`<button type="button" class="btn-secondary" onclick="moderateTarget('dismiss', ${Number(item.id)}, false)">Dismiss Report</button>`);
                actionBtns.push(`<button type="button" class="btn-primary-solid" onclick="moderateTarget('remove', ${Number(item.id)}, false)">Remove Post</button>`);
            } else if (item.moderation_status === 'removed') {
                actionBtns.push(`<button type="button" class="btn-secondary" onclick="moderateTarget('restore', ${Number(item.id)}, false)">Restore Post</button>`);
            }
        }
        if (item.author_uid) {
            actionBtns.push(`<button type="button" class="btn-secondary" onclick="openInspectModal('${escAttr(item.author_uid)}')">Inspect Author</button>`);
        }

        card.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:8px;">
                <h3 class="panel-card-title">${esc(item.title || 'Untitled Discussion')}</h3>
                <span class="badge ${esc(statusText)}">${esc(statusText.toUpperCase())}</span>
            </div>
            <p class="panel-card-body">${esc(bodyPreview)}</p>
            ${item.reason ? `<p class="meta-line">Report Reason: ${esc(item.reason)} · Reported by ${esc(item.reporter_name || 'Member')}</p>` : ''}
            <p class="meta-line">Author: ${esc(item.author_name || 'Unknown')} (${esc(item.author_role || 'member')}) · ${esc(fmtDateTime(item.created_at))}${isPostMode ? ` · ${Number(item.comment_count || 0)} replies · ${Number(item.report_count || 0)} reports` : ''}</p>
            <div class="btn-row">${actionBtns.join('')}</div>`;
        wrap.appendChild(card);
    });
}

async function moderateTarget(action, id, byPost) {
    const fd = new FormData();
    fd.append('action', action);
    fd.append(byPost ? 'post_id' : 'id', String(id));
    try {
        const res = await fetch('../api/moderation.php', { method: 'POST', body: fd });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Moderation update failed.');
        showToast('Moderation action applied.');
        loadModerationSection();
        loadPendingModerationBadge();
    } catch (err) {
        showToast(err.message || 'Unable to apply moderation.', 'error');
    }
}

// Appointments & QR Walk-Ins
async function loadAppointmentsSection() {
    const tbody = document.getElementById('appointments-table-body');
    if (!tbody) return;
    const status = document.getElementById('filter-appt-status')?.value || 'all';
    const channel = document.getElementById('filter-appt-channel')?.value || 'all';
    const q = document.getElementById('search-appointments')?.value.trim() || '';

    try {
        const params = new URLSearchParams({ action: 'appointments', status, channel, q });
        const res = await fetch(`../api/admin_manage.php?${params}`, { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Failed to load appointments.');
        masterAppointments = result.data || [];

        tbody.innerHTML = '';
        if (!masterAppointments.length) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--gray);">No appointments match the current filter.</td></tr>';
            return;
        }
        masterAppointments.forEach(a => {
            const chBadge = Number(a.is_qr_walkin) === 1 ? '<span class="badge active">QR Walk-in</span>' : '<span class="badge pending">Standard</span>';
            const canDecline = a.status === 'pending' || a.status === 'accepted';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>
                    <div class="mono-uid">#${Number(a.id)}</div>
                    <div style="margin-top:4px;">${chBadge}</div>
                </td>
                <td>
                    <div class="cell-primary">${esc(a.patient_name || 'Patient')}</div>
                    <div class="cell-sub">${esc(a.patient_email || '')}</div>
                </td>
                <td>
                    <div class="cell-primary">Dr. ${esc(a.doctor_name || 'Doctor')}</div>
                    <div class="cell-sub">${esc(a.doctor_specialist || '')}</div>
                </td>
                <td>
                    <div>${esc(a.scheduled_time || a.preferred_time || 'Unscheduled')}</div>
                    <div class="cell-sub">Requested ${esc(fmtDate(a.request_date))}</div>
                </td>
                <td><span class="badge ${esc(a.status)}">${esc(String(a.status || '').toUpperCase())}</span></td>
                <td>
                    <div class="table-actions-group">
                        ${canDecline ? `<button type="button" class="btn-secondary" onclick="promptConfirmAction('Decline Appointment', 'Close appointment #${Number(a.id)} between ${escAttr(a.patient_name)} and Dr. ${escAttr(a.doctor_name)}?', { action: 'update_appointment_status', id: ${Number(a.id)}, status: 'declined' }, () => loadAppointmentsSection())">Decline</button>` : '<span class="cell-sub">Closed</span>'}
                    </div>
                </td>`;
            tbody.appendChild(tr);
        });
    } catch (err) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--primary);padding:24px;">${esc(err.message)}</td></tr>`;
    }
}

// All Users Directory
async function loadAllUsers() {
    const tbody = document.getElementById('all-users-table-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading users...</td></tr>';
    try {
        const res = await fetch('../api/get_all_users.php', { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Unable to load users.');
        masterUsers = result.data || [];
        applyUserFilters();
    } catch (err) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--primary);padding:24px;">${esc(err.message)}</td></tr>`;
    }
}

function applyUserFilters() {
    const q = (document.getElementById('search-all-users')?.value || '').toLowerCase();
    const roleFilter = document.getElementById('filter-role')?.value || 'all';
    const statusFilter = document.getElementById('filter-status')?.value || 'all';

    const filtered = masterUsers.filter(u => {
        const matchQ = (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q) || (u.uid || '').toLowerCase().includes(q);
        const matchRole = roleFilter === 'all' || u.role === roleFilter;
        const st = u.account_status || 'active';
        const matchStatus = statusFilter === 'all' || st === statusFilter;
        return matchQ && matchRole && matchStatus;
    });
    renderAllUsersTable(filtered);
}

function renderAllUsersTable(users) {
    const tbody = document.getElementById('all-users-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!users.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--gray);">No users found.</td></tr>';
        return;
    }

    users.forEach(user => {
        const status = user.account_status || 'active';
        const statusMenuItem = status === 'active'
            ? `<button type="button" class="user-action-item is-danger" role="menuitem" title="Disciplinary Action" onclick="closeAllUserActionMenus(); openActionModal('${escAttr(user.uid)}', '${escAttr(user.name)}', 'suspend')"><i class="fas fa-gavel" aria-hidden="true"></i> Discipline</button>`
            : `<button type="button" class="user-action-item" role="menuitem" title="Restore Access" onclick="closeAllUserActionMenus(); openActionModal('${escAttr(user.uid)}', '${escAttr(user.name)}', 'activate')"><i class="fas fa-undo" aria-hidden="true"></i> Restore</button>`;

        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="mono-uid">${esc((user.uid || '').slice(0, 10))}</td>
            <td>
                <div class="cell-primary">${esc(user.name)}</div>
                ${Number(user.is_verified) === 1 ? '<div class="cell-sub">Verified account</div>' : ''}
            </td>
            <td>${esc(user.email)}</td>
            <td><span class="role-label">${esc(user.role)}</span></td>
            <td><span class="badge ${esc(status)}">${esc(status.toUpperCase())}</span></td>
            <td>
                <div class="user-action-menu-wrap">
                    <button type="button" class="btn-row-dots" aria-label="User actions" aria-haspopup="menu" aria-expanded="false" title="Actions" onclick="toggleUserActionMenu(event)">
                        <i class="fas fa-ellipsis-v" aria-hidden="true"></i>
                    </button>
                    <div class="user-action-dropdown" role="menu">
                        <button type="button" class="user-action-item" role="menuitem" onclick="closeAllUserActionMenus(); openInspectModal('${escAttr(user.uid)}')">
                            <i class="fas fa-user-check" aria-hidden="true"></i> Inspect
                        </button>
                        ${user.role !== 'admin' ? statusMenuItem : ''}
                        ${user.role !== 'admin' ? `<button type="button" class="user-action-item" role="menuitem" title="Reset Password" onclick="closeAllUserActionMenus(); openResetModal('${escAttr(user.uid)}', '${escAttr(user.name)}')"><i class="fas fa-key" aria-hidden="true"></i> Reset</button>` : ''}
                    </div>
                </div>
            </td>`;
        tbody.appendChild(tr);
    });
}

function closeAllUserActionMenus() {
    document.querySelectorAll('.user-action-dropdown.open').forEach(menu => {
        menu.classList.remove('open');
        const btn = menu.parentElement?.querySelector('.btn-row-dots');
        if (btn) btn.setAttribute('aria-expanded', 'false');
    });
}

function positionUserActionMenu(btn, menu) {
    const rect = btn.getBoundingClientRect();
    const menuWidth = menu.offsetWidth || 164;
    const menuHeight = menu.offsetHeight || 132;
    const openUp = rect.bottom + 6 + menuHeight > window.innerHeight - 8 && rect.top - 6 - menuHeight >= 8;
    const top = openUp ? Math.max(8, rect.top - menuHeight - 6) : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 6);
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));

    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;
}

function toggleUserActionMenu(event) {
    event.stopPropagation();
    const btn = event.currentTarget;
    const wrap = btn?.closest('.user-action-menu-wrap');
    const menu = wrap?.querySelector('.user-action-dropdown');
    if (!btn || !menu) return;

    const wasOpen = menu.classList.contains('open');
    closeAllUserActionMenus();
    if (wasOpen) return;

    menu.classList.add('open');
    btn.setAttribute('aria-expanded', 'true');
    positionUserActionMenu(btn, menu);
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('.user-action-menu-wrap')) {
        closeAllUserActionMenus();
    }
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeAllUserActionMenus();
    }
});

window.addEventListener('resize', closeAllUserActionMenus);
window.addEventListener('scroll', () => {
    const openMenu = document.querySelector('.user-action-dropdown.open');
    if (!openMenu) return;
    const btn = openMenu.parentElement?.querySelector('.btn-row-dots');
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
        closeAllUserActionMenus();
        return;
    }
    positionUserActionMenu(btn, openMenu);
}, true);

// Doctor & Pharmacy Directories
async function loadAllDoctors() {
    const tbody = document.getElementById('all-doctors-table-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading doctors...</td></tr>';
    try {
        const res = await fetch('get_all_doctors.php', { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Unable to load doctors.');
        masterDoctors = result.data || [];
        applyDoctorFilters();
    } catch (err) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--primary);padding:24px;">${esc(err.message)}</td></tr>`;
    }
}

function applyDoctorFilters() {
    const q = (document.getElementById('search-all-doctors')?.value || '').toLowerCase();
    const vf = document.getElementById('filter-doctor-verify')?.value || 'all';
    const filtered = masterDoctors.filter(d => {
        const vState = Number(d.is_verified) === 1 ? 'verified' : (d.verification_status || 'unverified');
        const matchV = vf === 'all' || vState === vf;
        const matchQ = !q ||
            (d.name || '').toLowerCase().includes(q) ||
            (d.email || '').toLowerCase().includes(q) ||
            (d.specialist || '').toLowerCase().includes(q) ||
            (d.reg_num || '').toLowerCase().includes(q) ||
            (d.uid || '').toLowerCase().includes(q);
        return matchV && matchQ;
    });
    renderAllDoctorsTable(filtered);
}

function renderAllDoctorsTable(doctors) {
    const tbody = document.getElementById('all-doctors-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!doctors.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--gray);">No doctors match this filter.</td></tr>';
        return;
    }

    doctors.forEach(doc => {
        const vState = Number(doc.is_verified) === 1 ? 'verified' : (doc.verification_status || 'unverified');
        const vLabel = Number(doc.is_verified) === 1 ? 'Verified' : (vState === 'pending' ? 'Pending' : (vState === 'rejected' ? 'Rejected' : 'Unverified'));
        const actionBtn = doc.account_status === 'active'
            ? `<button type="button" class="btn-action" onclick="openActionModal('${escAttr(doc.uid)}', '${escAttr(doc.name)}', 'suspend')">Suspend</button>`
            : `<button type="button" class="btn-secondary" onclick="openActionModal('${escAttr(doc.uid)}', '${escAttr(doc.name)}', 'activate')">Reactivate</button>`;
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="mono-uid">${esc((doc.uid || '').slice(0, 10))}</td>
            <td>
                <div class="cell-primary">${esc(doc.name)}</div>
                <div class="cell-sub">${esc(doc.specialist || 'General')} · ${Number(doc.total_appointments || 0)} appts</div>
            </td>
            <td>
                <div>${esc(doc.email)}</div>
                <div class="cell-sub">${doc.reg_num ? `Reg: ${esc(doc.reg_num)}` : 'No Reg #'}</div>
            </td>
            <td><span class="badge ${esc(vState)}">${esc(vLabel)}</span></td>
            <td><span class="badge ${esc(doc.account_status)}">${esc(String(doc.account_status || '').toUpperCase())}</span></td>
            <td>
                <div class="table-actions-group">
                    <button type="button" class="btn-secondary" onclick="openInspectModal('${escAttr(doc.uid)}')">Inspect</button>
                    <button type="button" class="btn-secondary" onclick="openDocModal('${escAttr(doc.uid)}', '${escAttr(doc.name)}', 'doctor', true)">Docs</button>
                    ${actionBtn}
                </div>
            </td>`;
        tbody.appendChild(tr);
    });
}

async function loadAllPharmacies() {
    const tbody = document.getElementById('all-pharmacies-table-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--gray);">Loading pharmacies...</td></tr>';
    try {
        const res = await fetch('get_all_pharmacies.php', { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Unable to load pharmacies.');
        masterPharmacies = result.data || [];
        applyPharmacyFilters();
    } catch (err) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--primary);padding:24px;">${esc(err.message)}</td></tr>`;
    }
}

function applyPharmacyFilters() {
    const q = (document.getElementById('search-all-pharmacies')?.value || '').toLowerCase();
    const vf = document.getElementById('filter-pharmacy-verify')?.value || 'all';
    const filtered = masterPharmacies.filter(ph => {
        const vState = Number(ph.is_verified) === 1 ? 'verified' : (ph.verification_status || 'unverified');
        const matchV = vf === 'all' || vState === vf;
        const matchQ = !q ||
            (ph.name || '').toLowerCase().includes(q) ||
            (ph.email || '').toLowerCase().includes(q) ||
            (ph.location || '').toLowerCase().includes(q) ||
            (ph.services || '').toLowerCase().includes(q) ||
            (ph.reg_num || '').toLowerCase().includes(q) ||
            (ph.uid || '').toLowerCase().includes(q);
        return matchV && matchQ;
    });
    renderAllPharmaciesTable(filtered);
}

function renderAllPharmaciesTable(pharmacies) {
    const tbody = document.getElementById('all-pharmacies-table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    if (!pharmacies.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--gray);">No pharmacies found.</td></tr>';
        return;
    }

    pharmacies.forEach(ph => {
        const vState = Number(ph.is_verified) === 1 ? 'verified' : (ph.verification_status || 'unverified');
        const vLabel = Number(ph.is_verified) === 1 ? 'Verified' : (vState === 'pending' ? 'Pending' : (vState === 'rejected' ? 'Rejected' : 'Unverified'));
        const actionBtn = ph.account_status === 'active'
            ? `<button type="button" class="btn-action" onclick="openActionModal('${escAttr(ph.uid)}', '${escAttr(ph.name)}', 'suspend')">Suspend</button>`
            : `<button type="button" class="btn-secondary" onclick="openActionModal('${escAttr(ph.uid)}', '${escAttr(ph.name)}', 'activate')">Reactivate</button>`;
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td class="mono-uid">${esc((ph.uid || '').slice(0, 10))}</td>
            <td>
                <div class="cell-primary">${esc(ph.name)}</div>
                <div class="cell-sub">${esc(ph.location || ph.address || 'Location not set')} · ${Number(ph.active_rx_shares || 0)} Rx shares</div>
            </td>
            <td>
                <div>${esc(ph.email)}</div>
                <div class="cell-sub">${ph.reg_num ? `Reg: ${esc(ph.reg_num)}` : 'No License #'}</div>
            </td>
            <td><span class="badge ${esc(vState)}">${esc(vLabel)}</span></td>
            <td><span class="badge ${esc(ph.account_status)}">${esc(String(ph.account_status || '').toUpperCase())}</span></td>
            <td>
                <div class="table-actions-group">
                    <button type="button" class="btn-secondary" onclick="openInspectModal('${escAttr(ph.uid)}')">Inspect</button>
                    <button type="button" class="btn-secondary" onclick="openDocModal('${escAttr(ph.uid)}', '${escAttr(ph.name)}', 'pharmacy', true)">Docs</button>
                    ${actionBtn}
                </div>
            </td>`;
        tbody.appendChild(tr);
    });
}

// Family & Angel Protocol Oversight
function switchFamilyAngelTab(tab, btn) {
    familyAngelTab = tab;
    btn?.parentElement?.querySelectorAll('.inner-tab').forEach(b => b.classList.remove('active'));
    btn?.classList.add('active');
    renderFamilyAngelTable();
}

async function loadFamilyAngelSection() {
    const wrap = document.getElementById('family-angel-table-wrap');
    if (wrap) wrap.innerHTML = '<p class="empty-panel">Loading care connections...</p>';
    const q = document.getElementById('search-family-angel')?.value.trim() || '';
    try {
        const res = await fetch(`../api/admin_manage.php?${new URLSearchParams({ action: 'family_angel', q })}`, { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Failed to load care oversight data.');
        masterFamilyAngel = result.data || { family_connections: [], angel_connections: [], emergency_requests: [] };
        renderFamilyAngelTable();
    } catch (err) {
        if (wrap) wrap.innerHTML = `<p class="alert-banner">${esc(err.message)}</p>`;
    }
}

function renderFamilyAngelTable() {
    const wrap = document.getElementById('family-angel-table-wrap');
    if (!wrap) return;

    if (familyAngelTab === 'family') {
        const list = masterFamilyAngel.family_connections || [];
        if (!list.length) { wrap.innerHTML = '<p class="empty-panel">No family connections recorded.</p>'; return; }
        const rowsHtml = list.map(f => {
            const perms = [
                f.perm_appointment == 1 ? 'Appts' : null,
                f.perm_history == 1 ? 'History' : null,
                f.perm_upload_report == 1 ? 'Upload' : null,
                f.perm_view_log == 1 ? 'Log' : null,
                f.perm_angel_protocol == 1 ? 'Angel' : null,
            ].filter(Boolean);
            return `<tr>
                <td><div class="cell-primary">${esc(f.guardian_name || f.guardian_uid)}</div><div class="cell-sub">${esc(f.guardian_email || '')}</div></td>
                <td><div class="cell-primary">${esc(f.member_name || f.member_uid)}</div><div class="cell-sub">${esc(f.member_email || '')}</div></td>
                <td>${perms.length ? perms.map(p => `<span class="badge">${esc(p)}</span>`).join(' ') : '<span class="cell-sub">None enabled</span>'}</td>
                <td><span class="badge ${esc(f.status)}">${esc(String(f.status || '').toUpperCase())}</span></td>
                <td>${esc(fmtDate(f.created_at))}</td>
                <td><button type="button" class="btn-secondary" onclick="promptConfirmAction('Revoke Family Link', 'Remove the family caregiver connection between ${escAttr(f.guardian_name || f.guardian_uid)} and ${escAttr(f.member_name || f.member_uid)}?', { action: 'revoke_family_link', id: ${Number(f.id)} }, () => loadFamilyAngelSection())">Revoke</button></td>
            </tr>`;
        }).join('');
        wrap.innerHTML = `<table class="modern-table"><thead><tr><th>Caregiver (Guardian)</th><th>Family Member</th><th>Granted Permissions</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
        return;
    }

    if (familyAngelTab === 'angel') {
        const list = masterFamilyAngel.angel_connections || [];
        if (!list.length) { wrap.innerHTML = '<p class="empty-panel">No Angel links recorded.</p>'; return; }
        const rowsHtml = list.map(a => `<tr>
            <td><div class="cell-primary">${esc(a.patient_name || a.patient_uid)}</div><div class="cell-sub">${esc(a.patient_email || '')}</div></td>
            <td><div class="cell-primary">${esc(a.angel_name || a.angel_uid)}</div><div class="cell-sub">${esc(a.angel_email || '')}</div></td>
            <td><span class="badge ${esc(a.status)}">${esc(String(a.status || '').toUpperCase())}</span></td>
            <td>${esc(fmtDate(a.created_at))}</td>
            <td><button type="button" class="btn-secondary" onclick="promptConfirmAction('Revoke Angel Link', 'Remove the Angel Protocol connection between ${escAttr(a.patient_name || a.patient_uid)} and ${escAttr(a.angel_name || a.angel_uid)}?', { action: 'revoke_angel_link', id: ${Number(a.id)} }, () => loadFamilyAngelSection())">Revoke</button></td>
        </tr>`).join('');
        wrap.innerHTML = `<table class="modern-table"><thead><tr><th>Patient</th><th>Designated Angel</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
        return;
    }

    const list = masterFamilyAngel.emergency_requests || [];
    if (!list.length) { wrap.innerHTML = '<p class="empty-panel">No emergency access requests recorded.</p>'; return; }
    const rowsHtml = list.map(er => `<tr>
        <td><div class="cell-primary">${esc(er.patient_name || er.patient_uid)}</div><div class="cell-sub">${esc(er.patient_email || '')}</div></td>
        <td><div class="cell-primary">Dr. ${esc(er.doctor_name || er.doctor_uid)}</div><div class="cell-sub">${esc(er.doctor_email || '')}</div></td>
        <td><span class="badge ${esc(er.status)}">${esc(String(er.status || '').toUpperCase())}</span></td>
        <td>${esc(fmtDateTime(er.request_date))}</td>
        <td>
            <div class="table-actions-group">
                ${er.status === 'pending'
                    ? `<button type="button" class="btn-secondary" onclick="promptConfirmAction('Approve Emergency Request', 'Approve emergency clinical access request #${Number(er.id)}?', { action: 'resolve_emergency', id: ${Number(er.id)}, status: 'approved' }, () => { loadFamilyAngelSection(); loadDashboardData(); })">Approve</button>
                       <button type="button" class="btn-action" onclick="promptConfirmAction('Decline Emergency Request', 'Decline emergency access request #${Number(er.id)}?', { action: 'resolve_emergency', id: ${Number(er.id)}, status: 'declined' }, () => { loadFamilyAngelSection(); loadDashboardData(); })">Decline</button>`
                    : '<span class="cell-sub">Resolved</span>'}
            </div>
        </td>
    </tr>`).join('');
    wrap.innerHTML = `<table class="modern-table"><thead><tr><th>Patient</th><th>Requesting Doctor</th><th>Status</th><th>Requested</th><th>Action</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

// Pharmacy Rx Shares
async function loadRxSharesSection() {
    const tbody = document.getElementById('rx-shares-table-body');
    if (!tbody) return;
    const status = document.getElementById('filter-rx-status')?.value || 'all';
    const q = document.getElementById('search-rx-shares')?.value.trim() || '';
    try {
        const res = await fetch(`../api/admin_manage.php?${new URLSearchParams({ action: 'rx_shares', status, q })}`, { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Unable to load Rx shares.');
        masterRxShares = result.data || [];
        tbody.innerHTML = '';
        if (!masterRxShares.length) {
            tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--gray);">No prescription shares match this filter.</td></tr>';
            return;
        }
        masterRxShares.forEach(s => {
            const targetLabel = s.pharmacy_name ? `${s.pharmacy_name}` : 'Any verifying pharmacy (Barcode / Code)';
            const scopeLabel = s.report_id ? `Rx #${s.report_id} (${s.doc_category || s.report_type || 'Prescription'})` : 'All doctor-issued prescriptions';
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td class="mono-uid">#${Number(s.id)}</td>
                <td><div class="cell-primary">${esc(s.patient_name || s.patient_uid)}</div><div class="cell-sub">${esc(s.patient_email || '')}</div></td>
                <td><div>${esc(targetLabel)}</div><div class="cell-sub">${esc(scopeLabel)}</div></td>
                <td>${esc(s.expires_at ? fmtDateTime(s.expires_at) : 'No expiry')}</td>
                <td><span class="badge ${esc(s.status)}">${esc(String(s.status || '').toUpperCase())}</span></td>
                <td>
                    ${s.status === 'active'
                        ? `<button type="button" class="btn-secondary" onclick="promptConfirmAction('Revoke Rx Share', 'Revoke prescription share #${Number(s.id)} for ${escAttr(s.patient_name || s.patient_uid)}?', { action: 'revoke_rx_share', id: ${Number(s.id)} }, () => loadRxSharesSection())">Revoke</button>`
                        : '<span class="cell-sub">Revoked</span>'}
                </td>`;
            tbody.appendChild(tr);
        });
    } catch (err) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--primary);padding:24px;">${esc(err.message)}</td></tr>`;
    }
}

// System & Clinical Audit Logs
function switchLogsTab(tab, btn) {
    logsTab = tab;
    btn?.parentElement?.querySelectorAll('.inner-tab').forEach(b => b.classList.remove('active'));
    btn?.classList.add('active');
    loadAuditLogsSection();
}

async function loadAuditLogsSection() {
    const wrap = document.getElementById('logs-table-wrap');
    if (wrap) wrap.innerHTML = '<p class="empty-panel">Loading logs...</p>';
    const q = document.getElementById('search-audit-logs')?.value.trim() || '';
    try {
        const res = await fetch(`../api/admin_manage.php?${new URLSearchParams({ action: 'audit_logs', type: logsTab, q })}`, { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Unable to load audit logs.');
        masterLogs = result.data || [];

        if (!masterLogs.length) {
            wrap.innerHTML = '<p class="empty-panel">No audit events recorded yet.</p>';
            return;
        }

        if (logsTab === 'admin') {
            const rowsHtml = masterLogs.map(l => `<tr>
                <td>${esc(fmtDateTime(l.created_at))}</td>
                <td><span class="badge">${esc(l.action_type)}</span></td>
                <td><div class="cell-primary">${esc(l.admin_name || 'Admin')}</div></td>
                <td><div class="cell-primary">${esc(l.target_name || '-')}</div><div class="cell-sub">${esc(l.target_email || '')}</div></td>
                <td><span class="cell-sub" style="display:block;max-width:300px;word-break:break-word;">${esc(l.action_details || '-')}</span></td>
                <td class="mono-uid">${esc(l.ip_address || '-')}</td>
            </tr>`).join('');
            wrap.innerHTML = `<table class="modern-table"><thead><tr><th>Timestamp</th><th>Action</th><th>Administrator</th><th>Target Account</th><th>Details</th><th>IP Address</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
        } else {
            const rowsHtml = masterLogs.map(c => `<tr>
                <td>${esc(fmtDateTime(c.created_at))}</td>
                <td><div class="cell-primary">${esc(c.viewer_name || c.viewer_uid)}</div><div class="cell-sub">${esc(c.viewer_role || '')} · ${esc(c.viewer_email || '')}</div></td>
                <td><div class="cell-primary">${esc(c.patient_name || c.patient_uid)}</div><div class="cell-sub">${esc(c.patient_email || '')}</div></td>
                <td><span class="badge">${esc(c.resource)}</span></td>
                <td class="mono-uid">${c.record_id ? `#${Number(c.record_id)}` : '-'}</td>
            </tr>`).join('');
            wrap.innerHTML = `<table class="modern-table"><thead><tr><th>Timestamp</th><th>Accessed By</th><th>Patient</th><th>Resource</th><th>Record ID</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
        }
    } catch (err) {
        if (wrap) wrap.innerHTML = `<p class="alert-banner">${esc(err.message)}</p>`;
    }
}

// Modals (Inspect / Discipline / Reset / Confirm)
async function openInspectModal(uid) {
    const modal = document.getElementById('inspect-modal');
    const titleEl = document.getElementById('inspect-modal-title');
    const subEl = document.getElementById('inspect-modal-subtitle');
    const bodyEl = document.getElementById('inspect-modal-body');
    const actionsEl = document.getElementById('inspect-modal-actions');

    if (titleEl) titleEl.textContent = 'Account Overview';
    if (subEl) subEl.textContent = `UID: ${uid}`;
    if (bodyEl) bodyEl.innerHTML = '<p class="empty-panel">Loading profile...</p>';
    if (actionsEl) actionsEl.innerHTML = '<button type="button" class="btn-cancel" onclick="closeInspectModal()">Close</button>';
    modal?.classList.add('active');

    try {
        const res = await fetch(`../api/admin_manage.php?${new URLSearchParams({ action: 'user_detail', uid })}`, { cache: 'no-store' });
        const result = await res.json();
        if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Unable to load profile.');
        const u = result.data;
        const st = u.stats || {};

        if (titleEl) titleEl.textContent = u.name || 'Account Overview';
        if (subEl) subEl.textContent = `${String(u.role || '').toUpperCase()} · ${u.email || ''} · Joined ${fmtDate(u.created_at)}`;

        const pairs = [
            ['Account Status', `${String(u.account_status || 'active').toUpperCase()}${u.penalty_expiration ? ` (until ${fmtDateTime(u.penalty_expiration)})` : ''}`],
            ['Verification', `${Number(u.is_verified) === 1 ? 'Verified' : String(u.verification_status || 'unverified').toUpperCase()}`],
            ['Phone', u.phone || 'Not supplied'],
            ['Community Profile', Number(u.community_enabled) === 1 ? 'Enabled' : 'Not opted in'],
        ];
        if (u.role === 'doctor') {
            pairs.push(['Specialty & Degrees', [u.specialist, u.degrees].filter(Boolean).join(' · ') || 'Not specified']);
            pairs.push(['Registration #', u.reg_num || 'Not specified']);
            pairs.push(['Institution / Clinic', u.institute || u.address || 'Not specified']);
            pairs.push(['Consultation Hours', u.time || 'Not specified']);
        } else if (u.role === 'pharmacy') {
            pairs.push(['License / Reg #', u.reg_num || 'Not specified']);
            pairs.push(['Established Year', u.established_year ? String(u.established_year) : 'Not specified']);
            pairs.push(['Branch Location', u.location || u.address || 'Not specified']);
            pairs.push(['Opening Hours', u.time || 'Not specified']);
            pairs.push(['Website', u.website || 'Not specified']);
            pairs.push(['Services', u.services || 'Not specified']);
        } else {
            pairs.push(['Address', u.address || 'Not specified']);
        }

        pairs.push(['Activity Snapshot', `Appts: ${Number(st.appointments_as_patient || 0) + Number(st.appointments_as_doctor || 0)} · Family: ${Number(st.family_links || 0)} · Angels: ${Number(st.angel_links || 0)} · Posts: ${Number(st.community_posts || 0)}`]);
        if (u.status_reason) pairs.push(['Moderation Note', u.status_reason]);
        if (u.rejection_reason) pairs.push(['Verification Rejection Note', u.rejection_reason]);

        bodyEl.innerHTML = `<div class="detail-kv-grid">${pairs.map(([k, v]) => `<div class="detail-kv-card"><small>${esc(k)}</small><strong>${esc(v)}</strong></div>`).join('')}</div>`;
        if (u.role !== 'admin') {
            actionsEl.innerHTML = `
                <button type="button" class="btn-cancel" onclick="closeInspectModal()">Close</button>
                <button type="button" class="btn-secondary" onclick="closeInspectModal(); openDocModal('${escAttr(u.uid)}', '${escAttr(u.name)}', '${escAttr(u.role)}', true)">Review Verification</button>
                <button type="button" class="btn-secondary" onclick="closeInspectModal(); openResetModal('${escAttr(u.uid)}', '${escAttr(u.name)}')">Reset Password</button>
                <button type="button" class="btn-action" onclick="closeInspectModal(); openActionModal('${escAttr(u.uid)}', '${escAttr(u.name)}', '${u.account_status === 'active' ? 'suspend' : 'activate'}')">${u.account_status === 'active' ? 'Discipline' : 'Restore'}</button>`;
        }
    } catch (err) {
        if (bodyEl) bodyEl.innerHTML = `<p class="alert-banner">${esc(err.message)}</p>`;
    }
}

function closeInspectModal() {
    document.getElementById('inspect-modal')?.classList.remove('active');
}

function openActionModal(uid, name, action = 'suspend') {
    currentTargetUid = uid;
    const titleEl = document.getElementById('modal-title');
    const descEl = document.getElementById('modal-desc');
    const formFields = document.getElementById('action-form-fields');
    const confirmBtn = document.getElementById('modal-confirm-btn');

    document.getElementById('action-reason').value = '';
    document.querySelectorAll('.restrict-cb').forEach(cb => { cb.checked = false; });

    if (action === 'activate') {
        isActivationMode = true;
        titleEl.textContent = 'Reactivate Account';
        descEl.textContent = `Restore active access and clear penalties for ${name}?`;
        formFields.style.display = 'none';
        confirmBtn.className = 'btn-confirm';
        confirmBtn.textContent = 'Restore Access';
    } else {
        isActivationMode = false;
        titleEl.textContent = `Disciplinary Action: ${name}`;
        descEl.textContent = 'Adjust account status and feature privileges for this user.';
        formFields.style.display = 'block';
        confirmBtn.className = 'btn-confirm btn-danger';
        confirmBtn.textContent = 'Enforce Action';
        document.getElementById('action-type-select').value = 'suspend';
        toggleActionFields();
    }
    document.getElementById('action-modal').classList.add('active');
}

function toggleActionFields() {
    const actionType = document.getElementById('action-type-select')?.value;
    const durationEl = document.getElementById('duration-container');
    const restrictEl = document.getElementById('restriction-container');
    if (durationEl) durationEl.style.display = actionType === 'ban' ? 'none' : 'block';
    if (restrictEl) restrictEl.style.display = actionType === 'restrict' ? 'block' : 'none';
}

function closeModal() {
    document.getElementById('action-modal')?.classList.remove('active');
    currentTargetUid = null;
}

function openResetModal(uid, name) {
    resetTargetUid = uid;
    document.getElementById('reset-modal-title').textContent = `Reset Password: ${name}`;
    document.getElementById('new-password-input').value = '';
    document.getElementById('reset-password-modal').classList.add('active');
}

function closeResetModal() {
    document.getElementById('reset-password-modal')?.classList.remove('active');
    resetTargetUid = null;
}

function promptConfirmAction(title, desc, postParams, onSuccess) {
    pendingConfirmAction = { postParams, onSuccess };
    document.getElementById('confirm-modal-title').textContent = title;
    document.getElementById('confirm-modal-desc').textContent = desc;
    document.getElementById('confirm-modal-reason').value = '';
    document.getElementById('admin-confirm-modal').classList.add('active');
}

function closeConfirmModal() {
    document.getElementById('admin-confirm-modal')?.classList.remove('active');
    pendingConfirmAction = null;
}

function bindModals() {
    document.addEventListener('keydown', e => {
        if (e.key !== 'Escape') return;
        closeInspectModal();
        closeDocModal();
        closeModal();
        closeResetModal();
        closeConfirmModal();
    });

    const confirmBtn = document.getElementById('modal-confirm-btn');
    if (confirmBtn) {
        confirmBtn.addEventListener('click', async () => {
            if (!currentTargetUid) return;
            const fd = new FormData();
            fd.append('uid', currentTargetUid);

            if (isActivationMode) {
                fd.append('action', 'activate');
            } else {
                const actionType = document.getElementById('action-type-select').value;
                const reason = document.getElementById('action-reason').value.trim();
                if (!reason) {
                    showToast('Provide an objective reason for this action.', 'error');
                    return;
                }
                fd.append('action', actionType);
                fd.append('reason', reason);
                if (actionType !== 'ban') fd.append('duration_days', document.getElementById('action-duration').value);
                if (actionType === 'restrict') {
                    const checked = Array.from(document.querySelectorAll('.restrict-cb:checked')).map(cb => cb.value);
                    if (!checked.length) {
                        showToast('Select at least one feature to restrict.', 'error');
                        return;
                    }
                    fd.append('restricted_features', JSON.stringify(checked));
                }
            }

            confirmBtn.disabled = true;
            const prevText = confirmBtn.textContent;
            confirmBtn.textContent = 'Processing...';
            try {
                const res = await fetch('../api/admin_actions.php', { method: 'POST', body: fd });
                const result = await res.json();
                if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Update failed.');
                showToast('User account updated.');
                closeModal();
                refreshCurrentSection();
            } catch (err) {
                showToast(err.message || 'Network error.', 'error');
            } finally {
                confirmBtn.disabled = false;
                confirmBtn.textContent = prevText;
            }
        });
    }

    const resetBtn = document.getElementById('confirm-reset-btn');
    if (resetBtn) {
        resetBtn.addEventListener('click', async () => {
            if (!resetTargetUid) return;
            const newPassword = document.getElementById('new-password-input').value;
            if (newPassword.length < 12 || newPassword.length > 72) {
                showToast('Password must be between 12 and 72 characters.', 'error');
                return;
            }
            resetBtn.disabled = true;
            resetBtn.textContent = 'Updating...';
            try {
                const fd = new FormData();
                fd.append('uid', resetTargetUid);
                fd.append('new_password', newPassword);
                fd.append('action', 'reset_password');
                const res = await fetch('../api/admin_actions.php', { method: 'POST', body: fd });
                const result = await res.json();
                if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Password reset failed.');
                showToast('Password updated.');
                closeResetModal();
            } catch (err) {
                showToast(err.message || 'Network error.', 'error');
            } finally {
                resetBtn.disabled = false;
                resetBtn.textContent = 'Update Password';
            }
        });
    }

    const mutationBtn = document.getElementById('confirm-modal-submit');
    if (mutationBtn) {
        mutationBtn.addEventListener('click', async () => {
            if (!pendingConfirmAction) return;
            const reason = document.getElementById('confirm-modal-reason').value.trim();
            if (!reason) {
                showToast('Enter an audit reason before confirming.', 'error');
                return;
            }
            mutationBtn.disabled = true;
            mutationBtn.textContent = 'Applying...';
            try {
                const fd = new FormData();
                Object.entries(pendingConfirmAction.postParams || {}).forEach(([k, v]) => fd.append(k, String(v)));
                fd.append('reason', reason);
                const res = await fetch('../api/admin_manage.php', { method: 'POST', body: fd });
                const result = await res.json();
                if (!res.ok || result.status !== 'success') throw new Error(result.message || 'Operation failed.');
                const cb = pendingConfirmAction.onSuccess;
                closeConfirmModal();
                showToast('Action recorded.');
                if (typeof cb === 'function') cb();
            } catch (err) {
                showToast(err.message || 'Network error.', 'error');
            } finally {
                mutationBtn.disabled = false;
                mutationBtn.textContent = 'Confirm';
            }
        });
    }
}

async function adminLogout() {
    try {
        await fetch('../api/logout.php', { method: 'POST' });
    } catch (_) {}
    window.location.href = 'index.html';
}
