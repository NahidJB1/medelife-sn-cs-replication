const API_BASE = 'api/';
let clinicState = null;
let currentDoctor = null;
let clinicHoursSlots = [];
const CLINIC_DAYS_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toggleSidebar() {
    document.getElementById('sidebar')?.classList.toggle('active');
}

function showToast(msg) {
    const t = document.getElementById('toast-msg');
    const b = document.getElementById('toast-box');
    if (t) t.textContent = msg;
    if (b) {
        b.classList.add('show');
        setTimeout(() => b.classList.remove('show'), 4500);
    }
}

function clinicVerifiedBadge(role, isVerified) {
    if (typeof window.getVerifiedBadge === 'function') {
        return window.getVerifiedBadge(role, isVerified);
    }
    if (isVerified != 1 && isVerified !== '1' && isVerified !== true) return '';
    return '<span class="verified verified--doctor verified-badge badge-pro" title="Verified" aria-label="Verified"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 2 4 1 1 4 2 3-2 3-1 4-4 1-3 2-3-2-4-1-1-4-2-3 2-3 1-4 4-1Z M8 12l3 3 5-6"/></svg></span>';
}

async function clinicApi(action, data = {}, method = 'GET') {
    let url = API_BASE + 'clinic.php';
    const options = { cache: 'no-store' };
    if (method === 'GET') {
        url += '?' + new URLSearchParams({ action, ...data }).toString();
    } else {
        const fd = data instanceof FormData ? data : new FormData();
        if (!(data instanceof FormData)) {
            Object.entries(data).forEach(([k, v]) => fd.set(k, String(v ?? '')));
        }
        fd.set('action', action);
        options.method = 'POST';
        options.body = fd;
    }
    const res = await checkedFetch(url, options);
    const json = await res.json();
    if (!res.ok || json.status === 'error') {
        throw new Error(json.message || 'Clinic request failed.');
    }
    return json;
}

function clinicStatusPill(clinic) {
    if (Number(clinic.is_verified) === 1) {
        return '<span class="consent-chip is-granted"><i class="fas fa-check-circle"></i> Verified Clinic</span>';
    }
    if (clinic.verification_status === 'pending') {
        return '<span class="consent-chip is-pending"><i class="fas fa-clock"></i> Verification Pending Review</span>';
    }
    if (clinic.verification_status === 'rejected') {
        return '<span class="consent-chip is-locked" style="background:#FEE2E2;color:#B91C1C;border-color:#FCA5A5;"><i class="fas fa-exclamation-circle"></i> Verification Rejected</span>';
    }
    return '<span class="consent-chip is-locked"><i class="fas fa-shield-alt"></i> Registration Documents Needed</span>';
}

function computeCreateFormCompletion() {
    const reqIds = ['clinicNameInput', 'clinicLicenseInput', 'clinicEmailInput', 'clinicPhoneInput', 'clinicHoursInput', 'clinicLocationInput', 'clinicAddressInput'];
    const noWeb = document.getElementById('clinicNoWebsiteCheck')?.checked;
    const webVal = (document.getElementById('clinicWebsiteInput')?.value || '').trim();
    const total = reqIds.length + 1;
    let filled = 0;
    reqIds.forEach(id => {
        if ((document.getElementById(id)?.value || '').trim() !== '') filled++;
    });
    if (noWeb || webVal !== '') filled++;
    const pct = Math.round((filled / total) * 100);

    const pctEl = document.getElementById('clinicProfileCompletionPct');
    const barEl = document.getElementById('clinicProfileCompletionBar');
    const btnCreate = document.getElementById('btnCreateClinicSubmit');
    const btnSave = document.getElementById('btnSaveClinicProfile');
    if (pctEl) pctEl.textContent = `${pct}%`;
    if (barEl) barEl.style.width = `${pct}%`;
    if (btnCreate) btnCreate.disabled = pct < 100;
    if (btnSave) btnSave.disabled = pct < 100;
}

function toggleNoWebsiteInput() {
    const cb = document.getElementById('clinicNoWebsiteCheck');
    const inp = document.getElementById('clinicWebsiteInput');
    if (inp && cb) {
        if (cb.checked) {
            inp.value = '';
            inp.disabled = true;
            inp.required = false;
            inp.placeholder = 'No website (selected)';
        } else {
            inp.disabled = false;
            inp.required = true;
            inp.placeholder = 'https://www.yourclinic.example';
        }
    }
    computeCreateFormCompletion();
}

function fillClinicGpsCoords() {
    if (!navigator.geolocation) {
        showToast('Browser GPS unavailable.');
        return;
    }
    navigator.geolocation.getCurrentPosition(
        pos => {
            const latEl = document.getElementById('clinicLatInput');
            const lngEl = document.getElementById('clinicLngInput');
            if (latEl) latEl.value = Number(pos.coords.latitude).toFixed(6);
            if (lngEl) lngEl.value = Number(pos.coords.longitude).toFixed(6);
            showToast('GPS coordinates captured.');
        },
        () => showToast('Unable to read GPS location.')
    );
}

function buildTimeNumOptions(start, end, step = 1, selected = start) {
    let html = '';
    for (let i = start; i <= end; i += step) {
        const val = String(i).padStart(2, '0');
        const isSel = Number(selected) === i ? ' selected' : '';
        html += `<option value="${val}"${isSel}>${val}</option>`;
    }
    return html;
}

function formatClinicDaysLabel(days) {
    const idxMap = Object.fromEntries(CLINIC_DAYS_ORDER.map((d, i) => [d, i]));
    const sorted = [...new Set(days)].sort((a, b) => idxMap[a] - idxMap[b]);
    if (sorted.length === 7) return 'Everyday';
    if (sorted.length >= 2) {
        let consecutive = true;
        for (let i = 1; i < sorted.length; i++) {
            if (idxMap[sorted[i]] !== idxMap[sorted[i - 1]] + 1) {
                consecutive = false;
                break;
            }
        }
        if (consecutive) return `${sorted[0]} - ${sorted[sorted.length - 1]}`;
    }
    return sorted.join(', ');
}

function renderClinicHoursTags() {
    const wrap = document.getElementById('clinicHoursTags');
    if (!wrap) return;
    if (!clinicHoursSlots.length) {
        wrap.innerHTML = '<span class="clinic-hours-empty">No operating hours added yet. Pick a preset or build your weekly schedule above.</span>';
        return;
    }
    wrap.innerHTML = clinicHoursSlots.map((slot, idx) => `
        <span class="clinic-hour-chip">
            <i class="far fa-clock" aria-hidden="true"></i>
            <span>${escapeHTML(slot)}</span>
            <button type="button" class="clinic-hour-remove" onclick="removeClinicHoursSlot(${idx})" aria-label="Remove ${escapeHTML(slot)}">&times;</button>
        </span>
    `).join('');
}

