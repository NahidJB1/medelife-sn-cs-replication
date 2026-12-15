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

let storedEmail = '';
let userName = '';
let familyBookingMembers = [];
let selectedBookingForUid = '';
let activeQrBookingMode = 'scheduled';

document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    const docUid = (params.get('uid') || '').trim();
    const qrToken = (params.get('qr') || '').trim();
    const forPatientParam = (params.get('for_patient') || '').trim();

    dashboardSession('patient').then(async user => {
        if (!user) return;
        storedEmail = user.uid;
        userName = user.name;
        const sideNameEl = document.getElementById('sideName');
        const sideAvatarEl = document.getElementById('sideAvatar');
        if (sideNameEl) {
            if (typeof window.renderNameWithBadge === 'function') {
                window.renderNameWithBadge(sideNameEl, userName, user.role, user.is_verified);
            } else {
                sideNameEl.textContent = userName;
            }
        }
        if (user.profile_pic && sideAvatarEl) sideAvatarEl.src = user.profile_pic;

        if (user.role === 'guest') {
            renderGuestRequiredCard();
            return;
        }

        if (user.role === 'patient') {
            await loadFamilyBookingOptions(forPatientParam);
        }

        if (qrToken) {
            await loadDoctorByQrToken(qrToken);
        } else if (docUid) {
            await loadDoctorByUid(docUid);
        } else {
            renderBookingErrorState('No doctor selected', 'Choose a doctor from the directory to request an appointment.');
        }
    });
});

function renderGuestRequiredCard() {
    const container = document.getElementById('bookingPageContainer');
    if (!container) return;
    container.innerHTML = `
        <div class="booking-empty-card">
            <i class="fas fa-user-lock" style="font-size: 46px; color: var(--primary); margin-bottom: 16px;"></i>
            <h3 style="margin: 0 0 10px; color: var(--dark);">Account Required</h3>
            <p style="color: var(--gray); margin: 0 0 20px;">You must be a registered patient to book appointments with doctors.</p>
            <button type="button" class="btn-primary" style="width: auto; padding: 12px 28px;" onclick="window.location.href='login?mode=register'">Create Account</button>
        </div>
    `;
}

function renderBookingErrorState(title, message) {
    const container = document.getElementById('bookingPageContainer');
    if (!container) return;
    container.innerHTML = `
        <div class="booking-empty-card">
            <i class="fas fa-exclamation-circle" style="font-size: 42px; color: var(--primary); margin-bottom: 14px;"></i>
            <h3 style="margin: 0 0 8px; color: var(--dark);">${escapeHTML(title)}</h3>
            <p style="color: var(--gray); margin: 0 0 20px;">${escapeHTML(message)}</p>
            <a href="find-doctors" class="book-btn" style="width: auto; display: inline-flex; text-decoration: none; padding: 11px 22px;">
                <i class="fas fa-user-md" aria-hidden="true"></i> Browse Find Doctors
            </a>
        </div>
    `;
}

// --- FAMILY BOOKING TARGET HELPERS ---
async function loadFamilyBookingOptions(requestedUid) {
    try {
        const res = await checkedFetch(`${API_BASE}family.php?action=get_overview`);
        const data = await res.json();
        if (!res.ok || !data || data.status !== 'success' || !Array.isArray(data.managing)) {
            familyBookingMembers = [];
            return;
        }
        familyBookingMembers = data.managing.filter(m => Number(m.permissions?.perm_appointment) === 1);
        if (requestedUid && requestedUid !== storedEmail) {
            const matched = familyBookingMembers.find(m => m.member_uid === requestedUid);
            if (matched) {
                selectedBookingForUid = matched.member_uid;
            } else {
                selectedBookingForUid = '';
                showToast('Selected family member is unavailable or lacks Appointment permission.');
            }
        }
        renderFamilyBookingBanner();
    } catch (_) {
        familyBookingMembers = [];
    }
}

