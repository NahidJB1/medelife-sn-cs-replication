// --- FAMILY CARE & PERMISSIONS MANAGEMENT ---

const FAMILY_MAX_MEMBERS = 3;
const FAMILY_AVATAR_FALLBACK = 'avatar-placeholder.svg';
const FAMILY_ALLOWED_UPLOAD_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const FAMILY_MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const FAMILY_PERMS = [
    {
        key: 'perm_appointment',
        module: 'appointment',
        label: 'Maintain Appointment & Schedule',
        shortLabel: 'Appointment & Schedule',
        desc: 'View appointments, book doctors, and cancel pending requests',
        icon: 'fa-calendar-check'
    },
    {
        key: 'perm_history',
        module: 'history',
        label: 'View History',
        shortLabel: 'View History',
        desc: 'View prescriptions, reports, uploaded files, and AI summaries',
        icon: 'fa-file-medical'
    },
    {
        key: 'perm_upload_report',
        module: 'upload_report',
        label: 'Upload Report',
        shortLabel: 'Upload Report',
        desc: 'Upload lab results, scans, and health documents to their chart',
        icon: 'fa-upload'
    },
    {
        key: 'perm_view_log',
        module: 'view_log',
        label: 'View Log',
        shortLabel: 'View Log',
        desc: 'Inspect clinical access audit, appointment activity, and upload logs',
        icon: 'fa-history'
    },
    {
        key: 'perm_angel_protocol',
        module: 'angel',
        label: 'Maintain Angel Protocol',
        shortLabel: 'Angel Protocol',
        desc: 'Manage trusted emergency Angels on behalf of this member',
        icon: 'fa-shield-alt'
    }
];

let familyOverviewState = {
    managing: [],
    watchers: [],
    pending_incoming: [],
    pending_outgoing: [],
    counts: { active_managing: 0, pending_outgoing: 0, pending_incoming: 0, used_slots: 0, max_slots: FAMILY_MAX_MEMBERS }
};
let activeFamilySubTab = 'managing';
let familyCandidateState = null;

// QR state
let familyQrStream = null;
let familyQrRafId = 0;
let familyQrFacingMode = 'environment';
let familyQrScannerOpen = false;
let familyQrHandlingScan = false;
let familyQrBarcodeDetector = null;
let myFamilyQrUrl = '';
let myFamilyQrToken = '';

// Active workspace state
let activeFamilyWorkspace = {
    member: null,
    module: null,
    historyFilter: 'all',
    reports: [],
    appointments: [],
    logs: { audit: [], appointments: [], uploads: [] },
    logTab: 'all',
    angelLists: { active: [], angel_to: [], pending: [] }
};

function familySafeAvatar(pic) {
    const raw = pic && String(pic).trim() ? String(pic).trim() : '';
    if (!raw) return FAMILY_AVATAR_FALLBACK;
    if (/^uploads\/[a-zA-Z0-9_./-]+$/.test(raw) && !raw.includes('..')) {
        return `api/file.php?path=${encodeURIComponent(raw)}`;
    }
    return typeof safeUrl === 'function' ? safeUrl(raw, FAMILY_AVATAR_FALLBACK) : raw;
}

function getFamilyMaxSlots() {
    const serverMax = Number(familyOverviewState?.counts?.max_slots || 0);
    if (serverMax > 0) return serverMax;
    return Number(currentUserData?.is_verified) === 1 ? 6 : FAMILY_MAX_MEMBERS;
}

function familyPermMetaList(permissions) {
    const p = permissions || {};
    return FAMILY_PERMS.filter(item => Number(p[item.key]) === 1);
}

function familyLockedPermMetaList(permissions) {
    const p = permissions || {};
    return FAMILY_PERMS.filter(item => Number(p[item.key]) !== 1);
}

function renderFamilyPermBadgesHtml(permissions, includeLocked = false) {
    const granted = familyPermMetaList(permissions);
    const chips = granted.map(item =>
        `<span class="family-perm-badge"><i class="fas ${item.icon}"></i> ${escapeHTML(item.shortLabel)}</span>`
    );
    if (includeLocked) {
        familyLockedPermMetaList(permissions).forEach(item => {
            chips.push(
                `<span class="family-perm-badge locked"><i class="fas fa-lock"></i> ${escapeHTML(item.shortLabel)}</span>`
            );
        });
    }
    return chips.join('');
}

async function parseFamilyJson(response) {
    const text = await response.text();
    try {
        return JSON.parse(text);
    } catch (e) {
        return { status: 'error', message: 'Unexpected server response.' };
    }
}

async function refreshFamilyPendingBadge() {
    if (!currentUserData || role !== 'patient') return;
    try {
        const res = await checkedFetch(`${API_BASE}family.php?action=get_overview`);
        const data = await parseFamilyJson(res);
        if (!data || data.status !== 'success' || !data.counts) return;
        familyOverviewState = data;
        updateFamilyCountsUi(data.counts);
    } catch (e) {
        // Ignore background badge refresh failures
    }
}

function updateFamilyCountsUi(counts) {
    const fallbackMax = getFamilyMaxSlots();
    const c = counts || { active_managing: 0, pending_outgoing: 0, pending_incoming: 0, used_slots: 0, max_slots: fallbackMax };
    const maxSlots = Number(c.max_slots || fallbackMax);
    const slotPill = document.getElementById('familySlotPill');
    if (slotPill) {
        const pendingSuffix = c.pending_outgoing > 0 ? ` (+${c.pending_outgoing} pending)` : '';
        slotPill.textContent = `Managing ${c.active_managing || 0} / ${maxSlots}${pendingSuffix}`;
    }
    const introSub = document.getElementById('familyIntroSubtitle');
    if (introSub) {
        introSub.textContent = `Add up to ${maxSlots} family members via QR scan or email search${maxSlots < 6 ? ' (verified patients can manage up to 6)' : ''}. Choose the exact permissions you want to maintain before sending each request, and remove access at any time.`;
    }
    const limitBanner = document.getElementById('familyLimitNotice');
    const limitText = document.getElementById('familyLimitNoticeText');
    if (limitText) {
        limitText.textContent = `You have reached the maximum of ${maxSlots} active or pending family member accounts. Remove a member or cancel a pending request to add someone new.`;
    }
    if (limitBanner) {
        limitBanner.style.display = (c.used_slots || 0) >= maxSlots ? 'flex' : 'none';
    }
    const managingBadge = document.getElementById('familyCountManaging');
    const watchersBadge = document.getElementById('familyCountWatchers');
    const pendingBadge = document.getElementById('familyCountPending');
    const totalPending = (c.pending_incoming || 0) + (c.pending_outgoing || 0);
    if (managingBadge) managingBadge.textContent = String((familyOverviewState.managing || []).length);
    if (watchersBadge) watchersBadge.textContent = String((familyOverviewState.watchers || []).length);
    if (pendingBadge) pendingBadge.textContent = String(totalPending);

    const sideBadge = document.getElementById('familySidebarBadge');
    if (sideBadge) {
        const incoming = Number(c.pending_incoming || 0);
        sideBadge.textContent = String(incoming);
        sideBadge.style.display = incoming > 0 ? 'inline-flex' : 'none';
    }
}

async function loadFamilyOverview() {
    if (!currentUserData || role !== 'patient') return;
    try {
        const res = await checkedFetch(`${API_BASE}family.php?action=get_overview`);
        const data = await parseFamilyJson(res);
        if (!data || data.status !== 'success') {
            familyOverviewState = {
                managing: [],
                watchers: [],
                pending_incoming: [],
                pending_outgoing: [],
                pending_upgrades: [],
                counts: { active_managing: 0, pending_outgoing: 0, pending_incoming: 0, used_slots: 0, max_slots: FAMILY_MAX_MEMBERS }
            };
        } else {
            familyOverviewState = {
                managing: Array.isArray(data.managing) ? data.managing : [],
                watchers: Array.isArray(data.watchers) ? data.watchers : [],
                pending_incoming: Array.isArray(data.pending_incoming) ? data.pending_incoming : [],
                pending_outgoing: Array.isArray(data.pending_outgoing) ? data.pending_outgoing : [],
                pending_upgrades: Array.isArray(data.pending_upgrades) ? data.pending_upgrades : [],
                counts: data.counts || { active_managing: 0, pending_outgoing: 0, pending_incoming: 0, used_slots: 0, max_slots: FAMILY_MAX_MEMBERS }
            };
        }
        updateFamilyCountsUi(familyOverviewState.counts);
        renderFamilyManagingList();
        renderFamilyWatchersList();
        renderFamilyPendingList();
    } catch (e) {
        renderFamilyEmpty('familyManagingList', 'Unable to load family connections right now.');
    }
}

function renderFamilyEmpty(containerId, message) {
    const el = document.getElementById(containerId);
    if (el) {
        el.innerHTML = `<p class="empty-list-msg">${escapeHTML(message)}</p>`;
    }
}