function syncClinicHoursInput() {
    const inp = document.getElementById('clinicHoursInput');
    if (inp) inp.value = clinicHoursSlots.join(' | ');
    renderClinicHoursTags();
    computeCreateFormCompletion();
}

function toggleClinicDayBtn(btn) {
    const next = !btn.classList.contains('active');
    btn.classList.toggle('active', next);
    btn.setAttribute('aria-pressed', next ? 'true' : 'false');
}

function selectClinicDayGroup(group) {
    const targetDays = group === 'weekdays'
        ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
        : group === 'weekend'
            ? ['Sat', 'Sun']
            : CLINIC_DAYS_ORDER;
    document.querySelectorAll('#clinicDayCircles .clinic-day-pill').forEach(btn => {
        const active = targetDays.includes(btn.dataset.day);
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
}

function toggleClinic24HoursMode() {
    const is24 = Boolean(document.getElementById('clinicHours24Check')?.checked);
    ['clinicOpenH', 'clinicOpenM', 'clinicOpenAmPm', 'clinicCloseH', 'clinicCloseM', 'clinicCloseAmPm'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.disabled = is24;
    });
}

function applyClinicHoursPreset(presetText, btn) {
    clinicHoursSlots = [presetText];
    document.querySelectorAll('.clinic-preset-chip').forEach(el => el.classList.remove('active'));
    if (btn) btn.classList.add('active');
    syncClinicHoursInput();
}

function addClinicHoursSlot() {
    const selectedBtns = Array.from(document.querySelectorAll('#clinicDayCircles .clinic-day-pill.active'));
    if (!selectedBtns.length) {
        showToast('Please select at least one operating day first.');
        return;
    }
    const dayLabel = formatClinicDaysLabel(selectedBtns.map(b => b.dataset.day));
    const is24 = Boolean(document.getElementById('clinicHours24Check')?.checked);
    let slotText = '';
    if (is24) {
        slotText = `${dayLabel}: Open 24 Hours`;
    } else {
        const oh = document.getElementById('clinicOpenH')?.value || '09';
        const om = document.getElementById('clinicOpenM')?.value || '00';
        const oa = document.getElementById('clinicOpenAmPm')?.value || 'AM';
        const ch = document.getElementById('clinicCloseH')?.value || '06';
        const cm = document.getElementById('clinicCloseM')?.value || '00';
        const ca = document.getElementById('clinicCloseAmPm')?.value || 'PM';
        slotText = `${dayLabel}: ${oh}:${om} ${oa} - ${ch}:${cm} ${ca}`;
    }

    if (!clinicHoursSlots.includes(slotText)) {
        clinicHoursSlots.push(slotText);
    }
    document.querySelectorAll('.clinic-preset-chip').forEach(el => el.classList.remove('active'));
    selectedBtns.forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
    });
    const cb24 = document.getElementById('clinicHours24Check');
    if (cb24 && cb24.checked) {
        cb24.checked = false;
        toggleClinic24HoursMode();
    }
    syncClinicHoursInput();
}

function removeClinicHoursSlot(idx) {
    clinicHoursSlots.splice(idx, 1);
    document.querySelectorAll('.clinic-preset-chip').forEach(el => el.classList.remove('active'));
    syncClinicHoursInput();
}

function onManualClinicHoursInput() {
    const val = (document.getElementById('clinicHoursInput')?.value || '').trim();
    clinicHoursSlots = val ? val.split(' | ').map(s => s.trim()).filter(Boolean) : [];
    document.querySelectorAll('.clinic-preset-chip').forEach(el => el.classList.remove('active'));
    renderClinicHoursTags();
    computeCreateFormCompletion();
}

function switchUnaffiliatedTab(tabName) {
    const viewCreate = document.getElementById('clinicUnaffiliatedCreate');
    const viewJoin = document.getElementById('clinicUnaffiliatedJoin');
    document.querySelectorAll('[data-unaff-tab]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.unaffTab === tabName);
    });
    if (viewCreate) viewCreate.style.display = tabName === 'create' ? 'block' : 'none';
    if (viewJoin) viewJoin.style.display = tabName === 'join' ? 'block' : 'none';
    if (typeof window.syncUrlState === 'function') {
        window.syncUrlState({ view: tabName === 'create' ? null : tabName });
    }
}

function switchActiveClinicTab(tabName) {
    document.querySelectorAll('[data-clinic-tab]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.clinicTab === tabName);
    });
    document.querySelectorAll('.clinic-subpanel').forEach(panel => {
        panel.style.display = panel.dataset.clinicPanel === tabName ? 'block' : 'none';
    });
    if (typeof window.syncUrlState === 'function') {
        window.syncUrlState({ tab: tabName === 'bookings' ? null : tabName });
    }
}