function getBookingTargetInfo() {
    if (selectedBookingForUid && selectedBookingForUid !== storedEmail) {
        const member = familyBookingMembers.find(m => m.member_uid === selectedBookingForUid);
        if (member) {
            return {
                uid: member.member_uid,
                name: member.name,
                isFamily: true,
                canShareHistory: Number(member.permissions?.perm_history) === 1
            };
        }
    }
    return {
        uid: storedEmail,
        name: userName,
        isFamily: false,
        canShareHistory: true
    };
}

function renderFamilyBookingBanner() {
    const slot = document.getElementById('familyBookingBannerSlot');
    if (!slot) return;
    const info = getBookingTargetInfo();
    if (!info.isFamily) {
        slot.innerHTML = '';
        return;
    }
    slot.innerHTML = `
        <div id="familyBookingBanner" class="family-booking-banner">
            <div>
                <i class="fas fa-user-friends"></i>
                Booking appointment on behalf of family member: <strong>${escapeHTML(info.name)}</strong>
            </div>
            <div class="family-booking-banner-actions">
                <button type="button" class="btn-outline" onclick="setBookingTargetUid('')">Switch to Myself</button>
                <a href="patient-dashboard?tab=family" class="btn-outline" style="text-decoration:none;">Back to Family</a>
            </div>
        </div>
    `;
}

function setBookingTargetUid(uid) {
    selectedBookingForUid = uid || '';
    renderFamilyBookingBanner();
    const sel = document.getElementById('bookingForSelect') || document.getElementById('qrBookingForSelect');
    if (sel) {
        sel.value = selectedBookingForUid || storedEmail;
    }
    const radioName = document.querySelector('input[name="qrDocShare"]') ? 'qrDocShare' : 'docShare';
    syncBookingShareToggleState(radioName);
}

function renderBookingTargetSelectorHtml(selectId, radioName) {
    if (!Array.isArray(familyBookingMembers) || familyBookingMembers.length === 0) {
        return '';
    }
    const current = getBookingTargetInfo().uid;
    const options = [
        `<option value="${escapeHTML(storedEmail)}" ${current === storedEmail ? 'selected' : ''}>Myself (${escapeHTML(userName)})</option>`,
        ...familyBookingMembers.map(m =>
            `<option value="${escapeHTML(m.member_uid)}" ${current === m.member_uid ? 'selected' : ''}>${escapeHTML(m.name)} (Family Member)</option>`
        )
    ].join('');
    return `
        <div class="booking-section-block modern-select-container" style="margin-bottom: 18px;">
            <label class="booking-label" for="${escapeHTML(selectId)}">Booking For</label>
            <div class="modern-select-wrapper">
                <select id="${escapeHTML(selectId)}" class="modern-select" onchange="onModalBookingTargetChange(this.value, '${escapeJsAttr(radioName)}')">
                    ${options}
                </select>
                <i class="fas fa-chevron-down select-icon"></i>
            </div>
        </div>
    `;
}

function onModalBookingTargetChange(uid, radioName) {
    setBookingTargetUid(uid === storedEmail ? '' : uid);
    syncBookingShareToggleState(radioName);
}

function syncBookingShareToggleState(radioName) {
    const info = getBookingTargetInfo();
    const shareTrue = document.querySelector(`input[name="${radioName}"][value="true"]`);
    const shareFalse = document.querySelector(`input[name="${radioName}"][value="false"]`);
    const hint = document.getElementById(`${radioName}ShareHint`);
    if (shareTrue) {
        shareTrue.disabled = !info.canShareHistory;
        if (!info.canShareHistory && shareFalse) {
            shareFalse.checked = true;
        }
    }
    if (hint) {
        hint.style.display = info.canShareHistory ? 'none' : 'block';
    }
}