function renderFamilyManagingList() {
    const list = familyOverviewState.managing || [];
    const el = document.getElementById('familyManagingList');
    if (!el) return;
    if (list.length === 0) {
        renderFamilyEmpty('familyManagingList', `No family members connected yet. Add up to ${getFamilyMaxSlots()} accounts using Email Search or QR Scan above.`);
        return;
    }
    el.innerHTML = list.map(item => {
        const hasLocked = familyLockedPermMetaList(item.permissions).length > 0;
        const hasPendingUpgrade = Boolean(item.pending_upgrade_perms && Object.keys(item.pending_upgrade_perms).length > 0);
        const upgradeCtrl = hasLocked
            ? (hasPendingUpgrade
                ? '<span class="family-perm-badge locked"><i class="fas fa-clock"></i> Access Requested</span>'
                : `<button type="button" class="btn-outline family-more-access-btn" onclick="openRequestMoreAccessModal(${Number(item.id)})"><i class="fas fa-plus-circle"></i> Request More Access</button>`)
            : '';
        return `
        <div class="angel-item family-member-row" data-member-uid="${escapeHTML(item.member_uid)}">
            <div class="angel-item-info">
                <img src="${escapeHTML(familySafeAvatar(item.profile_pic))}" class="angel-item-pic" alt="Member photo" onerror="this.onerror=null;this.src='avatar-placeholder.svg';">
                <div class="family-row-meta">
                    <h4>${escapeHTML(item.name)}${getVerifiedBadge('patient', item.is_verified)}</h4>
                    <p>${item.email_hint ? `${escapeHTML(item.email_hint)} &bull; ` : ''}Approved family member</p>
                    <div class="family-perm-chips">${renderFamilyPermBadgesHtml(item.permissions)}</div>
                </div>
            </div>
            <div class="angel-action-btns">
                <button type="button" class="btn-save family-manage-btn" onclick="openFamilyWorkspace('${escapeJsAttr(item.member_uid)}')">
                    <i class="fas fa-user-cog"></i> Manage
                </button>
                ${upgradeCtrl}
                <button type="button" class="btn-remove" onclick="removeFamilyConnection(${Number(item.id)}, '${escapeJsAttr(item.name)}', 'managing', this)">
                    Remove
                </button>
            </div>
        </div>
    `; }).join('');
}

function renderFamilyWatchersList() {
    const list = familyOverviewState.watchers || [];
    const el = document.getElementById('familyWatchersList');
    if (!el) return;
    if (list.length === 0) {
        renderFamilyEmpty('familyWatchersList', 'No family member is currently managing your account.');
        return;
    }
    el.innerHTML = list.map(item => {
        const upgradeNote = item.pending_upgrade_perms
            ? '<p class="family-upgrade-note"><i class="fas fa-arrow-up"></i> Requested additional access — review in Edit Access or Pending Requests.</p>'
            : '';
        return `
        <div class="angel-item family-watcher-row" data-guardian-uid="${escapeHTML(item.guardian_uid)}">
            <div class="angel-item-info">
                <img src="${escapeHTML(familySafeAvatar(item.profile_pic))}" class="angel-item-pic" alt="Caregiver photo" onerror="this.onerror=null;this.src='avatar-placeholder.svg';">
                <div class="family-row-meta">
                    <h4>${escapeHTML(item.name)}${getVerifiedBadge('patient', item.is_verified)}</h4>
                    <p>${item.email_hint ? `${escapeHTML(item.email_hint)} &bull; ` : ''}Approved to maintain selected features on your account</p>
                    ${upgradeNote}
                    <div class="family-perm-chips">${renderFamilyPermBadgesHtml(item.permissions)}</div>
                </div>
            </div>
            <div class="angel-action-btns">
                <button type="button" class="btn-outline family-edit-access-btn" onclick="openEditWatcherAccessModal(${Number(item.id)})">
                    <i class="fas fa-sliders-h"></i> Edit Access
                </button>
                <button type="button" class="btn-remove" onclick="removeFamilyConnection(${Number(item.id)}, '${escapeJsAttr(item.name)}', 'watcher', this)">
                    Remove from Watch
                </button>
            </div>
        </div>
    `; }).join('');
}

function renderFamilyPendingList() {
    const incoming = familyOverviewState.pending_incoming || [];
    const upgrades = familyOverviewState.pending_upgrades || [];
    const outgoing = familyOverviewState.pending_outgoing || [];
    const el = document.getElementById('familyPendingList');
    if (!el) return;

    if (incoming.length === 0 && upgrades.length === 0 && outgoing.length === 0) {
        renderFamilyEmpty('familyPendingList', 'No pending family care requests.');
        return;
    }

    const blocks = [];
    if (incoming.length > 0) {
        blocks.push('<div class="family-pending-section-title">Requests to Manage Your Account</div>');
        incoming.forEach(item => {
            const customBoxes = FAMILY_PERMS.map(perm => {
                const checked = Number(item.permissions?.[perm.key]) === 1 ? 'checked' : '';
                return `<label class="family-inline-perm-check">
                    <input type="checkbox" class="family-incoming-perm-cb" data-conn-id="${Number(item.id)}" data-perm-key="${perm.key}" ${checked}>
                    <span>${escapeHTML(perm.shortLabel)}</span>
                </label>`;
            }).join('');
            blocks.push(`
                <div class="angel-item family-pending-row" data-direction="incoming" data-conn-id="${Number(item.id)}">
                    <div class="angel-item-info">
                        <img src="${escapeHTML(familySafeAvatar(item.profile_pic))}" class="angel-item-pic" alt="Requester photo" onerror="this.onerror=null;this.src='avatar-placeholder.svg';">
                        <div class="family-row-meta">
                            <h4>${escapeHTML(item.name)}${getVerifiedBadge('patient', item.is_verified)}</h4>
                            <p>Customize permissions (increase or decrease) before approving:</p>
                            <div class="family-inline-perm-grid">${customBoxes}</div>
                        </div>
                    </div>
                    <div class="angel-action-btns">
                        <button type="button" class="btn-accept" onclick="respondFamilyRequest(${Number(item.id)}, 'accept', this)">Approve</button>
                        <button type="button" class="btn-decline" onclick="respondFamilyRequest(${Number(item.id)}, 'decline', this)">Decline</button>
                    </div>
                </div>
            `);
        });
    }

    if (upgrades.length > 0) {
        blocks.push('<div class="family-pending-section-title">Requests for Additional Access</div>');
        upgrades.forEach(item => {
            const reqMap = item.pending_upgrade_perms || {};
            const reqNames = FAMILY_PERMS.filter(p => Number(reqMap[p.key]) === 1).map(p => p.shortLabel).join(', ');
            const customBoxes = FAMILY_PERMS.map(perm => {
                const willGrant = Number(item.permissions?.[perm.key]) === 1 || Number(reqMap[perm.key]) === 1;
                return `<label class="family-inline-perm-check">
                    <input type="checkbox" class="family-upgrade-perm-cb" data-conn-id="${Number(item.id)}" data-perm-key="${perm.key}" ${willGrant ? 'checked' : ''}>
                    <span>${escapeHTML(perm.shortLabel)}${Number(reqMap[perm.key]) === 1 ? ' (requested)' : ''}</span>
                </label>`;
            }).join('');
            blocks.push(`
                <div class="angel-item family-pending-row" data-direction="upgrade" data-conn-id="${Number(item.id)}">
                    <div class="angel-item-info">
                        <img src="${escapeHTML(familySafeAvatar(item.profile_pic))}" class="angel-item-pic" alt="Requester photo" onerror="this.onerror=null;this.src='avatar-placeholder.svg';">
                        <div class="family-row-meta">
                            <h4>${escapeHTML(item.name)}${getVerifiedBadge('patient', item.is_verified)}</h4>
                            <p>Requested additional access: <strong>${escapeHTML(reqNames)}</strong>. Customize below before approving:</p>
                            <div class="family-inline-perm-grid">${customBoxes}</div>
                        </div>
                    </div>
                    <div class="angel-action-btns">
                        <button type="button" class="btn-accept" onclick="respondFamilyUpgrade(${Number(item.id)}, 'accept', this)">Approve Update</button>
                        <button type="button" class="btn-decline" onclick="respondFamilyUpgrade(${Number(item.id)}, 'decline', this)">Decline</button>
                    </div>
                </div>
            `);
        });
    }

    if (outgoing.length > 0) {
        blocks.push('<div class="family-pending-section-title">Sent Requests Awaiting Approval</div>');
        outgoing.forEach(item => {
            blocks.push(`
                <div class="angel-item family-pending-row" data-direction="outgoing">
                    <div class="angel-item-info">
                        <img src="${escapeHTML(familySafeAvatar(item.profile_pic))}" class="angel-item-pic" alt="Target photo" onerror="this.onerror=null;this.src='avatar-placeholder.svg';">
                        <div class="family-row-meta">
                            <h4>${escapeHTML(item.name)}${getVerifiedBadge('patient', item.is_verified)}</h4>
                            <p>Waiting for approval on requested permissions:</p>
                            <div class="family-perm-chips">${renderFamilyPermBadgesHtml(item.permissions)}</div>
                        </div>
                    </div>
                    <div class="angel-action-btns">
                        <button type="button" class="btn-remove" onclick="removeFamilyConnection(${Number(item.id)}, '${escapeJsAttr(item.name)}', 'outgoing', this)">
                            Cancel Request
                        </button>
                    </div>
                </div>
            `);
        });
    }

    el.innerHTML = blocks.join('');
}

function switchFamilySubTab(tabName, el) {
    activeFamilySubTab = tabName || 'managing';
    document.querySelectorAll('.family-sub-item').forEach(item => item.classList.remove('active'));
    const targetEl = el || document.querySelector(`.family-sub-item[data-family-tab="${activeFamilySubTab}"]`);
    if (targetEl) targetEl.classList.add('active');

    document.querySelectorAll('.family-view-panel').forEach(panel => { panel.style.display = 'none'; });
    const view = document.getElementById('familyView_' + activeFamilySubTab);
    if (view) view.style.display = 'block';
    if (typeof window.syncUrlState === 'function') {
        window.syncUrlState({ subtab: activeFamilySubTab === 'managing' ? null : activeFamilySubTab });
    }
}

// --- SEARCH & QR ADD FLOW ---