function renderClinicFormHTML(clinic = null) {
    const isEdit = Boolean(clinic);
    const noWeb = Boolean(clinic && Number(clinic.no_website) === 1);
    const val = key => escapeHTML(clinic && clinic[key] != null ? String(clinic[key]) : '');
    const formId = isEdit ? 'clinicEditProfileForm' : 'createClinicForm';
    const onSubmit = isEdit ? 'submitEditClinicProfile(event)' : 'submitCreateClinic(event)';
    const footerHtml = isEdit
        ? `
            <button type="button" class="list-btn btn-outline-soft" onclick="toggleClinicEditMode(false)">Cancel</button>
            <button type="submit" id="btnSaveClinicProfile" class="list-btn btn-book" style="padding:10px 22px;">Save Changes</button>
        `
        : `
            <button type="submit" id="btnCreateClinicSubmit" class="list-btn btn-book" disabled style="padding:11px 22px;">
                Create Clinic Account
            </button>
        `;

    return `
        <form id="${formId}" onsubmit="${onSubmit}" class="clinic-form-grid">
            <div class="clinic-field">
                <label for="clinicNameInput">Clinic Name *</label>
                <input type="text" id="clinicNameInput" required value="${val('name')}" placeholder="e.g. Sentosa Family Clinic" oninput="computeCreateFormCompletion()">
            </div>
            <div class="clinic-field">
                <label for="clinicLicenseInput">License / Trade No *</label>
                <input type="text" id="clinicLicenseInput" required value="${val('license_no')}" placeholder="e.g. KKM-CL-90812" oninput="computeCreateFormCompletion()">
            </div>
            <div class="clinic-field">
                <label for="clinicEmailInput">Clinic Email *</label>
                <input type="email" id="clinicEmailInput" required value="${val('email')}" placeholder="clinic@example.com" oninput="computeCreateFormCompletion()">
            </div>
            <div class="clinic-field">
                <label for="clinicPhoneInput">Phone Number *</label>
                <input type="tel" id="clinicPhoneInput" required value="${val('phone')}" placeholder="+60 3 2145 9800" oninput="computeCreateFormCompletion()">
            </div>
            <div class="clinic-field">
                <label for="clinicLocationInput">City / Area *</label>
                <input type="text" id="clinicLocationInput" required value="${val('location')}" placeholder="e.g. Bangsar, Kuala Lumpur" oninput="computeCreateFormCompletion()">
            </div>
            <div class="clinic-field">
                <label for="clinicAddressInput">Full Street Address *</label>
                <input type="text" id="clinicAddressInput" required value="${val('address')}" placeholder="No. 18 Jalan Telawi, Bangsar, 59100 Kuala Lumpur" oninput="computeCreateFormCompletion()">
            </div>
            <div class="clinic-field clinic-span-full">
                <label for="clinicHoursInput">Operating Hours *</label>
                <div id="clinicHoursSmartBuilder" class="clinic-hours-builder">
                    <div class="clinic-hours-presets-row" role="group" aria-label="Quick operating hour presets">
                        <span class="clinic-hours-sublabel">Quick presets:</span>
                        <button type="button" class="clinic-preset-chip" onclick="applyClinicHoursPreset('Mon - Fri: 09:00 AM - 06:00 PM', this)">Mon - Fri (9 AM - 6 PM)</button>
                        <button type="button" class="clinic-preset-chip" onclick="applyClinicHoursPreset('Mon - Sat: 08:30 AM - 08:00 PM', this)">Mon - Sat (8:30 AM - 8 PM)</button>
                        <button type="button" class="clinic-preset-chip" onclick="applyClinicHoursPreset('Everyday: 08:00 AM - 10:00 PM', this)">Everyday (8 AM - 10 PM)</button>
                        <button type="button" class="clinic-preset-chip" onclick="applyClinicHoursPreset('Everyday: Open 24 Hours', this)">24/7 Open</button>
                    </div>

                    <div class="clinic-hours-days-bar">
                        <div id="clinicDayCircles" class="clinic-day-pills" role="group" aria-label="Select operating days">
                            ${CLINIC_DAYS_ORDER.map(day => `<button type="button" class="clinic-day-pill" data-day="${day}" aria-pressed="false" onclick="toggleClinicDayBtn(this)">${day}</button>`).join('')}
                        </div>
                        <div class="clinic-day-shortcuts">
                            <button type="button" class="clinic-day-shortcut" onclick="selectClinicDayGroup('weekdays')">Weekdays</button>
                            <button type="button" class="clinic-day-shortcut" onclick="selectClinicDayGroup('weekend')">Weekend</button>
                            <button type="button" class="clinic-day-shortcut" onclick="selectClinicDayGroup('all')">All Days</button>
                        </div>
                    </div>

                    <div class="clinic-hours-times-row">
                        <div class="clinic-time-block">
                            <span class="clinic-hours-sublabel">Opens</span>
                            <div class="clinic-time-selects">
                                <select id="clinicOpenH" aria-label="Opening hour">${buildTimeNumOptions(1, 12, 1, 9)}</select>
                                <span>:</span>
                                <select id="clinicOpenM" aria-label="Opening minute">
                                    <option value="00" selected>00</option>
                                    <option value="15">15</option>
                                    <option value="30">30</option>
                                    <option value="45">45</option>
                                </select>
                                <select id="clinicOpenAmPm" aria-label="Opening AM or PM"><option value="AM" selected>AM</option><option value="PM">PM</option></select>
                            </div>
                        </div>
                        <div class="clinic-time-block">
                            <span class="clinic-hours-sublabel">Closes</span>
                            <div class="clinic-time-selects">
                                <select id="clinicCloseH" aria-label="Closing hour">${buildTimeNumOptions(1, 12, 1, 6)}</select>
                                <span>:</span>
                                <select id="clinicCloseM" aria-label="Closing minute">
                                    <option value="00" selected>00</option>
                                    <option value="15">15</option>
                                    <option value="30">30</option>
                                    <option value="45">45</option>
                                </select>
                                <select id="clinicCloseAmPm" aria-label="Closing AM or PM"><option value="AM">AM</option><option value="PM" selected>PM</option></select>
                            </div>
                        </div>
                        <label class="clinic-inline-check" style="margin-bottom:4px;">
                            <input type="checkbox" id="clinicHours24Check" onchange="toggleClinic24HoursMode()">
                            <span>Open 24 Hours</span>
                        </label>
                        <button type="button" id="btnAddClinicHoursSlot" class="list-btn btn-outline-soft" onclick="addClinicHoursSlot()">
                            <i class="fas fa-plus"></i> Add Hours
                        </button>
                    </div>

                    <div id="clinicHoursTags" class="clinic-hours-tags"></div>
                    <input type="text" id="clinicHoursInput" class="clinic-hours-summary-input" required value="${val('operating_hours')}" placeholder="Pick a quick preset or add days &amp; hours above..." oninput="onManualClinicHoursInput()">
                </div>
            </div>
            <div class="clinic-field clinic-span-full">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:6px;">
                    <label for="clinicWebsiteInput" style="margin:0;">Website URL *</label>
                    <label class="clinic-inline-check">
                        <input type="checkbox" id="clinicNoWebsiteCheck" ${noWeb ? 'checked' : ''} onchange="toggleNoWebsiteInput()">
                        <span>I don't have a website</span>
                    </label>
                </div>
                <input type="url" id="clinicWebsiteInput" ${noWeb ? 'disabled placeholder="No website (selected)"' : `required value="${val('website')}" placeholder="https://www.yourclinic.example"`} oninput="computeCreateFormCompletion()">
            </div>
            <div class="clinic-field clinic-span-full">
                <label for="clinicServicesInput">Services (optional)</label>
                <input type="text" id="clinicServicesInput" value="${val('services')}" placeholder="General Consultation, Pediatrics, Blood Screening, ECG">
            </div>
            <div class="clinic-field">
                <label for="clinicLatInput">Latitude (optional)</label>
                <input type="text" id="clinicLatInput" value="${val('latitude')}" placeholder="3.1301">
            </div>
            <div class="clinic-field">
                <label for="clinicLngInput">Longitude (optional)</label>
                <div style="display:flex; gap:8px;">
                    <input type="text" id="clinicLngInput" value="${val('longitude')}" placeholder="101.6712" style="flex:1;">
                    <button type="button" class="list-btn btn-outline-soft" onclick="fillClinicGpsCoords()">Use GPS</button>
                </div>
            </div>
            <div class="clinic-field clinic-span-full">
                <label for="clinicAboutInput">About Clinic (optional)</label>
                <textarea id="clinicAboutInput" rows="2" placeholder="Briefly describe your clinic practice and patient care services.">${val('about')}</textarea>
            </div>
            <div class="clinic-span-full" style="display:flex; justify-content:flex-end; gap:10px; padding-top:8px;">
                ${footerHtml}
            </div>
        </form>
    `;
}

