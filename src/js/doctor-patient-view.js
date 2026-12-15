// --- CONFIG ---
const API_BASE = 'api/';

// --- GET PARAMS & USER ---
const urlParams = new URLSearchParams(window.location.search);
const patientId = urlParams.get('pid');
const patientNameParam = urlParams.get('name') || 'Patient';

let currentUserData = {};
let currentViewingPatient = { id: patientId, name: patientNameParam };
let tempDoctorDetails = {};
let doctorRecordsCache = {};
let lastUnlockedDocObj = null;
let lastUnlockedPatInfo = null;
let activeViewerBlobUrl = null;
let activePdfDoc = null;
let activePdfZoom = 1.2;
let activeImgZoom = 1;

function toggleSidebar() {
    document.getElementById('sidebar')?.classList.toggle('active');
    document.getElementById('sidebarOverlay')?.classList.toggle('active');
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        closeDocViewer();
        document.getElementById('aiModal')?.classList.remove('active');
    }
});

document.addEventListener('uiComponentsLoaded', () => {
    const session = window.MEDeLIFE_SESSION;
    if (!session || session.role !== 'doctor') { window.location.href = 'login'; return; }

    currentUserData = { uid: session.uid, name: session.name, role: 'doctor' };

    // Setup UI
    if (typeof window.renderNameWithBadge === 'function') {
        window.renderNameWithBadge(document.getElementById('sideName'), currentUserData.name, 'doctor', session.is_verified);
        window.renderNameWithBadge(document.getElementById('headerPatientName'), patientNameParam, 'patient', 0);
    } else {
        document.getElementById('sideName').innerText = currentUserData.name;
        document.getElementById('headerPatientName').innerText = patientNameParam;
    }
    document.getElementById('headerDate').innerText = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

    // Fetch Side Avatar & badge
    fetch(`${API_BASE}users.php?action=get&uid=${encodeURIComponent(currentUserData.uid)}`)
    .then(res => res.json())
    .then(data => {
        const safeAvatar = safeUrl(data.profile_pic);
        if (safeAvatar && document.getElementById('sideAvatar')) document.getElementById('sideAvatar').src = safeAvatar;
        if (typeof window.renderNameWithBadge === 'function' && data && data.name) {
            window.renderNameWithBadge(document.getElementById('sideName'), data.name, 'doctor', data.is_verified);
        }
    });

    // --- INITIALIZE PROFILE ---
    if (!patientId) {
        document.getElementById('mainProfileContainer').innerHTML = `<p style="text-align:center; color:red;">Error: No Patient ID provided.</p>`;
    } else {
        loadPatientProfile();
    }
});

function loadPatientProfile() {
    // We need 3 things: Doctor Info, Patient Info, and Appointment/Access Status
    Promise.all([
        fetch(`${API_BASE}users.php?action=get&uid=${encodeURIComponent(currentUserData.uid)}`).then(r => r.json()),
        fetch(`${API_BASE}users.php?action=get&uid=${encodeURIComponent(patientId)}`).then(r => r.json()),
        fetch(`${API_BASE}appointments.php?doctor_id=${encodeURIComponent(currentUserData.uid)}&patient_id=${encodeURIComponent(patientId)}`).then(r => r.json())
    ]).then(([docInfo, patInfo, aptList]) => {
        const appointments = Array.isArray(aptList) ? aptList : [];
        const profileBlocked = patInfo.status === 'error' || patInfo.error || !patInfo.name;
        const patientData = profileBlocked ? { name: patientNameParam, uid: patientId } : patInfo;

        currentViewingPatient.name = patientData.name;
        if (typeof window.renderNameWithBadge === 'function') {
            window.renderNameWithBadge(document.getElementById('headerPatientName'), patientData.name, 'patient', patientData.is_verified);
        } else {
            document.getElementById('headerPatientName').innerText = patientData.name;
        }

        const latestApt = appointments[0] || null;
        const isDeclined = Boolean(latestApt && latestApt.status === 'declined');
        const acceptedApts = appointments.filter(a => a.status === 'accepted');
        const hasAcceptedAppointment = !isDeclined && acceptedApts.length > 0;
        const unlockedByPin = !profileBlocked && Boolean(patInfo.docs_unlocked_by_pin);
        const unlockedByEmergency = !profileBlocked && Boolean(patInfo.docs_unlocked_by_emergency);
        const hasAccess = unlockedByPin || unlockedByEmergency || (!profileBlocked && hasAcceptedAppointment && acceptedApts.some(a => a.share_documents == 1 || a.share_documents === true));
        const accessRequestPending = hasAcceptedAppointment && acceptedApts.some(a => a.access_request === 'pending');
        const relevantAptId = (acceptedApts[0] || latestApt || {}).id || null;
        const lockReason = isDeclined ? 'declined' : (hasAcceptedAppointment ? 'no_consent' : 'no_appointment');

        renderProfileUI(hasAccess, hasAcceptedAppointment, accessRequestPending, relevantAptId, docInfo, patientData, lockReason, unlockedByPin, unlockedByEmergency);
    })
    .catch(err => {
        console.error("Profile Load Error:", err);
        document.getElementById('mainProfileContainer').innerHTML = `<p style="text-align:center;">Failed to load profile. <br><small>${escapeHTML(err?.message || String(err))}</small></p>`;
    });
}