async function searchFamilyByEmail(event) {
    if (event) event.preventDefault();
    const input = document.getElementById('familySearchEmail');
    const resultBox = document.getElementById('familySearchResult');
    if (!input || !resultBox) return;

    const email = input.value.trim();
    if (!email || !email.includes('@')) {
        resultBox.innerHTML = '<div class="family-inline-alert error">Please enter a valid family member email ID.</div>';
        return;
    }

    resultBox.innerHTML = '<div class="family-inline-alert">Searching account...</div>';
    try {
        const res = await checkedFetch(`${API_BASE}family.php?action=search_email&email=${encodeURIComponent(email)}`);
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success' || !data.member) {
            resultBox.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data.message || 'No matching patient account found.')}</div>`;
            return;
        }
        renderFamilyCandidateCard(data.member, data.counts, 'Email Search');
    } catch (e) {
        resultBox.innerHTML = '<div class="family-inline-alert error">Network error while searching account.</div>';
    }
}

async function resolveFamilyQrToken(token) {
    const resultBox = document.getElementById('familySearchResult');
    if (resultBox) {
        resultBox.innerHTML = '<div class="family-inline-alert">Verifying MEDeLIFE Family QR...</div>';
    }
    try {
        const res = await checkedFetch(`${API_BASE}family.php?action=resolve_qr&token=${encodeURIComponent(token)}`);
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success' || !data.member) {
            const errMsg = data.message || 'Invalid MEDeLIFE Family QR code.';
            if (resultBox) resultBox.innerHTML = `<div class="family-inline-alert error">${escapeHTML(errMsg)}</div>`;
            showToast(errMsg);
            return false;
        }
        renderFamilyCandidateCard(data.member, data.counts, 'QR Scan');
        if (window.location.search.includes('family_qr=')) {
            const url = new URL(window.location.href);
            url.searchParams.delete('family_qr');
            url.searchParams.set('tab', 'family');
            window.history.replaceState({}, '', url.pathname + url.search);
        }
        return true;
    } catch (e) {
        if (resultBox) resultBox.innerHTML = '<div class="family-inline-alert error">Network error verifying QR code.</div>';
        return false;
    }
}

function renderFamilyCandidateCard(member, counts, sourceLabel) {
    const resultBox = document.getElementById('familySearchResult');
    if (!resultBox) return;
    familyCandidateState = { member, counts, sourceLabel };

    const active = Number(counts?.active_managing || 0);
    const pendingOut = Number(counts?.pending_outgoing || 0);
    const maxSlots = Number(counts?.max_slots || FAMILY_MAX_MEMBERS);
    const usedSlots = Number(counts?.used_slots ?? (active + pendingOut));

    let actionAreaHtml = '';
    if (member.existing_status === 'accepted') {
        actionAreaHtml = `<div class="family-inline-alert success"><i class="fas fa-check-circle"></i> ${escapeHTML(member.name)} is already in your Family Members list.</div>`;
    } else if (member.existing_status === 'pending') {
        actionAreaHtml = `<div class="family-inline-alert"><i class="fas fa-clock"></i> You already have a pending request with ${escapeHTML(member.name)}.</div>`;
    } else if (usedSlots >= maxSlots) {
        actionAreaHtml = `<div class="family-inline-alert error"><i class="fas fa-ban"></i> Maximum limit of ${maxSlots} family member accounts reached (active + pending). Remove an account or cancel a pending request first.</div>`;
    } else {
        const togglesHtml = FAMILY_PERMS.map(perm => `
            <label class="family-toggle-row" for="toggle_${perm.key}">
                <div class="family-toggle-copy">
                    <span class="family-toggle-title"><i class="fas ${perm.icon}"></i> ${escapeHTML(perm.label)}</span>
                    <span class="family-toggle-desc">${escapeHTML(perm.desc)}</span>
                </div>
                <span class="family-toggle-switch">
                    <input type="checkbox" role="switch" id="toggle_${perm.key}" class="family-perm-toggle" data-perm-key="${perm.key}" onchange="updateFamilyToggleSubmitState()">
                    <span class="family-toggle-slider"></span>
                </span>
            </label>
        `).join('');

        actionAreaHtml = `
            <div class="family-perm-selector">
                <div class="family-perm-selector-head">
                    <strong>Select permissions you want to maintain</strong>
                    <span id="familyToggleCountHint" class="family-toggle-hint">Toggle on at least 1 permission</span>
                </div>
                <div class="family-toggle-list">${togglesHtml}</div>
                <div class="family-candidate-footer">
                    <button type="button" class="btn-outline" onclick="clearFamilyCandidate()">Cancel</button>
                    <button type="button" id="btnSendFamilyRequest" class="btn-save" disabled onclick="sendFamilyRequest('${escapeJsAttr(member.uid)}', this)">
                        <i class="fas fa-paper-plane"></i> Send Family Request
                    </button>
                </div>
            </div>
        `;
    }

    resultBox.innerHTML = `
        <div class="family-candidate-card">
            <div class="family-candidate-head">
                <img src="${escapeHTML(familySafeAvatar(member.profile_pic))}" class="angel-item-pic" alt="Candidate photo" onerror="this.onerror=null;this.src='avatar-placeholder.svg';">
                <div class="family-candidate-info">
                    <h4>${escapeHTML(member.name)}${getVerifiedBadge('patient', member.is_verified)}</h4>
                    <p>${member.email_hint ? `${escapeHTML(member.email_hint)} &bull; ` : ''}<span class="family-source-pill">${escapeHTML(sourceLabel)}</span></p>
                </div>
                <button type="button" class="btn-outline family-clear-btn" onclick="clearFamilyCandidate()" title="Dismiss">&times;</button>
            </div>
            ${actionAreaHtml}
        </div>
    `;
}

function clearFamilyCandidate() {
    familyCandidateState = null;
    const box = document.getElementById('familySearchResult');
    if (box) box.innerHTML = '';
}

function updateFamilyToggleSubmitState() {
    const checkboxes = [...document.querySelectorAll('.family-perm-toggle')];
    const checkedCount = checkboxes.filter(cb => cb.checked).length;
    const btn = document.getElementById('btnSendFamilyRequest');
    const hint = document.getElementById('familyToggleCountHint');
    if (btn) btn.disabled = checkedCount === 0;
    if (hint) {
        hint.textContent = checkedCount === 0
            ? 'Toggle on at least 1 permission'
            : `${checkedCount} permission${checkedCount === 1 ? '' : 's'} selected`;
    }
}

async function sendFamilyRequest(memberUid, btnEl) {
    const fd = new FormData();
    fd.append('action', 'send_request');
    fd.append('member_uid', memberUid);

    let selectedCount = 0;
    FAMILY_PERMS.forEach(perm => {
        const input = document.getElementById(`toggle_${perm.key}`);
        const enabled = !!(input && input.checked);
        if (enabled) selectedCount++;
        fd.append(perm.key, enabled ? '1' : '0');
    });

    if (selectedCount === 0) {
        showToast('Toggle on at least one permission before sending a request.');
        return;
    }

    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...';
    }

    try {
        const res = await checkedFetch(`${API_BASE}family.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Unable to send family request.');
            if (btnEl) {
                btnEl.disabled = false;
                btnEl.innerHTML = '<i class="fas fa-paper-plane"></i> Send Family Request';
            }
            return;
        }
        showToast('Family request sent!');
        clearFamilyCandidate();
        const emailInput = document.getElementById('familySearchEmail');
        if (emailInput) emailInput.value = '';
        await loadFamilyOverview();
        switchFamilySubTab('pending');
    } catch (e) {
        showToast('Network error sending request.');
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.innerHTML = '<i class="fas fa-paper-plane"></i> Send Family Request';
        }
    }
}