function collectClinicFormPayload() {
    return {
        name: document.getElementById('clinicNameInput').value.trim(),
        license_no: document.getElementById('clinicLicenseInput').value.trim(),
        email: document.getElementById('clinicEmailInput').value.trim(),
        phone: document.getElementById('clinicPhoneInput').value.trim(),
        location: document.getElementById('clinicLocationInput').value.trim(),
        address: document.getElementById('clinicAddressInput').value.trim(),
        operating_hours: document.getElementById('clinicHoursInput').value.trim(),
        no_website: document.getElementById('clinicNoWebsiteCheck').checked ? '1' : '0',
        website: document.getElementById('clinicWebsiteInput').value.trim(),
        services: document.getElementById('clinicServicesInput').value.trim(),
        latitude: document.getElementById('clinicLatInput').value.trim(),
        longitude: document.getElementById('clinicLngInput').value.trim(),
        about: document.getElementById('clinicAboutInput').value.trim()
    };
}

function toggleClinicEditMode(showEdit) {
    const viewEl = document.getElementById('clinicProfileViewMode');
    const editEl = document.getElementById('clinicProfileEditMode');
    const btnEdit = document.getElementById('btnEditClinicProfile');
    if (viewEl) viewEl.style.display = showEdit ? 'none' : 'block';
    if (editEl) editEl.style.display = showEdit ? 'block' : 'none';
    if (btnEdit) btnEdit.style.display = showEdit ? 'none' : 'inline-flex';
    if (showEdit && clinicState && clinicState.clinic) {
        const rawHours = String(clinicState.clinic.operating_hours || '').trim();
        clinicHoursSlots = rawHours ? rawHours.split(' | ').map(s => s.trim()).filter(Boolean) : [];
        const inp = document.getElementById('clinicHoursInput');
        if (inp) inp.value = rawHours;
        renderClinicHoursTags();
        computeCreateFormCompletion();
    }
}

function renderUnaffiliatedView(root, state) {
    const invites = Array.isArray(state.incoming_invites) ? state.incoming_invites : [];
    const savedView = new URLSearchParams(window.location.search).get('view');
    const initialView = savedView === 'join' ? 'join' : 'create';

    const invitesHtml = invites.length
        ? invites.map(inv => `
            <div class="clinic-member-card" data-invite-id="${inv.id}">
                <div>
                    <h4>${escapeHTML(inv.clinic_name)} ${Number(inv.clinic_verified) === 1 ? clinicVerifiedBadge('doctor', 1) : ''}</h4>
                    <p>License: ${escapeHTML(inv.license_no)} &middot; ${escapeHTML(inv.location)}</p>
                    <p>${escapeHTML(inv.address)}${inv.phone ? ' &middot; ' + escapeHTML(inv.phone) : ''}</p>
                    <p style="font-size:0.8rem; color:var(--gray);">
                        Invited by Dr. ${escapeHTML(inv.invited_by_name || 'Clinic Admin')}${clinicVerifiedBadge('doctor', inv.invited_by_verified)}
                    </p>
                </div>
                <div class="appt-btn-group">
                    <button type="button" class="list-btn btn-accept" onclick="respondClinicInvite(${inv.id}, 'accept', this)">Accept Invitation</button>
                    <button type="button" class="list-btn btn-decline" onclick="respondClinicInvite(${inv.id}, 'decline', this)">Decline</button>
                </div>
            </div>`).join('')
        : '<div class="patient-search-empty">No pending clinic invitations right now. A Clinic Admin can invite you by searching your name, email, or user ID.</div>';

    root.innerHTML = `
        <div class="clinic-segmented-bar">
            <button type="button" class="clinic-seg-btn ${initialView === 'create' ? 'active' : ''}" data-unaff-tab="create" onclick="switchUnaffiliatedTab('create')">
                <i class="fas fa-plus-circle"></i> Create Clinic Account
            </button>
            <button type="button" class="clinic-seg-btn ${initialView === 'join' ? 'active' : ''}" data-unaff-tab="join" onclick="switchUnaffiliatedTab('join')">
                <i class="fas fa-envelope-open-text"></i> Join a Clinic ${invites.length ? `<span class="clinic-count-pill">${invites.length}</span>` : ''}
            </button>
        </div>

        <section id="clinicUnaffiliatedCreate" class="clinic-panel-card" style="display:${initialView === 'create' ? 'block' : 'none'};">
            <div class="clinic-panel-head">
                <div>
                    <h2>Create Clinic Account</h2>
                    <p>Complete 100% of required clinic details below, then upload verification documents to activate public clinic bookings and doctor invitations.</p>
                </div>
                <div class="clinic-completion-box">
                    <span>Profile completion: <strong id="clinicProfileCompletionPct">0%</strong></span>
                    <div class="clinic-completion-track"><div id="clinicProfileCompletionBar" class="clinic-completion-fill" style="width:0%;"></div></div>
                </div>
            </div>

            ${renderClinicFormHTML(null)}
        </section>

        <section id="clinicUnaffiliatedJoin" class="clinic-panel-card" style="display:${initialView === 'join' ? 'block' : 'none'};">
            <div class="clinic-panel-head">
                <div>
                    <h2>Join a Clinic</h2>
                    <p>Accept or decline invitations from verified clinics. A doctor can belong to only one clinic at a time.</p>
                </div>
            </div>
            <div class="clinic-list-stack">${invitesHtml}</div>
        </section>
    `;
    clinicHoursSlots = [];
    renderClinicHoursTags();
    computeCreateFormCompletion();
}