// --- LOAD DOCTOR PROFILE & RENDER DEDICATED PAGE ---
function renderDoctorSidebarCard(d, availableDaysText, isQrMode) {
    const imgSrc = escapeHTML(safeUrl(d.profile_pic, 'avatar-placeholder.svg'));
    const isVerified = d.is_verified == 1
        ? (typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('doctor', 1) : '')
        : '';
    const qrPill = isQrMode
        ? '<div class="qr-verified-connect-pill"><i class="fas fa-qrcode"></i> QR Quick Appointment</div>'
        : '';

    const cleanDocName = String(d.name || '').replace(/^(?:Dr\.?|Doctor)\s+/i, '');
    const docDisplayName = 'Dr. ' + (cleanDocName || 'Doctor');

    return `
        <aside class="booking-doctor-card" aria-label="Doctor summary">
            ${qrPill}
            <div class="booking-doctor-head">
                <img src="${imgSrc}" alt="${escapeHTML(docDisplayName)}" class="booking-doctor-avatar">
                <div>
                    <h2 class="booking-doctor-title">${escapeHTML(docDisplayName)} ${isVerified}</h2>
                    <span class="doc-spec-badge">${escapeHTML(d.specialist || 'General Practitioner')}</span>
                </div>
            </div>
            <div class="booking-doc-meta">
                <div class="booking-meta-pill">
                    <i class="far fa-calendar-check" aria-hidden="true"></i>
                    <div>
                        <span class="booking-meta-label">Availability</span>
                        <span>${escapeHTML(availableDaysText)}</span>
                    </div>
                </div>
                <div class="booking-meta-pill">
                    <i class="far fa-clock" aria-hidden="true"></i>
                    <div>
                        <span class="booking-meta-label">Clinic Hours</span>
                        <span>${escapeHTML(d.time || (isQrMode ? 'Walk-in / By Appointment' : '9:00 AM - 5:00 PM'))}</span>
                    </div>
                </div>
                <div class="booking-meta-pill">
                    <i class="fas fa-map-marker-alt" aria-hidden="true"></i>
                    <div>
                        <span class="booking-meta-label">Location</span>
                        <span>${escapeHTML(d.clinic_name || d.address || 'Clinic details unavailable')}</span>
                    </div>
                </div>
            </div>
        </aside>
    `;
}

function renderSharePreferenceHtml(radioName) {
    return `
        <div class="booking-section-block">
            <label class="booking-label">Medical Records Access</label>
            <p id="${escapeHTML(radioName)}ShareHint" class="family-share-locked-note" style="display:none;">Share Documents is disabled because View History permission is not granted for this family member.</p>
            <div class="booking-radio-grid">
                <label class="booking-radio-card">
                    <input type="radio" name="${escapeHTML(radioName)}" value="true">
                    <div>
                        <span class="booking-radio-title">Share Documents (Recommended)</span>
                        <span class="booking-radio-desc">Let Dr. review your reports before your visit.</span>
                    </div>
                </label>
                <label class="booking-radio-card">
                    <input type="radio" name="${escapeHTML(radioName)}" value="false" checked>
                    <div>
                        <span class="booking-radio-title">Keep Private</span>
                        <span class="booking-radio-desc">Medical files stay private unless you allow access later.</span>
                    </div>
                </label>
            </div>
        </div>
    `;
}

function renderPostSuccessBox(message) {
    const box = document.getElementById('bookingPostSuccessActions');
    if (!box) return;
    box.innerHTML = `
        <div>
            <strong><i class="fas fa-check-circle" aria-hidden="true"></i> ${escapeHTML(message)}</strong>
            <div style="font-size: 0.84rem; margin-top: 2px;">Track confirmation status on My Schedule.</div>
        </div>
        <div class="schedule-actions">
            <a href="my-schedule" class="btn-secondary-outline" style="text-decoration:none;">
                <i class="fas fa-calendar-alt" aria-hidden="true"></i> View My Schedule
            </a>
            <a href="find-doctors" class="btn-secondary-outline" style="text-decoration:none;">
                Find Another Doctor
            </a>
        </div>
    `;
    box.style.display = 'flex';
}