function renderProfileUI(hasAccess, appointmentExists, accessRequestPending, aptId, docInfo, patInfo, lockReason = 'no_appointment', unlockedByPin = false, unlockedByEmergency = false) {
    const container = document.getElementById('mainProfileContainer');
    doctorRecordsCache = {};

    const docObjRaw = hasAccess ? {
        name: docInfo.name || currentUserData.name,
        spec: docInfo.specialist || 'Medical Professional',
        deg: docInfo.degrees || '',
        addr: docInfo.address || docInfo.chamber_address || 'Address not available',
        time: docInfo.time || docInfo.schedule || '',
        phone: docInfo.phone || ''
    } : null;
    lastUnlockedDocObj = docObjRaw;
    lastUnlockedPatInfo = hasAccess ? patInfo : null;

    const statsBlock = hasAccess ? `
        <div class="clinical-header-right">
            <div class="clinical-mini-stats">
                <button type="button" class="clinical-mini-stat" onclick="switchTab('presc')">
                    <strong id="docViewPrescCount">0</strong>
                    <span>Prescriptions</span>
                </button>
                <button type="button" class="clinical-mini-stat" onclick="switchTab('reports')">
                    <strong id="docViewReportCount">0</strong>
                    <span>Reports &amp; Labs</span>
                </button>
                <button type="button" class="clinical-mini-stat" onclick="switchTab('patient-uploads')">
                    <strong id="docViewUploadCount">0</strong>
                    <span>Patient Uploads</span>
                </button>
            </div>
            <button type="button" id="btnOpenAiOverview" class="btn-ai-overview-trigger" onclick="generateSmartSummary()">
                <i class="fas fa-wand-magic-sparkles"></i> Record overview by AI
            </button>
        </div>` : '';

    const vitals = [];
    if (hasAccess) {
        if (patInfo.gender) vitals.push(`<span>${escapeHTML(patInfo.gender)}</span>`);
        if (patInfo.age) vitals.push(`<span>${escapeHTML(patInfo.age)} Yrs</span>`);
        if (patInfo.height) vitals.push(`<span>Height: ${escapeHTML(patInfo.height)}</span>`);
        if (patInfo.weight) vitals.push(`<span>Weight: ${escapeHTML(patInfo.weight)} kg</span>`);
    }

    let html = `
        <div class="clinical-summary-header">
            <div class="clinical-patient-identity">
                <img src="${escapeHTML(safeUrl(patInfo.profile_pic, 'avatar-placeholder.svg'))}" alt="Patient avatar" class="clinical-avatar">
                <div class="clinical-identity-meta">
                    <div class="clinical-name-row">
                        <h2>${escapeHTML(patInfo.name)}${typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('patient', patInfo.is_verified) : ''}</h2>
                        <span class="patient-uid-pill">@${escapeHTML(patientId)}</span>
                        <span class="access-status-pill ${hasAccess ? 'granted' : 'restricted'}">
                            <i class="fas ${hasAccess ? 'fa-shield-alt' : 'fa-lock'}"></i>
                            ${unlockedByPin ? 'Unlocked via PIN' : (unlockedByEmergency ? 'Emergency Access (4h)' : (hasAccess ? 'Records Shared' : 'Restricted View'))}
                        </span>
                    </div>
                    <div class="clinical-demographics">
                        ${vitals.length ? vitals.join('<span>•</span>') : '<span>Private Patient Profile</span>'}
                        ${hasAccess && patInfo.blood_group ? `<span class="blood-pill"><i class="fas fa-tint"></i> ${escapeHTML(patInfo.blood_group)}</span>` : ''}
                    </div>
                </div>
            </div>
            ${statsBlock}
        </div>`;

    if (hasAccess) {
        const drDetailsObj = JSON.stringify(docObjRaw).replace(/"/g, '&quot;');

        html += `
            <div class="modal-tabs" role="tablist">
                <div class="m-tab-item active" onclick="switchTab('presc')"><i class="fas fa-prescription"></i> Prescriptions <span class="tab-badge" id="docTabPrescBadge">0</span></div>
                <div class="m-tab-item" onclick="switchTab('reports')"><i class="fas fa-file-medical-alt"></i> Reports &amp; Labs <span class="tab-badge" id="docTabReportsBadge">0</span></div>
                <div class="m-tab-item" onclick="switchTab('patient-uploads')"><i class="fas fa-file-upload"></i> Patient Uploads <span class="tab-badge" id="docTabUploadsBadge">0</span></div>
            </div>

            <div class="doctor-records-toolbar">
                <div class="records-search-box">
                    <i class="fas fa-search"></i>
                    <input type="search" id="doctorRecordsSearch" placeholder="Search records by name, test, or date…" oninput="filterDoctorRecords()">
                    <button type="button" id="doctorRecordsClear" class="records-search-clear" hidden aria-label="Clear record search" onclick="clearDoctorRecordsSearch()">&times;</button>
                </div>
                <button type="button" id="clinicalQuickRxBtn" class="list-btn btn-book clinical-quick-rx-btn" hidden
                    onclick="openQuickPrescriptionComposer()">
                    <i class="fas fa-pen"></i> New Rx
                </button>
            </div>

            <div id="tab-presc" class="tab-content">
                <div class="doc-actions-bar">
                    <button type="button" class="list-btn btn-book" style="padding:11px 18px; font-size:0.95rem;"
                        onclick="renderWritePrescription('${escapeJsAttr(patInfo.name)}', '${escapeJsAttr(patInfo.gender || '')}', '${escapeJsAttr(patInfo.age || '')}', ${drDetailsObj})">
                        <i class="fas fa-pen"></i> Write New Prescription
                    </button>
                    <button type="button" class="list-btn btn-outline-soft" style="padding:11px 18px; font-size:0.95rem;"
                        onclick="triggerUpload('Prescription')">
                        <i class="fas fa-upload"></i> Upload Rx File
                    </button>
                </div>
                <div id="prescHistoryList">Loading...</div>
            </div>

            <div id="tab-reports" class="tab-content" style="display:none;">
                <div class="doctor-upload-panel">
                    <div class="doctor-upload-field">
                        <label for="reportCategorySelect">Document Type</label>
                        <select id="reportCategorySelect" class="modern-select" onchange="toggleDoctorOtherCategory(this)">
                            <option value="General Report">General Lab Report</option>
                            <option value="Blood Test">Blood Test</option>
                            <option value="X-Ray">X-Ray</option>
                            <option value="ECG">ECG</option>
                            <option value="MRI">MRI</option>
                            <option value="CT Scan">CT Scan</option>
                            <option value="Ultrasound">Ultrasound</option>
                            <option value="Discharge Summary">Discharge Summary</option>
                            <option value="Other">Other (Specify)</option>
                        </select>
                    </div>
                    <div class="doctor-upload-field" id="doctorOtherCategoryField" style="display:none;">
                        <label for="doctorOtherReportType">Custom Report Type</label>
                        <input type="text" id="doctorOtherReportType" class="modern-text-input" placeholder="E.g., Pathology, Stress Test...">
                    </div>
                    <button type="button" class="list-btn btn-view" style="height:44px; padding:0 22px;" onclick="triggerUpload('Report')">
                        <i class="fas fa-cloud-upload-alt"></i> Upload Report / Test
                    </button>
                </div>
                <div id="reportHistoryList">Loading reports...</div>
            </div>

            <div id="tab-patient-uploads" class="tab-content" style="display:none;">
                <div class="doc-category-title" style="margin-bottom:14px; font-weight:700; color:var(--dark);">Patient's Personal Uploads &amp; Tests</div>
                <div id="patientUploadsList">Loading...</div>
            </div>
        `;

        container.innerHTML = html;

        const savedClinicalTab = new URLSearchParams(window.location.search).get('tab');
        if (savedClinicalTab === 'reports' || savedClinicalTab === 'patient-uploads' || savedClinicalTab === 'presc') {
            switchTab(savedClinicalTab);
        }

        loadPatientHistory('Prescription', 'prescHistoryList', docObjRaw, 'doctor');
        loadPatientHistory('Report', 'reportHistoryList', docObjRaw, 'doctor');
        loadPatientHistory('All', 'patientUploadsList', docObjRaw, 'patient');

        const fab = document.getElementById('aiFabBtn');
        if (fab) fab.hidden = false;
    } else {
        const fab = document.getElementById('aiFabBtn');
        if (fab) fab.hidden = true;
        let lockTitle = 'Profile Locked';
        let lockMsg = '';
        let badgeText = 'Booking Required';
        let actionButton = '';

        const pinUnlockBox = `
            <div class="lock-pin-box" id="pinUnlockContainer">
                <p class="lock-pin-title"><i class="fas fa-key"></i> In-Clinic Emergency PIN Access</p>
                <p class="lock-emergency-note">If the patient kept records private and is visiting in person, enter their 4–6 digit Privacy PIN.</p>
                <div class="lock-pin-form">
                    <input type="password" id="doctorPinUnlockInput" class="lock-pin-input" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" placeholder="e.g. 787898" aria-label="Patient emergency document PIN" oninput="this.value=this.value.replace(/\\D/g,'').slice(0,6)" onkeydown="if(event.key==='Enter'){event.preventDefault();unlockPatientDocsWithPin('${escapeJsAttr(patientId)}');}">
                    <button type="button" id="doctorPinUnlockBtn" class="list-btn lock-pin-btn" onclick="unlockPatientDocsWithPin('${escapeJsAttr(patientId)}')">Unlock Docs</button>
                </div>
                <p id="doctorPinError" class="lock-pin-error" role="alert" hidden></p>
            </div>`;

        if (lockReason === 'declined') {
            badgeText = 'Appointment Declined';
            lockMsg = 'The latest appointment request was declined. Access to this patient’s profile and documents is revoked until the patient books a new appointment.';
            actionButton = `
                <div class="lock-action-stack">
                    <span class="lock-pill is-warn"><i class="fas fa-ban"></i> ${badgeText}</span>
                    <div id="emergencyAccessContainer" class="lock-emergency-box">
                        <p class="lock-emergency-note">For genuine medical emergencies only:</p>
                        <button class="list-btn lock-angel-btn" onclick="initiateAngelProtocol('${escapeJsAttr(patientId)}')">
                            <i class="fas fa-shield-alt"></i> Request Emergency Access
                        </button>
                    </div>
                </div>`;
        } else if (!appointmentExists) {
            lockMsg = 'No confirmed appointment found. Patient clinical profile and documents remain locked until they book and share access.';
            actionButton = `
                <div class="lock-action-stack">
                    <span class="lock-pill is-warn"><i class="fas fa-exclamation-triangle"></i> ${badgeText}</span>
                    ${pinUnlockBox}
                    <div id="emergencyAccessContainer" class="lock-emergency-box">
                        <p class="lock-emergency-note">For genuine medical emergencies only:</p>
                        <button class="list-btn lock-angel-btn" onclick="initiateAngelProtocol('${escapeJsAttr(patientId)}')">
                            <i class="fas fa-shield-alt"></i> Request Emergency Access
                        </button>
                    </div>
                </div>`;
        } else {
            lockMsg = 'Patient has kept their medical documents private for this appointment.';
            const stdButton = accessRequestPending
                ? `<button class="list-btn lock-pending-btn" disabled><i class="fas fa-clock"></i> Access Request Pending</button>`
                : `<button class="list-btn btn-book" onclick="requestDocAccess('${escapeJsAttr(aptId)}')" style="padding:12px 26px; font-size:0.96rem;"><i class="fas fa-key"></i> Request Access</button>`;
            actionButton = `
                <div class="lock-action-stack">
                    <div>${stdButton}</div>
                    ${pinUnlockBox}
                    <div id="emergencyAccessContainer" class="lock-emergency-box">
                        <p class="lock-emergency-note">For genuine medical emergencies only:</p>
                        <button class="list-btn lock-angel-btn" onclick="initiateAngelProtocol('${escapeJsAttr(patientId)}')">
                            <i class="fas fa-shield-alt"></i> Request Emergency Access
                        </button>
                    </div>
                </div>`;
        }

        html += `
            <div class="access-denied-box">
                <div class="lock-hero-icon"><i class="fas fa-lock"></i></div>
                <h2>${lockTitle}</h2>
                <p class="lock-desc">${lockMsg}</p>
                ${actionButton}
            </div>
        `;
        container.innerHTML = html;
    }
}

function switchTab(tab) {
    document.querySelectorAll('.m-tab-item').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(el => el.style.display = 'none');

    const tabs = document.querySelectorAll('.m-tab-item');
    const quickRxBtn = document.getElementById('clinicalQuickRxBtn');
    let activeTabSlug = 'presc';
    if (tab === 'presc') {
        if (tabs[0]) tabs[0].classList.add('active');
        document.getElementById('tab-presc').style.display = 'block';
        if (quickRxBtn) quickRxBtn.hidden = true;
        activeTabSlug = 'presc';
    } else if (tab === 'reports') {
        if (tabs[1]) tabs[1].classList.add('active');
        document.getElementById('tab-reports').style.display = 'block';
        if (quickRxBtn) quickRxBtn.hidden = false;
        activeTabSlug = 'reports';
    } else {
        if (tabs[2]) tabs[2].classList.add('active');
        document.getElementById('tab-patient-uploads').style.display = 'block';
        if (quickRxBtn) quickRxBtn.hidden = false;
        activeTabSlug = 'patient-uploads';
    }
    if (typeof window.syncUrlState === 'function') {
        window.syncUrlState({ tab: activeTabSlug === 'presc' ? null : activeTabSlug });
    }
}

// Patient history loader
function loadPatientHistory(typeFilter, containerId, fallbackDrDetails, uploadedByFilter) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.innerHTML = '<div style="padding:20px; text-align:center; color:var(--gray);"><i class="fas fa-spinner fa-spin"></i> Fetching records...</div>';

    let url = `${API_BASE}reports.php?action=get&patient_id=${encodeURIComponent(currentViewingPatient.id)}`;
    if (typeFilter !== 'All') url += `&type=${encodeURIComponent(typeFilter)}`;
    if (uploadedByFilter) url += `&uploader=${encodeURIComponent(uploadedByFilter)}`;

    fetch(url)
        .then(res => res.json())
        .then(data => {
            const list = Array.isArray(data) ? data : [];
            doctorRecordsCache[containerId] = {
                data: list,
                typeFilter,
                fallbackDrDetails,
                uploadedByFilter
            };
            updateDoctorRecordCounters();
            renderHistoryList(containerId);
        })
        .catch(err => {
            console.error(err);
            container.innerHTML = 'Error loading records.';
        });
}

