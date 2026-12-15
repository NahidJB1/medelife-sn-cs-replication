if (!window.checkGuestAction) {
    window.checkGuestAction = function(event) {
        if ((window.MEDeLIFE_SESSION && window.MEDeLIFE_SESSION.role === 'guest') || window.MEDeLIFE_SESSION?.role === 'guest') {
            if (event) {
                event.preventDefault();
                event.stopPropagation();
            }
            if (!document.getElementById('guestActionModal')) {
                const modalHTML = `
                <div id="guestActionModal" class="modal" style="display:flex; z-index: 10000;">
                    <div class="modal-content animate-fade-in" style="max-width: 400px; text-align: center; padding: 30px;">
                        <i class="fas fa-lock" style="font-size: 40px; color: var(--primary); margin-bottom: 15px;"></i>
                        <h3 style="margin-bottom: 15px; color: var(--dark);">Account Required</h3>
                        <p style="color: var(--gray); font-size: 0.95rem; margin-bottom: 25px; line-height: 1.5;">You must create an account to use this feature.</p>
                        <div style="display: flex; gap: 10px; justify-content: center;">
                            <button type="button" style="padding: 10px 20px; border-radius: 8px; border: 1px solid #E5E7EB; background: white; color: #4B5563; cursor: pointer; font-weight: 600;" onclick="document.getElementById('guestActionModal').style.display='none'">Cancel</button>
                            <button type="button" class="btn-primary" style="padding: 10px 20px; width: auto;" onclick="window.location.href='login?mode=register'">Create Account</button>
                        </div>
                    </div>
                </div>`;
                document.body.insertAdjacentHTML('beforeend', modalHTML);
            } else {
                document.getElementById('guestActionModal').style.display = 'flex';
            }
            return true;
        }
        return false;
    };
}

const API_BASE = 'api/';

let currentUserData = null;
let allAppointments = [];
let activeScheduleFilter = 'all';

document.addEventListener('DOMContentLoaded', () => {
    dashboardSession('patient').then(user => {
        if (!user) return;
        currentUserData = user;
        const sideNameEl = document.getElementById('sideName');
        const sideAvatarEl = document.getElementById('sideAvatar');
        if (sideNameEl) {
            if (typeof window.renderNameWithBadge === 'function') {
                window.renderNameWithBadge(sideNameEl, user.name || 'Patient', user.role, user.is_verified);
            } else {
                sideNameEl.textContent = user.name || 'Patient';
            }
        }
        if (user.profile_pic && sideAvatarEl) sideAvatarEl.src = user.profile_pic;

        if (user.role === 'guest') {
            renderGuestScheduleState();
            return;
        }
        loadPatientSchedule();
    });
});

function renderGuestScheduleState() {
    const list = document.getElementById('schedList');
    if (!list) return;
    list.innerHTML = `
        <div class="schedule-empty-box">
            <i class="fas fa-user-lock" style="font-size: 42px; color: var(--primary);"></i>
            <h3 style="margin: 0; color: var(--dark);">Account Required</h3>
            <p style="margin: 0; color: var(--gray);">Please register or log in as a patient to view your appointment schedule.</p>
            <button type="button" class="btn-primary" style="width: auto; padding: 10px 24px;" onclick="window.location.href='login?mode=register'">Create Account</button>
        </div>
    `;
}

function setScheduleFilter(filter, btn) {
    activeScheduleFilter = filter || 'all';
    document.querySelectorAll('#scheduleFilterPills .schedule-filter-pill').forEach(el => {
        el.classList.toggle('active', el === btn || (el.dataset.filter || '') === activeScheduleFilter);
    });
    renderScheduleList();
}

function loadPatientSchedule() {
    if (!currentUserData) return;
    if (window.MEDeLIFE_SESSION?.role === 'guest') {
        renderGuestScheduleState();
        return;
    }

    const list = document.getElementById('schedList');
    const countPill = document.getElementById('scheduleCountPill');
    if (list) list.innerHTML = '<div class="schedule-empty-box"><i class="fas fa-spinner fa-spin fa-2x" style="color: var(--primary);"></i><span>Loading appointments...</span></div>';

    Promise.all([
        checkedFetch(`${API_BASE}appointments.php?patient_id=${encodeURIComponent(currentUserData.uid)}`).then(r => r.json()),
        checkedFetch(`${API_BASE}clinic.php?action=get_patient_bookings`).then(r => r.json()).catch(() => ({ bookings: [] }))
    ]).then(([docData, clinicData]) => {
        const docList = (Array.isArray(docData) ? docData : []).map(d => ({ ...d, is_clinic: false }));
        const clinicList = (Array.isArray(clinicData?.bookings) ? clinicData.bookings : []).map(b => ({ ...b, is_clinic: true }));
        allAppointments = [...docList, ...clinicList].sort((a, b) => {
            const ta = new Date(a.request_date || 0).getTime();
            const tb = new Date(b.request_date || 0).getTime();
            return tb - ta;
        });
        if (countPill) {
            const count = allAppointments.length;
            countPill.textContent = count === 1 ? '1 appointment' : `${count} appointments`;
        }
        renderScheduleList();
    }).catch(e => {
        if (list) list.textContent = e.message;
    });
}

