'use strict';

let currentDoctor = null;
let cachedDoctorQr = null;
let qrRefreshTimer = null;

const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text !== undefined && text !== null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
};

async function doctorApi(file, action, data, method = 'GET') {
    let url = 'api/' + file;
    let options = { cache: 'no-store' };
    if (method === 'GET') {
        url += '?' + new URLSearchParams({ action, ...(data || {}) });
    } else {
        const body = new FormData();
        body.set('action', action);
        Object.entries(data || {}).forEach(([k, v]) => body.set(k, v));
        options = { method: 'POST', body };
    }
    const res = await fetch(url, options);
    const result = await res.json();
    if (!res.ok || result.status === 'error') {
        throw new Error(result.message || 'Request failed.');
    }
    return result;
}

function control(label, cls, fn) {
    const btn = node('button', label, cls || 'list-btn btn-book');
    btn.type = 'button';
    btn.onclick = async () => {
        btn.disabled = true;
        try {
            await fn();
        } catch (err) {
            showToast(err.message);
        } finally {
            btn.disabled = false;
        }
    };
    return btn;
}

function showToast(message) {
    const msgEl = document.getElementById('toast-msg');
    const box = document.getElementById('toast-box');
    if (msgEl) msgEl.textContent = message;
    if (box) {
        box.classList.add('show');
        setTimeout(() => box.classList.remove('show'), 4500);
    }
}

function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
    let overlay = document.getElementById('sidebarOverlay');
    if (!overlay) {
        overlay = node('div');
        overlay.id = 'sidebarOverlay';
        overlay.className = 'sidebar-overlay';
        overlay.onclick = toggleSidebar;
        document.body.append(overlay);
    }
    if (sidebar) sidebar.classList.toggle('active');
    overlay.classList.toggle('active', Boolean(sidebar && sidebar.classList.contains('active')));
}

function ready() {
    if (!currentDoctor) {
        showToast('Your session is still loading.');
        return false;
    }
    if (!Number(currentDoctor.is_verified)) {
        showToast('Complete verification in your profile to use clinical features.');
        return false;
    }
    return true;
}

function getPageStatus() {
    const container = document.getElementById('appointmentsPageContainer');
    return container && container.dataset.appointmentView === 'accepted' ? 'accepted' : 'pending';
}

function stopQrAutoRefresh() {
    if (qrRefreshTimer) {
        clearInterval(qrRefreshTimer);
        qrRefreshTimer = null;
    }
}

function closeDoctorQrModal() {
    const modal = document.getElementById('doctorQrModal');
    if (modal) modal.classList.remove('active');
    stopQrAutoRefresh();
}

function renderQrToCanvas(canvas, text, sizePx = 240) {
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

async function openDoctorQrModal() {
    if (!ready()) return;
    const modal = document.getElementById('doctorQrModal');
    if (!modal) return;

    const statusEl = document.getElementById('doctorQrStatus');
    const cardEl = document.getElementById('doctorQrCardBody');
    const canvas = document.getElementById('doctorQrCanvas');
    if (statusEl) {
        statusEl.textContent = 'Generating your unique clinic QR code…';
        statusEl.style.display = 'block';
    }
    if (cardEl) cardEl.style.display = 'none';

    modal.classList.add('active');

    try {
        if (!cachedDoctorQr) {
            cachedDoctorQr = await doctorApi('doctors.php', 'get_my_qr', {});
        }
        const doc = cachedDoctorQr.doctor || currentDoctor;
        const bookingUrl = new URL(cachedDoctorQr.qr_path, window.location.href).href;

        const nameEl = document.getElementById('qrDoctorName');
        const specEl = document.getElementById('qrDoctorSpecialty');
        const avatarEl = document.getElementById('qrDoctorAvatar');
        if (nameEl) nameEl.textContent = 'Dr. ' + (doc.name || 'Doctor');
        if (specEl) specEl.textContent = doc.specialist || 'Medical Professional';
        if (avatarEl && doc.profile_pic) avatarEl.src = doc.profile_pic;

        if (canvas) {
            renderQrToCanvas(canvas, bookingUrl, 240);
        }

        const downloadBtn = document.getElementById('downloadDoctorQrBtn');
        if (downloadBtn && canvas) {
            downloadBtn.onclick = () => {
                const a = document.createElement('a');
                const safeSlug = String(doc.name || 'doctor').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'doctor';
                a.href = canvas.toDataURL('image/png');
                a.download = `medelife-dr-${safeSlug}-qr.png`;
                document.body.appendChild(a);
                a.click();
                a.remove();
            };
        }

        const copyBtn = document.getElementById('copyDoctorQrLinkBtn');
        if (copyBtn) {
            copyBtn.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(bookingUrl);
                    showToast('Appointment QR link copied!');
                } catch {
                    showToast('Unable to copy link automatically.');
                }
            };
        }

        if (statusEl) statusEl.style.display = 'none';
        if (cardEl) cardEl.style.display = 'flex';

        stopQrAutoRefresh();
        if (getPageStatus() === 'pending') {
            qrRefreshTimer = setInterval(() => {
                if (modal.classList.contains('active') && !document.hidden) {
                    loadDoctorAppointments('pending', true);
                }
            }, 8000);
        }
    } catch (err) {
        if (statusEl) {
            statusEl.textContent = err.message || 'Unable to load QR code.';
            statusEl.style.display = 'block';
        }
    }
}