async function respondFamilyRequest(connectionId, actionType, btnEl) {
    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', actionType);
    fd.append('connection_id', String(connectionId));
    if (actionType === 'accept') {
        const boxes = [...document.querySelectorAll(`.family-incoming-perm-cb[data-conn-id="${connectionId}"]`)];
        if (boxes.length > 0) {
            const checkedCount = boxes.filter(b => b.checked).length;
            if (checkedCount === 0) {
                showToast('Keep at least one permission enabled to approve, or decline the request.');
                if (btnEl) btnEl.disabled = false;
                return;
            }
            boxes.forEach(b => fd.append(b.dataset.permKey, b.checked ? '1' : '0'));
        }
    }

    try {
        const res = await checkedFetch(`${API_BASE}family.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Could not update request.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        showToast(actionType === 'accept' ? 'Family care permissions approved.' : 'Family request declined.');
        await loadFamilyOverview();
        if (actionType === 'accept') {
            switchFamilySubTab('watchers');
        }
    } catch (e) {
        showToast('Network error updating request.');
        if (btnEl) btnEl.disabled = false;
    }
}

function openEditWatcherAccessModal(connectionId) {
    const item = (familyOverviewState.watchers || []).find(w => Number(w.id) === Number(connectionId));
    const modalContent = document.getElementById('modalContent');
    if (!item || !modalContent) return;

    const reqMap = item.pending_upgrade_perms || {};
    const togglesHtml = FAMILY_PERMS.map(perm => {
        const isGranted = Number(item.permissions?.[perm.key]) === 1;
        const isReq = Number(reqMap[perm.key]) === 1;
        return `
            <label class="family-toggle-row" for="edit_watch_${perm.key}">
                <div class="family-toggle-copy">
                    <span class="family-toggle-title"><i class="fas ${perm.icon}"></i> ${escapeHTML(perm.label)}${isReq ? ' <small style="color:var(--primary);">(Requested)</small>' : ''}</span>
                    <span class="family-toggle-desc">${escapeHTML(perm.desc)}</span>
                </div>
                <span class="family-toggle-switch">
                    <input type="checkbox" role="switch" id="edit_watch_${perm.key}" class="family-edit-watcher-toggle" data-perm-key="${perm.key}" ${isGranted || isReq ? 'checked' : ''}>
                    <span class="family-toggle-slider"></span>
                </span>
            </label>`;
    }).join('');

    modalContent.innerHTML = `
        <div class="modal-header-custom">
            <h3><i class="fas fa-sliders-h" style="color:var(--primary);"></i> Customize Access for ${escapeHTML(item.name)}</h3>
            <p class="family-qr-sub">Increase or reduce which features ${escapeHTML(item.name)} can maintain on your account.</p>
        </div>
        <div class="family-toggle-list" style="margin:14px 0;">${togglesHtml}</div>
        <div style="display:flex; gap:10px; justify-content:flex-end;">
            <button type="button" class="btn-outline" onclick="closeModal()">Cancel</button>
            <button type="button" id="btnSaveWatcherPerms" class="btn-save" onclick="saveWatcherPermissions(${Number(item.id)}, this)">Save Permissions</button>
        </div>
    `;
    document.getElementById('dashboardModal').classList.add('active');
}

async function saveWatcherPermissions(connectionId, btnEl) {
    const boxes = [...document.querySelectorAll('.family-edit-watcher-toggle')];
    if (boxes.filter(b => b.checked).length === 0) {
        showToast('Keep at least one permission enabled, or remove the caregiver from Watch.');
        return;
    }
    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', 'update_permissions');
    fd.append('connection_id', String(connectionId));
    boxes.forEach(b => fd.append(b.dataset.permKey, b.checked ? '1' : '0'));

    try {
        const res = await checkedFetch(`${API_BASE}family.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Unable to update permissions.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        closeModal();
        showToast('Family member permissions updated.');
        await loadFamilyOverview();
    } catch (e) {
        showToast('Network error updating permissions.');
        if (btnEl) btnEl.disabled = false;
    }
}

function openRequestMoreAccessModal(connectionId) {
    const item = (familyOverviewState.managing || []).find(m => Number(m.id) === Number(connectionId));
    const modalContent = document.getElementById('modalContent');
    if (!item || !modalContent) return;

    const lockedPerms = familyLockedPermMetaList(item.permissions);
    if (!lockedPerms.length) {
        showToast('You already have all permissions for this family member.');
        return;
    }

    const togglesHtml = FAMILY_PERMS.map(perm => {
        const already = Number(item.permissions?.[perm.key]) === 1;
        return `
            <label class="family-toggle-row" for="req_more_${perm.key}">
                <div class="family-toggle-copy">
                    <span class="family-toggle-title"><i class="fas ${perm.icon}"></i> ${escapeHTML(perm.label)}${already ? ' <small style="color:var(--secondary);">(Already active)</small>' : ''}</span>
                    <span class="family-toggle-desc">${escapeHTML(perm.desc)}</span>
                </div>
                <span class="family-toggle-switch">
                    <input type="checkbox" role="switch" id="req_more_${perm.key}" class="family-req-more-toggle" data-perm-key="${perm.key}" ${already ? 'checked disabled' : ''}>
                    <span class="family-toggle-slider"></span>
                </span>
            </label>`;
    }).join('');

    modalContent.innerHTML = `
        <div class="modal-header-custom">
            <h3><i class="fas fa-plus-circle" style="color:var(--primary);"></i> Request More Access (${escapeHTML(item.name)})</h3>
            <p class="family-qr-sub">Select the additional permissions you need. ${escapeHTML(item.name)} can review and customize them before approving.</p>
        </div>
        <div class="family-toggle-list" style="margin:14px 0;">${togglesHtml}</div>
        <div style="display:flex; gap:10px; justify-content:flex-end;">
            <button type="button" class="btn-outline" onclick="closeModal()">Cancel</button>
            <button type="button" id="btnSubmitMoreAccess" class="btn-save" onclick="submitRequestMoreAccess(${Number(item.id)}, this)">Send Access Request</button>
        </div>
    `;
    document.getElementById('dashboardModal').classList.add('active');
}

async function submitRequestMoreAccess(connectionId, btnEl) {
    const newToggles = [...document.querySelectorAll('.family-req-more-toggle:not(:disabled)')].filter(b => b.checked);
    if (newToggles.length === 0) {
        showToast('Select at least one additional permission to request.');
        return;
    }
    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', 'request_more_access');
    fd.append('connection_id', String(connectionId));
    newToggles.forEach(b => fd.append(b.dataset.permKey, '1'));

    try {
        const res = await checkedFetch(`${API_BASE}family.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Could not send upgrade request.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        closeModal();
        showToast('Additional access request sent.');
        await loadFamilyOverview();
    } catch (e) {
        showToast('Network error sending request.');
        if (btnEl) btnEl.disabled = false;
    }
}

async function respondFamilyUpgrade(connectionId, decision, btnEl) {
    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', 'respond_upgrade');
    fd.append('connection_id', String(connectionId));
    fd.append('decision', decision);
    if (decision === 'accept') {
        const boxes = [...document.querySelectorAll(`.family-upgrade-perm-cb[data-conn-id="${connectionId}"]`)];
        if (boxes.length > 0) {
            if (boxes.filter(b => b.checked).length === 0) {
                showToast('Keep at least one permission enabled, or decline this request.');
                if (btnEl) btnEl.disabled = false;
                return;
            }
            boxes.forEach(b => fd.append(b.dataset.permKey, b.checked ? '1' : '0'));
        }
    }
    try {
        const res = await checkedFetch(`${API_BASE}family.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Unable to respond to upgrade request.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        showToast(decision === 'accept' ? 'Caregiver permissions updated.' : 'Additional access request declined.');
        await loadFamilyOverview();
    } catch (e) {
        showToast('Network error updating access.');
        if (btnEl) btnEl.disabled = false;
    }
}

async function removeFamilyConnection(connectionId, memberName, contextType, btnEl) {
    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', 'remove');
    fd.append('connection_id', String(connectionId));

    try {
        const res = await checkedFetch(`${API_BASE}family.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Could not remove connection.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        const label = contextType === 'outgoing'
            ? `Cancelled request for ${memberName}.`
            : `Removed ${memberName} from family access.`;
        showToast(label);
        if (activeFamilyWorkspace.member && activeFamilyWorkspace.member.id === connectionId) {
            closeFamilyWorkspace();
        }
        await loadFamilyOverview();
    } catch (e) {
        showToast('Network error removing connection.');
        if (btnEl) btnEl.disabled = false;
    }
}

// --- MY FAMILY QR MODAL ---

function renderFamilyQrToCanvas(canvas, text, sizePx = 240) {
    if (typeof window.qrcode !== 'function') {
        throw new Error('QR generator library failed to load.');
    }
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    const quiet = 4;
    const totalModules = count + quiet * 2;
    const scale = Math.max(4, Math.floor(sizePx / totalModules));
    const dim = totalModules * scale;
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, dim, dim);
    ctx.fillStyle = '#111827';
    for (let r = 0; r < count; r++) {
        for (let c = 0; c < count; c++) {
            if (qr.isDark(r, c)) {
                ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
            }
        }
    }
}

async function openMyFamilyQrModal(event) {
    if (event) event.preventDefault();
    const modal = document.getElementById('familyMyQrModal');
    const box = document.getElementById('familyMyQrRenderBox');
    const ownerEl = document.getElementById('familyMyQrOwnerName');
    const statusEl = document.getElementById('familyMyQrStatus');
    if (!modal || !box) return;

    modal.classList.add('active');
    box.innerHTML = '<p style="color:#6B7280; font-size:0.9rem;">Generating QR code...</p>';
    if (ownerEl) ownerEl.textContent = currentUserData ? currentUserData.name : 'My Account';
    if (statusEl) statusEl.textContent = '';

    try {
        const res = await checkedFetch(`${API_BASE}family.php?action=get_my_qr`);
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success' || !data.qr_token) {
            box.innerHTML = '<p style="color:#DC2626;">Could not generate QR code.</p>';
            return;
        }
        myFamilyQrToken = data.qr_token;
        myFamilyQrUrl = new URL(data.qr_path, window.location.href).href;
        if (ownerEl && data.member?.name) ownerEl.textContent = data.member.name;

        box.innerHTML = '';
        if (typeof window.qrcode === 'function') {
            const canvas = document.createElement('canvas');
            canvas.id = 'familyMyQrCanvas';
            canvas.style.display = 'block';
            canvas.style.maxWidth = '100%';
            renderFamilyQrToCanvas(canvas, myFamilyQrUrl, 240);
            box.appendChild(canvas);
        } else {
            box.innerHTML = `<div style="padding:12px; font-size:0.8rem; word-break:break-all;">${escapeHTML(myFamilyQrUrl)}</div>`;
        }
        if (statusEl) statusEl.textContent = 'Ready for your family member to scan.';
    } catch (e) {
        box.innerHTML = '<p style="color:#DC2626;">Network error generating QR code.</p>';
    }
}

function closeMyFamilyQrModal() {
    const modal = document.getElementById('familyMyQrModal');
    if (modal) modal.classList.remove('active');
}

function copyMyFamilyQrLink() {
    if (!myFamilyQrUrl) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(myFamilyQrUrl)
            .then(() => showToast('Family invite link copied!'))
            .catch(() => showToast('Could not access clipboard.'));
    } else {
        showToast('Clipboard unavailable in this browser.');
    }
}

function downloadMyFamilyQr() {
    const box = document.getElementById('familyMyQrRenderBox');
    if (!box) return;
    const canvas = box.querySelector('canvas');
    const img = box.querySelector('img');
    const href = canvas ? canvas.toDataURL('image/png') : (img ? img.src : '');
    if (!href) {
        showToast('QR image is still rendering.');
        return;
    }
    const a = document.createElement('a');
    a.href = href;
    a.download = 'medelife-family-qr.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
}

// --- LIVE CAMERA & IMAGE UPLOAD QR SCANNER ---

function openFamilyQrScannerModal(event) {
    if (event) event.preventDefault();
    const modal = document.getElementById('familyQrScannerModal');
    if (!modal) return;
    familyQrScannerOpen = true;
    familyQrHandlingScan = false;
    modal.classList.add('active');
    setFamilyQrStatus('Starting camera...');
    startFamilyQrCamera();
}

function closeFamilyQrScannerModal() {
    familyQrScannerOpen = false;
    familyQrHandlingScan = false;
    stopFamilyQrCamera();
    const modal = document.getElementById('familyQrScannerModal');
    if (modal) modal.classList.remove('active');
    const fileInput = document.getElementById('familyQrFileInput');
    if (fileInput) fileInput.value = '';
}

function stopFamilyQrCamera() {
    if (familyQrRafId) {
        cancelAnimationFrame(familyQrRafId);
        familyQrRafId = 0;
    }
    if (familyQrStream) {
        familyQrStream.getTracks().forEach(track => {
            try { track.stop(); } catch (e) {}
        });
        familyQrStream = null;
    }
    const video = document.getElementById('familyQrVideo');
    if (video) {
        try { video.pause(); } catch (e) {}
        video.srcObject = null;
    }
}

function setFamilyQrStatus(msg) {
    const el = document.getElementById('familyQrStatus');
    if (el) el.textContent = msg;
}

function showFamilyQrOverlay(msg) {
    const ov = document.getElementById('familyQrCamOverlay');
    const txt = document.getElementById('familyQrCamMsg');
    if (txt) txt.textContent = msg;
    if (ov) ov.style.display = 'flex';
}

function hideFamilyQrOverlay() {
    const ov = document.getElementById('familyQrCamOverlay');
    if (ov) ov.style.display = 'none';
}

async function flipFamilyQrCamera() {
    familyQrFacingMode = familyQrFacingMode === 'environment' ? 'user' : 'environment';
    await startFamilyQrCamera();
}

async function startFamilyQrCamera() {
    stopFamilyQrCamera();
    showFamilyQrOverlay('Requesting camera permission...');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showFamilyQrOverlay('Live camera is unavailable here. Upload a QR image below.');
        setFamilyQrStatus('Use "Upload QR Image" or close and search by email.');
        return;
    }
    try {
        let stream = null;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: familyQrFacingMode }, width: { ideal: 720 }, height: { ideal: 720 } },
                audio: false
            });
        } catch (err) {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (!familyQrScannerOpen) {
            stream.getTracks().forEach(t => t.stop());
            return;
        }
        familyQrStream = stream;
        const video = document.getElementById('familyQrVideo');
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        hideFamilyQrOverlay();
        setFamilyQrStatus('Point camera at the Family QR code...');
        startFamilyQrLoop();
    } catch (err) {
        showFamilyQrOverlay('Camera access blocked or unavailable. Upload a QR image below.');
        setFamilyQrStatus('Upload a saved Family QR image or use Email Search.');
    }
}

function decodeQrFromCanvasElement(canvas, width, height) {
    if (typeof window.jsQR === 'function') {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const imgData = ctx.getImageData(0, 0, width, height);
        const decoded = window.jsQR(imgData.data, width, height, { inversionAttempts: 'attemptBoth' });
        if (decoded && decoded.data) return decoded.data;
    }
    return '';
}

function startFamilyQrLoop() {
    if (!familyQrBarcodeDetector && 'BarcodeDetector' in window) {
        try {
            familyQrBarcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (e) {
            familyQrBarcodeDetector = null;
        }
    }
    const video = document.getElementById('familyQrVideo');
    const canvas = document.getElementById('familyQrCanvas');
    if (!video || !canvas) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let busy = false;

    const tick = async () => {
        if (!familyQrScannerOpen || familyQrHandlingScan) return;
        if (!busy && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
            busy = true;
            try {
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                let raw = decodeQrFromCanvasElement(canvas, canvas.width, canvas.height);
                if (!raw && familyQrBarcodeDetector) {
                    const found = await familyQrBarcodeDetector.detect(canvas);
                    if (found && found.length > 0 && found[0].rawValue) raw = found[0].rawValue;
                }
                if (raw) {
                    await handleScannedFamilyQrText(raw);
                    busy = false;
                    return;
                }
            } catch (e) {
                // Keep scanning across frames
            }
            busy = false;
        }
        familyQrRafId = requestAnimationFrame(tick);
    };
    familyQrRafId = requestAnimationFrame(tick);
}

async function scanFamilyQrFromFile(input) {
    const file = input?.files?.[0];
    if (!file) return;
    setFamilyQrStatus('Reading QR from uploaded image...');

    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = async () => {
        try {
            const canvas = document.getElementById('familyQrCanvas');
            if (!canvas) return;
            canvas.width = img.naturalWidth || img.width;
            canvas.height = img.naturalHeight || img.height;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

            let raw = decodeQrFromCanvasElement(canvas, canvas.width, canvas.height);
            if (!raw && 'BarcodeDetector' in window) {
                try {
                    const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
                    const found = await detector.detect(canvas);
                    if (found && found.length > 0 && found[0].rawValue) raw = found[0].rawValue;
                } catch (e) {}
            }
            if (!raw) {
                setFamilyQrStatus('No QR code detected in that image. Please try another photo.');
                return;
            }
            await handleScannedFamilyQrText(raw);
        } finally {
            URL.revokeObjectURL(url);
            input.value = '';
        }
    };
    img.onerror = () => {
        URL.revokeObjectURL(url);
        setFamilyQrStatus('Could not load image file.');
    };
    img.src = url;
}

function extractFamilyQrToken(rawText) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) return '';
    try {
        const parsed = new URL(trimmed, window.location.origin);
        const param = parsed.searchParams.get('family_qr');
        if (param) return param.trim();
    } catch (e) {}
    if (/^[A-Za-z0-9_-]{3,}\.[A-Za-z0-9_-]{8,}$/.test(trimmed)) {
        return trimmed;
    }
    return '';
}

async function handleScannedFamilyQrText(rawText) {
    if (familyQrHandlingScan) return;
    const token = extractFamilyQrToken(rawText);
    if (!token) {
        setFamilyQrStatus('This QR code is not a valid MEDeLIFE Family QR code.');
        return;
    }
    familyQrHandlingScan = true;
    setFamilyQrStatus('Family QR detected! Loading account...');
    stopFamilyQrCamera();
    closeFamilyQrScannerModal();
    await resolveFamilyQrToken(token);
}

// --- FAMILY MEMBER WORKSPACE ---

async function openFamilyWorkspace(memberUid) {
    const home = document.getElementById('familyHomeView');
    const ws = document.getElementById('familyWorkspaceView');
    const tabsEl = document.getElementById('familyWorkspaceTabs');
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!home || !ws || !tabsEl || !bodyEl) return;

    home.style.display = 'none';
    ws.style.display = 'block';
    tabsEl.innerHTML = '';
    bodyEl.innerHTML = '<p class="empty-list-msg">Loading approved family workspace...</p>';

    try {
        const res = await checkedFetch(`${API_BASE}family.php?action=get_member_context&member_uid=${encodeURIComponent(memberUid)}`);
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success' || !data.member) {
            bodyEl.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data.message || 'Unable to open this family workspace.')}</div>`;
            return;
        }
        const m = data.member;
        activeFamilyWorkspace = {
            member: m,
            module: null,
            historyFilter: 'all',
            reports: [],
            appointments: [],
            logs: { audit: [], appointments: [], uploads: [] },
            logTab: 'all',
            angelLists: { active: [], angel_to: [], pending: [] }
        };

        const avatarEl = document.getElementById('fwMemberAvatar');
        const nameEl = document.getElementById('fwMemberName');
        const grantedEl = document.getElementById('fwGrantedSummary');
        const lockedEl = document.getElementById('fwLockedSummary');

        if (avatarEl) avatarEl.src = familySafeAvatar(m.profile_pic);
        if (nameEl) nameEl.innerHTML = `${escapeHTML(m.name)}${getVerifiedBadge('patient', m.is_verified)}`;
        if (grantedEl) grantedEl.innerHTML = renderFamilyPermBadgesHtml(m.permissions);

        const locked = familyLockedPermMetaList(m.permissions);
        if (lockedEl) {
            lockedEl.innerHTML = locked.length > 0
                ? `<span class="family-locked-caption">Not granted:</span> ${locked.map(item => escapeHTML(item.shortLabel)).join(', ')} <button type="button" class="btn-outline" style="margin-left:8px; padding:3px 10px; font-size:0.78rem;" onclick="openRequestMoreAccessModal(${Number(m.id)})">Request More Access</button>`
                : '';
        }

        const granted = familyPermMetaList(m.permissions);
        if (granted.length === 0) {
            bodyEl.innerHTML = '<div class="family-inline-alert error">No active permissions are enabled for this member.</div>';
            return;
        }

        tabsEl.innerHTML = granted.map((perm, idx) => `
            <div class="f-nav-item family-ws-tab ${idx === 0 ? 'active' : ''}" data-fw-module="${perm.module}" onclick="switchFamilyWorkspaceModule('${perm.module}', this)">
                <i class="fas ${perm.icon}"></i> ${escapeHTML(perm.shortLabel)}
            </div>
        `).join('');

        await switchFamilyWorkspaceModule(granted[0].module, tabsEl.querySelector('.family-ws-tab'));
    } catch (e) {
        bodyEl.innerHTML = '<div class="family-inline-alert error">Network error loading family member workspace.</div>';
    }
}

function closeFamilyWorkspace(silent = false) {
    const home = document.getElementById('familyHomeView');
    const ws = document.getElementById('familyWorkspaceView');
    if (ws) ws.style.display = 'none';
    if (home) home.style.display = 'block';
    activeFamilyWorkspace.member = null;
    activeFamilyWorkspace.module = null;
    if (!silent) {
        loadFamilyOverview();
    }
}

async function switchFamilyWorkspaceModule(moduleName, el) {
    activeFamilyWorkspace.module = moduleName;
    document.querySelectorAll('.family-ws-tab').forEach(tab => tab.classList.remove('active'));
    const targetTab = el || document.querySelector(`.family-ws-tab[data-fw-module="${moduleName}"]`);
    if (targetTab) targetTab.classList.add('active');

    const bodyEl = document.getElementById('familyWorkspaceBody');
    const member = activeFamilyWorkspace.member;
    if (!bodyEl || !member) return;

    const matchingPerm = FAMILY_PERMS.find(p => p.module === moduleName);
    if (!matchingPerm || Number(member.permissions?.[matchingPerm.key]) !== 1) {
        bodyEl.innerHTML = '<div class="family-inline-alert error">This permission was not granted for this family member.</div>';
        return;
    }

    if (moduleName === 'appointment') {
        await loadFamilyAppointmentsModule(member);
    } else if (moduleName === 'history') {
        await loadFamilyHistoryModule(member);
    } else if (moduleName === 'upload_report') {
        renderFamilyUploadModule(member);
    } else if (moduleName === 'view_log') {
        await loadFamilyLogModule(member);
    } else if (moduleName === 'angel') {
        await loadFamilyAngelModule(member);
    }
}

// --- MODULE 1: APPOINTMENTS & SCHEDULE ---

async function loadFamilyAppointmentsModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;
    bodyEl.innerHTML = '<p class="empty-list-msg">Loading appointments...</p>';

    try {
        const res = await checkedFetch(`${API_BASE}appointments.php?patient_id=${encodeURIComponent(member.uid)}`);
        const data = await parseFamilyJson(res);
        if (!res.ok || !Array.isArray(data)) {
            bodyEl.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data?.message || 'Unable to load appointments.')}</div>`;
            return;
        }
        activeFamilyWorkspace.appointments = data;
        renderFamilyAppointmentsModule(member, data);
    } catch (e) {
        bodyEl.innerHTML = '<div class="family-inline-alert error">Network error loading appointments.</div>';
    }
}

function renderFamilyAppointmentsModule(member, list) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;
    const hasHistoryPerm = Number(member.permissions?.perm_history) === 1;
    const bookUrl = `find-doctors?for_patient=${encodeURIComponent(member.uid)}`;

    const rowsHtml = list.length === 0
        ? `<p class="empty-list-msg">No appointments recorded for ${escapeHTML(member.name)} yet.</p>`
        : list.map(apt => {
            const badgeClass = apt.status === 'accepted'
                ? 'accepted'
                : (apt.status === 'pending' ? 'pending' : 'declined');
            const timeText = apt.scheduled_time || apt.preferred_time || 'Time pending';
            let actionsHtml = '';

            if (apt.status === 'pending') {
                actionsHtml += `<button type="button" class="btn-remove" onclick="cancelFamilyAppointment(${Number(apt.id)}, this)">Cancel Request</button>`;
            }
            if (apt.status === 'accepted' && apt.access_request === 'pending') {
                if (hasHistoryPerm) {
                    actionsHtml += `
                        <button type="button" class="btn-accept" onclick="respondFamilyAptAccess(${Number(apt.id)}, true, this)">Approve Record Share</button>
                        <button type="button" class="btn-decline" onclick="respondFamilyAptAccess(${Number(apt.id)}, false, this)">Deny</button>
                    `;
                } else {
                    actionsHtml += `<span class="family-muted-note"><i class="fas fa-lock"></i> Enable View History permission to respond to record sharing</span>`;
                }
            }
            return `
                <div class="angel-item family-apt-row">
                    <div class="family-row-meta">
                        <h4>Dr. ${escapeHTML(String(apt.doctor_name || 'Doctor').replace(/^(?:Dr\.?|Doctor)\s+/i, ''))}${getVerifiedBadge('doctor', apt.doctor_verified)}</h4>
                        <p><i class="far fa-clock"></i> ${escapeHTML(timeText)} &bull; Record Share: ${apt.share_documents ? 'Shared' : 'Private'}</p>
                        <span class="family-status-pill ${badgeClass}">${escapeHTML(String(apt.status || 'pending').toUpperCase())}</span>
                    </div>
                    <div class="angel-action-btns">${actionsHtml}</div>
                </div>
            `;
        }).join('');

    bodyEl.innerHTML = `
        <div class="family-module-toolbar">
            <div>
                <h3>Appointments &amp; Schedule for ${escapeHTML(member.name)}</h3>
                <p>Book new consultations or cancel pending requests on their behalf.</p>
            </div>
            <button type="button" class="btn-save" onclick="window.location.href='${escapeJsAttr(bookUrl)}'">
                <i class="fas fa-user-md"></i> Book Appointment
            </button>
        </div>
        <div class="angel-list-card">${rowsHtml}</div>
    `;
}

async function cancelFamilyAppointment(aptId, btnEl) {
    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', 'cancel');
    fd.append('id', String(aptId));
    try {
        const res = await checkedFetch(`${API_BASE}appointments.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Unable to cancel appointment.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        showToast('Pending appointment cancelled.');
        if (activeFamilyWorkspace.member) {
            await loadFamilyAppointmentsModule(activeFamilyWorkspace.member);
        }
    } catch (e) {
        showToast('Network error cancelling appointment.');
        if (btnEl) btnEl.disabled = false;
    }
}