function renderScheduleList() {
    const list = document.getElementById('schedList');
    if (!list) return;

    if (!allAppointments || allAppointments.length === 0) {
        list.innerHTML = `
            <div class="schedule-empty-box">
                <i class="far fa-calendar-times" style="font-size: 2rem; color: var(--gray);"></i>
                <span>No appointments found.</span>
                <a href="find-doctors" class="btn-secondary-outline" style="text-decoration:none; margin-top:4px;">Find a Doctor</a>
            </div>
        `;
        return;
    }

    const filtered = allAppointments.filter(d => {
        if (activeScheduleFilter === 'all') return true;
        if (activeScheduleFilter === 'rejected') {
            return d.status !== 'accepted' && d.status !== 'pending';
        }
        return d.status === activeScheduleFilter;
    });

    if (filtered.length === 0) {
        list.innerHTML = `
            <div class="schedule-empty-box">
                <i class="far fa-calendar-check" style="font-size: 1.8rem; color: var(--gray);"></i>
                <span>No appointments in this filter.</span>
                <button type="button" class="btn-secondary-outline" onclick="setScheduleFilter('all')">Show All</button>
            </div>
        `;
        return;
    }

    list.innerHTML = '';
    filtered.forEach(d => {
        let statusBadge = '';
        let actionPanel = '';
        let timeDisplay = '';
        let accentColor = '#EF4444';

        if (d.status === 'accepted') {
            const finalTime = d.scheduled_time ? d.scheduled_time : d.preferred_time;
            timeDisplay = `<span><i class="far fa-clock" aria-hidden="true"></i> <strong>${escapeHTML(finalTime)}</strong></span>`;
            statusBadge = `<span class="schedule-status-pill confirmed"><i class="fas fa-check-circle" aria-hidden="true"></i> Confirmed</span>`;
            accentColor = 'var(--secondary)';
        } else if (d.status === 'completed') {
            const finalTime = d.scheduled_time ? d.scheduled_time : d.preferred_time;
            timeDisplay = `<span><i class="far fa-clock" aria-hidden="true"></i> ${escapeHTML(finalTime)}</span>`;
            statusBadge = `<span class="schedule-status-pill confirmed"><i class="fas fa-check-double" aria-hidden="true"></i> Completed</span>`;
            accentColor = 'var(--secondary)';
        } else if (d.status === 'pending') {
            timeDisplay = `<span><i class="far fa-clock" aria-hidden="true"></i> Requested: ${escapeHTML(d.preferred_time)}</span>`;
            statusBadge = `<span class="schedule-status-pill pending"><i class="fas fa-hourglass-half" aria-hidden="true"></i> Pending</span>`;
            accentColor = '#F59E0B';
            const cancelFn = d.is_clinic
                ? `cancelClinicBooking('${escapeJsAttr(d.id)}')`
                : `cancelPatientRequest('${escapeJsAttr(d.id)}')`;
            actionPanel = `
                <div class="schedule-actions">
                    <button type="button" class="list-btn" style="background:#FEE2E2; color:#DC2626; font-size:0.82rem;" onclick="${cancelFn}">
                        <i class="fas fa-times" aria-hidden="true"></i> Cancel Request
                    </button>
                </div>
            `;
        } else {
            const fallbackTime = d.scheduled_time || d.preferred_time || '';
            if (fallbackTime) {
                timeDisplay = `<span><i class="far fa-clock" aria-hidden="true"></i> ${escapeHTML(fallbackTime)}</span>`;
            }
            const label = d.status === 'cancelled' ? 'Cancelled' : 'Declined';
            statusBadge = `<span class="schedule-status-pill rejected"><i class="fas fa-times-circle" aria-hidden="true"></i> ${label}</span>`;
        }

        if (d.status === 'accepted' && d.access_request === 'pending') {
            actionPanel = `
                <div class="schedule-access-banner">
                    <span style="display:inline-flex; align-items:center; gap:7px; font-weight:600;">
                        <i class="fas fa-lock" aria-hidden="true"></i> Dr. ${escapeHTML(d.doctor_name)} requests file access.
                    </span>
                    <div class="schedule-access-actions">
                        <button type="button" class="list-btn btn-book" style="font-size:0.82rem;" onclick="respondToAccess('${escapeJsAttr(d.id)}', 'true')">Allow</button>
                        <button type="button" class="list-btn" style="background:#fff; border:1px solid #9CA3AF; color:#374151; font-size:0.82rem;" onclick="respondToAccess('${escapeJsAttr(d.id)}', 'false')">Deny</button>
                    </div>
                </div>
            `;
        }

        const requestDateStr = d.request_date ? new Date(d.request_date).toLocaleDateString() : '';

        const headingTitle = d.is_clinic
            ? `<span class="consent-chip is-locked" style="margin-right:6px;">Clinic</span> ${escapeHTML(d.clinic_name || 'Clinic')} ${getVerifiedBadge('doctor', d.clinic_verified)}`
            : `Dr. ${escapeHTML(String(d.doctor_name || '').replace(/^(?:Dr\.?|Doctor)\s+/i, ''))} ${getVerifiedBadge('doctor', d.doctor_verified)}`;
        const clinicExtra = [
            d.is_clinic && d.assigned_doctor_name ? `<span><i class="fas fa-user-md" aria-hidden="true"></i> Doctor: Dr. ${escapeHTML(d.assigned_doctor_name)}</span>` : '',
            d.is_clinic && d.service_requested ? `<span><i class="fas fa-stethoscope" aria-hidden="true"></i> ${escapeHTML(d.service_requested)}</span>` : '',
            d.is_clinic && d.visit_notes ? `<span style="color:var(--secondary);"><i class="fas fa-notes-medical" aria-hidden="true"></i> ${escapeHTML(d.visit_notes)}</span>` : ''
        ].filter(Boolean).join('');

        list.innerHTML += `
            <article class="schedule-card" style="border-left: 4px solid ${accentColor};">
                <div class="schedule-card-top">
                    <div class="schedule-doc-row">
                        <h3 class="schedule-doc-title">
                            ${headingTitle}
                        </h3>
                        <div class="schedule-meta-row">
                            ${timeDisplay}
                            ${clinicExtra}
                            ${requestDateStr ? `<span><i class="far fa-calendar" aria-hidden="true"></i> Requested ${escapeHTML(requestDateStr)}</span>` : ''}
                        </div>
                    </div>
                    ${statusBadge}
                </div>
                ${actionPanel}
            </article>
        `;
    });
}