async function loadDoctorByUid(docId) {
    const container = document.getElementById('bookingPageContainer');
    try {
        const res = await checkedFetch(`${API_BASE}users.php?action=get&uid=${encodeURIComponent(docId)}`);
        const d = await res.json();
        if (!d || !d.uid) {
            throw new Error('Doctor profile could not be found.');
        }

        const scheduleObj = parseDoctorSchedule(d.time);
        let availableDaysText = 'Available: All Days';
        if (scheduleObj) {
            availableDaysText = 'Available: ' + Object.values(scheduleObj).map(s => s.dayName).join(', ');
        }

        container.innerHTML = `
            <div class="booking-page-grid">
                ${renderDoctorSidebarCard(d, availableDaysText, false)}
                <section class="booking-form-card" aria-label="Appointment details">
                    <div class="booking-form-header">
                        <h2>Select Appointment Time</h2>
                        <span style="font-size: 0.82rem; color: var(--primary); font-weight: 600;">${escapeHTML(availableDaysText)}</span>
                    </div>

                    ${renderBookingTargetSelectorHtml('bookingForSelect', 'docShare')}

                    <div class="booking-section-block booking-slot-grid">
                        <div class="modern-select-container" style="margin-bottom: 0;">
                            <label class="booking-label" for="bookingDateSelect">Select Date</label>
                            <div class="modern-select-wrapper">
                                <select id="bookingDateSelect" class="modern-select">
                                    <option value="">Loading dates...</option>
                                </select>
                                <i class="fas fa-chevron-down select-icon"></i>
                            </div>
                        </div>

                        <div class="modern-select-container" style="margin-bottom: 0;">
                            <label class="booking-label" for="bookingTimeSelect">Select Time</label>
                            <div class="modern-select-wrapper">
                                <select id="bookingTimeSelect" class="modern-select" disabled>
                                    <option value="">Please select a date first</option>
                                </select>
                                <i class="fas fa-chevron-down select-icon"></i>
                            </div>
                        </div>
                    </div>

                    <input type="hidden" id="bookingDate">
                    <input type="hidden" id="bookingTime">

                    ${renderSharePreferenceHtml('docShare')}

                    <button type="button" id="confirmBookingBtn" class="book-btn" style="padding: 14px 20px; font-size: 0.98rem; border-radius: 12px;" onclick="confirmBooking('${escapeJsAttr(d.uid)}', '${escapeJsAttr(d.name)}', event)">
                        <i class="fas fa-check" aria-hidden="true"></i> Confirm Booking
                    </button>

                    <div id="bookingPostSuccessActions" class="booking-post-success" style="display: none;"></div>
                </section>
            </div>
        `;

        syncBookingShareToggleState('docShare');

        const dateSelect = document.getElementById('bookingDateSelect');
        const timeSelect = document.getElementById('bookingTimeSelect');
        const hiddenDate = document.getElementById('bookingDate');
        const hiddenTime = document.getElementById('bookingTime');

        const today = new Date();
        let addedDates = 0;
        let checkDays = 0;

        dateSelect.innerHTML = '<option value="">Choose an available date...</option>';

        while (addedDates < 14 && checkDays < 60) {
            const candidate = new Date(today);
            candidate.setDate(today.getDate() + checkDays);
            const dayIdx = candidate.getDay();

            if (scheduleObj && scheduleObj[dayIdx]) {
                const dateStr = `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, '0')}-${String(candidate.getDate()).padStart(2, '0')}`;
                const validSlots = buildScheduleTimeSlots(scheduleObj[dayIdx]).filter(s => isFutureBookableSlot(dateStr, s.timeStr24));
                if (validSlots.length > 0) {
                    const displayDate = candidate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' });

                    const option = document.createElement('option');
                    option.value = dateStr;
                    option.text = displayDate;
                    dateSelect.appendChild(option);
                    addedDates++;
                }
            }
            checkDays++;
        }

        if (addedDates === 0) {
            dateSelect.innerHTML = '<option value="">No availability found</option>';
            dateSelect.disabled = true;
        }

        dateSelect.addEventListener('change', function() {
            hiddenDate.value = this.value;
            if (this.value) {
                const selectedDate = new Date(`${this.value}T00:00:00`);
                const dayIdx = selectedDate.getDay();
                generateTimeSlots(scheduleObj[dayIdx], timeSelect, hiddenTime, this.value);
                timeSelect.disabled = false;
            } else {
                timeSelect.innerHTML = '<option value="">Please select a date first</option>';
                timeSelect.disabled = true;
                hiddenTime.value = '';
            }
        });

        timeSelect.addEventListener('change', function() {
            hiddenTime.value = this.value;
        });
    } catch (err) {
        renderBookingErrorState('Unable to load doctor', err.message || 'Doctor is currently unavailable.');
    }
}