async function respondFamilyAptAccess(aptId, allow, btnEl) {
    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', 'access_response');
    fd.append('id', String(aptId));
    fd.append('allow', allow ? 'true' : 'false');
    try {
        const res = await checkedFetch(`${API_BASE}appointments.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Unable to update access request.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        showToast(allow ? 'Record sharing approved for appointment.' : 'Record sharing denied.');
        if (activeFamilyWorkspace.member) {
            await loadFamilyAppointmentsModule(activeFamilyWorkspace.member);
        }
    } catch (e) {
        showToast('Network error updating access request.');
        if (btnEl) btnEl.disabled = false;
    }
}

// --- MODULE 2: VIEW HISTORY + AI SUMMARY + DOC VIEWER ---

async function loadFamilyHistoryModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;
    bodyEl.innerHTML = '<p class="empty-list-msg">Loading medical history...</p>';

    try {
        const res = await checkedFetch(`${API_BASE}reports.php?patient_id=${encodeURIComponent(member.uid)}`);
        const data = await parseFamilyJson(res);
        if (!res.ok || !Array.isArray(data)) {
            bodyEl.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data?.message || 'Unable to load medical history.')}</div>`;
            return;
        }
        activeFamilyWorkspace.reports = data;
        renderFamilyHistoryModule(member);
    } catch (e) {
        bodyEl.innerHTML = '<div class="family-inline-alert error">Network error loading medical history.</div>';
    }
}