function updateDoctorRecordCounters() {
    const map = [
        ['prescHistoryList', ['docViewPrescCount', 'docTabPrescBadge']],
        ['reportHistoryList', ['docViewReportCount', 'docTabReportsBadge']],
        ['patientUploadsList', ['docViewUploadCount', 'docTabUploadsBadge']]
    ];
    map.forEach(([cacheKey, ids]) => {
        if (!doctorRecordsCache[cacheKey]) return;
        const count = doctorRecordsCache[cacheKey].data.length;
        ids.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.textContent = String(count);
        });
    });
}

function openQuickPrescriptionComposer() {
    if (!lastUnlockedPatInfo || !lastUnlockedDocObj) return;
    switchTab('presc');
    renderWritePrescription(
        lastUnlockedPatInfo.name || currentViewingPatient.name,
        lastUnlockedPatInfo.gender || '',
        lastUnlockedPatInfo.age || '',
        lastUnlockedDocObj
    );
}

function clearDoctorRecordsSearch() {
    const inp = document.getElementById('doctorRecordsSearch');
    if (inp) {
        inp.value = '';
        filterDoctorRecords();
        inp.focus();
    }
}

function filterDoctorRecords() {
    const inp = document.getElementById('doctorRecordsSearch');
    const clearBtn = document.getElementById('doctorRecordsClear');
    if (clearBtn) clearBtn.hidden = !(inp && inp.value.trim().length > 0);
    Object.keys(doctorRecordsCache).forEach(renderHistoryList);
}