async function loadDoctorByQrToken(token) {
    const container = document.getElementById('bookingPageContainer');
    const heading = document.getElementById('bookingPageHeading');
    const sub = document.getElementById('bookingPageSubtitle');
    if (heading) heading.textContent = 'QR Quick Appointment';
    if (sub) sub.textContent = 'Register instantly via verified clinic QR — choose a slot or join today\'s walk-in queue.';

    try {
        const res = await checkedFetch(`${API_BASE}doctors.php?action=resolve_qr&token=${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!data || !data.doctor) {
            throw new Error('Doctor is currently unavailable.');
        }

        const d = data.doctor;
        const resolvedToken = data.qr_token || token;
        const scheduleObj = parseDoctorSchedule(d.time);
        let availableDaysText = 'Flexible Hours (Quick Registration Enabled)';
        if (scheduleObj) {
            availableDaysText = 'Available: ' + Object.values(scheduleObj).map(s => s.dayName).join(', ');
        }

        activeQrBookingMode = 'scheduled';
        container.innerHTML = `
            <div class="booking-page-grid">
                ${renderDoctorSidebarCard(d, availableDaysText, true)}
                <section class="booking-form-card" aria-label="QR Quick Registration">
                    <div class="booking-form-header">
                        <h2>QR Quick Registration</h2>
                        <span style="font-size: 0.82rem; color: var(--primary); font-weight: 600;">${escapeHTML(availableDaysText)}</span>
                    </div>

                    ${renderBookingTargetSelectorHtml('qrBookingForSelect', 'qrDocShare')}

                    <div class="qr-mode-toggle">
                        <button type="button" id="qrModeScheduleBtn" class="qr-mode-chip active" onclick="switchQrBookingMode('scheduled')">Select Date &amp; Time</button>
                        <button type="button" id="qrModeWalkinBtn" class="qr-mode-chip" onclick="switchQrBookingMode('walkin')">Walk-in Now</button>
                    </div>

                    <div id="qrScheduledInputs">
                        <div id="qrSlotDropdownGroup" class="booking-section-block booking-slot-grid">
                            <div class="modern-select-container" style="margin-bottom: 0;">
                                <label class="booking-label" for="qrBookingDateSelect">Select Date</label>
                                <div class="modern-select-wrapper">
                                    <select id="qrBookingDateSelect" class="modern-select"></select>
                                    <i class="fas fa-chevron-down select-icon"></i>
                                </div>
                            </div>
                            <div class="modern-select-container" style="margin-bottom: 0;">
                                <label class="booking-label" for="qrBookingTimeSelect">Select Time</label>
                                <div class="modern-select-wrapper">
                                    <select id="qrBookingTimeSelect" class="modern-select"></select>
                                    <i class="fas fa-chevron-down select-icon"></i>
                                </div>
                            </div>
                        </div>
                        <div id="qrCustomDatetimeGroup" class="booking-section-block" style="display: none;">
                            <label class="booking-label" for="qrCustomDatetime">Preferred Date &amp; Time</label>
                            <input type="datetime-local" id="qrCustomDatetime" class="modern-input">
                        </div>
                    </div>

                    <div id="qrWalkinNotice" class="booking-walkin-notice" style="display: none;">
                        Register immediately for today's clinic queue. Dr. ${escapeHTML(String(d.name || '').replace(/^(?:Dr\.?|Doctor)\s+/i, '') || 'Doctor')} will see your request right away to accept it.
                    </div>

                    ${renderSharePreferenceHtml('qrDocShare')}

                    <button type="button" id="confirmQrRegisterBtn" class="book-btn" style="padding: 14px 20px; font-size: 0.98rem; border-radius: 12px;" onclick="confirmQrBooking('${escapeJsAttr(d.uid)}', '${escapeJsAttr(d.name)}', '${escapeJsAttr(resolvedToken)}', event)">
                        <i class="fas fa-qrcode" aria-hidden="true"></i> Register Appointment
                    </button>

                    <div id="bookingPostSuccessActions" class="booking-post-success" style="display: none;"></div>
                </section>
            </div>
        `;

        syncBookingShareToggleState('qrDocShare');

        const dateSelect = document.getElementById('qrBookingDateSelect');
        const timeSelect = document.getElementById('qrBookingTimeSelect');
        const slotGroup = document.getElementById('qrSlotDropdownGroup');
        const customGroup = document.getElementById('qrCustomDatetimeGroup');
        const customInput = document.getElementById('qrCustomDatetime');

        const availableDays = [];
        if (scheduleObj) {
            const today = new Date();
            let checkDays = 0;
            while (availableDays.length < 14 && checkDays < 60) {
                const candidate = new Date(today);
                candidate.setDate(today.getDate() + checkDays);
                const dayIdx = candidate.getDay();
                if (scheduleObj[dayIdx]) {
                    const dateStr = `${candidate.getFullYear()}-${String(candidate.getMonth() + 1).padStart(2, '0')}-${String(candidate.getDate()).padStart(2, '0')}`;
                    const displayDate = candidate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', weekday: 'short' });
                    const validSlots = buildScheduleTimeSlots(scheduleObj[dayIdx]).filter(s => isFutureBookableSlot(dateStr, s.timeStr24));
                    if (validSlots.length > 0) {
                        availableDays.push({ dateStr, displayDate, validSlots });
                    }
                }
                checkDays++;
            }
        }

        if (availableDays.length > 0) {
            slotGroup.style.display = 'grid';
            customGroup.style.display = 'none';
            dateSelect.innerHTML = '';
            availableDays.forEach(day => {
                const opt = document.createElement('option');
                opt.value = day.dateStr;
                opt.text = day.displayDate;
                dateSelect.appendChild(opt);
            });
            const fillTimesForDate = dateStr => {
                const match = availableDays.find(x => x.dateStr === dateStr);
                timeSelect.innerHTML = '';
                if (match) {
                    match.validSlots.forEach(s => {
                        const opt = document.createElement('option');
                        opt.value = s.timeStr24;
                        opt.text = s.displayTime;
                        timeSelect.appendChild(opt);
                    });
                }
            };
            dateSelect.value = availableDays[0].dateStr;
            fillTimesForDate(availableDays[0].dateStr);
            dateSelect.addEventListener('change', () => fillTimesForDate(dateSelect.value));
        } else {
            slotGroup.style.display = 'none';
            customGroup.style.display = 'block';
            const tomorrow = new Date(Date.now() + 24 * 3600 * 1000);
            const defaultDt = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}T09:00`;
            if (customInput) customInput.value = defaultDt;
        }
    } catch (err) {
        renderBookingErrorState('Unable to verify QR code', err.message || 'Doctor QR token is invalid or unavailable.');
    }
}