function cancelPatientRequest(aptId) {
    const fd = new FormData();
    fd.append('action', 'cancel');
    fd.append('id', aptId);
    checkedFetch(`${API_BASE}appointments.php`, { method: 'POST', body: fd })
        .then(() => {
            showToast('Cancelled');
            loadPatientSchedule();
        })
        .catch(e => showToast(e.message));
}

function cancelClinicBooking(bookingId) {
    const fd = new FormData();
    fd.append('action', 'cancel_booking');
    fd.append('booking_id', bookingId);
    checkedFetch(`${API_BASE}clinic.php`, { method: 'POST', body: fd })
        .then(() => {
            showToast('Clinic booking cancelled.');
            loadPatientSchedule();
        })
        .catch(e => showToast(e.message));
}

function respondToAccess(aptId, allow) {
    const fd = new FormData();
    fd.append('action', 'access_response');
    fd.append('id', aptId);
    fd.append('allow', allow);
    checkedFetch(`${API_BASE}appointments.php`, { method: 'POST', body: fd })
        .then(() => {
            showToast(allow === 'true' ? 'Allowed' : 'Denied');
            loadPatientSchedule();
        })
        .catch(e => showToast(e.message));
}

function showToast(message) {
    const toast = document.getElementById('toast-box');
    const msg = document.getElementById('toast-msg');
    if (!toast || !msg) return;
    msg.innerText = message;
    toast.classList.add('show');
    setTimeout(() => toast.classList.remove('show'), 3000);
}

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    let overlay = document.getElementById('sidebarOverlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'sidebarOverlay';
        overlay.className = 'sidebar-overlay';
        overlay.onclick = toggleSidebar;
        document.body.appendChild(overlay);
    }
    sidebar.classList.toggle('active');
    overlay.classList.toggle('active', sidebar.classList.contains('active'));
}