function renderHistoryList(containerId) {
    const container = document.getElementById(containerId);
    const entry = doctorRecordsCache[containerId];
    if (!container || !entry) return;

    const query = (document.getElementById('doctorRecordsSearch')?.value || '').trim().toLowerCase();
    const { data, typeFilter, fallbackDrDetails } = entry;

    const filtered = !query
        ? data
        : data.filter(d => {
              const hay = [d.doc_category, d.report_type, d.doctor_name, d.formatted_date, d.content]
                  .filter(Boolean)
                  .join(' ')
                  .toLowerCase();
              return hay.includes(query);
          });

    container.innerHTML = '';
    if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state" style="padding:36px; text-align:center; color:var(--gray); border:1px dashed var(--border-color); border-radius:12px;">${
            query ? `No records matching "${escapeHTML(query)}".` : 'No records found.'
        }</div>`;
        return;
    }

    container.innerHTML = filtered
        .map(d => {
            const date = d.formatted_date || (d.timestamp ? new Date(d.timestamp).toLocaleDateString() : 'N/A');
            const displayTitle = d.doc_category || d.report_type || 'Medical Record';
            const docName = d.doctor_name || fallbackDrDetails.name || 'Professional';
            const isRx = d.report_type === 'Prescription';
            const isPatientUpload = d.uploaded_by !== 'doctor';

            let typeClass = 'type-report';
            let icon = 'fa-vial';
            let formatPill = `<span class="doc-format-pill doctor">${d.is_manual == 1 ? 'Clinical Note' : 'Doctor Report'}</span>`;
            if (isPatientUpload) {
                typeClass = 'type-upload';
                icon = 'fa-file-medical';
                formatPill = '<span class="doc-format-pill patient">Patient Upload</span>';
            } else if (isRx) {
                typeClass = 'type-rx';
                icon = 'fa-file-prescription';
                formatPill = `<span class="doc-format-pill rx">${d.is_manual == 1 ? 'Digital Rx' : 'Rx File'}</span>`;
            }

            let storedDocDetails = fallbackDrDetails;
            try {
                if (d.doctor_details) storedDocDetails = JSON.parse(d.doctor_details);
            } catch (_) {}

            let viewAction = '';
            if (d.is_manual == 1) {
                const safeContent = encodeURIComponent(d.content || '');
                const safeDetails = encodeURIComponent(JSON.stringify(storedDocDetails || {}));
                viewAction = `openDocViewer('manual', decodeURIComponent('${escapeJsAttr(safeContent)}'), '${escapeJsAttr(displayTitle)}', '${escapeJsAttr(docName)}', '${escapeJsAttr(currentViewingPatient.name)}', '${escapeJsAttr(date)}', decodeURIComponent('${escapeJsAttr(safeDetails)}'))`;
            } else {
                viewAction = `openDocViewer('file', '${escapeJsAttr(safeUrl(d.file_path))}', '${escapeJsAttr(displayTitle)}', '${escapeJsAttr(docName)}', '${escapeJsAttr(currentViewingPatient.name)}', '${escapeJsAttr(date)}', '')`;
            }

            let privacyHtml = '';
            if (typeFilter === 'Report' && d.id) {
                const isRestricted = d.privacy_level === 'doctors_only';
                const privacyBadge = `<span id="privacy-badge-${escapeHTML(d.id)}" class="privacy-pill ${isRestricted ? 'restricted' : 'public'}">
                    <i class="fas ${isRestricted ? 'fa-user-md' : 'fa-globe'}"></i>
                    ${isRestricted ? 'Doctors Only' : 'Visible to Patient'}
                </span>`;
                privacyHtml = `
                    ${privacyBadge}
                    <div class="menu-container">
                        <button type="button" class="btn-dots" aria-label="Document visibility options" onclick="togglePrivacyMenu(event, ${escapeJsAttr(d.id)})"><i class="fas fa-ellipsis-v"></i></button>
                        <div id="privacy-menu-${escapeHTML(d.id)}" class="privacy-dropdown">
                            <div class="dropdown-header">Document Visibility</div>
                            <div class="dropdown-item" onclick="updateReportPrivacy(${escapeJsAttr(d.id)}, 'all')">
                                <i class="fas fa-globe" style="color:#10B981; width:20px;"></i> Patient &amp; Doctors
                            </div>
                            <div class="dropdown-item" onclick="updateReportPrivacy(${escapeJsAttr(d.id)}, 'doctors_only')">
                                <i class="fas fa-user-md" style="color:#EF4444; width:20px;"></i> Doctors Only
                            </div>
                        </div>
                    </div>`;
            }

            return `
                <div class="list-item doc-record-card ${typeClass}">
                    <div class="doc-record-main">
                        <div class="doc-record-icon"><i class="fas ${icon}"></i></div>
                        <div class="doc-record-details">
                            <div class="doc-title-row">
                                <span class="doc-title-text">${escapeHTML(displayTitle)}</span>
                                ${formatPill}
                            </div>
                            <div class="doc-meta-sub">
                                <span><i class="far fa-calendar-alt"></i> ${escapeHTML(date)}</span>
                                <span><i class="fas ${isPatientUpload ? 'fa-user' : 'fa-user-md'}"></i> ${escapeHTML(isPatientUpload ? 'Patient Upload' : 'Dr. ' + docName)}</span>
                            </div>
                        </div>
                    </div>
                    <div class="doc-record-actions">
                        ${privacyHtml}
                        <button type="button" class="list-btn btn-view" onclick="${viewAction}"><i class="fas fa-eye"></i> View</button>
                    </div>
                </div>`;
        })
        .join('');
}

function insertRxTemplate(snippet) {
    const ta = document.getElementById('rxBody');
    if (!ta) return;
    const prefix = ta.value.trim() ? ta.value.trimEnd() + '\n\n' : '';
    ta.value = prefix + snippet;
    ta.focus();
}

// --- WRITE PRESCRIPTION UI ---
function renderWritePrescription(pName, pGen, pAge, docDetails) {
    tempDoctorDetails = { ...docDetails, pAge: pAge || 'N/A', pGender: pGen || 'N/A' };

    const headerHtml = `
        <div class="rx-header" style="border-bottom: 3px solid #000; padding-bottom: 15px; margin-bottom: 15px; display: flex; flex-wrap: wrap; gap: 20px; justify-content: space-between;">
            <div style="flex: 1; min-width: 200px; text-align: left;">
                <div style="display:flex; align-items:center; gap:5px; margin-bottom:10px;">
                    <svg width="24" height="24" viewBox="0 0 40 40" aria-hidden="true"><path d="M 13 7 A 4 4 0 0 1 17 3 H 22 A 4 4 0 0 1 26 7 V 8.2 C 26 11.3 23.9 13.6 21.1 13.6 A 6.5 6.5 0 1 0 26.4 18.9 Q 26.7 18.5 27.6 18.5 H 33.2 A 3.8 3.8 0 0 1 37 22.3 V 23.2 A 3.8 3.8 0 0 1 33.2 27 H 27 V 33 A 4 4 0 0 1 23 37 H 17 A 4 4 0 0 1 13 33 V 27 H 7 A 4 4 0 0 1 3 23 V 17 A 4 4 0 0 1 7 13 H 13 V 7 Z" fill="#c43b35" /><circle cx="20" cy="20" r="3.1" fill="#258354" /><path d="M 20 20 L 27.5 12.5" fill="none" stroke="#258354" stroke-width="3" stroke-linecap="round" /><path d="M 25.5 10.2 C 25.5 6.5 28.5 3.5 32.2 3.5 H 35.5 A 1.5 1.5 0 0 1 37 5 V 8.3 C 37 12 34 15 30.3 15 H 27 A 1.5 1.5 0 0 1 25.5 13.5 Z" fill="#258354" /></svg>
                    <div style="font-weight:700; font-size:16px; line-height:1;"><span style="color:#EF4444;">MED</span><span style="color:#000;">e</span><span style="color:#22C55E;">LIFE</span></div>
                </div>
                <h3 style="font-size: 1.2rem;">Dr. ${escapeHTML(docDetails.name)}</h3>
                <p style="color: var(--primary); font-weight: 600;">${escapeHTML(docDetails.spec)}</p>
                <p style="color: var(--gray); font-size: 0.85rem;">${escapeHTML(docDetails.deg)}</p>
            </div>
            <div style="text-align: right; min-width: 200px; font-size: 0.85rem; color: #374151;">
                <p><strong>Chamber:</strong><br>${escapeHTML(docDetails.addr)}</p>
                <p><strong>Contact:</strong><br>${escapeHTML(docDetails.phone || '')}</p>
            </div>
        </div>
        <div class="rx-meta">
            <span><strong>Pt:</strong> ${escapeHTML(pName)}</span>
            <span><strong>Age/Gen:</strong> ${escapeHTML(pAge || 'N/A')} / ${escapeHTML(pGen || 'N/A')}</span>
            <span><strong>Date:</strong> ${new Date().toLocaleDateString()}</span>
        </div>`;

    document.getElementById('tab-presc').innerHTML = `
        <div class="rx-paper">
            ${headerHtml}
            <div class="rx-template-bar">
                <span class="rx-template-label">Quick inserts:</span>
                <button type="button" class="rx-chip" onclick="insertRxTemplate('1. Tab. Paracetamol 500mg — 1+0+1 after food for 5 days (PRN fever)')">+ Fever / Analgesic</button>
                <button type="button" class="rx-chip" onclick="insertRxTemplate('Diagnosis:\\n- \\n\\nAdvice:\\n- Adequate hydration and follow-up after 7 days with CBC report')">+ Clinical Advice</button>
                <button type="button" class="rx-chip" onclick="document.getElementById('rxBody').value=''">Clear</button>
            </div>
            <textarea id="rxBody" class="rx-input" placeholder="Rx: \n\n1. Medicine Name - Dosage - Duration..."></textarea>
            <div style="margin-top:20px; display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap;">
                <button type="button" class="list-btn btn-outline-soft" onclick="loadPatientProfile()">Cancel</button>
                <button type="button" class="list-btn btn-book" onclick="saveWrittenPrescription()"><i class="fas fa-check"></i> Save Prescription</button>
            </div>
        </div>`;
}

function saveWrittenPrescription() {
    const content = document.getElementById('rxBody').value;
    if (!content) { showToast("Prescription is empty"); return; }

    const fd = new FormData();
    fd.append('action', 'manual');
    fd.append('patientId', currentViewingPatient.id);
    fd.append('doctorId', currentUserData.uid);
    fd.append('doctorName', currentUserData.name);
    fd.append('content', content);
    fd.append('doctorDetails', JSON.stringify(tempDoctorDetails));

    fetch(`${API_BASE}reports.php`, { method: 'POST', body: fd })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'success') {
            showToast("Prescription Saved");
            loadPatientProfile();
        } else {
            showToast("Error saving");
        }
    });
}

function toggleDoctorOtherCategory(selectEl) {
    const field = document.getElementById('doctorOtherCategoryField');
    if (!field) return;
    if (selectEl.value === 'Other') {
        field.style.display = 'block';
        document.getElementById('doctorOtherReportType')?.focus();
    } else {
        field.style.display = 'none';
    }
}

// --- UPLOAD LOGIC ---
function triggerUpload(type) {
    if (type === 'Report') {
        const selector = document.getElementById('reportCategorySelect');
        if (selector && selector.value === 'Other') {
            const customVal = (document.getElementById('doctorOtherReportType')?.value || '').trim();
            if (!customVal) {
                showToast('Please specify the document type.');
                document.getElementById('doctorOtherReportType')?.focus();
                return;
            }
        }
    }
    document.getElementById('uploadType').value = type;
    document.getElementById('docUploadInput').click();
}

function handleDocUpload(input) {
    const type = document.getElementById('uploadType').value;
    let category = type;

    if (type === 'Report') {
        const selector = document.getElementById('reportCategorySelect');
        if (selector) {
            category = selector.value;
            if (category === 'Other') {
                const customVal = (document.getElementById('doctorOtherReportType')?.value || '').trim();
                category = customVal || 'Other';
            }
        }
    }

    if (input.files && input.files[0]) {
        const fd = new FormData();
        fd.append('action', 'upload');
        fd.append('file', input.files[0]);
        fd.append('patientId', currentViewingPatient.id);
        fd.append('doctorId', currentUserData.uid);
        fd.append('doctorName', currentUserData.name);
        fd.append('reportType', type);
        fd.append('docCategory', category);
        fd.append('uploadedBy', 'doctor');

        fetch(`${API_BASE}reports.php`, { method: 'POST', body: fd })
        .then(res => res.json())
        .then(data => {
            input.value = '';
            if (data.status === 'success') {
                showToast("Uploaded Successfully");
                loadPatientProfile();
            } else {
                showToast("Error: " + (data.message || "Upload Failed"));
            }
        })
        .catch(err => {
            console.error(err);
            input.value = '';
            showToast("Network Error during upload");
        });
    }
}

// --- ACCESS REQUEST ---
function requestDocAccess(aptId) {
    const fd = new FormData();
    fd.append('action', 'request_access');
    fd.append('id', aptId);

    fetch(`${API_BASE}appointments.php`, { method: 'POST', body: fd })
    .then(() => { showToast("Request sent"); loadPatientProfile(); });
}

async function unlockPatientDocsWithPin(patId) {
    const input = document.getElementById('doctorPinUnlockInput');
    const btn = document.getElementById('doctorPinUnlockBtn');
    const errEl = document.getElementById('doctorPinError');
    if (!input || !btn) return;

    const pin = (input.value || '').trim();
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (!/^\d{4,6}$/.test(pin)) {
        if (errEl) {
            errEl.textContent = 'Enter a valid 4 to 6 digit numeric PIN (e.g. 787898).';
            errEl.hidden = false;
        }
        input.focus();
        return;
    }

    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = 'Verifying...';

    try {
        const fd = new FormData();
        fd.append('action', 'unlock_with_pin');
        fd.append('patient_id', patId);
        fd.append('pin', pin);
        const res = await fetch(`${API_BASE}users.php`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') {
            throw new Error((data && data.message) || 'Could not verify PIN.');
        }
        showToast('Documents unlocked via Patient PIN');
        loadPatientProfile();
    } catch (err) {
        if (errEl) {
            errEl.textContent = (err && err.message) || 'Could not verify PIN.';
            errEl.hidden = false;
        }
        btn.disabled = false;
        btn.textContent = prevText;
    }
}

function revokeActiveViewerBlob() {
    if (activeViewerBlobUrl) {
        URL.revokeObjectURL(activeViewerBlobUrl);
        activeViewerBlobUrl = null;
    }
    if (activePdfDoc && typeof activePdfDoc.destroy === 'function') {
        activePdfDoc.destroy().catch(() => {});
    }
    activePdfDoc = null;
}

async function renderPdfPagesIntoContainer(pdfDoc, canvasHost, zoomScale) {
    canvasHost.innerHTML = '';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale: zoomScale });
        const pageCard = document.createElement('div');
        pageCard.className = 'viewer-pdf-page-card';
        const pageBadge = document.createElement('span');
        pageBadge.className = 'viewer-pdf-page-num';
        pageBadge.textContent = `Page ${pageNum} of ${pdfDoc.numPages}`;

        const canvas = document.createElement('canvas');
        canvas.className = 'viewer-pdf-canvas';
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = Math.floor(viewport.width) + 'px';
        canvas.style.maxWidth = '100%';
        canvas.style.height = 'auto';

        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport }).promise;

        pageCard.append(pageBadge, canvas);
        canvasHost.append(pageCard);
    }
}

function adjustViewerZoom(delta) {
    if (activePdfDoc) {
        activePdfZoom = Math.min(2.2, Math.max(0.75, +(activePdfZoom + delta).toFixed(2)));
        const host = document.getElementById('viewerPdfPages');
        const label = document.getElementById('viewerZoomLabel');
        if (label) label.textContent = Math.round((activePdfZoom / 1.2) * 100) + '%';
        if (host) renderPdfPagesIntoContainer(activePdfDoc, host, activePdfZoom);
        return;
    }
    const img = document.getElementById('viewerInlineImage');
    if (img) {
        activeImgZoom = delta === 0 ? 1 : Math.min(2.4, Math.max(0.6, +(activeImgZoom + delta).toFixed(2)));
        img.style.width = Math.round(activeImgZoom * 100) + '%';
        img.style.maxWidth = activeImgZoom > 1 ? 'none' : '100%';
        const label = document.getElementById('viewerZoomLabel');
        if (label) label.textContent = Math.round(activeImgZoom * 100) + '%';
    }
}

// --- IN-SYSTEM DOCUMENT VIEWER ---
async function openDocViewer(type, content, title, docName, patName, dateStr, drDetails) {
    const viewerModal = document.getElementById('documentViewerModal');
    const viewerContent = document.getElementById('docViewerContent');
    revokeActiveViewerBlob();
    activePdfZoom = 1.2;
    activeImgZoom = 1;

    const statusBar = `
        <div class="viewer-topbar no-print">
            <div id="blockchain-status" class="viewer-auth-pill">
                <i id="blockchain-icon" class="fas fa-spinner fa-spin" style="color:var(--primary);"></i>
                <span id="blockchain-text">Opening protected record...</span>
            </div>
            <div class="viewer-toolbar-controls" id="viewerToolbarControls"></div>
        </div>
    `;

    if (type === 'manual') {
        if (typeof drDetails === 'string') {
            try { drDetails = JSON.parse(drDetails); } catch (e) { drDetails = {}; }
        }
        drDetails = drDetails || {};
        let dTime = drDetails.time || '';
        if (dTime.includes('|')) dTime = dTime.split('|').map(t => escapeHTML(t.trim())).join('<br>');
        else dTime = escapeHTML(dTime);

        const html = statusBar + `
            <div class="rx-paper" style="border: none; box-shadow: none; padding: 10px; margin: 0 auto; background: white; opacity: 0.5; transition: opacity 0.35s ease;" id="doc-main-content">
                <div style="display: flex; flex-wrap: wrap; justify-content: space-between; border-bottom: 2px solid #000; padding-bottom: 15px; margin-bottom: 20px;">
                    <div style="flex: 1; min-width: 250px; margin-bottom: 15px;">
                        <div style="display:flex; align-items:center; gap:8px; margin-bottom:15px;">
                            <svg width="24" height="24" viewBox="0 0 40 40" aria-hidden="true"><path d="M 13 7 A 4 4 0 0 1 17 3 H 22 A 4 4 0 0 1 26 7 V 8.2 C 26 11.3 23.9 13.6 21.1 13.6 A 6.5 6.5 0 1 0 26.4 18.9 Q 26.7 18.5 27.6 18.5 H 33.2 A 3.8 3.8 0 0 1 37 22.3 V 23.2 A 3.8 3.8 0 0 1 33.2 27 H 27 V 33 A 4 4 0 0 1 23 37 H 17 A 4 4 0 0 1 13 33 V 27 H 7 A 4 4 0 0 1 3 23 V 17 A 4 4 0 0 1 7 13 H 13 V 7 Z" fill="#c43b35" /><circle cx="20" cy="20" r="3.1" fill="#258354" /><path d="M 20 20 L 27.5 12.5" fill="none" stroke="#258354" stroke-width="3" stroke-linecap="round" /><path d="M 25.5 10.2 C 25.5 6.5 28.5 3.5 32.2 3.5 H 35.5 A 1.5 1.5 0 0 1 37 5 V 8.3 C 37 12 34 15 30.3 15 H 27 A 1.5 1.5 0 0 1 25.5 13.5 Z" fill="#258354" /></svg>
                            <div style="font-family: 'Poppins', sans-serif; font-size: 18px; font-weight: 700; line-height: 1;"><span style="color: #EF4444;">MED</span><span style="color: #000;">e</span><span style="color: #22C55E;">LIFE</span></div>
                        </div>
                        <h2 style="font-size: 1.6rem; margin: 0; color: #111;">Dr. ${escapeHTML(docName)}</h2>
                        <p style="color: #EF4444; font-weight: 600; font-size: 0.95rem; margin-top: 2px;">${escapeHTML(drDetails.specialist || drDetails.spec || '')}</p>
                        <p style="color: #6B7280; font-size: 0.85rem;">${escapeHTML(drDetails.degrees || drDetails.deg || '')}</p>
                    </div>
                    <div style="text-align: right; min-width: 200px; font-size: 0.85rem; color: #374151;">
                        <p style="margin-bottom: 8px;"><strong>Chamber:</strong><br>${escapeHTML(drDetails.address || drDetails.addr || '')}</p>
                        ${dTime ? `<p style="margin-bottom: 8px;"><strong>Schedule:</strong><br>${dTime}</p>` : ''}
                        <p style="margin-top: 8px;"><strong>Contact:</strong><br>${escapeHTML(drDetails.phone || '')}</p>
                    </div>
                </div>

                <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #E5E7EB; padding-bottom: 15px; margin-bottom: 25px; font-size: 0.95rem; color: #374151;">
                    <div><span style="font-weight: 700; color: #111;">Patient: ${escapeHTML(patName)}</span><br>
                        ${drDetails.pAge ? `<span style="font-size: 0.9rem; color: #4B5563;">Age: ${escapeHTML(drDetails.pAge)} • Gender: ${escapeHTML(drDetails.pGender || 'N/A')}</span>` : ''}
                    </div>
                    <div style="text-align: right;"><span style="font-weight: 700;">Date: ${escapeHTML(dateStr)}</span></div>
                </div>

                <div class="rx-body-bg" style="background: #FAFAFA; padding: 30px; border-radius: 8px; border: 1px dashed #E5E7EB; min-height: 360px; position: relative;">
                    <span style="font-family: 'Times New Roman', serif; font-style: italic; font-weight: bold; font-size: 2.5rem; color: #333; position: absolute; top: 20px; left: 20px;">Rx</span>
                    <div style="margin-top: 60px; white-space: pre-wrap; font-family: 'Poppins', sans-serif; font-size: 1rem; line-height: 1.8; color: #1F2937;">${escapeHTML(content)}</div>
                </div>

                <div class="rx-footer" style="margin-top: 40px; display: flex; justify-content: space-between; align-items: flex-end; page-break-inside: avoid;">
                    <small style="color: #9CA3AF;">Generated digitally via MEDeLIFE</small>
                    <div style="text-align: center;">
                        <div style="font-family: 'Cursive', serif; font-size: 1.5rem; color: #EF4444; opacity: 0.7;">Signed</div>
                        <div style="border-top: 1px solid #333; width: 150px; margin-top: 5px;"></div>
                        <small style="font-weight: 600;">Dr. ${escapeHTML(docName)}</small>
                    </div>
                </div>
            </div>
            <div class="no-print" style="margin-top: 18px; text-align: right; border-top: 1px solid var(--border-color); padding-top: 14px;">
                <button type="button" class="list-btn btn-book" onclick="window.print()"><i class="fas fa-print"></i> Print Prescription</button>
            </div>`;

        viewerContent.innerHTML = html;
        viewerModal.classList.add('active');
        setTimeout(() => {
            const statusBox = document.getElementById('blockchain-status');
            const icon = document.getElementById('blockchain-icon');
            const text = document.getElementById('blockchain-text');
            const docContent = document.getElementById('doc-main-content');
            if (statusBox) {
                statusBox.classList.add('is-authorized');
                icon.className = 'fas fa-shield-alt';
                text.innerText = 'In-system clinical record · Verified';
                if (docContent) docContent.style.opacity = '1';
            }
        }, 120);
        return;
    }

    const protectedUrl = safeUrl(content, '#');
    viewerContent.innerHTML = statusBar + `
        <div class="viewer-file-card" id="doc-main-content">
            <div class="viewer-file-head">
                <div>
                    <h3>${escapeHTML(title)}</h3>
                    <p class="viewer-file-sub">${escapeHTML(docName ? 'Dr. ' + docName : '')}${dateStr ? ' · ' + escapeHTML(dateStr) : ''}</p>
                </div>
            </div>
            <div id="viewerInlineStage" class="viewer-inline-stage">
                <div class="viewer-loading-state"><i class="fas fa-circle-notch fa-spin"></i> Decrypting document for in-system preview…</div>
            </div>
        </div>`;
    viewerModal.classList.add('active');

    const statusBox = document.getElementById('blockchain-status');
    const icon = document.getElementById('blockchain-icon');
    const text = document.getElementById('blockchain-text');
    const stage = document.getElementById('viewerInlineStage');
    const toolbar = document.getElementById('viewerToolbarControls');

    if (protectedUrl === '#') {
        if (stage) stage.innerHTML = `<p class="viewer-error-msg">Document path is unavailable.</p>`;
        return;
    }

    try {
        const inlineUrl = protectedUrl + (protectedUrl.includes('?') ? '&' : '?') + 'inline=1';
        const res = await fetch(inlineUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error('Unable to load protected file.');
        const blob = await res.blob();
        if (!viewerModal.classList.contains('active')) return;

        const mime = (res.headers.get('Content-Type') || blob.type || '').toLowerCase();
        if (statusBox && icon && text) {
            statusBox.classList.add('is-authorized');
            icon.className = 'fas fa-shield-alt';
            text.innerText = 'In-system decrypted preview';
        }

        if (mime.startsWith('image/')) {
            activeViewerBlobUrl = URL.createObjectURL(blob);
            if (toolbar) {
                toolbar.innerHTML = `
                    <button type="button" class="viewer-ctrl-btn" onclick="adjustViewerZoom(-0.2)" aria-label="Zoom out"><i class="fas fa-search-minus"></i></button>
                    <span id="viewerZoomLabel" class="viewer-zoom-label">100%</span>
                    <button type="button" class="viewer-ctrl-btn" onclick="adjustViewerZoom(0.2)" aria-label="Zoom in"><i class="fas fa-search-plus"></i></button>
                    <button type="button" class="viewer-ctrl-btn" onclick="adjustViewerZoom(0)" title="Reset zoom">Fit</button>
                `;
            }
            stage.innerHTML = `<div class="viewer-image-scroll"><img id="viewerInlineImage" src="${activeViewerBlobUrl}" alt="${escapeHTML(title)}" class="viewer-image-preview"></div>`;
        } else if (mime.includes('pdf') || /\.pdf(\.enc)?(\?|$)/i.test(protectedUrl)) {
            const pdfLib = window.pdfjsLib;
            if (!pdfLib) {
                throw new Error('PDF viewer engine is still loading. Try again in a moment.');
            }
            pdfLib.GlobalWorkerOptions.workerSrc = 'js/vendor/pdf.worker.min.js';
            const buffer = await blob.arrayBuffer();
            let pdfDoc;
            try {
                pdfDoc = await pdfLib.getDocument({ data: buffer }).promise;
            } catch (_) {
                pdfDoc = await pdfLib.getDocument({ data: buffer.slice(0), disableWorker: true }).promise;
            }
            if (!viewerModal.classList.contains('active')) {
                pdfDoc.destroy().catch(() => {});
                return;
            }
            activePdfDoc = pdfDoc;
            if (toolbar) {
                toolbar.innerHTML = `
                    <span class="viewer-page-count">${pdfDoc.numPages} ${pdfDoc.numPages === 1 ? 'page' : 'pages'}</span>
                    <button type="button" class="viewer-ctrl-btn" onclick="adjustViewerZoom(-0.2)" aria-label="Zoom out"><i class="fas fa-search-minus"></i></button>
                    <span id="viewerZoomLabel" class="viewer-zoom-label">100%</span>
                    <button type="button" class="viewer-ctrl-btn" onclick="adjustViewerZoom(0.2)" aria-label="Zoom in"><i class="fas fa-search-plus"></i></button>
                `;
            }
            stage.innerHTML = `<div id="viewerPdfPages" class="viewer-pdf-pages"></div>`;
            await renderPdfPagesIntoContainer(pdfDoc, document.getElementById('viewerPdfPages'), activePdfZoom);
        } else {
            stage.innerHTML = `<p class="viewer-error-msg">Inline preview is available for PDF, JPG, PNG, and WebP clinical documents.</p>`;
        }
    } catch (err) {
        if (statusBox && icon && text) {
            icon.className = 'fas fa-exclamation-triangle';
            icon.style.color = '#DC2626';
            text.innerText = 'Unable to preview document';
        }
        if (stage) {
            stage.innerHTML = `<p class="viewer-error-msg">${escapeHTML(err?.message || 'Unable to render this document inside the viewer.')}</p>`;
        }
    }
}

// --- AI SMART SUMMARY STUDIO ---
const aiOverviewState = {
    mode: 'clinical_brief',
    indexedIds: new Set(),
    customSelectionActive: false,
    selectedIds: new Set(),
    savedJobs: [],
    lastResponse: null
};

function getAllCachedDoctorRecords() {
    const seen = new Map();
    Object.values(doctorRecordsCache).forEach(entry => {
        (entry?.data || []).forEach(r => {
            const id = Number(r?.id || 0);
            if (id > 0 && !seen.has(id)) {
                seen.set(id, r);
            }
        });
    });
    return Array.from(seen.values()).sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
}

function getRecordsMatchingAiFilters() {
    const sourceFilter = document.getElementById('aiSourceFilter')?.value || 'all';
    const dateRange = document.getElementById('aiDateRangeFilter')?.value || 'all';
    const daysMap = { '30d': 30, '90d': 90, '180d': 180, '365d': 365 };
    const days = daysMap[dateRange] || 0;
    const cutoffMs = days > 0 ? Date.now() - days * 86400000 : 0;

    return getAllCachedDoctorRecords().filter(r => {
        const type = String(r.report_type || '').toLowerCase();
        const uploader = String(r.uploaded_by || '').toLowerCase();
        if (sourceFilter === 'prescriptions' && (type !== 'prescription' || uploader !== 'doctor')) return false;
        if (sourceFilter === 'reports' && (type !== 'report' || uploader !== 'doctor')) return false;
        if (sourceFilter === 'uploads' && uploader !== 'patient') return false;
        if (cutoffMs > 0 && r.timestamp) {
            const ts = Date.parse(String(r.timestamp).replace(' ', 'T'));
            if (!Number.isNaN(ts) && ts < cutoffMs) return false;
        }
        return true;
    }).slice(0, 25);
}

function syncAiSelectedIdsFromFilters() {
    aiOverviewState.customSelectionActive = false;
    aiOverviewState.selectedIds = new Set(getRecordsMatchingAiFilters().map(r => Number(r.id)));
    renderAiDocPicker();
}

function renderAiDocPicker() {
    const listEl = document.getElementById('aiDocPickerList');
    const countEl = document.getElementById('aiSelectedDocsCount');
    const records = getAllCachedDoctorRecords();

    if (!aiOverviewState.customSelectionActive) {
        aiOverviewState.selectedIds = new Set(getRecordsMatchingAiFilters().map(r => Number(r.id)));
    }
    if (countEl) countEl.textContent = String(aiOverviewState.selectedIds.size);
    if (!listEl) return;

    if (!records.length) {
        listEl.innerHTML = '<div class="ai-doc-picker-empty">No clinical records loaded yet.</div>';
        return;
    }

    listEl.innerHTML = records.map(r => {
        const rid = Number(r.id);
        const checked = aiOverviewState.selectedIds.has(rid) ? 'checked' : '';
        const title = r.doc_category || r.report_type || 'Medical Record';
        const dateStr = r.formatted_date || String(r.timestamp || '').slice(0, 10);
        const srcTag = r.uploaded_by === 'patient' ? 'Upload' : (r.report_type === 'Prescription' ? 'Rx' : 'Report');
        const isIndexed = aiOverviewState.indexedIds.has(rid);
        return `
            <label class="ai-doc-pick-item">
                <input type="checkbox" ${checked} onchange="toggleAiDocItem(${rid}, this.checked)">
                <span class="ai-doc-pick-tag">${escapeHTML(srcTag)}</span>
                <span class="ai-doc-pick-title">${escapeHTML(title)}</span>
                <span class="ai-doc-pick-date">${escapeHTML(dateStr)}</span>
                ${isIndexed ? '<span class="ai-doc-indexed-pill" title="Analyzed & saved (0 file tokens on reuse)"><i class="fas fa-check"></i> Saved digest</span>' : ''}
            </label>`;
    }).join('');
}

function toggleAiDocPicker() {
    const box = document.getElementById('aiDocPickerBox');
    if (!box) return;
    box.hidden = !box.hidden;
    if (!box.hidden) renderAiDocPicker();
}

function toggleAiDocItem(reportId, checked) {
    aiOverviewState.customSelectionActive = true;
    if (checked) aiOverviewState.selectedIds.add(Number(reportId));
    else aiOverviewState.selectedIds.delete(Number(reportId));
    const countEl = document.getElementById('aiSelectedDocsCount');
    if (countEl) countEl.textContent = String(aiOverviewState.selectedIds.size);
}

function selectAllAiDocs(selectAll) {
    aiOverviewState.customSelectionActive = true;
    aiOverviewState.selectedIds = selectAll
        ? new Set(getAllCachedDoctorRecords().slice(0, 25).map(r => Number(r.id)))
        : new Set();
    renderAiDocPicker();
}

function resetAiDocSelectionToFilter() {
    syncAiSelectedIdsFromFilters();
}

function onAiFilterChanged() {
    syncAiSelectedIdsFromFilters();
}

function setAiMode(mode) {
    aiOverviewState.mode = mode || 'clinical_brief';
    document.querySelectorAll('#aiModePills .ai-mode-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.mode === aiOverviewState.mode);
    });
    if (aiOverviewState.mode === 'custom') {
        document.getElementById('aiCustomPromptInput')?.focus();
    }
}

function applyAiPromptPreset(mode, promptText) {
    setAiMode(mode);
    const input = document.getElementById('aiCustomPromptInput');
    if (input) input.value = promptText;
    runCustomizedAiOverview(false);
}

function renderAiSavedJobs() {
    const wrap = document.getElementById('aiSavedJobsWrap');
    if (!wrap) return;
    const jobs = Array.isArray(aiOverviewState.savedJobs) ? aiOverviewState.savedJobs : [];
    if (!jobs.length) {
        wrap.hidden = true;
        wrap.replaceChildren();
        return;
    }

    wrap.hidden = false;
    wrap.replaceChildren();
    const label = document.createElement('span');
    label.className = 'ai-saved-jobs-label';
    label.innerHTML = '<i class="fas fa-database"></i> Saved jobs (0 tokens):';
    wrap.appendChild(label);

    jobs.slice(0, 5).forEach(job => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ai-saved-job-chip';
        if (aiOverviewState.lastResponse?.scope_hash === job.scope_hash) {
            btn.classList.add('is-active');
        }
        btn.textContent = `${job.mode_label} (${job.doc_count})`;
        btn.title = `Saved ${String(job.last_used_at || job.created_at || '').slice(0, 16)} · Reused ${job.hit_count || 0}x`;
        btn.onclick = () => loadSavedAiJob(job.scope_hash);
        wrap.appendChild(btn);
    });
}

function loadSavedAiJob(scopeHash) {
    runCustomizedAiOverview(false, scopeHash);
}

function openRecordFromAiHighlight(reportId) {
    const rec = getAllCachedDoctorRecords().find(r => Number(r.id) === Number(reportId));
    if (!rec) {
        showToast('Open the record tab to view this file.');
        return;
    }
    const displayTitle = rec.doc_category || rec.report_type || 'Medical Record';
    if (rec.is_manual == 1) {
        viewManualPrescription(rec.content, rec.formatted_date || 'N/A', rec.doctor_details || lastUnlockedDocObj || {});
    } else {
        openDocViewer(rec.file_path, displayTitle, rec.formatted_date || 'N/A', rec.doctor_name || '');
    }
}

function formatAiPlainCopyText(overview) {
    if (!overview) return '';
    const lines = [overview.headline || 'Record overview by AI', ''];
    if (overview.summary) lines.push(overview.summary, '');
    if (overview.custom_answer) lines.push('Focused Answer:', overview.custom_answer, '');
    if (overview.key_flags?.length) {
        lines.push('Key Clinical Flags:');
        overview.key_flags.forEach(f => lines.push(`- ${f}`));
        lines.push('');
    }
    if (overview.medications?.length) {
        lines.push('Medications & Prescriptions:');
        overview.medications.forEach(m => lines.push(`- ${m}`));
        lines.push('');
    }
    if (overview.labs_and_vitals?.length) {
        lines.push('Labs, Vitals & Test Findings:');
        overview.labs_and_vitals.forEach(lv => {
            lines.push(`- ${lv.name}: ${lv.value}${lv.status ? ` [${lv.status}]` : ''}${lv.date ? ` (${lv.date})` : ''}`);
        });
        lines.push('');
    }
    if (overview.document_highlights?.length) {
        lines.push('Documents Reviewed:');
        overview.document_highlights.forEach(d => lines.push(`- [${d.date}] ${d.title}: ${d.finding}`));
        lines.push('');
    }
    if (overview.follow_ups?.length) {
        lines.push('Verification & Follow-ups:');
        overview.follow_ups.forEach(u => lines.push(`- ${u}`));
    }
    return lines.join('\n').trim();
}

function copyAiOverviewText() {
    const txt = formatAiPlainCopyText(aiOverviewState.lastResponse?.overview)
        || aiOverviewState.lastResponse?.candidates?.[0]?.content?.parts?.[0]?.text
        || '';
    if (!txt) return;
    navigator.clipboard?.writeText(txt).then(() => {
        showToast('Clinical overview copied to clipboard.');
    }).catch(() => {
        showToast('Unable to copy automatically.');
    });
}

function renderAiOverviewResult(data) {
    const contentDiv = document.getElementById('aiSummaryContent');
    if (!contentDiv) return;

    aiOverviewState.lastResponse = data;
    if (Array.isArray(data.indexed_report_ids)) {
        aiOverviewState.indexedIds = new Set(data.indexed_report_ids.map(Number));
        renderAiDocPicker();
    }
    if (Array.isArray(data.saved_jobs)) {
        aiOverviewState.savedJobs = data.saved_jobs;
        renderAiSavedJobs();
    }

    const overview = data.overview;
    if (!overview) {
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text || 'No overview available.';
        contentDiv.innerHTML = `<div class="ai-fade-in" style="white-space: pre-wrap;">${escapeHTML(text)}</div>`;
        return;
    }

    const stats = data.stats || {};
    const totalDocs = Number(stats.total_docs || 0);
    const reused = Number(stats.reused_extracts || 0);
    const newly = Number(stats.newly_extracted || 0);

    const statusBadge = data.cached
        ? `<span class="ai-cache-badge is-hit"><i class="fas fa-bolt"></i> Saved Overview · 0 AI tokens used</span>`
        : `<span class="ai-cache-badge is-fresh"><i class="fas fa-wand-magic-sparkles"></i> Generated · ${totalDocs} doc${totalDocs === 1 ? '' : 's'}${reused > 0 ? ` (${reused} cached digest${reused === 1 ? '' : 's'} reused)` : ''}${newly > 0 ? ` · ${newly} file${newly === 1 ? '' : 's'} analyzed & saved` : ''}</span>`;

    const flagsHtml = (overview.key_flags || []).length
        ? `<div class="ai-sec-card is-alert">
                <h4><i class="fas fa-exclamation-triangle"></i> Key Clinical Flags</h4>
                <ul class="ai-sec-list">${overview.key_flags.map(f => `<li>${escapeHTML(f)}</li>`).join('')}</ul>
           </div>`
        : '';

    const customHtml = overview.custom_answer
        ? `<div class="ai-sec-card is-custom">
                <h4><i class="fas fa-comment-medical"></i> Focused Answer</h4>
                <div class="ai-sec-text" style="white-space:pre-line;">${escapeHTML(overview.custom_answer)}</div>
           </div>`
        : '';

    const medsHtml = (overview.medications || []).length
        ? `<div class="ai-sec-card">
                <h4><i class="fas fa-pills"></i> Medications &amp; Prescriptions</h4>
                <ul class="ai-sec-list">${overview.medications.map(m => `<li>${escapeHTML(m)}</li>`).join('')}</ul>
           </div>`
        : '';

    const labsHtml = (overview.labs_and_vitals || []).length
        ? `<div class="ai-sec-card">
                <h4><i class="fas fa-vials"></i> Labs, Vitals &amp; Test Findings</h4>
                <div class="ai-lab-grid">
                    ${overview.labs_and_vitals.map(lv => {
                        const st = String(lv.status || 'recorded').toLowerCase();
                        const stClass = /high|low|abnormal|critical|positive|elevated/.test(st) ? 'is-abnormal' : (/normal/.test(st) ? 'is-normal' : '');
                        return `<div class="ai-lab-item">
                            <div class="ai-lab-top">
                                <strong>${escapeHTML(lv.name || 'Test')}</strong>
                                <span class="ai-lab-status ${stClass}">${escapeHTML(lv.status || 'recorded')}</span>
                            </div>
                            <div class="ai-lab-val">${escapeHTML(lv.value || '')}</div>
                            ${lv.date ? `<div class="ai-lab-date">${escapeHTML(lv.date)}</div>` : ''}
                        </div>`;
                    }).join('')}
                </div>
           </div>`
        : '';

    const docsHtml = (overview.document_highlights || []).length
        ? `<div class="ai-sec-card">
                <h4><i class="fas fa-folder-open"></i> Source Documents (${overview.document_highlights.length})</h4>
                <div class="ai-doc-highlights">
                    ${overview.document_highlights.map(dh => `
                        <div class="ai-doc-hi-row">
                            <div class="ai-doc-hi-meta">
                                <span class="ai-doc-hi-date">${escapeHTML(dh.date || '')}</span>
                                <strong>${escapeHTML(dh.title || 'Record')}</strong>
                                ${dh.report_id ? `<button type="button" class="ai-doc-open-btn" onclick="openRecordFromAiHighlight(${Number(dh.report_id)})">View</button>` : ''}
                            </div>
                            <p>${escapeHTML(dh.finding || '')}</p>
                        </div>`).join('')}
                </div>
           </div>`
        : '';

    const followUpsHtml = (overview.follow_ups || []).length
        ? `<div class="ai-sec-card">
                <h4><i class="fas fa-clipboard-check"></i> Verification &amp; Follow-ups</h4>
                <ul class="ai-sec-list">${overview.follow_ups.map(u => `<li>${escapeHTML(u)}</li>`).join('')}</ul>
           </div>`
        : '';

    contentDiv.innerHTML = `
        <div class="ai-fade-in ai-structured-wrap">
            <div class="ai-status-bar">
                ${statusBadge}
                <div class="ai-status-actions">
                    <button type="button" class="ai-mini-action" onclick="copyAiOverviewText()"><i class="far fa-copy"></i> Copy</button>
                    <button type="button" class="ai-mini-action" onclick="runCustomizedAiOverview(true)"><i class="fas fa-sync-alt"></i> Regenerate</button>
                </div>
            </div>
            <div class="ai-sec-card is-summary">
                <h4>${escapeHTML(overview.headline || 'Clinical Overview')}</h4>
                <p class="ai-sec-text">${escapeHTML(overview.summary || '')}</p>
            </div>
            ${customHtml}
            ${flagsHtml}
            ${medsHtml}
            ${labsHtml}
            ${docsHtml}
            ${followUpsHtml}
        </div>`;
}

function generateSmartSummary() {
    if (!currentViewingPatient || !currentViewingPatient.id) {
        showToast("Error: No valid patient context.");
        return;
    }

    const modal = document.getElementById('aiModal');
    const contentDiv = document.getElementById('aiSummaryContent');
    if (!modal || !contentDiv) return;

    const subtitleEl = document.getElementById('aiModalSubtitle');
    if (subtitleEl) {
        subtitleEl.textContent = `${currentViewingPatient.name || 'Patient'} · Customize clinical focus or select specific records; saved analyses load instantly.`;
    }

    syncAiSelectedIdsFromFilters();
    modal.classList.add('active');

    contentDiv.innerHTML = `
        <div class="ai-loading-container">
            <i class="fas fa-brain ai-brain-icon"></i>
            <p class="ai-loading-text">Checking saved overviews...</p>
            <div class="ai-loading-bar"></div>
        </div>
    `;

    const payload = {
        patientId: currentViewingPatient.id,
        mode: aiOverviewState.mode,
        sourceFilter: document.getElementById('aiSourceFilter')?.value || 'all',
        dateRange: document.getElementById('aiDateRangeFilter')?.value || 'all',
        customPrompt: (document.getElementById('aiCustomPromptInput')?.value || '').trim(),
        checkOnly: true
    };
    if (aiOverviewState.customSelectionActive) {
        payload.reportIds = Array.from(aiOverviewState.selectedIds);
    }

    fetch(`${API_BASE}ai_summary.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    })
    .then(async res => {
        const data = await res.json().catch(() => null);
        if (!data || (!res.ok && data.status !== 'error')) {
            throw new Error('Unable to check overview status.');
        }
        return data;
    })
    .then(data => {
        if (data.status === 'error') {
            contentDiv.innerHTML = `<p style="color:#EF4444; text-align:center;">${escapeHTML(data.message || 'Unable to load AI overview.')}</p>`;
            return;
        }
        if (Array.isArray(data.indexed_report_ids)) {
            aiOverviewState.indexedIds = new Set(data.indexed_report_ids.map(Number));
            renderAiDocPicker();
        }
        if (Array.isArray(data.saved_jobs)) {
            aiOverviewState.savedJobs = data.saved_jobs;
            renderAiSavedJobs();
        }
        if (data.cached && data.overview) {
            renderAiOverviewResult(data);
            return;
        }
        const total = getAllCachedDoctorRecords().length;
        contentDiv.innerHTML = `
            <div class="ai-ready-card">
                <i class="fas fa-sliders-h"></i>
                <h4>Ready to analyze ${total} shared record${total === 1 ? '' : 's'}</h4>
                <p>Pick a focus mode, filter or select exact documents above, or enter a clinical question—then click <strong>Generate</strong>. Each analyzed PDF/image is saved so future queries reuse it without spending extra AI tokens.</p>
                <button type="button" class="btn-ai-generate" onclick="runCustomizedAiOverview(false)">
                    <i class="fas fa-bolt"></i> Run Clinical Brief Now
                </button>
            </div>`;
    })
    .catch(() => {
        runCustomizedAiOverview(false);
    });
}