function renderActiveClinicView(root, state) {
    const clinic = state.clinic;
    const isAdmin = clinic.member_role === 'admin';
    const isVerified = Number(clinic.is_verified) === 1;
    const canManageBookings = Boolean(clinic.can_manage_clinic) && isVerified;
    const members = Array.isArray(state.members) ? state.members : [];
    const pendingInvitesOut = Array.isArray(state.pending_invites_out) ? state.pending_invites_out : [];
    const bookings = Array.isArray(state.bookings) ? state.bookings : [];

    const selfMember = members.find(m => m.doctor_uid === currentDoctor.uid);
    const savedTab = new URLSearchParams(window.location.search).get('tab');
    const defaultTab = isVerified ? (canManageBookings ? 'bookings' : 'members') : 'verify';
    const validTabs = isVerified ? ['overview', 'bookings', 'members'] : ['verify', 'overview'];
    const activeTab = validTabs.includes(savedTab) ? savedTab : defaultTab;

    const webText = Number(clinic.no_website) === 1
        ? 'No website'
        : (safeUrl(clinic.website, '') ? `<a href="${escapeHTML(safeUrl(clinic.website, ''))}" target="_blank" rel="noopener noreferrer">${escapeHTML(clinic.website)}</a>` : 'Not provided');

    const uploadedDocs = Array.isArray(state.verification_docs) ? state.verification_docs : [];
    const uploadedDocsHtml = uploadedDocs.length ? `
        <div style="margin-top:12px; display:flex; flex-wrap:wrap; gap:8px;">
            ${uploadedDocs.map(d => {
                const label = d.document_type === 'doc_clinic_license' ? 'Clinic Trade / Medical License' : 'Clinic Premises Proof';
                const statusCls = d.status === 'approved' ? 'is-granted' : (d.status === 'pending' ? 'is-pending' : 'is-locked');
                const viewHref = `api/file.php?path=${encodeURIComponent(String(d.file_path || '').replace(/^(\.\.\/)+/, ''))}&inline=1`;
                return `<a href="${escapeHTML(viewHref)}" target="_blank" rel="noopener noreferrer" class="consent-chip ${statusCls}" style="text-decoration:none;"><i class="fas fa-file-alt"></i> ${escapeHTML(label)} (${escapeHTML(String(d.status || 'pending').toUpperCase())})</a>`;
            }).join('')}
        </div>` : '';

    const verifyFormHtml = !isAdmin
        ? '<p style="margin-top:10px; font-size:0.84rem; color:var(--gray);"><em>Only a Clinic Admin can submit verification documents.</em></p>'
        : (clinic.verification_status === 'pending'
            ? ''
            : `
                <form id="clinicVerifyDocsForm" onsubmit="submitClinicVerification(event)" class="clinic-form-grid" style="margin-top:16px;">
                    <div class="clinic-field">
                        <label for="docClinicLicenseFile">Clinic Trade / Medical License *</label>
                        <input type="file" id="docClinicLicenseFile" accept=".pdf,.png,.jpg,.jpeg,.webp" required>
                    </div>
                    <div class="clinic-field">
                        <label for="docClinicPremisesFile">Clinic Premises Registration Proof *</label>
                        <input type="file" id="docClinicPremisesFile" accept=".pdf,.png,.jpg,.jpeg,.webp" required>
                    </div>
                    <div class="clinic-span-full" style="display:flex; justify-content:flex-end;">
                        <button type="submit" id="btnSubmitClinicDocs" class="list-btn btn-book">Submit Registration Documents</button>
                    </div>
                </form>`);

    const verifyPanelHtml = !isVerified ? `
        <section class="clinic-subpanel clinic-panel-card clinic-verify-clean" data-clinic-panel="verify" style="display:${activeTab === 'verify' ? 'block' : 'none'};">
            <h3 style="margin:0 0 6px; font-size:1.05rem;"><i class="fas fa-file-shield" style="color:var(--primary); margin-right:6px;"></i> Register &amp; Verify Clinic Account</h3>
            <p style="margin:0; font-size:0.88rem; color:var(--gray);">${clinic.verification_status === 'rejected' && clinic.rejection_reason
                ? `<strong style="color:#B91C1C;">Previous submission rejected:</strong> ${escapeHTML(clinic.rejection_reason)}. Upload updated documents below.`
                : (clinic.verification_status === 'pending'
                    ? 'Your registration documents have been submitted and are under Administrator review. Bookings and doctor invitations will unlock once approved.'
                    : 'Upload the required registration documents below to verify your clinic and unlock bookings and doctor invitations.')}</p>
            ${uploadedDocsHtml}
            ${verifyFormHtml}
        </section>` : '';

    const docOptionsHtml = members.map(m => `<option value="${escapeHTML(m.doctor_uid)}">Dr. ${escapeHTML(m.name)}</option>`).join('');

    const pendingCount = bookings.filter(b => b.status === 'pending').length;
    const acceptedCount = bookings.filter(b => b.status === 'accepted').length;
    const completedCount = bookings.filter(b => b.status === 'completed').length;

    const bookingKpiBar = isVerified ? `
        <div class="clinic-kpi-strip">
            <div class="clinic-kpi-pill"><span>Pending</span><strong>${pendingCount}</strong></div>
            <div class="clinic-kpi-pill"><span>Confirmed</span><strong>${acceptedCount}</strong></div>
            <div class="clinic-kpi-pill"><span>Completed</span><strong>${completedCount}</strong></div>
            <div class="clinic-kpi-pill"><span>Doctors</span><strong>${members.length}</strong></div>
        </div>
        <div class="clinic-filter-chips" role="group" aria-label="Filter clinic bookings">
            <button type="button" class="clinic-filter-chip active" data-bfilter="all" onclick="filterClinicBookings('all', this)">All (${bookings.length})</button>
            <button type="button" class="clinic-filter-chip" data-bfilter="pending" onclick="filterClinicBookings('pending', this)">Pending (${pendingCount})</button>
            <button type="button" class="clinic-filter-chip" data-bfilter="accepted" onclick="filterClinicBookings('accepted', this)">Confirmed (${acceptedCount})</button>
            <button type="button" class="clinic-filter-chip" data-bfilter="completed" onclick="filterClinicBookings('completed', this)">Completed (${completedCount})</button>
        </div>` : '';

    const bookingsHtml = !isVerified
        ? ''
        : (bookings.length ? bookings.map(b => {
            const canCompleteVisit = b.status === 'accepted' && (canManageBookings || b.assigned_doctor_uid === currentDoctor.uid);
            const chipCls = b.status === 'accepted' || b.status === 'completed' ? 'is-granted' : (b.status === 'pending' ? 'is-pending' : 'is-locked');
            return `
            <div class="appt-card clinic-booking-card" data-booking-id="${b.id}" data-booking-status="${escapeHTML(b.status)}">
                <div class="appt-card-head">
                    <div class="appt-peer">
                        <span class="appt-avatar-badge">${escapeHTML((b.patient_name || 'P').slice(0, 2).toUpperCase())}</span>
                        <div class="appt-peer-meta">
                            <div class="appt-title-line">
                                <strong>${escapeHTML(b.patient_name)}${clinicVerifiedBadge('patient', b.patient_verified)}</strong>
                                <span class="consent-chip ${chipCls}">${escapeHTML(b.status.toUpperCase())}</span>
                                ${b.service_requested ? `<span class="patient-uid-pill">${escapeHTML(b.service_requested)}</span>` : ''}
                            </div>
                            <p class="appt-sub-line">Preferred: ${escapeHTML(b.preferred_time)}${b.scheduled_time ? ` &middot; Confirmed: <strong>${escapeHTML(b.scheduled_time)}</strong>` : ''}</p>
                            ${b.assigned_doctor_name ? `<p class="appt-sub-line">Assigned Doctor: Dr. ${escapeHTML(b.assigned_doctor_name)}</p>` : ''}
                            ${b.notes ? `<p class="appt-sub-line">Patient Notes: ${escapeHTML(b.notes)}</p>` : ''}
                            ${b.visit_notes ? `<p class="appt-sub-line" style="color:var(--secondary);"><strong>Visit Summary:</strong> ${escapeHTML(b.visit_notes)}</p>` : ''}
                        </div>
                    </div>
                    ${canManageBookings && b.status === 'pending' ? `
                        <div class="appt-btn-group">
                            <button type="button" class="list-btn btn-accept" onclick="handleClinicBooking(${b.id}, 'accept', this)">Accept</button>
                            <button type="button" class="list-btn btn-decline" onclick="handleClinicBooking(${b.id}, 'decline', this)">Decline</button>
                        </div>` : ''}
                </div>
                ${canManageBookings && (b.status === 'pending' || b.status === 'accepted') ? `
                    <div class="appt-schedule-panel" style="margin-top:10px; padding:10px 12px; display:flex; flex-wrap:wrap; gap:10px; align-items:flex-end;">
                        <label class="clinic-mini-label">Assign Doctor
                            <select id="clinicAssignDoc_${b.id}" class="modern-select" style="min-width:170px;">
                                <option value="">Any Clinic Doctor</option>
                                ${docOptionsHtml}
                            </select>
                        </label>
                        <label class="clinic-mini-label">Confirmed Schedule
                            <input type="datetime-local" id="clinicSchedTime_${b.id}" class="modern-select" value="${escapeHTML((b.scheduled_time || b.preferred_time || '').replace(' ', 'T'))}">
                        </label>
                        ${b.status === 'accepted'
                            ? `<button type="button" class="list-btn btn-view" onclick="handleClinicBooking(${b.id}, 'schedule', this)">Update Schedule</button>`
                            : `<button type="button" class="list-btn btn-accept" onclick="handleClinicBooking(${b.id}, 'accept', this)">Accept &amp; Save Schedule</button>`}
                    </div>` : ''}
                ${canCompleteVisit ? `
                    <div class="appt-schedule-panel" style="margin-top:8px; padding:10px 12px; display:flex; flex-wrap:wrap; gap:10px; align-items:flex-end;">
                        <label class="clinic-mini-label" style="flex:1; min-width:210px;">Visit Outcome / Notes (optional)
                            <input type="text" id="clinicVisitNotes_${b.id}" class="modern-select" style="width:100%;" placeholder="e.g. Consultation completed, prescription issued">
                        </label>
                        <button type="button" class="list-btn btn-accept" onclick="handleClinicBooking(${b.id}, 'complete', this)">
                            <i class="fas fa-check"></i> Mark Completed
                        </button>
                    </div>` : ''}
            </div>`;
        }).join('')
            : `<div class="patient-search-empty">${canManageBookings ? 'No clinic booking requests yet.' : 'No clinic visits are assigned to you yet.'}</div>`);

    const membersHtml = members.map(m => {
        const isSelf = m.doctor_uid === currentDoctor.uid;
        const canEditThisMember = isAdmin && !isSelf && isVerified;
        return `
            <div class="clinic-member-card" data-member-id="${m.id}">
                <div>
                    <h4>Dr. ${escapeHTML(m.name)}${clinicVerifiedBadge('doctor', m.is_verified)}</h4>
                    <p>${escapeHTML(m.specialist || 'Medical Practitioner')} &middot; ${escapeHTML(m.email)}</p>
                    <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:6px;">
                        <span class="consent-chip ${m.member_role === 'admin' ? 'is-granted' : 'is-locked'}">${m.member_role === 'admin' ? 'Admin' : 'Doctor'}</span>
                        ${(m.member_role === 'admin' || m.can_manage_schedule) ? '<span class="consent-chip is-pending">Schedule Authorized</span>' : ''}
                    </div>
                </div>
                ${canEditThisMember ? `
                    <div class="clinic-member-actions">
                        <select id="memberRoleSel_${m.id}" class="modern-select">
                            <option value="doctor" ${m.member_role === 'doctor' ? 'selected' : ''}>Doctor</option>
                            <option value="admin" ${m.member_role === 'admin' ? 'selected' : ''}>Admin</option>
                        </select>
                        <label class="clinic-inline-check">
                            <input type="checkbox" id="memberSchedCb_${m.id}" ${(m.member_role === 'admin' || m.can_manage_schedule) ? 'checked' : ''}>
                            <span>Manage Schedule</span>
                        </label>
                        <button type="button" class="list-btn btn-view" onclick="updateClinicMemberRole(${m.id}, this)">Save</button>
                        <button type="button" class="list-btn btn-decline" onclick="removeClinicMember(${m.id}, false, this)">Remove</button>
                    </div>` : ''}
            </div>`;
    }).join('');

    const inviteSearchPanel = (isAdmin && isVerified) ? `
        <div class="clinic-panel-card" style="margin-bottom:16px;">
            <h3>Add Doctor to Clinic</h3>
            <p style="font-size:0.86rem; color:var(--gray); margin-bottom:10px;">Search verified doctors by name, email, or user ID. Invited doctors can accept or decline unless already attached to another clinic.</p>
            <div style="display:flex; gap:10px; flex-wrap:wrap;">
                <input type="search" id="clinicInviteSearchInput" class="modern-select" style="flex:1; min-width:220px;" placeholder="Enter doctor username, email, or UID..." onkeydown="if(event.key==='Enter'){event.preventDefault();searchDoctorsToInvite();}">
                <button type="button" id="btnSearchClinicDoctors" class="list-btn btn-book" onclick="searchDoctorsToInvite()">Search Doctors</button>
            </div>
            <div id="clinicDoctorSearchResults" class="clinic-list-stack" style="margin-top:12px;"></div>
            ${pendingInvitesOut.length ? `
                <div style="margin-top:14px;">
                    <h4 style="font-size:0.9rem; margin-bottom:8px;">Pending Outgoing Invitations (${pendingInvitesOut.length})</h4>
                    <div class="clinic-list-stack">
                        ${pendingInvitesOut.map(pi => `
                            <div class="clinic-member-card">
                                <div>
                                    <h4>Dr. ${escapeHTML(pi.name)}${clinicVerifiedBadge('doctor', pi.is_verified)}</h4>
                                    <p>${escapeHTML(pi.email)} &middot; Pending doctor acceptance</p>
                                </div>
                                <button type="button" class="list-btn btn-outline-soft" onclick="removeClinicMember(${pi.id}, false, this)">Cancel Invite</button>
                            </div>`).join('')}
                    </div>
                </div>` : ''}
        </div>` : '';

    const tabsHtml = isVerified
        ? `
            <button type="button" class="clinic-seg-btn ${activeTab === 'bookings' ? 'active' : ''}" data-clinic-tab="bookings" onclick="switchActiveClinicTab('bookings')">
                <i class="fas fa-calendar-check"></i> Clinic Bookings &amp; Schedules ${bookings.length ? `<span class="clinic-count-pill">${bookings.length}</span>` : ''}
            </button>
            <button type="button" class="clinic-seg-btn ${activeTab === 'members' ? 'active' : ''}" data-clinic-tab="members" onclick="switchActiveClinicTab('members')">
                <i class="fas fa-user-md"></i> Doctors &amp; Roles (${members.length})
            </button>
            <button type="button" class="clinic-seg-btn ${activeTab === 'overview' ? 'active' : ''}" data-clinic-tab="overview" onclick="switchActiveClinicTab('overview')">
                <i class="fas fa-info-circle"></i> Clinic Profile
            </button>`
        : `
            <button type="button" class="clinic-seg-btn ${activeTab === 'verify' ? 'active' : ''}" data-clinic-tab="verify" onclick="switchActiveClinicTab('verify')">
                <i class="fas fa-shield-alt"></i> Verification
            </button>
            <button type="button" class="clinic-seg-btn ${activeTab === 'overview' ? 'active' : ''}" data-clinic-tab="overview" onclick="switchActiveClinicTab('overview')">
                <i class="fas fa-info-circle"></i> Clinic Profile
            </button>`;

    root.innerHTML = `
        <div class="clinic-panel-card clinic-compact-header">
            <div class="clinic-panel-head" style="align-items:center;">
                <div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                        <h2 style="margin:0;">${escapeHTML(clinic.name)}${isVerified ? clinicVerifiedBadge('doctor', 1) : ''}</h2>
                        ${clinicStatusPill(clinic)}
                        <span class="patient-uid-pill">${escapeHTML(isAdmin ? 'Your Role: Admin' : 'Your Role: Doctor')}</span>
                    </div>
                    <p style="margin-top:4px; font-size:0.86rem; color:var(--gray);">
                        License: <strong>${escapeHTML(clinic.license_no)}</strong> &middot; ${escapeHTML(clinic.location)}
                    </p>
                </div>
                ${selfMember ? `<button type="button" class="list-btn btn-outline-soft" onclick="removeClinicMember(${selfMember.id}, true, this)">Leave Clinic</button>` : ''}
            </div>
        </div>

        <div class="clinic-segmented-bar">${tabsHtml}</div>

        ${verifyPanelHtml}

        ${isVerified ? `
            <section class="clinic-subpanel" data-clinic-panel="bookings" style="display:${activeTab === 'bookings' ? 'block' : 'none'};">
                ${bookingKpiBar}
                <div class="clinic-list-stack">${bookingsHtml}</div>
            </section>

            <section class="clinic-subpanel" data-clinic-panel="members" style="display:${activeTab === 'members' ? 'block' : 'none'};">
                ${inviteSearchPanel}
                <div class="clinic-panel-card">
                    <h3 style="margin-bottom:10px;">Active Clinic Doctors &amp; Admins</h3>
                    <div class="clinic-list-stack">${membersHtml}</div>
                </div>
            </section>` : ''}

        <section class="clinic-subpanel clinic-panel-card" data-clinic-panel="overview" style="display:${activeTab === 'overview' ? 'block' : 'none'};">
            <div class="clinic-panel-head" style="align-items:center; margin-bottom:14px;">
                <h3 style="margin:0;">Clinic Profile Details</h3>
                ${isAdmin ? `<button type="button" id="btnEditClinicProfile" class="list-btn btn-outline-soft" onclick="toggleClinicEditMode(true)"><i class="fas fa-pen"></i> Edit Details</button>` : ''}
            </div>
            <div id="clinicProfileViewMode">
                <div class="clinic-profile-kv">
                    <div><small>Phone</small><strong>${escapeHTML(clinic.phone)}</strong></div>
                    <div><small>Email</small><strong>${escapeHTML(clinic.email)}</strong></div>
                    <div><small>Operating Hours</small><strong>${escapeHTML(clinic.operating_hours)}</strong></div>
                    <div><small>Website</small><strong>${webText}</strong></div>
                    <div class="clinic-span-full"><small>Address</small><strong>${escapeHTML(clinic.address)}</strong></div>
                    ${clinic.services ? `<div class="clinic-span-full"><small>Services</small><strong>${escapeHTML(clinic.services)}</strong></div>` : ''}
                    <div class="clinic-span-full"><small>About Clinic</small><p style="margin:2px 0 0; font-size:0.9rem; color:var(--dark);">${escapeHTML(clinic.about || 'No clinic description added yet.')}</p></div>
                </div>
            </div>
            ${isAdmin ? `<div id="clinicProfileEditMode" style="display:none;">${renderClinicFormHTML(clinic)}</div>` : ''}
        </section>
    `;

    bookings.forEach(b => {
        const sel = document.getElementById(`clinicAssignDoc_${b.id}`);
        if (sel && b.assigned_doctor_uid) sel.value = b.assigned_doctor_uid;
    });
}