// --- QR MODE & SUBMISSION ---
function switchQrBookingMode(mode) {
    activeQrBookingMode = mode === 'walkin' ? 'walkin' : 'scheduled';
    const schedBtn = document.getElementById('qrModeScheduleBtn');
    const walkinBtn = document.getElementById('qrModeWalkinBtn');
    const schedBox = document.getElementById('qrScheduledInputs');
    const walkinBox = document.getElementById('qrWalkinNotice');
    if (schedBtn) schedBtn.classList.toggle('active', activeQrBookingMode === 'scheduled');
    if (walkinBtn) walkinBtn.classList.toggle('active', activeQrBookingMode === 'walkin');
    if (schedBox) schedBox.style.display = activeQrBookingMode === 'scheduled' ? 'block' : 'none';
    if (walkinBox) walkinBox.style.display = activeQrBookingMode === 'walkin' ? 'block' : 'none';
}

function confirmBooking(docId, docName, event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    const dateVal = document.getElementById('bookingDate')?.value || document.getElementById('bookingDateSelect')?.value || '';
    const timeVal = document.getElementById('bookingTime')?.value || document.getElementById('bookingTimeSelect')?.value || '';

    if (!dateVal || !timeVal) {
        showToast('Please select both Date and Time');
        return;
    }

    if (window.bookingPending) return;
    window.bookingPending = true;
    const btn = document.getElementById('confirmBookingBtn');
    if (btn) btn.disabled = true;

    const finalTimeStr = `${dateVal} at ${timeVal}`;
    const shareEl = document.querySelector('input[name="docShare"]:checked');
    const share = shareEl ? shareEl.value : 'false';
    const targetInfo = getBookingTargetInfo();
    const effectiveShare = targetInfo.canShareHistory ? share : 'false';

    const fd = new FormData();
    fd.append('action', 'book');
    fd.append('patientId', targetInfo.uid);
    fd.append('patientName', targetInfo.name);
    fd.append('doctorId', docId);
    fd.append('doctorName', docName);
    fd.append('time', finalTimeStr);
    fd.append('share', effectiveShare);

    checkedFetch(`${API_BASE}appointments.php`, { method: 'POST', body: fd })
        .then(() => {
            showToast('Request Sent Successfully!');
            renderPostSuccessBox('Appointment Request Sent!');
        })
        .catch(e => showToast(e.message))
        .finally(() => {
            window.bookingPending = false;
            if (btn) btn.disabled = false;
        });
}