function setFamilyHistoryFilter(filterName) {
    activeFamilyWorkspace.historyFilter = filterName || 'all';
    if (activeFamilyWorkspace.member) {
        renderFamilyHistoryModule(activeFamilyWorkspace.member);
    }
}

function renderFamilyHistoryModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;

    const filter = activeFamilyWorkspace.historyFilter || 'all';
    const allReports = activeFamilyWorkspace.reports || [];
    const filtered = allReports.filter(r => {
        if (filter === 'all') return true;
        return r.report_type === filter;
    });

    const rowsHtml = filtered.length === 0
        ? `<p class="empty-list-msg">No visible medical records in this category.</p>`
        : filtered.map(r => {
            const issuer = r.doctor_name ? `Dr. ${r.doctor_name}` : (r.uploaded_by === 'patient' ? 'Patient / Family Upload' : 'Clinic');
            const viewBtn = (Number(r.is_manual) === 1 || r.file_path)
                ? `<button type="button" class="btn-save" onclick="openFamilyDocViewer(${Number(r.id)})"><i class="fas fa-eye"></i> View</button>`
                : '';
            return `
                <div class="angel-item family-history-row">
                    <div class="family-row-meta">
                        <h4>${escapeHTML(r.doc_category || r.report_type || 'Medical Record')}</h4>
                        <p>${escapeHTML(r.report_type || 'Record')} &bull; ${escapeHTML(issuer)} &bull; ${escapeHTML(r.formatted_date || '')}</p>
                    </div>
                    <div class="angel-action-btns">${viewBtn}</div>
                </div>
            `;
        }).join('');

    const filterBtns = [
        { key: 'all', label: 'All' },
        { key: 'Prescription', label: 'Prescriptions' },
        { key: 'Report', label: 'Reports' },
        { key: 'Patient Upload', label: 'Uploads' }
    ].map(btn => `
        <button type="button" class="btn-outline family-filter-pill ${filter === btn.key ? 'active' : ''}" onclick="setFamilyHistoryFilter('${btn.key}')">
            ${escapeHTML(btn.label)}
        </button>
    `).join('');

    bodyEl.innerHTML = `
        <div class="family-module-toolbar">
            <div>
                <h3>Medical History for ${escapeHTML(member.name)}</h3>
                <p>Visible prescriptions, diagnostic reports, and uploaded documents.</p>
            </div>
            <button type="button" class="btn-save" onclick="openFamilyAiSummary('${escapeJsAttr(member.uid)}', '${escapeJsAttr(member.name)}', this)">
                <i class="fas fa-robot"></i> AI Smart Summary
            </button>
        </div>
        <div class="family-filter-row">${filterBtns}</div>
        <div class="angel-list-card">${rowsHtml}</div>
    `;
}