async function submitCreateClinic(e) {
    e.preventDefault();
    const btn = document.getElementById('btnCreateClinicSubmit');
    if (btn) btn.disabled = true;
    try {
        await clinicApi('create_clinic', collectClinicFormPayload(), 'POST');
        showToast('Clinic account created! Upload registration documents to verify.');
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        computeCreateFormCompletion();
    }
}

async function submitEditClinicProfile(e) {
    e.preventDefault();
    const btn = document.getElementById('btnSaveClinicProfile');
    if (btn) btn.disabled = true;
    try {
        await clinicApi('update_clinic_profile', collectClinicFormPayload(), 'POST');
        showToast('Clinic profile updated.');
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        computeCreateFormCompletion();
    }
}

async function submitClinicVerification(e) {
    e.preventDefault();
    const licenseFile = document.getElementById('docClinicLicenseFile')?.files[0];
    const premisesFile = document.getElementById('docClinicPremisesFile')?.files[0];
    if (!licenseFile || !premisesFile) {
        showToast('Please attach both clinic registration documents.');
        return;
    }
    const btn = document.getElementById('btnSubmitClinicDocs');
    if (btn) btn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('doc_clinic_license', licenseFile);
        fd.append('doc_clinic_premises', premisesFile);
        await clinicApi('submit_verification', fd, 'POST');
        showToast('Clinic registration documents submitted for Admin verification.');
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        if (btn) btn.disabled = false;
    }
}