function confirmQrBooking(docId, docName, qrToken, event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    if (window.bookingPending) return;

    const shareEl = document.querySelector('input[name="qrDocShare"]:checked');
    const share = shareEl ? shareEl.value : 'false';
    const targetInfo = getBookingTargetInfo();
    const effectiveShare = targetInfo.canShareHistory ? share : 'false';

    const fd = new FormData();
    fd.append('action', 'book');
    fd.append('patientId', targetInfo.uid);
    fd.append('patientName', targetInfo.name);
    fd.append('doctorId', docId);
    fd.append('doctorName', docName);
    fd.append('qr_token', qrToken);
    fd.append('share', effectiveShare);

    if (activeQrBookingMode === 'walkin') {
        fd.append('booking_mode', 'walkin');
    } else {
        fd.append('booking_mode', 'scheduled');
        const slotGroup = document.getElementById('qrSlotDropdownGroup');
        let finalTimeStr = '';
        if (slotGroup && slotGroup.style.display !== 'none') {
            const dVal = document.getElementById('qrBookingDateSelect')?.value || '';
            const tVal = document.getElementById('qrBookingTimeSelect')?.value || '';
            if (!dVal || !tVal) {
                showToast('Please select both Date and Time');
                return;
            }
            finalTimeStr = `${dVal} at ${tVal}`;
        } else {
            const dtVal = document.getElementById('qrCustomDatetime')?.value || '';
            if (!dtVal) {
                showToast('Please select Date and Time');
                return;
            }
            finalTimeStr = dtVal.replace('T', ' ');
        }
        fd.append('time', finalTimeStr);
    }

    window.bookingPending = true;
    const btn = document.getElementById('confirmQrRegisterBtn');
    if (btn) btn.disabled = true;

    checkedFetch(`${API_BASE}appointments.php`, { method: 'POST', body: fd })
        .then(() => {
            showToast('Appointment Registered Successfully!');
            renderPostSuccessBox('Appointment Registered Successfully!');
        })
        .catch(e => showToast(e.message))
        .finally(() => {
            window.bookingPending = false;
            if (btn) btn.disabled = false;
        });
}