function openFamilyDocViewer(reportId) {
    const report = (activeFamilyWorkspace.reports || []).find(r => Number(r.id) === Number(reportId));
    const viewerModal = document.getElementById('documentViewerModal');
    const content = document.getElementById('docViewerContent');
    if (!report || !viewerModal || !content) return;

    if (Number(report.is_manual) === 1) {
        let details = {};
        try { details = report.doctor_details ? JSON.parse(report.doctor_details) : {}; } catch (e) {}
        content.innerHTML = `
            <div style="padding:18px; border-radius:12px; border:1px solid #E5E7EB; background:#fff;">
                <h3 style="color:var(--secondary); margin-bottom:6px;"><i class="fas fa-file-prescription"></i> ${escapeHTML(report.doc_category || 'Prescription')}</h3>
                <p style="font-size:0.85rem; color:#6B7280; margin-bottom:14px;">
                    Issued by Dr. ${escapeHTML(details.name || report.doctor_name || 'Doctor')} &bull; ${escapeHTML(report.formatted_date || '')}
                </p>
                <div style="white-space:pre-wrap; line-height:1.65; color:#111827; font-size:0.95rem;">${escapeHTML(report.content || 'No text content.')}</div>
            </div>
        `;
        viewerModal.classList.add('active');
        return;
    }

    const fileUrl = String(report.file_path || '');
    if (!fileUrl) return;
    const isPdf = fileUrl.toLowerCase().includes('.pdf');
    content.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; margin-bottom:12px; flex-wrap:wrap;">
            <strong style="color:var(--dark);">${escapeHTML(report.doc_category || report.report_type || 'Medical File')}</strong>
            <a href="${escapeHTML(fileUrl)}&download=1" target="_blank" rel="noopener" class="btn-save" style="text-decoration:none;">
                <i class="fas fa-download"></i> Download
            </a>
        </div>
        ${isPdf
            ? `<iframe src="${escapeHTML(fileUrl)}" title="Medical Document" style="width:100%; flex:1; min-height:460px; border:1px solid #E5E7EB; border-radius:8px;"></iframe>`
            : `<img src="${escapeHTML(fileUrl)}" alt="Medical attachment" style="max-width:100%; max-height:64vh; object-fit:contain; border-radius:8px; margin:0 auto;">`
        }
    `;
    viewerModal.classList.add('active');
}

function closeDocViewer() {
    const viewerModal = document.getElementById('documentViewerModal');
    if (viewerModal) viewerModal.classList.remove('active');
}

async function openFamilyAiSummary(memberUid, memberName, btnEl) {
    const modal = document.getElementById('dashboardModal');
    const modalContent = document.getElementById('modalContent');
    if (!modal || !modalContent) return;

    if (btnEl) btnEl.disabled = true;
    modalContent.innerHTML = `
        <h3><i class="fas fa-robot"></i> AI Smart Summary</h3>
        <p style="color:var(--gray); margin-top:8px;">Generating overview for ${escapeHTML(memberName)}...</p>
    `;
    modal.classList.add('active');

    try {
        const res = await checkedFetch(`${API_BASE}ai_summary.php`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ patientId: memberUid })
        });
        const data = await parseFamilyJson(res);
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!res.ok || !text) {
            modalContent.innerHTML = `
                <h3><i class="fas fa-robot"></i> AI Smart Summary</h3>
                <div class="family-inline-alert error" style="margin-top:12px;">${escapeHTML(data?.message || 'Unable to generate summary.')}</div>
            `;
        } else {
            modalContent.innerHTML = `
                <h3><i class="fas fa-robot"></i> AI Summary — ${escapeHTML(memberName)}</h3>
                <div class="family-ai-summary-text">${escapeHTML(text)}</div>
            `;
        }
    } catch (e) {
        modalContent.innerHTML = `
            <h3><i class="fas fa-robot"></i> AI Smart Summary</h3>
            <div class="family-inline-alert error" style="margin-top:12px;">Network error generating summary.</div>
        `;
    } finally {
        if (btnEl) btnEl.disabled = false;
    }
}

// --- MODULE 3: UPLOAD REPORT ---

function renderFamilyUploadModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;

    bodyEl.innerHTML = `
        <div class="family-module-toolbar">
            <div>
                <h3>Upload Report for ${escapeHTML(member.name)}</h3>
                <p>Add lab results, imaging scans, or health documents directly to their chart.</p>
            </div>
        </div>
        <form id="familyUploadReportForm" class="family-upload-card" onsubmit="submitFamilyReportUpload(event)">
            <div class="form-group">
                <label for="fwUploadType">Record Type</label>
                <select id="fwUploadType" class="form-input" required>
                    <option value="Patient Upload">Patient Upload</option>
                    <option value="Report">Report</option>
                </select>
            </div>
            <div class="form-group">
                <label for="fwUploadCategory">Report Category / Title</label>
                <input type="text" id="fwUploadCategory" class="form-input" maxlength="100" required placeholder="e.g., Blood Test CBC, Chest X-Ray">
            </div>
            <div class="form-group">
                <label for="fwUploadFile">Document File (PDF, JPG, PNG, WEBP — max 10MB)</label>
                <input type="file" id="fwUploadFile" class="form-input" accept=".pdf,.jpg,.jpeg,.png,.webp" required>
            </div>
            <div id="fwUploadFeedback"></div>
            <div class="family-candidate-footer">
                <button type="submit" id="btnFamilyUploadSubmit" class="btn-save">
                    <i class="fas fa-upload"></i> Upload to ${escapeHTML(member.name)}'s Chart
                </button>
            </div>
        </form>
    `;
}

async function submitFamilyReportUpload(event) {
    event.preventDefault();
    const member = activeFamilyWorkspace.member;
    if (!member) return;

    const typeEl = document.getElementById('fwUploadType');
    const catEl = document.getElementById('fwUploadCategory');
    const fileEl = document.getElementById('fwUploadFile');
    const fbEl = document.getElementById('fwUploadFeedback');
    const btn = document.getElementById('btnFamilyUploadSubmit');

    const file = fileEl?.files?.[0];
    if (!file) {
        if (fbEl) fbEl.innerHTML = '<div class="family-inline-alert error">Choose a report file to upload.</div>';
        return;
    }
    if (file.size > FAMILY_MAX_UPLOAD_BYTES) {
        if (fbEl) fbEl.innerHTML = '<div class="family-inline-alert error">File exceeds the 10MB upload limit.</div>';
        return;
    }
    if (file.type && !FAMILY_ALLOWED_UPLOAD_MIME.includes(file.type)) {
        if (fbEl) fbEl.innerHTML = '<div class="family-inline-alert error">Only PDF, JPG, PNG, or WEBP files are accepted.</div>';
        return;
    }

    const fd = new FormData();
    fd.append('action', 'upload');
    fd.append('patientId', member.uid);
    fd.append('reportType', typeEl ? typeEl.value : 'Patient Upload');
    fd.append('docCategory', catEl ? catEl.value.trim() : 'Patient Upload');
    fd.append('file', file);

    if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading...';
    }
    try {
        const res = await checkedFetch(`${API_BASE}reports.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            if (fbEl) fbEl.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data.message || 'Upload failed.')}</div>`;
            return;
        }
        if (fbEl) fbEl.innerHTML = `<div class="family-inline-alert success"><i class="fas fa-check-circle"></i> Uploaded successfully to ${escapeHTML(member.name)}'s records.</div>`;
        showToast('Family report uploaded!');
        if (catEl) catEl.value = '';
        if (fileEl) fileEl.value = '';
    } catch (e) {
        if (fbEl) fbEl.innerHTML = '<div class="family-inline-alert error">Network error uploading report.</div>';
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i class="fas fa-upload"></i> Upload to ${escapeHTML(member.name)}'s Chart`;
        }
    }
}

// --- MODULE 4: VIEW LOG ---

async function loadFamilyLogModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;
    bodyEl.innerHTML = '<p class="empty-list-msg">Loading activity logs...</p>';

    try {
        const res = await checkedFetch(`${API_BASE}clinical_logs.php?patient_uid=${encodeURIComponent(member.uid)}&bundle=1`);
        const data = await parseFamilyJson(res);
        if (!res.ok || !data || !Array.isArray(data.audit)) {
            bodyEl.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data?.message || 'Unable to load activity log.')}</div>`;
            return;
        }
        activeFamilyWorkspace.logs = {
            audit: Array.isArray(data.audit) ? data.audit : [],
            appointments: Array.isArray(data.appointments) ? data.appointments : [],
            uploads: Array.isArray(data.uploads) ? data.uploads : []
        };
        renderFamilyLogModule(member);
    } catch (e) {
        bodyEl.innerHTML = '<div class="family-inline-alert error">Network error loading activity log.</div>';
    }
}

function setFamilyLogTab(tabName) {
    activeFamilyWorkspace.logTab = tabName || 'all';
    if (activeFamilyWorkspace.member) {
        renderFamilyLogModule(activeFamilyWorkspace.member);
    }
}

function formatFamilyLogActor(log, memberName) {
    const actorName = log.actor_name || log.doctor_name || 'System';
    if (log.is_subject_self) {
        return memberName || actorName;
    }
    if (log.is_self) {
        return `You (${actorName})`;
    }
    if (log.actor_role === 'patient') {
        const angelResources = new Set([
            'emergency_requested', 'emergency_approved', 'emergency_declined',
            'angel_request_sent', 'angel_accepted', 'angel_removed', 'doctor_blocked'
        ]);
        const label = angelResources.has(log.resource) ? 'Angel Caregiver' : 'Family Caregiver';
        return `${actorName} (${label})`;
    }
    return `Dr. ${log.doctor_name || actorName}`;
}

function renderFamilyLogModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;
    const { audit, appointments, uploads } = activeFamilyWorkspace.logs;
    const currentTab = activeFamilyWorkspace.logTab || 'all';

    let itemsHtml = '';
    if (currentTab === 'all' || currentTab === 'access') {
        if (audit.length === 0) {
            itemsHtml = '<p class="empty-list-msg">No audit or access log events yet.</p>';
        } else {
            itemsHtml = audit.map(log => {
                const actorStr = formatFamilyLogActor(log, member.name);
                return `
                    <div class="log-entry-card">
                        <div class="log-entry-head">
                            <strong>${escapeHTML(actorStr)}</strong>
                            <span class="log-time-badge">${escapeHTML(log.formatted_time || '')}</span>
                        </div>
                        <div class="log-entry-action">${escapeHTML(log.accessed_documents || log.resource || 'Activity')}</div>
                    </div>
                `;
            }).join('');
        }
    } else if (currentTab === 'appointment') {
        itemsHtml = appointments.length === 0
            ? '<p class="empty-list-msg">No appointment events recorded.</p>'
            : appointments.map(apt => `
                <div class="log-entry-card">
                    <div class="log-entry-head">
                        <strong>Dr. ${escapeHTML(apt.doctor_name || 'Doctor')}</strong>
                        <span class="log-time-badge">${escapeHTML(String(apt.status || '').toUpperCase())}</span>
                    </div>
                    <div class="log-entry-action">Time: ${escapeHTML(apt.scheduled_time || apt.preferred_time || 'Pending')} &bull; Share Docs: ${apt.share_documents ? 'Yes' : 'No'}</div>
                </div>
            `).join('');
    } else if (currentTab === 'upload') {
        itemsHtml = uploads.length === 0
            ? '<p class="empty-list-msg">No visible document or prescription events recorded.</p>'
            : uploads.map(u => `
                <div class="log-entry-card">
                    <div class="log-entry-head">
                        <strong>${escapeHTML(u.doc_category || u.report_type || 'Document')}</strong>
                        <span class="log-time-badge">${escapeHTML(u.formatted_date || '')}</span>
                    </div>
                    <div class="log-entry-action">Type: ${escapeHTML(u.report_type || 'Upload')} &bull; Uploaded by: ${escapeHTML(u.uploaded_by || 'patient')}</div>
                </div>
            `).join('');
    }

    const tabs = [
        { key: 'all', label: `Audit (${audit.length})` },
        { key: 'appointment', label: `Appointments (${appointments.length})` },
        { key: 'upload', label: `Documents (${uploads.length})` }
    ].map(t => `
        <div class="f-nav-item ${currentTab === t.key || (t.key === 'all' && currentTab === 'access') ? 'active' : ''}" onclick="setFamilyLogTab('${t.key}')">
            ${escapeHTML(t.label)}
        </div>
    `).join('');

    bodyEl.innerHTML = `
        <div class="family-module-toolbar">
            <div>
                <h3>Activity Log for ${escapeHTML(member.name)}</h3>
                <p>Metadata-only audit trail across clinical views, appointments, and uploads.</p>
            </div>
            <button type="button" class="btn-outline" onclick="loadFamilyLogModule(activeFamilyWorkspace.member)">
                <i class="fas fa-sync-alt"></i> Refresh
            </button>
        </div>
        <div class="angel-sub-nav">${tabs}</div>
        <div class="angel-list-card">${itemsHtml}</div>
    `;
}

// --- MODULE 5: ANGEL PROTOCOL ---

async function loadFamilyAngelModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;
    bodyEl.innerHTML = '<p class="empty-list-msg">Loading Angel Protocol...</p>';

    try {
        const res = await checkedFetch(`${API_BASE}angel.php?action=get_lists&family_member_uid=${encodeURIComponent(member.uid)}`);
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status === 'error') {
            bodyEl.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data?.message || 'Unable to load Angel Protocol.')}</div>`;
            return;
        }
        activeFamilyWorkspace.angelLists = {
            active: Array.isArray(data.active) ? data.active : [],
            angel_to: Array.isArray(data.angel_to) ? data.angel_to : [],
            pending: Array.isArray(data.pending) ? data.pending : []
        };
        renderFamilyAngelModule(member);
    } catch (e) {
        bodyEl.innerHTML = '<div class="family-inline-alert error">Network error loading Angel Protocol.</div>';
    }
}