async function searchDoctorsToInvite() {
    const inp = document.getElementById('clinicInviteSearchInput');
    const out = document.getElementById('clinicDoctorSearchResults');
    if (!inp || !out) return;
    const q = inp.value.trim();
    if (q.length < 2) {
        showToast('Enter at least 2 characters.');
        return;
    }
    out.innerHTML = '<div class="patient-search-empty">Searching verified doctors...</div>';
    try {
        const res = await clinicApi('search_doctors', { q });
        const list = res.doctors || [];
        if (!list.length) {
            out.innerHTML = '<div class="patient-search-empty">No matching verified doctor found.</div>';
            return;
        }
        out.innerHTML = list.map(d => {
            let actHtml = `<button type="button" class="list-btn btn-accept" onclick="inviteDoctorToClinic('${escapeJsAttr(d.uid)}', this)">Invite</button>`;
            if (d.in_this_clinic) actHtml = '<span class="consent-chip is-granted">Member</span>';
            else if (d.already_in_clinic) actHtml = '<span class="consent-chip is-locked">Already in a clinic</span>';
            else if (d.already_invited) actHtml = '<span class="consent-chip is-pending">Invited</span>';
            return `
                <div class="clinic-member-card" data-doc-uid="${escapeHTML(d.uid)}">
                    <div>
                        <h4>Dr. ${escapeHTML(d.name)}${clinicVerifiedBadge('doctor', d.is_verified)}</h4>
                        <p>${escapeHTML(d.specialist || 'Medical Practitioner')} &middot; ${escapeHTML(d.email)}</p>
                    </div>
                    ${actHtml}
                </div>`;
        }).join('');
    } catch (err) {
        out.innerHTML = `<div class="patient-search-empty is-error">${escapeHTML(err.message)}</div>`;
    }
}