function runCustomizedAiOverview(force = false, scopeHash = '') {
    if (!currentViewingPatient || !currentViewingPatient.id) {
        showToast("Error: No valid patient context.");
        return;
    }

    const contentDiv = document.getElementById('aiSummaryContent');
    const genBtn = document.getElementById('btnGenerateAiOverview');
    if (!contentDiv) return;

    const payload = {
        patientId: currentViewingPatient.id,
        mode: aiOverviewState.mode,
        sourceFilter: document.getElementById('aiSourceFilter')?.value || 'all',
        dateRange: document.getElementById('aiDateRangeFilter')?.value || 'all',
        customPrompt: (document.getElementById('aiCustomPromptInput')?.value || '').trim(),
        force: Boolean(force)
    };
    if (scopeHash) {
        payload.scopeHash = scopeHash;
    } else if (aiOverviewState.customSelectionActive) {
        payload.reportIds = Array.from(aiOverviewState.selectedIds);
        if (!payload.reportIds.length) {
            showToast('Select at least one document to summarize.');
            return;
        }
    }

    if (genBtn) genBtn.disabled = true;
    contentDiv.innerHTML = `
        <div class="ai-loading-container">
            <i class="fas fa-brain ai-brain-icon"></i>
            <p class="ai-loading-text">${force ? 'Regenerating clinical overview...' : 'Analyzing selected records...'}</p>
            <div class="ai-loading-bar"></div>
        </div>
    `;

    fetch(`${API_BASE}ai_summary.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    })
    .then(async res => {
        const data = await res.json().catch(() => null);
        if (!data || (!res.ok && !data.error && data.status !== 'error')) {
            throw new Error('Unable to process request at this time.');
        }
        return data;
    })
    .then(data => {
        if (data.status === 'error' || data.error) {
            const errSource = data.message || data.error;
            contentDiv.innerHTML = `<p style="color: #EF4444; text-align: center;"><i class="fas fa-exclamation-triangle"></i> ${escapeHTML(typeof errSource === 'object' ? (errSource.message || JSON.stringify(errSource)) : errSource)}</p>`;
            return;
        }
        renderAiOverviewResult(data);
    })
    .catch(err => {
        console.error("AI overview error:", err);
        contentDiv.innerHTML = `<p style="color: #EF4444; text-align: center;">Unable to process request at this time.</p>`;
    })
    .finally(() => {
        if (genBtn) genBtn.disabled = false;
    });
}

// --- PRIVACY MENU LOGIC ---
function togglePrivacyMenu(event, reportId) {
    event.stopPropagation();
    document.querySelectorAll('.privacy-dropdown.show').forEach(menu => {
        if (menu.id !== `privacy-menu-${reportId}`) menu.classList.remove('show');
    });
    const menu = document.getElementById(`privacy-menu-${reportId}`);
    if (menu) menu.classList.toggle('show');
}

document.addEventListener('click', function(event) {
    if (!event.target.closest('.menu-container')) {
        document.querySelectorAll('.privacy-dropdown.show').forEach(menu => {
            menu.classList.remove('show');
        });
    }
});

function updateReportPrivacy(reportId, privacyLevel) {
    const fd = new FormData();
    fd.append('action', 'update_privacy');
    fd.append('report_id', reportId);
    fd.append('privacy_level', privacyLevel);

    fetch(`${API_BASE}reports.php`, { method: 'POST', body: fd })
    .then(res => res.json())
    .then(data => {
        if (data.status === 'success') {
            showToast(privacyLevel === 'doctors_only' ? 'Restricted to Doctors Only' : 'Visible to Patient & Doctors');
            const badge = document.getElementById(`privacy-badge-${reportId}`);
            if (badge) {
                const isRestricted = privacyLevel === 'doctors_only';
                badge.className = `privacy-pill ${isRestricted ? 'restricted' : 'public'}`;
                badge.innerHTML = `<i class="fas ${isRestricted ? 'fa-user-md' : 'fa-globe'}"></i> ${isRestricted ? 'Doctors Only' : 'Visible to Patient'}`;
            }
            const repEntry = doctorRecordsCache.reportHistoryList;
            if (repEntry && Array.isArray(repEntry.data)) {
                const item = repEntry.data.find(r => String(r.id) === String(reportId));
                if (item) item.privacy_level = privacyLevel;
            }
            document.getElementById(`privacy-menu-${reportId}`)?.classList.remove('show');
        } else {
            showToast("Failed to update privacy settings.");
        }
    })
    .catch(err => {
        console.error(err);
        showToast("Network Error updating privacy.");
    });
}

// --- EMERGENCY ANGEL PROTOCOL LOGIC ---
function initiateAngelProtocol(pId) {
    const container = document.getElementById('emergencyAccessContainer');
    container.innerHTML = '<div style="padding:10px;"><i class="fas fa-spinner fa-spin" style="color:var(--primary); font-size:2rem;"></i></div>';

    const fd = new FormData();
    fd.append('action', 'request_emergency');
    fd.append('patient_uid', pId);
    fd.append('doctor_uid', currentUserData.uid);
    fd.append('doctor_name', currentUserData.name);

    fetch(`${API_BASE}angel.php`, { method: 'POST', body: fd })
    .then(async r => { const data = await r.json(); if (!r.ok) throw new Error(data.message || 'Unable to check emergency access.'); return data; })
    .then(data => {
        if (data.status === 'blocked') {
            container.innerHTML = `<div style="background:#FEE2E2; padding:15px; border-radius:8px; border:1px solid #EF4444; color:#991B1B; font-weight:600;"><i class="fas fa-ban"></i> You are blocked from requesting access to this patient.</div>`;
        } else if (data.status === 'no_angels') {
            container.innerHTML = `
                <p style="color:var(--gray); margin-bottom:15px; font-size:0.95rem;">No Angels are set for this patient.</p>
                <button class="list-btn" style="background:#F59E0B; color:white; width:100%; padding:12px; border-radius:8px; font-size:1rem;" onclick="revealEmergencyContact()">
                    <i class="fas fa-address-book"></i> Check Emergency Contact
                </button>`;
        } else if (data.status === 'success') {
            container.innerHTML = `
                <div style="background:#ECFDF5; padding:15px; border-radius:8px; border:1px solid #10B981;">
                    <p style="color:#065F46; margin:0; font-weight:600;"><i class="fas fa-satellite-dish"></i> Alert sent to Angels.</p>
                    <p style="color:#047857; margin-top:5px; font-size:0.85rem;">Refresh page if approved.</p>
                </div>`;
        } else if (data.status === 'already_pending') {
            container.innerHTML = `
                <div style="background:#FEF3C7; padding:15px; border-radius:8px; border:1px solid #F59E0B;">
                    <p style="color:#92400E; margin:0; font-weight:600;"><i class="fas fa-clock"></i> Request Already Sent.</p>
                    <p style="color:#B45309; margin-top:5px; font-size:0.85rem;">Waiting for Angel approval. Refresh to check.</p>
                </div>`;
        }
    }).catch(err => { container.innerHTML = `<p style="color:#EF4444;font-weight:600;">${escapeHTML(err?.message || 'Unable to check emergency access.')}</p>`; });
}

function revealEmergencyContact() {
    const container = document.getElementById('emergencyAccessContainer');
    container.innerHTML = '<i class="fas fa-spinner fa-spin"></i>';

    fetch(`${API_BASE}users.php?action=get&uid=${encodeURIComponent(currentViewingPatient.id)}`)
    .then(async r => { const data = await r.json(); if (!r.ok) throw new Error(data.message || 'Unable to check emergency access.'); return data; })
    .then(p => {
        if (p.em_name && p.em_phone) {
            container.innerHTML = `
                <div style="background:#FEF3C7; border:1px solid #F59E0B; padding:15px; border-radius:12px; text-align:left; box-shadow:0 4px 6px rgba(0,0,0,0.05);">
                    <h4 style="color:#92400E; margin-bottom:10px; border-bottom:1px solid #FCD34D; padding-bottom:5px;"><i class="fas fa-phone-alt"></i> Emergency Contact</h4>
                    <p style="margin:0 0 5px 0; font-size:0.95rem; color:#111;"><strong>${escapeHTML(p.em_name)}</strong></p>
                    <p style="margin:0 0 5px 0; font-size:0.85rem; color:#4B5563;">Relation: ${escapeHTML(p.em_relation || 'N/A')}</p>
                    <a href="tel:${escapeHTML(String(p.em_phone).replace(/[^+\d*#,; -]/g, ''))}" style="display:block; margin-top:10px; background:#D97706; color:white; text-align:center; padding:10px; border-radius:6px; text-decoration:none; font-weight:600;"><i class="fas fa-phone"></i> Call ${escapeHTML(p.em_phone)}</a>
                </div>`;
        } else {
            container.innerHTML = `
                <div style="background:#FEE2E2; border:1px solid #EF4444; padding:15px; border-radius:12px;">
                    <p style="color:#991B1B; margin:0; font-weight:600;"><i class="fas fa-info-circle"></i> No emergency contact found.</p>
                    <p style="color:#7F1D1D; margin-top:5px; font-size:0.85rem;">Advice: Proceed with treatment based on clinical judgment.</p>
                </div>`;
        }
    }).catch(err => { container.innerHTML = `<p style="color:#EF4444;font-weight:600;">${escapeHTML(err?.message || 'Unable to load emergency contact.')}</p>`; });
}

function closeDocViewer() {
    document.getElementById('documentViewerModal')?.classList.remove('active');
    revokeActiveViewerBlob();
}
function showToast(msg) { const b = document.getElementById('toast-box'); document.getElementById('toast-msg').innerText = msg; b.classList.add('show'); setTimeout(() => b.classList.remove('show'), 3000); }