// --- TIME SLOTS & SCHEDULE PARSING ---
function isFutureBookableSlot(dateStr, timeStr24) {
    const localMs = new Date(`${dateStr}T${timeStr24}:00`).getTime();
    const utcNaiveMs = Date.parse(`${dateStr}T${timeStr24}:00Z`);
    const minFuture = Date.now() + 60000;
    return Number.isFinite(localMs) && Number.isFinite(utcNaiveMs) && localMs > minFuture && utcNaiveMs > minFuture;
}

function buildScheduleTimeSlots(daySchedule) {
    const slots = [];
    const startParts = daySchedule.start24.split(':');
    const endParts = daySchedule.end24.split(':');
    const startMin = parseInt(startParts[0], 10) * 60 + parseInt(startParts[1], 10);
    const endMin = parseInt(endParts[0], 10) * 60 + parseInt(endParts[1], 10);
    for (let m = startMin; m < endMin; m += 30) {
        const hr = Math.floor(m / 60);
        const min = m % 60;
        const isPM = hr >= 12;
        const displayHr = hr > 12 ? hr - 12 : (hr === 0 ? 12 : hr);
        const displayMin = min < 10 ? '0' + min : String(min);
        const timeStr24 = `${hr < 10 ? '0' + hr : hr}:${displayMin}`;
        const displayTime = `${displayHr}:${displayMin} ${isPM ? 'PM' : 'AM'}`;
        slots.push({ timeStr24, displayTime });
    }
    return slots;
}

function generateTimeSlots(daySchedule, timeSelect, hiddenTime, dateStr = '') {
    timeSelect.innerHTML = '<option value="">Choose an available time...</option>';
    hiddenTime.value = '';
    buildScheduleTimeSlots(daySchedule)
        .filter(s => !dateStr || isFutureBookableSlot(dateStr, s.timeStr24))
        .forEach(s => {
            const option = document.createElement('option');
            option.value = s.timeStr24;
            option.text = s.displayTime;
            timeSelect.appendChild(option);
        });
}

function to24Hour(timeStr) {
    const [time, modifier] = timeStr.split(' ');
    let [hours, minutes] = time.split(':');
    if (hours === '12') hours = '00';
    if (modifier === 'PM') hours = parseInt(hours, 10) + 12;
    return `${hours}:${minutes}`;
}

function parseDoctorSchedule(timeString) {
    if (!timeString) return null;
    const dayMap = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
    const schedule = {};
    const parts = timeString.split('|');

    parts.forEach(part => {
        const match = part.match(/([A-Za-z]{3})\s*:\s*(\d{1,2}:\d{2}\s*[AP]M)\s*-\s*(\d{1,2}:\d{2}\s*[AP]M)/i);
        if (match) {
            const dayKey = match[1].toLowerCase();
            if (Object.prototype.hasOwnProperty.call(dayMap, dayKey)) {
                schedule[dayMap[dayKey]] = {
                    dayName: match[1],
                    start: match[2],
                    end: match[3],
                    start24: to24Hour(match[2]),
                    end24: to24Hour(match[3])
                };
            }
        }
    });
    return Object.keys(schedule).length > 0 ? schedule : null;
}

// --- TOAST & SIDEBAR ---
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