function renderFamilyAngelModule(member) {
    const bodyEl = document.getElementById('familyWorkspaceBody');
    if (!bodyEl) return;
    const { active, pending } = activeFamilyWorkspace.angelLists;

    const activeHtml = active.length === 0
        ? `<p class="empty-list-msg">${escapeHTML(member.name)} has no active emergency Angels yet.</p>`
        : active.map(item => `
            <div class="angel-item">
                <div class="angel-item-info">
                    <img src="${escapeHTML(familySafeAvatar(item.pic))}" class="angel-item-pic" alt="Angel avatar">
                    <div>
                        <h4>${escapeHTML(item.name)}</h4>
                        <p>${escapeHTML(item.relationship || 'Angel')} &bull; ${escapeHTML(item.phone_number || item.phone || '')}</p>
                    </div>
                </div>
                <div class="angel-action-btns">
                    <button type="button" class="btn-remove" onclick="familyAngelAction('remove', ${Number(item.id)}, this)">Remove</button>
                </div>
            </div>
        `).join('');

    const pendingHtml = pending.length === 0
        ? '<p class="empty-list-msg">No pending Angel requests.</p>'
        : pending.map(item => {
            const isIncoming = item.target_uid === member.uid;
            const label = isIncoming
                ? `${item.requester_name} invited ${member.name} as an Angel`
                : `Request sent to ${item.target_name}`;
            const btns = isIncoming
                ? `<button type="button" class="btn-accept" onclick="familyAngelAction('accept', ${Number(item.id)}, this)">Accept</button>
                   <button type="button" class="btn-decline" onclick="familyAngelAction('decline', ${Number(item.id)}, this)">Decline</button>`
                : `<button type="button" class="btn-remove" onclick="familyAngelAction('remove', ${Number(item.id)}, this)">Cancel</button>`;
            return `
                <div class="angel-item">
                    <div class="angel-item-info">
                        <img src="${escapeHTML(familySafeAvatar(item.pic))}" class="angel-item-pic" alt="User photo">
                        <div><h4>${escapeHTML(label)}</h4></div>
                    </div>
                    <div class="angel-action-btns">${btns}</div>
                </div>
            `;
        }).join('');

    bodyEl.innerHTML = `
        <div class="family-module-toolbar">
            <div>
                <h3>Angel Protocol for ${escapeHTML(member.name)}</h3>
                <p>Add or remove trusted emergency Angels on behalf of ${escapeHTML(member.name)}.</p>
            </div>
        </div>
        <div class="family-add-card" style="margin-bottom:18px;">
            <div class="family-email-search-group">
                <input type="text" id="fwAngelSearchInput" class="form-input" placeholder="Search patient by name to invite as Angel...">
                <button type="button" class="btn-save" onclick="searchFamilyAngelCandidate()">Search</button>
            </div>
            <div id="fwAngelSearchResult" style="margin-top:12px;"></div>
        </div>
        <div class="angel-list-card" style="margin-bottom:16px;">
            <div class="family-pending-section-title">Active Angels (${active.length})</div>
            ${activeHtml}
        </div>
        <div class="angel-list-card">
            <div class="family-pending-section-title">Pending Angel Requests (${pending.length})</div>
            ${pendingHtml}
        </div>
    `;
}

async function searchFamilyAngelCandidate() {
    const member = activeFamilyWorkspace.member;
    const input = document.getElementById('fwAngelSearchInput');
    const resultBox = document.getElementById('fwAngelSearchResult');
    if (!member || !input || !resultBox) return;

    const query = input.value.trim();
    if (query.length < 2) {
        resultBox.innerHTML = '<div class="family-inline-alert error">Enter at least 2 characters to search.</div>';
        return;
    }

    resultBox.innerHTML = '<div class="family-inline-alert">Searching...</div>';
    try {
        const res = await checkedFetch(`${API_BASE}angel.php?action=search&name=${encodeURIComponent(query)}&family_member_uid=${encodeURIComponent(member.uid)}`);
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success' || !Array.isArray(data.users) || data.users.length === 0) {
            resultBox.innerHTML = `<div class="family-inline-alert error">${escapeHTML(data.message || 'No matching patient found.')}</div>`;
            return;
        }
        const u = data.users[0];
        resultBox.innerHTML = `
            <div class="family-candidate-card">
                <div class="family-candidate-head">
                    <img src="${escapeHTML(familySafeAvatar(u.profile_pic))}" class="angel-item-pic" alt="User avatar">
                    <div class="family-candidate-info">
                        <h4>${escapeHTML(u.name)}</h4>
                        <p>Ready to invite as an Angel for ${escapeHTML(member.name)}</p>
                    </div>
                </div>
                <div class="family-angel-invite-fields">
                    <input type="text" id="fwAngelRelInput" class="form-input" placeholder="Relationship (e.g., Sister, Spouse)" required>
                    <input type="text" id="fwAngelPhoneInput" class="form-input" placeholder="Emergency Phone" required>
                    <button type="button" class="btn-save" onclick="sendFamilyAngelInvite('${escapeJsAttr(u.uid)}', this)">Send Angel Invite</button>
                </div>
            </div>
        `;
    } catch (e) {
        resultBox.innerHTML = '<div class="family-inline-alert error">Network error searching users.</div>';
    }
}

async function sendFamilyAngelInvite(targetUid, btnEl) {
    const member = activeFamilyWorkspace.member;
    const rel = document.getElementById('fwAngelRelInput')?.value.trim() || '';
    const phone = document.getElementById('fwAngelPhoneInput')?.value.trim() || '';
    if (!member || !rel || !phone) {
        showToast('Enter relationship and phone number for the Angel.');
        return;
    }

    if (btnEl) btnEl.disabled = true;
    const fd = new FormData();
    fd.append('action', 'send_request');
    fd.append('family_member_uid', member.uid);
    fd.append('target_uid', targetUid);
    fd.append('relationship', rel);
    fd.append('phone', phone);

    try {
        const res = await checkedFetch(`${API_BASE}angel.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Unable to send Angel invite.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        showToast('Angel invitation sent on behalf of family member!');
        await loadFamilyAngelModule(member);
    } catch (e) {
        showToast('Network error sending Angel invite.');
        if (btnEl) btnEl.disabled = false;
    }
}

async function familyAngelAction(actionType, connectionId, btnEl) {
    const member = activeFamilyWorkspace.member;
    if (!member) return;
    if (btnEl) btnEl.disabled = true;

    const fd = new FormData();
    fd.append('action', actionType);
    fd.append('connection_id', String(connectionId));
    fd.append('family_member_uid', member.uid);

    try {
        const res = await checkedFetch(`${API_BASE}angel.php`, { method: 'POST', body: fd });
        const data = await parseFamilyJson(res);
        if (!res.ok || data.status !== 'success') {
            showToast(data.message || 'Action failed.');
            if (btnEl) btnEl.disabled = false;
            return;
        }
        showToast('Angel Protocol updated.');
        await loadFamilyAngelModule(member);
    } catch (e) {
        showToast('Network error updating Angel Protocol.');
        if (btnEl) btnEl.disabled = false;
    }
}

// Enter-to-search binding for family email lookup
document.addEventListener('DOMContentLoaded', () => {
    const searchInput = document.getElementById('familySearchEmail');
    if (searchInput) {
        searchInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                searchFamilyByEmail(e);
            }
        });
    }
});