function toInputDateTimeValue(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const cleaned = raw.replace(' at ', 'T').replace(' ', 'T').trim();
    const m = cleaned.match(/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/);
    return m ? m[1] : '';
}

function formatFriendlyDateTime(raw) {
    const val = toInputDateTimeValue(raw);
    if (!val) return raw || 'Not scheduled yet';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return raw;
    return d.toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit'
    });
}

function localNowInputValue(offsetMinutes = 0) {
    const d = new Date(Date.now() + offsetMinutes * 60000);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function nextDayPresetValue(hour, minute) {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(hour, minute, 0, 0);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function loadDoctorAppointments(status = getPageStatus(), silent = false) {
    if (!ready()) return;
    const listEl = document.getElementById('appointmentsPageList');
    const countEl = document.getElementById('appointmentsCountText');
    if (!listEl) return;

    if (!silent) {
        listEl.replaceChildren(node('p', 'Loading…', 'empty-state'));
    }

    try {
        const data = await doctorApi('appointments.php', '', { status });
        const list = Array.isArray(data) ? data : [];

        if (countEl) {
            countEl.textContent = status === 'pending'
                ? `${list.length} Pending ${list.length === 1 ? 'Request' : 'Requests'}`
                : `${list.length} Confirmed ${list.length === 1 ? 'Booking' : 'Bookings'}`;
        }

        listEl.replaceChildren();
        if (!list.length) {
            listEl.append(node('p', 'No appointments in this view.', 'empty-state'));
            return;
        }

        const minNow = localNowInputValue();

        list.forEach(a => {
            const card = node('div', undefined, 'appt-card');

            const headerRow = node('div', undefined, 'appt-card-head');
            const peerWrap = node('div', undefined, 'appt-peer');
            const initials = String(a.patient_name || 'P').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || 'P';
            peerWrap.append(node('span', initials, 'appt-avatar-badge'));

            const peerText = node('div', undefined, 'appt-peer-meta');
            const titleLine = node('div', undefined, 'appt-title-line');
            const nameStrong = node('strong', a.patient_name || 'Patient');
            if (typeof window.renderNameWithBadge === 'function') {
                window.renderNameWithBadge(nameStrong, a.patient_name || 'Patient', 'patient', a.patient_verified);
            }
            titleLine.append(nameStrong);
            if (a.patient_id) titleLine.append(node('span', '@' + a.patient_id, 'patient-uid-pill'));
            if (String(a.preferred_time || '').startsWith('QR Walk-in')) {
                titleLine.append(node('span', 'QR Quick Register', 'qr-badge-tag'));
            }

            const prefText = a.preferred_time
                ? (toInputDateTimeValue(a.preferred_time) ? formatFriendlyDateTime(a.preferred_time) : a.preferred_time)
                : 'No preferred time specified';
            peerText.append(titleLine, node('p', 'Requested: ' + prefText, 'appt-sub-line'));
            peerWrap.append(peerText);
            headerRow.append(peerWrap);

            if (status === 'pending') {
                const topActions = node('div', undefined, 'appt-card-actions');
                topActions.append(node(
                    'span',
                    a.share_documents ? 'Documents Shared' : 'Documents Private',
                    'consent-chip ' + (a.share_documents ? 'is-granted' : 'is-locked')
                ));
                const btnGroup = node('div', undefined, 'appt-btn-group');
                for (const [value, label, btnCls] of [
                    ['accepted', 'Accept', 'list-btn btn-accept'],
                    ['declined', 'Decline', 'list-btn btn-decline']
                ]) {
                    btnGroup.append(control(label, btnCls, async () => {
                        await doctorApi('appointments.php', 'update_status', { id: a.id, status: value }, 'POST');
                        showToast(value === 'accepted' ? 'Appointment accepted.' : 'Appointment declined and document access revoked.');
                        await loadDoctorAppointments(status);
                    }));
                }
                topActions.append(btnGroup);
                headerRow.append(topActions);
                card.append(headerRow);
            } else {
                const accessActions = node('div', undefined, 'appt-card-actions');
                if (!a.share_documents) {
                    accessActions.append(node(
                        'span',
                        a.access_request === 'pending'
                            ? 'Pending: waiting for patient consent'
                            : 'Patient records are private',
                        'consent-chip ' + (a.access_request === 'pending' ? 'is-pending' : 'is-locked')
                    ));
                    if (a.access_request !== 'pending') {
                        accessActions.append(control('Request record access', 'list-btn btn-book', async () => {
                            await doctorApi('appointments.php', 'request_access', { id: a.id }, 'POST');
                            showToast('Record access requested.');
                            await loadDoctorAppointments(status);
                        }));
                    }
                } else {
                    accessActions.append(node('span', 'Records Shared', 'consent-chip is-granted'));
                    const link = node('a', 'Open patient', 'list-btn btn-view');
                    link.href = 'doctor-patient-view?pid=' + encodeURIComponent(a.patient_id);
                    accessActions.append(link);
                }
                headerRow.append(accessActions);
                card.append(headerRow);

                const schedPanel = node('div', undefined, 'appt-schedule-panel');
                const schedStatus = node(
                    'div',
                    a.scheduled_time
                        ? 'Confirmed: ' + formatFriendlyDateTime(a.scheduled_time)
                        : 'Confirmed time not set yet',
                    'appt-time-pill ' + (a.scheduled_time ? 'is-confirmed' : 'is-unset')
                );

                const pickerRow = node('div', undefined, 'appt-time-controls');
                const label = node('label', undefined, 'appt-time-label');
                label.append(node('span', 'Appointment time', 'appt-time-label-text'));
                const time = node('input');
                time.type = 'datetime-local';
                time.min = minNow;
                const scheduledVal = toInputDateTimeValue(a.scheduled_time);
                const preferredVal = toInputDateTimeValue(a.preferred_time);
                time.value = scheduledVal || (preferredVal && preferredVal >= minNow ? preferredVal : '');
                label.append(time);

                const saveBtn = control('Set time', 'list-btn btn-book appt-save-time-btn', async () => {
                    if (!time.value) throw new Error('Choose a date and time.');
                    await doctorApi('appointments.php', 'update_time', { id: a.id, time: time.value }, 'POST');
                    a.scheduled_time = time.value;
                    schedStatus.textContent = 'Confirmed: ' + formatFriendlyDateTime(time.value);
                    schedStatus.className = 'appt-time-pill is-confirmed';
                    saveBtn.classList.remove('is-dirty');
                    showToast('Appointment time saved.');
                });

                time.addEventListener('input', () => saveBtn.classList.add('is-dirty'));

                pickerRow.append(label, saveBtn);

                const quickRow = node('div', undefined, 'appt-quick-slots');
                const addPresetChip = (chipLabel, getVal) => {
                    const chip = node('button', chipLabel, 'appt-slot-chip');
                    chip.type = 'button';
                    chip.onclick = () => {
                        const nextVal = getVal();
                        if (!nextVal) return;
                        time.value = nextVal;
                        saveBtn.classList.add('is-dirty');
                    };
                    quickRow.append(chip);
                };
                if (preferredVal && preferredVal >= minNow) {
                    addPresetChip('Use requested', () => preferredVal);
                }
                addPresetChip('Tomorrow 10:00 AM', () => nextDayPresetValue(10, 0));
                addPresetChip('Tomorrow 3:00 PM', () => nextDayPresetValue(15, 0));
                addPresetChip('+30 min', () => {
                    const base = time.value ? new Date(time.value) : new Date();
                    if (Number.isNaN(base.getTime())) return localNowInputValue(30);
                    const next = new Date(base.getTime() + 30 * 60000);
                    const pad = n => String(n).padStart(2, '0');
                    return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${pad(next.getHours())}:${pad(next.getMinutes())}`;
                });

                schedPanel.append(
                    node('div', undefined, 'appt-schedule-head'),
                    pickerRow,
                    quickRow
                );
                schedPanel.firstChild.append(schedStatus);
                card.append(schedPanel);
            }

            listEl.append(card);
        });
    } catch (err) {
        listEl.replaceChildren(node('p', err.message || 'Unable to load appointments.', 'empty-state'));
    }
}

function refreshAppointmentPage() {
    loadDoctorAppointments(getPageStatus());
}

document.addEventListener('DOMContentLoaded', async () => {
    const qrModal = document.getElementById('doctorQrModal');
    if (qrModal) {
        new MutationObserver(() => {
            if (!qrModal.classList.contains('active')) stopQrAutoRefresh();
        }).observe(qrModal, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('pagehide', stopQrAutoRefresh);

    try {
        currentDoctor = await dashboardSession('doctor');
        if (!currentDoctor) return;

        const sideName = document.getElementById('sideName');
        const sideRole = document.getElementById('sideRole');
        const sideAvatar = document.getElementById('sideAvatar');
        if (sideName) {
            if (typeof window.renderNameWithBadge === 'function') {
                window.renderNameWithBadge(sideName, currentDoctor.name, 'doctor', currentDoctor.is_verified);
            } else {
                sideName.textContent = currentDoctor.name;
            }
        }
        if (sideRole) sideRole.textContent = Number(currentDoctor.is_verified) ? 'Verified doctor' : 'Verification required';
        if (sideAvatar && currentDoctor.profile_pic) sideAvatar.src = currentDoctor.profile_pic;

        if (!Number(currentDoctor.is_verified)) {
            const qrBtn = document.getElementById('doctorQrBtn');
            if (qrBtn) qrBtn.style.display = 'none';
            const container = document.getElementById('appointmentsPageContainer');
            if (container) {
                renderDoctorVerificationNotice(container, currentDoctor);
            }
            return;
        }

        await loadDoctorAppointments(getPageStatus());
    } catch (err) {
        showToast(err.message || 'Failed to initialize page.');
    }
});