async function inviteDoctorToClinic(doctorUid, btn) {
    if (btn) btn.disabled = true;
    try {
        await clinicApi('invite_doctor', { doctor_uid: doctorUid }, 'POST');
        showToast('Invitation sent to doctor.');
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        if (btn) btn.disabled = false;
    }
}

async function respondClinicInvite(inviteId, decision, btn) {
    if (btn) btn.disabled = true;
    try {
        await clinicApi('respond_invite', { invite_id: inviteId, decision }, 'POST');
        showToast(decision === 'accept' ? 'Joined clinic!' : 'Invitation declined.');
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        if (btn) btn.disabled = false;
    }
}

async function updateClinicMemberRole(memberId, btn) {
    const roleSel = document.getElementById(`memberRoleSel_${memberId}`);
    const schedCb = document.getElementById(`memberSchedCb_${memberId}`);
    if (!roleSel) return;
    if (btn) btn.disabled = true;
    try {
        await clinicApi('update_member_role', {
            member_id: memberId,
            member_role: roleSel.value,
            can_manage_schedule: (roleSel.value === 'admin' || schedCb?.checked) ? '1' : '0'
        }, 'POST');
        showToast('Member role updated.');
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        if (btn) btn.disabled = false;
    }
}

async function removeClinicMember(memberId, isSelf, btn) {
    if (btn) btn.disabled = true;
    try {
        await clinicApi('remove_member', { member_id: memberId }, 'POST');
        showToast(isSelf ? 'You left the clinic.' : 'Member removed.');
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        if (btn) btn.disabled = false;
    }
}

function filterClinicBookings(status, btn) {
    document.querySelectorAll('.clinic-filter-chip').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.querySelectorAll('.clinic-booking-card').forEach(card => {
        const s = card.dataset.bookingStatus || '';
        card.style.display = (status === 'all' || s === status) ? 'block' : 'none';
    });
}

async function handleClinicBooking(bookingId, decision, btn) {
    const docSel = document.getElementById(`clinicAssignDoc_${bookingId}`);
    const schedInp = document.getElementById(`clinicSchedTime_${bookingId}`);
    const notesInp = document.getElementById(`clinicVisitNotes_${bookingId}`);
    if (btn) btn.disabled = true;
    try {
        const payload = { booking_id: bookingId, decision };
        if (docSel && docSel.value) payload.assigned_doctor_uid = docSel.value;
        if (schedInp && schedInp.value && decision !== 'decline' && decision !== 'complete') {
            payload.scheduled_time = schedInp.value;
        }
        if (decision === 'complete' && notesInp && notesInp.value.trim()) {
            payload.visit_notes = notesInp.value.trim();
        }
        await clinicApi('update_booking', payload, 'POST');
        showToast(decision === 'decline' ? 'Clinic booking declined.' : (decision === 'complete' ? 'Clinic visit marked completed.' : 'Clinic schedule updated.'));
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
        if (btn) btn.disabled = false;
    }
}

async function loadClinicWorkspace() {
    const root = document.getElementById('clinicWorkspaceRoot');
    if (!root) return;
    try {
        clinicState = await clinicApi('get_my_status');
        if (!Number(clinicState.doctor_verified)) {
            root.innerHTML = `
                <div class="clinic-panel-card">
                    <h3>Doctor Verification Required</h3>
                    <p>Verify your medical doctor account first before creating or joining a clinic.</p>
                    <a href="profile?tab=account&section=verification" class="list-btn btn-book" style="display:inline-flex; text-decoration:none; margin-top:12px;">Complete Doctor Verification</a>
                </div>`;
            return;
        }
        if (clinicState.clinic) {
            renderActiveClinicView(root, clinicState);
        } else {
            renderUnaffiliatedView(root, clinicState);
        }
    } catch (err) {
        root.innerHTML = `<div class="patient-search-empty is-error">${escapeHTML(err.message)}</div>`;
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        currentDoctor = await dashboardSession('doctor');
        if (!currentDoctor) return;
        const sideNameEl = document.getElementById('sideName');
        if (typeof window.renderNameWithBadge === 'function') {
            window.renderNameWithBadge(sideNameEl, currentDoctor.name, 'doctor', currentDoctor.is_verified);
        } else if (sideNameEl) {
            sideNameEl.textContent = currentDoctor.name;
        }
        const sideRole = document.getElementById('sideRole');
        if (sideRole) sideRole.textContent = Number(currentDoctor.is_verified) ? 'Verified doctor' : 'Verification required';
        if (currentDoctor.profile_pic) {
            const av = document.getElementById('sideAvatar');
            if (av) av.src = safeUrl(currentDoctor.profile_pic, 'avatar-placeholder.svg');
        }
        await loadClinicWorkspace();
    } catch (err) {
        showToast(err.message);
    }
});
