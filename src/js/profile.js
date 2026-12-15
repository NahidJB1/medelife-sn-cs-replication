if (!window.checkGuestAction) {
    window.checkGuestAction = function(event) {
        if ((window.MEDeLIFE_SESSION && window.MEDeLIFE_SESSION.role === 'guest') || localStorage.getItem('userRole') === 'guest') {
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

// Define these globally so all functions (saveProfile, goBack) can access them
let role = '';
let email = '';
let uid = '';
let name = '';
const specialtiesList = [
    "Allergy & Immunology", "Anesthesiology", "Cardiology", "Cardiothoracic Surgery", "Clinical Psychology", "Dermatology", "Emergency Medicine", "Endocrinology", "Endodontics", "Gastroenterology", "General Dentistry", "General Practice / Family Medicine", "General Surgery", "Geriatrics", "Hematology", "Infectious Disease", "Internal Medicine", "Neonatology", "Nephrology", "Neurology", "Neurosurgery", "Obstetrics & Gynecology (OB-GYN)", "Occupational Medicine", "Oncology", "Ophthalmology (Eye)", "Oral & Maxillofacial Surgery", "Orthodontics", "Orthopedic Surgery", "Otolaryngology (ENT – Ear, Nose, Throat)", "Palliative Care", "Pathology", "Pediatric Cardiology", "Pediatrics", "Periodontics", "Physical Medicine & Rehabilitation (Physiatry)", "Plastic Surgery", "Preventive Medicine", "Psychiatry", "Pulmonology (Respiratory Medicine)", "Radiology", "Reproductive Medicine", "Rheumatology", "Sports Medicine", "Urology"
];
const pharmacyServicesList = [
    "Prescription Dispensing", "24/7 Emergency Counter", "Home Delivery", "Compounding",
    "Vaccination & Immunization", "Blood Pressure & Glucose Screening", "Online Refills",
    "Medical Equipment", "OTC Consultation", "Health Supplements"
];

function pharmacyRedPlusBadgeMarkup() {
    return `<span class="verified-badge badge-pharmacy" title="Verified Pharmacy" aria-label="Verified Pharmacy"><svg class="pharmacy-plus-svg" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="10" class="pharmacy-badge-ring"/><path d="M10.25 6.5h3.5v3.75H17.5v3.5h-3.75V17.5h-3.5v-3.75H6.5v-3.5h3.75z" class="pharmacy-badge-cross"/></svg></span>`;
}

// Initialization
document.addEventListener('DOMContentLoaded', initializeProfileSystem);
if (document.readyState === 'interactive' || document.readyState === 'complete') {
    initializeProfileSystem();
}

function initializeProfileSystem() {
    if (window.PROFILE_SYSTEM_INITIALIZED) return;
    window.PROFILE_SYSTEM_INITIALIZED = true;

    fetch('api/auth_check.php', { 
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        credentials: 'same-origin'
    })
        .then(response => {
            if (!response.ok) throw new Error('Server returned ' + response.status + ' (auth_check.php missing or unauthorized)');
            return response.json();
        })
        .then(session => {
            if (session.status === 'error' || !session.user_uid) {
                throw new Error('Strict backend session validation failed.');
            }

            role = session.user_role;
            email = session.user_email || session.user_uid; 
            name = session.user_name || 'User';
            uid = session.user_uid;

            const verifiedFlag = Number(session.is_verified || 0);
            if (typeof window.renderNameWithBadge === 'function') {
                window.renderNameWithBadge(document.getElementById('sideName'), name, role, verifiedFlag);
                window.renderNameWithBadge(document.getElementById('headerName'), name, role, verifiedFlag);
            } else {
                document.getElementById('sideName').innerText = name;
                document.getElementById('headerName').innerText = name;
            }
            const headerBadge = document.getElementById('headerBadge');
            if (headerBadge) headerBadge.innerHTML = '';
            
            const displayRole = role.charAt(0).toUpperCase() + role.slice(1);
            document.getElementById('sideRole').innerText = `${displayRole} Account`;
            document.getElementById('headerRole').innerText = `Update your ${displayRole} details`;

            if (document.getElementById('accEmail')) document.getElementById('accEmail').value = email;
            if (document.getElementById('accUid')) document.getElementById('accUid').value = uid;

            if (role !== 'patient') {
                const angelNav = document.querySelector('.p-nav-item[onclick*="angel"]');
                if (angelNav) angelNav.style.display = 'none';
            }
            if (role === 'pharmacy') {
                const logNav = document.querySelector('.p-nav-item[onclick*="log"]');
                if (logNav) logNav.style.display = 'none';
            }

            const urlParams = new URLSearchParams(window.location.search);
            const tabParam = urlParams.get('tab');
            const sectionParam = urlParams.get('section');
            if (tabParam === 'angel' && role === 'patient') {
                switchTab('angel');
            } else if (tabParam === 'log' && role !== 'pharmacy') {
                switchTab('log');
            } else if (tabParam === 'account' || tabParam === 'verification' || sectionParam === 'verification' || window.location.hash === '#verification') {
                switchTab('account');
                const sectionMap = {
                    settings: 'accSettingsContent',
                    pin: 'accDocsPinContent',
                    verification: 'accVerifyContent',
                    verify: 'accVerifyContent',
                    danger: 'accDangerZoneContent'
                };
                const targetContentId = sectionParam ? sectionMap[sectionParam] : ((tabParam === 'verification' || window.location.hash === '#verification') ? 'accVerifyContent' : null);
                if (targetContentId) {
                    const targetContent = document.getElementById(targetContentId);
                    const targetHeader = document.querySelector(`.collapsible-header[onclick*="${targetContentId}"]`);
                    if (targetContent) targetContent.classList.add('expanded');
                    if (targetHeader) {
                        targetHeader.classList.add('active');
                        if (sectionParam === 'verification' || tabParam === 'verification' || window.location.hash === '#verification') {
                            setTimeout(() => targetHeader.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
                        }
                    }
                }
            }

            renderFormFields();
            renderVerificationUI();
            loadUserData();
        })
        .catch(() => {
            localStorage.clear();
            window.location.href = 'login';
        });
}

// Profile management helpers

let profileEditSnapshot = {};

function captureProfileSnapshot() {
    profileEditSnapshot = {};
    document.querySelectorAll('#editMode input, #editMode select, #editMode textarea').forEach(el => {
        if (el.id) profileEditSnapshot[el.id] = el.value;
    });
}

function restoreProfileSnapshot() {
    Object.entries(profileEditSnapshot).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
    });
    if (role === 'doctor') {
        renderTagsUI('specialistTags', 'inp_specialist');
        renderTagsUI('degreeTags', 'inp_degrees');
        syncScheduleTagsFromHidden();
    } else if (role === 'pharmacy') {
        renderTagsUI('serviceTags', 'inp_services');
        syncScheduleTagsFromHidden();
    }
}

function syncScheduleTagsFromHidden() {
    const schedCont = document.getElementById('scheduleContainer');
    const hidden = document.getElementById('inp_time');
    if (!schedCont || !hidden) return;
    schedCont.querySelectorAll('.schedule-tag').forEach(e => e.remove());
    const times = hidden.value ? hidden.value.split(' | ').filter(Boolean) : [];
    const emptyMsg = document.getElementById('emptySchedMsg');
    if (times.length > 0) {
        if (emptyMsg) emptyMsg.style.display = 'none';
        times.forEach(tStr => {
            const div = document.createElement('div');
            div.className = 'schedule-tag';
            div.innerHTML = `<span>${escapeHTML(tStr)}</span> <i class="fas fa-times" style="color:var(--gray); cursor:pointer;" onclick="removeSchedule(this)"></i>`;
            schedCont.appendChild(div);
        });
    } else if (emptyMsg) {
        emptyMsg.style.display = 'block';
    }
}

function renderFormFields() {
    const container = document.getElementById('dynamicFields');
    if (!container) return;
    container.innerHTML = ''; 

    const numAttr = 'type="number" min="0" oninput="if(this.value<0)this.value=0" disabled';
    const textAttr = 'type="text" disabled';

    const titleEl = document.getElementById('detailsSectionTitle');
    const subEl = document.getElementById('detailsSectionSubtitle');
    if (titleEl && subEl) {
        if (role === 'patient') {
            titleEl.textContent = 'Personal and health profile';
            subEl.textContent = 'Keep your personal demographics, physical vitals, and emergency contact up to date for accurate care.';
        } else if (role === 'doctor') {
            titleEl.textContent = 'Clinical practice profile';
            subEl.textContent = 'Manage your professional credentials, specialties, chamber location, and patient consultation hours.';
        } else if (role === 'pharmacy') {
            titleEl.textContent = 'Pharmacy establishment profile';
            subEl.textContent = 'Manage your pharmacy registration details, contact information, and operating address.';
        }
    }

    let editInner = '';

    if (role === 'patient') {
        editInner = `
            <div class="edit-section-card">
                <div class="edit-section-header">Personal and demographic details</div>
                <div class="form-group">
                    <label for="inp_name">Full Name</label>
                    <input ${textAttr} class="form-input" id="inp_name" placeholder="Enter your full name">
                </div>
                <div class="form-group">
                    <label for="inp_phone">Phone Number</label>
                    <input type="tel" disabled class="form-input" id="inp_phone" placeholder="e.g. +60 12 345 6789">
                </div>
                <div class="form-group">
                    <label for="inp_gender">Gender</label>
                    <select class="form-input" id="inp_gender" disabled>
                        <option value="">Select Gender</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="Other">Other</option>
                    </select>
                </div>
                <div class="form-group">
                    <label for="inp_age">Age (Years)</label>
                    <input ${numAttr} max="130" class="form-input" id="inp_age" placeholder="e.g. 29">
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Physical vitals and residence</div>
                <div class="form-group">
                    <label for="inp_bloodGroup">Blood Group</label>
                    <select class="form-input" id="inp_bloodGroup" disabled>
                        <option value="">Select Blood Group</option>
                        <option>A+</option><option>B+</option><option>O+</option><option>AB+</option>
                        <option>A-</option><option>B-</option><option>O-</option><option>AB-</option>
                    </select>
                </div>
                <div class="form-group">
                    <label for="inp_height">Height</label>
                    <input ${textAttr} class="form-input" id="inp_height" placeholder="e.g. 170 cm or 5'7&quot;">
                    <span class="field-hint">Enter in cm or feet and inches</span>
                </div>
                <div class="form-group">
                    <label for="inp_weight">Weight (kg)</label>
                    <input ${numAttr} step="0.1" class="form-input" id="inp_weight" placeholder="e.g. 65">
                    <span class="field-hint">Measured in kilograms (kg)</span>
                </div>
                <div class="form-group" style="grid-column:1/-1">
                    <label for="inp_address">Residential Address</label>
                    <input ${textAttr} class="form-input" id="inp_address" placeholder="Street address, area, city, postcode">
                    <input type="hidden" id="inp_latitude">
                    <input type="hidden" id="inp_longitude">
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap; margin-top:8px;">
                        <button type="button" class="btn-edit gps-pin-btn" id="btnCaptureGpsPin" onclick="captureProfileGpsPin()" disabled style="padding:6px 12px; font-size:0.82rem;"><i class="fas fa-location-crosshairs"></i> Use Current GPS Location</button>
                        <span id="gpsPinStatus" class="field-hint" style="margin:0;">Optional GPS pin helps match nearby pharmacies &amp; clinics.</span>
                    </div>
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Emergency contact</div>
                <div class="form-group">
                    <label for="inp_emName">Contact Person Name</label>
                    <input ${textAttr} class="form-input" id="inp_emName" placeholder="Full name of emergency contact">
                </div>
                <div class="form-group">
                    <label for="inp_emRelation">Relationship</label>
                    <input ${textAttr} class="form-input" id="inp_emRelation" placeholder="e.g. Spouse, Parent, Sibling">
                </div>
                <div class="form-group">
                    <label for="inp_emPhone">Emergency Phone</label>
                    <input type="tel" disabled class="form-input" id="inp_emPhone" placeholder="e.g. +60 19 876 5432">
                </div>
                <div class="form-group">
                    <label for="inp_emEmail">Emergency Email</label>
                    <input type="email" disabled class="form-input" id="inp_emEmail" placeholder="e.g. relative@example.com">
                </div>
            </div>
        `;
    } else if (role === 'doctor') {
        const specOptions = specialtiesList.map(s => `<option value="${s}">${s}</option>`).join('');

        editInner = `
            <div class="edit-section-card">
                <div class="edit-section-header">Professional identity and contact</div>
                <div class="form-group">
                    <label for="inp_name">Doctor Full Name</label>
                    <input ${textAttr} class="form-input" id="inp_name" placeholder="Dr. Full Name">
                </div>
                <div class="form-group">
                    <label for="inp_phone">Clinic or Contact Number</label>
                    <input type="tel" disabled class="form-input" id="inp_phone" placeholder="e.g. +60 3 1234 5678">
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Chamber address (Personal)</div>
                <div class="form-group">
                    <label for="addr_inst">Chamber Name / Suite</label>
                    <input ${textAttr} class="form-input" id="addr_inst" placeholder="e.g. Private Consultation Suite 4B" oninput="updateDoctorAddress()">
                </div>
                <div class="form-group">
                    <label for="addr_road">Chamber Road or Street</label>
                    <input ${textAttr} class="form-input" id="addr_road" placeholder="e.g. Jalan Tun Razak" oninput="updateDoctorAddress()">
                </div>
                <div class="form-group">
                    <label for="addr_area">Chamber Area or City</label>
                    <input ${textAttr} class="form-input" id="addr_area" placeholder="e.g. Kuala Lumpur" oninput="updateDoctorAddress()">
                </div>
                <div class="form-group" style="grid-column:1/-1">
                    <label>Linked Clinic (Managed via Clinic Membership)</label>
                    <div class="field-input-readonly" id="doctorLinkedClinicEditDisplay" style="padding:10px 12px; border:1px solid var(--border-color); border-radius:8px; background:var(--light); font-size:0.88rem; color:var(--dark);">
                        Loading linked clinic...
                    </div>
                </div>
                <div class="form-group" style="grid-column:1/-1">
                    <input type="hidden" id="inp_latitude">
                    <input type="hidden" id="inp_longitude">
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <button type="button" class="btn-edit gps-pin-btn" id="btnCaptureGpsPin" onclick="captureProfileGpsPin()" disabled style="padding:6px 12px; font-size:0.82rem;"><i class="fas fa-location-crosshairs"></i> Use Current GPS Location</button>
                        <span id="gpsPinStatus" class="field-hint" style="margin:0;">Optional GPS pin helps nearby patients locate your chamber.</span>
                    </div>
                </div>
                <input type="hidden" id="inp_address">
                <input type="hidden" id="inp_chamber">
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Clinical specialties and qualifications</div>
                <div class="form-group" style="grid-column:1/-1">
                    <label>Specialist In</label>
                    <div id="specialistTags" class="tags-wrapper"></div>
                    <div class="tag-input-group input-disabled-overlay" id="specialistInputArea">
                        <select id="specialistSelect" class="form-input" onchange="handleSpecialtySelect(this)">
                            <option value="">Select Speciality...</option>
                            ${specOptions}
                            <option value="Other">Other (Type your own)</option>
                        </select>
                        <input type="text" id="specialistCustom" class="form-input" style="display:none;" placeholder="Type specialty..." onkeydown="if(event.key==='Enter'){event.preventDefault(); addSpecialty();}">
                        <button type="button" class="btn-add-tag" onclick="addSpecialty()"><i class="fas fa-plus"></i></button>
                    </div>
                    <input type="hidden" id="inp_specialist">
                </div>
                
                <div class="form-group" style="grid-column:1/-1">
                    <label>Degrees and Certifications</label>
                    <div id="degreeTags" class="tags-wrapper"></div>
                    <div class="tag-input-group input-disabled-overlay" id="degreeInputArea">
                        <input type="text" id="degreeInput" class="form-input" placeholder="e.g. MBBS, MD, FRCP..." onkeydown="if(event.key==='Enter'){event.preventDefault(); addDegree();}">
                        <button type="button" class="btn-add-tag" onclick="addDegree()"><i class="fas fa-plus"></i></button>
                    </div>
                    <input type="hidden" id="inp_degrees">
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Consultation schedule</div>
                <div class="form-group" style="grid-column:1/-1; margin-bottom:0;">
                    <div class="time-builder-area" id="scheduleArea" style="opacity:0.6; pointer-events:none;">
                        ${getScheduleHTML()} 
                    </div>
                    <input type="hidden" id="inp_time">
                </div>
            </div>
        `;
    } else if (role === 'pharmacy') {
        const serviceOptions = pharmacyServicesList.map(s => `<option value="${escapeHTML(s)}">${escapeHTML(s)}</option>`).join('');
        editInner = `
            <div class="edit-section-card">
                <div class="edit-section-header">Pharmacy establishment details</div>
                <div class="form-group">
                    <label for="inp_name">Pharmacy Name</label>
                    <input ${textAttr} class="form-input" id="inp_name" placeholder="Official pharmacy name">
                </div>
                <div class="form-group">
                    <label for="inp_regNum">Registration / License Number</label>
                    <input ${textAttr} class="form-input" id="inp_regNum" placeholder="e.g. MY PHARM 10293">
                </div>
                <div class="form-group">
                    <label for="inp_establishedYear">Established Year</label>
                    <input type="number" disabled min="1850" max="2030" class="form-input" id="inp_establishedYear" placeholder="e.g. 2012">
                </div>
                <div class="form-group">
                    <label for="inp_phone">Contact Number</label>
                    <input type="tel" disabled class="form-input" id="inp_phone" placeholder="e.g. +60 3 8765 4321">
                </div>
                <div class="form-group" style="grid-column:1/-1">
                    <label for="inp_website">Official Website</label>
                    <input type="url" disabled class="form-input" id="inp_website" placeholder="https://yourpharmacy.example.com">
                </div>
                <div class="form-group" style="grid-column:1/-1">
                    <label for="inp_about">About Pharmacy</label>
                    <textarea disabled class="form-input" id="inp_about" rows="3" maxlength="2000" placeholder="Share your pharmacy mission, licensed pharmacists, and key care offerings..."></textarea>
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Location &amp; branch address</div>
                <div class="form-group">
                    <label for="inp_location">City / Area / Landmark</label>
                    <input ${textAttr} class="form-input" id="inp_location" placeholder="e.g. Bangsar South, Kuala Lumpur">
                </div>
                <div class="form-group">
                    <label for="inp_address">Full Operating Address</label>
                    <input ${textAttr} class="form-input" id="inp_address" placeholder="Unit, street name, postcode, state">
                </div>
                <div class="form-group" style="grid-column:1/-1">
                    <input type="hidden" id="inp_latitude">
                    <input type="hidden" id="inp_longitude">
                    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                        <button type="button" class="btn-edit gps-pin-btn" id="btnCaptureGpsPin" onclick="captureProfileGpsPin()" disabled style="padding:6px 12px; font-size:0.82rem;"><i class="fas fa-location-crosshairs"></i> Use Current GPS Location</button>
                        <span id="gpsPinStatus" class="field-hint" style="margin:0;">Optional GPS pin helps nearby patients find your pharmacy with distance.</span>
                    </div>
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Opening &amp; closing hours and days</div>
                <div class="form-group" style="grid-column:1/-1; margin-bottom:0;">
                    <div class="time-builder-area" id="scheduleArea" style="opacity:0.6; pointer-events:none;">
                        ${getScheduleHTML(true)}
                    </div>
                    <input type="hidden" id="inp_time">
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Services &amp; facilities</div>
                <div class="form-group" style="grid-column:1/-1">
                    <label>Pharmacy Services</label>
                    <div id="serviceTags" class="tags-wrapper"></div>
                    <div class="tag-input-group input-disabled-overlay" id="serviceInputArea">
                        <select id="serviceSelect" class="form-input" onchange="handleServiceSelect(this)">
                            <option value="">Select Service...</option>
                            ${serviceOptions}
                            <option value="Other">Other (Type your own)</option>
                        </select>
                        <input type="text" id="serviceCustom" class="form-input" style="display:none;" placeholder="Type service name..." onkeydown="if(event.key==='Enter'){event.preventDefault(); addPharmacyService();}">
                        <button type="button" class="btn-add-tag" onclick="addPharmacyService()"><i class="fas fa-plus"></i></button>
                    </div>
                    <input type="hidden" id="inp_services">
                </div>
            </div>

            <div class="edit-section-card">
                <div class="edit-section-header">Social links &amp; channels</div>
                <div class="form-group">
                    <label for="inp_social_facebook">Facebook Page</label>
                    <input type="url" disabled class="form-input" id="inp_social_facebook" placeholder="https://facebook.com/yourpharmacy">
                </div>
                <div class="form-group">
                    <label for="inp_social_instagram">Instagram Profile</label>
                    <input type="url" disabled class="form-input" id="inp_social_instagram" placeholder="https://instagram.com/yourpharmacy">
                </div>
                <div class="form-group">
                    <label for="inp_social_x">X (Twitter)</label>
                    <input type="url" disabled class="form-input" id="inp_social_x" placeholder="https://x.com/yourpharmacy">
                </div>
                <div class="form-group">
                    <label for="inp_social_linkedin">LinkedIn Page</label>
                    <input type="url" disabled class="form-input" id="inp_social_linkedin" placeholder="https://linkedin.com/company/yourpharmacy">
                </div>
                <div class="form-group" style="grid-column:1/-1">
                    <label for="inp_social_whatsapp">WhatsApp Contact Link or Number</label>
                    <input type="text" disabled class="form-input" id="inp_social_whatsapp" placeholder="https://wa.me/60123456789 or +60123456789">
                </div>
            </div>
        `;
    }

    container.innerHTML = `<div id="viewMode" class="view-section"></div><div id="editMode" class="form-grid" style="display:none;">${editInner}</div>`;

    if (document.getElementById('inp_name')) document.getElementById('inp_name').value = name;
    populateViewMode();
}

function getScheduleHTML(allow247 = false) {
    return `
        <div style="display:flex; gap:8px; margin-bottom:16px; flex-wrap:wrap; align-items:center;">
            <div class="day-circle" onclick="toggleDay(this)" data-d="Mon">M</div>
            <div class="day-circle" onclick="toggleDay(this)" data-d="Tue">T</div>
            <div class="day-circle" onclick="toggleDay(this)" data-d="Wed">W</div>
            <div class="day-circle" onclick="toggleDay(this)" data-d="Thu">T</div>
            <div class="day-circle" onclick="toggleDay(this)" data-d="Fri">F</div>
            <div class="day-circle" onclick="toggleDay(this)" data-d="Sat">S</div>
            <div class="day-circle" onclick="toggleDay(this)" data-d="Sun">S</div>
            ${allow247 ? `<button type="button" class="btn-preset-247" onclick="addPreset247()">+ 24/7 Everyday</button>` : ''}
        </div>
        <div class="time-controls-row" style="display:flex; flex-wrap:wrap; gap:16px; align-items:flex-end; margin-bottom:16px;">
            <div><span style="font-size:12px; line-height:16px; color:var(--gray);">Open</span><div class="time-select-group"><select id="openH" class="time-select">${generateOptions(1,12)}</select> : <select id="openM" class="time-select">${generateOptions(0,50,10)}</select><select id="openAmPm" class="time-select"><option>AM</option><option>PM</option></select></div></div>
            <div><span style="font-size:12px; line-height:16px; color:var(--gray);">Close</span><div class="time-select-group"><select id="closeH" class="time-select">${generateOptions(1,12)}</select> : <select id="closeM" class="time-select">${generateOptions(0,50,10)}</select><select id="closeAmPm" class="time-select"><option>PM</option><option>AM</option></select></div></div>
            <button type="button" class="btn-add-time" onclick="addScheduleRow()">Add</button>
        </div>
        <div id="scheduleContainer" style="border-top:1px solid var(--border-color); padding-top:12px;">
            <p id="emptySchedMsg" style="font-size:14px; line-height:20px; color:var(--gray);">No hours added yet.</p>
        </div>
    `;
}

function cancelEditing(revert = true) {
    if (revert && Object.keys(profileEditSnapshot).length > 0) {
        restoreProfileSnapshot();
    }
    const editMode = document.getElementById('editMode');
    const viewMode = document.getElementById('viewMode');
    if (editMode) editMode.style.display = 'none';
    if (viewMode) viewMode.style.display = 'block';

    document.querySelectorAll('#editMode .form-input').forEach(el => {
        el.disabled = true;
        el.style.backgroundColor = '';
    });

    const sched = document.getElementById('scheduleArea');
    if (sched) {
        sched.style.opacity = '0.6';
        sched.style.pointerEvents = 'none';
    }

    const specArea = document.getElementById('specialistInputArea');
    if (specArea) specArea.classList.add('input-disabled-overlay');
    const degArea = document.getElementById('degreeInputArea');
    if (degArea) degArea.classList.add('input-disabled-overlay');
    const srvArea = document.getElementById('serviceInputArea');
    if (srvArea) srvArea.classList.add('input-disabled-overlay');
    const gpsBtn = document.getElementById('btnCaptureGpsPin');
    if (gpsBtn) gpsBtn.disabled = true;
    document.querySelectorAll('.tag-remove-icon').forEach(icon => icon.style.display = 'none');

    const editBtn = document.getElementById('btnEditProfile') || document.querySelector('.btn-edit');
    if (editBtn) editBtn.style.display = 'inline-flex';
    const cancelBtn = document.getElementById('btnCancelProfile');
    if (cancelBtn) cancelBtn.style.display = 'none';
    const footer = document.getElementById('editFormFooter');
    if (footer) footer.style.display = 'none';

    populateViewMode();
}

function enableEditing() {
    captureProfileSnapshot();

    const viewMode = document.getElementById('viewMode');
    const editMode = document.getElementById('editMode');
    if (viewMode) viewMode.style.display = 'none';
    if (editMode) editMode.style.display = 'grid';

    document.querySelectorAll('#editMode .form-input').forEach(el => {
        el.disabled = false;
        el.style.backgroundColor = '';
    });
    const regEl = document.getElementById('inp_regNum');
    if (role === 'pharmacy' && regEl && regEl.dataset.verifiedLocked === '1') {
        regEl.disabled = true;
    }

    const sched = document.getElementById('scheduleArea');
    if (sched) {
        sched.style.opacity = '1';
        sched.style.pointerEvents = 'all';
    }

    const editBtn = document.getElementById('btnEditProfile') || document.querySelector('.btn-edit');
    if (editBtn) editBtn.style.display = 'none';
    const cancelBtn = document.getElementById('btnCancelProfile');
    if (cancelBtn) cancelBtn.style.display = 'inline-flex';
    const footer = document.getElementById('editFormFooter');
    if (footer) {
        footer.style.display = 'flex';
    }

    const specArea = document.getElementById('specialistInputArea');
    if (specArea) specArea.classList.remove('input-disabled-overlay');
    
    const degArea = document.getElementById('degreeInputArea');
    if (degArea) degArea.classList.remove('input-disabled-overlay');

    const srvArea = document.getElementById('serviceInputArea');
    if (srvArea) srvArea.classList.remove('input-disabled-overlay');
    const gpsBtn = document.getElementById('btnCaptureGpsPin');
    if (gpsBtn) gpsBtn.disabled = false;

    document.querySelectorAll('.tag-remove-icon').forEach(icon => icon.style.display = 'inline-block');
}

function updateProfileCompleteness(fieldIds) {
    const total = fieldIds.length;
    if (!total) return;
    let filled = 0;
    fieldIds.forEach(id => {
        const el = document.getElementById(id);
        if (el && String(el.value || '').trim() !== '') filled++;
    });
    const pct = Math.round((filled / total) * 100);
    const pctEl = document.getElementById('profileCompletenessPct');
    const barEl = document.getElementById('profileCompletenessBar');
    if (pctEl) pctEl.textContent = `${pct}% (${filled}/${total})`;
    if (barEl) barEl.style.width = `${pct}%`;
}

function populateViewMode() {
    const viewContainer = document.getElementById('viewMode');
    if (!viewContainer) return;
    
    const rawValue = (id) => {
        const el = document.getElementById(id);
        return el && el.value ? String(el.value).trim() : '';
    };
    const renderVal = (id, suffix = '') => {
        const val = rawValue(id);
        return val ? `${escapeHTML(val)}${suffix}` : '<span class="field-empty">Not provided</span>';
    };
    
    let html = '<div class="field-row">';
    if (role === 'patient') {
        updateProfileCompleteness(['inp_name', 'inp_phone', 'inp_gender', 'inp_age', 'inp_bloodGroup', 'inp_height', 'inp_weight', 'inp_address', 'inp_emName', 'inp_emRelation', 'inp_emPhone', 'inp_emEmail']);

        html += `
            <div class="field-group">
                <div class="field-group-header">
                    <span>Personal and demographic information</span>
                </div>
                <div class="field-item">
                    <div class="field-label">Full Name</div>
                    <div class="field-value">${renderVal('inp_name')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Phone Number</div>
                    <div class="field-value">${renderVal('inp_phone')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Gender</div>
                    <div class="field-value">${renderVal('inp_gender')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Age</div>
                    <div class="field-value">${renderVal('inp_age', ' yrs')}</div>
                </div>
            </div>

            <div class="field-group">
                <div class="field-group-header">
                    <span>Physical vitals and residence</span>
                </div>
                <div class="field-item">
                    <div class="field-label">Blood Group</div>
                    <div class="field-value">${renderVal('inp_bloodGroup')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Height</div>
                    <div class="field-value">${renderVal('inp_height')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Weight</div>
                    <div class="field-value">${renderVal('inp_weight', ' kg')}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Residential Address</div>
                    <div class="field-value">${renderVal('inp_address')}</div>
                </div>
            </div>

            <div class="field-group">
                <div class="field-group-header">
                    <span>Emergency contact</span>
                </div>
                <div class="field-item">
                    <div class="field-label">Contact Name</div>
                    <div class="field-value">${renderVal('inp_emName')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Relationship</div>
                    <div class="field-value">${renderVal('inp_emRelation')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Emergency Phone</div>
                    <div class="field-value">${renderVal('inp_emPhone')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Emergency Email</div>
                    <div class="field-value">${renderVal('inp_emEmail')}</div>
                </div>
            </div>
        `;
    } else if (role === 'doctor') {
        updateProfileCompleteness(['inp_name', 'inp_phone', 'inp_address', 'inp_specialist', 'inp_degrees', 'inp_time']);
        const specs = rawValue('inp_specialist').split(' | ').filter(Boolean).map(s => `<span class="view-pill">${escapeHTML(s)}</span>`).join('') || '<span class="field-empty">No specialties listed</span>';
        const degs = rawValue('inp_degrees').split(' | ').filter(Boolean).map(d => `<span class="view-pill">${escapeHTML(d)}</span>`).join('') || '<span class="field-empty">No degrees listed</span>';
        const scheds = rawValue('inp_time').split(' | ').filter(Boolean).map(s => `<span class="view-pill">${escapeHTML(s)}</span>`).join('') || '<span class="field-empty">No schedule configured</span>';
        const rawChamber = rawValue('inp_chamber') || rawValue('inp_address');
        const formattedChamber = rawChamber.split(' | ').filter(Boolean).map(escapeHTML).join(', ') || '<span class="field-empty">Not provided</span>';
        const dc = window.profileDoctorClinic || {};
        const clinicDisplay = dc.name
            ? `${escapeHTML(dc.name)}${dc.verified ? getVerifiedBadge('doctor', 1) : ''}${dc.address ? `<div style="font-size:0.84rem; color:var(--gray); margin-top:2px;">${escapeHTML(dc.address)}</div>` : ''}`
            : '<span class="field-empty">Not linked to any clinic</span> <a href="doctor-clinic" style="font-size:0.82rem; font-weight:600; color:var(--primary); margin-left:6px;">Open Clinic Workspace &rarr;</a>';

        html += `
            <div class="field-group">
                <div class="field-group-header">
                    <span>Professional information</span>
                </div>
                <div class="field-item">
                    <div class="field-label">Doctor Name</div>
                    <div class="field-value">${renderVal('inp_name')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Contact Number</div>
                    <div class="field-value">${renderVal('inp_phone')}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Chamber (Personal)</div>
                    <div class="field-value">${formattedChamber}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Clinic Name &amp; Address</div>
                    <div class="field-value">${clinicDisplay}</div>
                </div>
            </div>

            <div class="field-group">
                <div class="field-group-header">
                    <span>Specialties and qualifications</span>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Specialist In</div>
                    <div class="field-value" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">${specs}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Degrees and Credentials</div>
                    <div class="field-value" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">${degs}</div>
                </div>
            </div>

            <div class="field-group">
                <div class="field-group-header">
                    <span>Consultation hours</span>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Active Weekly Slots</div>
                    <div class="field-value" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">${scheds}</div>
                </div>
            </div>
        `;
    } else if (role === 'pharmacy') {
        updateProfileCompleteness(['inp_name', 'inp_regNum', 'inp_establishedYear', 'inp_phone', 'inp_website', 'inp_location', 'inp_address', 'inp_time', 'inp_services', 'inp_about']);
        const rawWebsite = rawValue('inp_website');
        const safeWebsite = rawWebsite ? safeUrl(rawWebsite, '') : '';
        const websiteMarkup = safeWebsite
            ? `<a href="${escapeHTML(safeWebsite)}" target="_blank" rel="noopener noreferrer" class="view-external-link">${escapeHTML(rawWebsite)} <i class="fas fa-external-link-alt" style="font-size:0.75rem;"></i></a>`
            : '<span class="field-empty">Not provided</span>';
        const scheds = rawValue('inp_time').split(' | ').filter(Boolean).map(s => `<span class="view-pill">${escapeHTML(s)}</span>`).join('') || '<span class="field-empty">No operating hours configured</span>';
        const servicesHtml = rawValue('inp_services').split(' | ').filter(Boolean).map(s => `<span class="view-pill">${escapeHTML(s)}</span>`).join('') || '<span class="field-empty">No services listed</span>';

        const socialMeta = [
            { id: 'inp_social_facebook', label: 'Facebook', icon: 'fab fa-facebook' },
            { id: 'inp_social_instagram', label: 'Instagram', icon: 'fab fa-instagram' },
            { id: 'inp_social_x', label: 'X', icon: 'fab fa-twitter' },
            { id: 'inp_social_linkedin', label: 'LinkedIn', icon: 'fab fa-linkedin' },
            { id: 'inp_social_whatsapp', label: 'WhatsApp', icon: 'fab fa-whatsapp' }
        ];
        const socialPills = socialMeta.map(item => {
            let val = rawValue(item.id);
            if (!val) return '';
            if (item.id === 'inp_social_whatsapp' && /^\+?[0-9\s\-()]{6,20}$/.test(val)) {
                val = `https://wa.me/${val.replace(/\D+/g, '')}`;
            }
            const cleanHref = safeUrl(val, '');
            if (!cleanHref) return '';
            return `<a href="${escapeHTML(cleanHref)}" target="_blank" rel="noopener noreferrer" class="social-pill-link"><i class="${item.icon}"></i> ${escapeHTML(item.label)}</a>`;
        }).filter(Boolean).join('') || '<span class="field-empty">No social links added</span>';

        html += `
            <div class="field-group">
                <div class="field-group-header">
                    <span>Pharmacy establishment overview</span>
                </div>
                <div class="field-item">
                    <div class="field-label">Pharmacy Name</div>
                    <div class="field-value">${renderVal('inp_name')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Registration / License Number</div>
                    <div class="field-value">${renderVal('inp_regNum')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Established</div>
                    <div class="field-value">${renderVal('inp_establishedYear')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Contact Number</div>
                    <div class="field-value">${renderVal('inp_phone')}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Website</div>
                    <div class="field-value">${websiteMarkup}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">About Pharmacy</div>
                    <div class="field-value" style="white-space:pre-line;">${renderVal('inp_about')}</div>
                </div>
            </div>

            <div class="field-group">
                <div class="field-group-header">
                    <span>Location &amp; operating schedule</span>
                </div>
                <div class="field-item">
                    <div class="field-label">City / Area</div>
                    <div class="field-value">${renderVal('inp_location')}</div>
                </div>
                <div class="field-item">
                    <div class="field-label">Operating Address</div>
                    <div class="field-value">${renderVal('inp_address')}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Opening &amp; Closing Hours and Days</div>
                    <div class="field-value" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">${scheds}</div>
                </div>
            </div>

            <div class="field-group">
                <div class="field-group-header">
                    <span>Services &amp; social links</span>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Services &amp; Facilities</div>
                    <div class="field-value" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">${servicesHtml}</div>
                </div>
                <div class="field-item full-span">
                    <div class="field-label">Social Channels</div>
                    <div class="field-value" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">${socialPills}</div>
                </div>
            </div>
        `;
    }
    html += '</div>';
    viewContainer.innerHTML = html;
}

function loadUserData() {
    fetch(`${API_BASE}users.php?action=get&uid=${uid}`)
        .then(r => r.json())
        .then(data => {
            if (!data) return;

            if (data.email) {
                email = data.email;
                if (document.getElementById('accEmail')) document.getElementById('accEmail').value = data.email;
            }

            if (data.profile_pic) { 
                document.getElementById('mainProfileImg').src = data.profile_pic;
                document.getElementById('sideAvatar').src = data.profile_pic;
            }

            document.querySelectorAll('input, select, textarea').forEach(input => {
                if (input.id.startsWith('inp_') && !input.id.startsWith('inp_social_')) {
                    const jsKey = input.id.replace('inp_', '');
                    let val = data[jsKey];
                    if (val === undefined || val === null || val === '') {
                        const snakeKey = jsKey.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
                        val = data[snakeKey];
                    }
                    if (val !== undefined && val !== null && val !== '') input.value = val;
                }
            });
            refreshGpsPinStatus();
            if (typeof window.renderNameWithBadge === 'function') {
                const liveName = data.name || name;
                const liveVerified = Number(data.is_verified || 0);
                window.renderNameWithBadge(document.getElementById('sideName'), liveName, role, liveVerified);
                window.renderNameWithBadge(document.getElementById('headerName'), liveName, role, liveVerified);
                const headerBadge = document.getElementById('headerBadge');
                if (headerBadge) headerBadge.innerHTML = '';
            }
            if (role === 'patient') {
                refreshDocsPrivacyPinUI(Boolean(data.has_docs_pin), data.docs_pin_updated_at || null);
            }

            if (role === 'pharmacy') {
                const socialLinks = (data.social_links && typeof data.social_links === 'object') ? data.social_links : {};
                for (const key of ['facebook', 'instagram', 'x', 'linkedin', 'whatsapp']) {
                    const el = document.getElementById(`inp_social_${key}`);
                    if (el && socialLinks[key]) el.value = socialLinks[key];
                }
                if (data.reg_num && Number(data.is_verified) === 1) {
                    const regEl = document.getElementById('inp_regNum');
                    if (regEl) regEl.dataset.verifiedLocked = '1';
                }
                renderTagsUI('serviceTags', 'inp_services');
            }


            // Load and Split Doctor Chamber + Linked Clinic
            if (role === 'doctor') {
                window.profileDoctorClinic = {
                    uid: data.clinic_uid || null,
                    name: data.clinic_name || '',
                    address: data.clinic_address || '',
                    verified: Number(data.clinic_verified || 0)
                };
                const chamberRaw = data.chamber || data.address || '';
                const addrParts = chamberRaw.split(' | ');
                if (addrParts.length === 3) {
                    if(document.getElementById('addr_inst')) document.getElementById('addr_inst').value = addrParts[0];
                    if(document.getElementById('addr_road')) document.getElementById('addr_road').value = addrParts[1];
                    if(document.getElementById('addr_area')) document.getElementById('addr_area').value = addrParts[2];
                } else if (chamberRaw) {
                    if(document.getElementById('addr_inst')) document.getElementById('addr_inst').value = chamberRaw;
                }
                const clinicEditEl = document.getElementById('doctorLinkedClinicEditDisplay');
                if (clinicEditEl) {
                    clinicEditEl.innerHTML = window.profileDoctorClinic.name
                        ? `<strong>${escapeHTML(window.profileDoctorClinic.name)}</strong>${window.profileDoctorClinic.verified ? getVerifiedBadge('doctor', 1) : ''}${window.profileDoctorClinic.address ? ` &mdash; ${escapeHTML(window.profileDoctorClinic.address)}` : ''}`
                        : 'Not joined to any clinic yet. <a href="doctor-clinic" style="color:var(--primary); font-weight:600;">Create or Join Clinic &rarr;</a>';
                }
            }


            // Render Specialty & Degree Tags for Doctors
            if (role === 'doctor') {
                renderTagsUI('specialistTags', 'inp_specialist');
                renderTagsUI('degreeTags', 'inp_degrees');
            }

            // Load Schedule (Doctor only)
            if (data.time && document.getElementById('scheduleContainer')) {
                const times = data.time.split(' | ');
                const schedCont = document.getElementById('scheduleContainer');
                
                // Clear existing if any
                schedCont.querySelectorAll('.schedule-tag').forEach(e => e.remove());

                if (times.length > 0 && times[0] !== "") {
                    document.getElementById('emptySchedMsg').style.display = 'none';
                    times.forEach(tStr => {
                        const div = document.createElement('div');
                        div.className = 'schedule-tag';
                        div.innerHTML = `<span><i class="far fa-clock" style="color:var(--primary); margin-right:8px;"></i>${escapeHTML(tStr)}</span> <i class="fas fa-times" style="color:#EF4444; cursor:pointer;" onclick="removeSchedule(this)"></i>`;
                        schedCont.appendChild(div);
                    });
                    document.getElementById('inp_time').value = data.time;
                }
            }

            // Sync live verification status
            if (data.is_verified !== undefined) {
                localStorage.setItem('is_verified', data.is_verified);

                if (data.verification_status) {
                    localStorage.setItem('verification_status', data.verification_status);
                }
                if (data.rejection_reason) {
                    localStorage.setItem('rejection_reason', data.rejection_reason);
                }

                // Clear pending status once verified
                if (data.is_verified == '1') {
                    localStorage.removeItem('verification_status');
                }

                renderVerificationUI();
            }
            populateViewMode();
            captureProfileSnapshot();
        })
        .catch(err => console.log("Profile load error:", err));
}

function saveProfile(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;

    const ageEl = document.getElementById('inp_age');
    if (ageEl && ageEl.value.trim() !== '') {
        const ageNum = Number(ageEl.value.trim());
        if (!Number.isInteger(ageNum) || ageNum < 1 || ageNum > 130) {
            showToast("Please enter a valid age between 1 and 130.");
            return;
        }
    }
    const emEmailEl = document.getElementById('inp_emEmail');
    if (emEmailEl && emEmailEl.value.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emEmailEl.value.trim())) {
        showToast("Please enter a valid emergency contact email.");
        return;
    }
    for (const phoneId of ['inp_phone', 'inp_emPhone']) {
        const pEl = document.getElementById(phoneId);
        if (pEl && pEl.value.trim() !== '' && !/^[+\d\s()-]{6,20}$/.test(pEl.value.trim())) {
            showToast("Please enter a valid phone number.");
            return;
        }
    }

    const estYearEl = document.getElementById('inp_establishedYear');
    if (estYearEl && estYearEl.value.trim() !== '') {
        const y = Number(estYearEl.value.trim());
        const maxYear = new Date().getFullYear() + 1;
        if (!Number.isInteger(y) || y < 1850 || y > maxYear) {
            showToast(`Please enter a valid 4-digit established year (1850-${maxYear}).`);
            return;
        }
    }
    const webEl = document.getElementById('inp_website');
    if (webEl && webEl.value.trim() !== '' && !safeUrl(webEl.value.trim(), '')) {
        showToast("Please enter a valid http:// or https:// website URL.");
        return;
    }

    const fd = new FormData();
    fd.append('action', 'update_profile');
    fd.append('uid', uid);

    const socialLinks = {};
    let invalidSocialLabel = '';
    document.querySelectorAll('[id^="inp_"]').forEach(input => {
        if (input.id.startsWith('inp_social_')) {
            const sKey = input.id.replace('inp_social_', '');
            const rawVal = input.value.trim();
            if (rawVal) {
                if (sKey === 'whatsapp' && /^\+?[0-9\s\-()]{6,20}$/.test(rawVal)) {
                    socialLinks[sKey] = `https://wa.me/${rawVal.replace(/\D+/g, '')}`;
                } else if (safeUrl(rawVal, '')) {
                    socialLinks[sKey] = safeUrl(rawVal, '');
                } else {
                    invalidSocialLabel = sKey;
                }
            }
            return;
        }
        const key = input.id.replace('inp_', '');
        fd.append(key, input.value);
    });
    if (invalidSocialLabel) {
        showToast(`Please enter a valid https:// URL for ${invalidSocialLabel}.`);
        return;
    }
    if (role === 'pharmacy') {
        fd.append('socialLinks', JSON.stringify(socialLinks));
    }

    const fileInput = document.getElementById('imgUpload');
    if (fileInput && fileInput.files[0]) {
        fd.append('profile_pic', fileInput.files[0]);
    }

    fetch(`${API_BASE}users.php`, { method: 'POST', body: fd })
        .then(r => r.json())
        .then(data => {
            if(data.status === 'success') {
                showToast("Saved Successfully");
                
                const newName = document.getElementById('inp_name')?.value;
                if(newName) {
                    name = newName;
                    localStorage.setItem('userName', newName);
                    document.getElementById('sideName').innerText = newName;
                    document.getElementById('headerName').innerText = newName;
                }
                if (data.profile_pic) {
                    applyHealthAvatarPath(data.profile_pic);
                }
                captureProfileSnapshot();
                cancelEditing(false);
            } else {
                if(typeof showToast === 'function') showToast("Error: " + data.message);
            }
        })
        .catch(err => {
            console.error("Save profile error:", err);
            if(typeof showToast === 'function') showToast("Network Error");
        });
}

function switchTab(tabName, element) {
    document.querySelectorAll('.p-nav-item').forEach(n => n.classList.remove('active'));
    if(element) {
        element.classList.add('active');
    } else {
        const targetNav = document.querySelector(`.p-nav-item[onclick*="${tabName}"]`);
        if(targetNav) targetNav.classList.add('active');
    }
    
    // Handle Content Switching
    document.querySelectorAll('.form-section').forEach(s => s.classList.remove('active'));
    const targetSection = document.getElementById(tabName + 'Tab');
    if (targetSection) targetSection.classList.add('active');

    if (typeof window.syncUrlState === 'function') {
        const updates = { tab: tabName === 'details' ? null : tabName };
        if (tabName !== 'account') updates.section = null;
        window.syncUrlState(updates);
    }

    // If mobile, hide sidebar after selection
    if(window.innerWidth <= 768) {
        const sidebar = document.querySelector('.sidebar');
        if(sidebar && sidebar.style.transform === 'translateX(0px)') {
            sidebar.style.transform = 'translateX(-100%)';
        }
    }
}


function applyHealthAvatarPath(path) {
    if (!path) return;
    const busted = path.includes('?') ? path : path + '?v=' + Date.now();
    const mainImg = document.getElementById('mainProfileImg');
    const sideImg = document.getElementById('sideAvatar');
    if (mainImg) mainImg.src = busted;
    if (sideImg) sideImg.src = busted;
}

async function uploadHealthAvatarBlob(blob) {
    const fd = new FormData();
    fd.append('action', 'update_profile');
    fd.append('uid', uid);
    fd.append('profile_pic', blob, 'health-avatar.jpg');

    const res = await fetch(API_BASE + 'users.php', { method: 'POST', body: fd });
    const data = await res.json();
    if (!res.ok || data.status !== 'success') {
        throw new Error((data && data.message) || 'Failed to upload profile photo.');
    }
    if (data.profile_pic) {
        applyHealthAvatarPath(data.profile_pic);
    } else {
        const tempUrl = URL.createObjectURL(blob);
        applyHealthAvatarPath(tempUrl);
    }
    const fileInput = document.getElementById('imgUpload');
    if (fileInput) fileInput.value = '';
    if (typeof showToast === 'function') showToast('Profile photo saved');
    if (typeof loadPlatformLogs === 'function') loadPlatformLogs();
}

function openHealthPhotoPicker(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    if (typeof window.openPhotoPicker === 'function') {
        window.openPhotoPicker({
            title: 'Update health profile picture',
            allowHealthPhoto: false,
            onUploadBlob: uploadHealthAvatarBlob,
        });
        return;
    }
    document.getElementById('imgUpload')?.click();
}

function previewImage(input, event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    if (input.files && input.files[0]) {
        const file = input.files[0];
        if (typeof window.openPhotoCropper === 'function') {
            window.openPhotoCropper(file, {
                title: 'Crop health profile picture',
                onUploadBlob: uploadHealthAvatarBlob,
                onCancel: () => { input.value = ''; },
            });
            return;
        }
        const reader = new FileReader();
        reader.onload = function(e) {
            document.getElementById('mainProfileImg').src = e.target.result;
        };
        reader.readAsDataURL(file);
    }
}

// --- 5. HELPERS ---
function refreshDocsPrivacyPinUI(hasPin, updatedAt) {
    const wrap = document.getElementById('accDocsPinWrap');
    const status = document.getElementById('profileDocsPinStatus');
    const rmBtn = document.getElementById('btnProfileClearDocsPin');
    if (!wrap) return;
    wrap.hidden = role !== 'patient';
    if (status) {
        status.textContent = hasPin
            ? 'Emergency Privacy PIN is active' + (updatedAt ? ' (updated ' + updatedAt + ' UTC).' : '.')
            : 'Not set yet. Set a 4–6 digit numeric PIN (e.g. 787898) to share with a visiting doctor if your documents were kept private.';
    }
    if (rmBtn) rmBtn.hidden = !hasPin;
}

async function saveProfileDocsPin() {
    const pinEl = document.getElementById('profileDocsPinInput');
    const confEl = document.getElementById('profileDocsPinConfirm');
    const errEl = document.getElementById('profileDocsPinError');
    const saveBtn = document.getElementById('btnProfileSaveDocsPin');
    if (!pinEl || !confEl) return;

    const pin = (pinEl.value || '').trim();
    const conf = (confEl.value || '').trim();
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (!/^\d{4,6}$/.test(pin)) {
        if (errEl) { errEl.textContent = 'PIN must be 4 to 6 numeric digits (e.g. 787898).'; errEl.hidden = false; }
        return;
    }
    if (pin !== conf) {
        if (errEl) { errEl.textContent = 'PIN and confirmation PIN do not match.'; errEl.hidden = false; }
        return;
    }
    if (saveBtn) saveBtn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('action', 'set_docs_pin');
        fd.append('pin', pin);
        fd.append('confirm_pin', conf);
        const res = await fetch(API_BASE + 'users.php', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') throw new Error((data && data.message) || 'Could not save PIN.');
        pinEl.value = '';
        confEl.value = '';
        refreshDocsPrivacyPinUI(true, data.docs_pin_updated_at || null);
        if (typeof showToast === 'function') showToast('Privacy PIN saved');
    } catch (err) {
        if (errEl) { errEl.textContent = (err && err.message) || 'Could not save PIN.'; errEl.hidden = false; }
    } finally {
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function clearProfileDocsPin() {
    const errEl = document.getElementById('profileDocsPinError');
    const rmBtn = document.getElementById('btnProfileClearDocsPin');
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (rmBtn) rmBtn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('action', 'clear_docs_pin');
        const res = await fetch(API_BASE + 'users.php', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') throw new Error((data && data.message) || 'Could not remove PIN.');
        refreshDocsPrivacyPinUI(false, null);
        if (typeof showToast === 'function') showToast('Privacy PIN removed');
    } catch (err) {
        if (errEl) { errEl.textContent = (err && err.message) || 'Could not remove PIN.'; errEl.hidden = false; }
    } finally {
        if (rmBtn) rmBtn.disabled = false;
    }
}

function closeDangerZoneModal() {
    const m = document.getElementById('dangerZoneModal');
    if (m) m.style.display = 'none';
}

function openSleepAccountModal(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    const modal = document.getElementById('dangerZoneModal');
    const title = document.getElementById('dangerModalTitle');
    const body = document.getElementById('dangerModalBody');
    const days = document.getElementById('sleepDaysSelect')?.value || '7';
    if (!modal || !title || !body) return;

    title.textContent = `Sleep Account for ${days} Days?`;
    body.innerHTML = `
        <p style="color:var(--gray); font-size:13px; line-height:20px; margin-bottom:16px;">
            Your entire MEDeLIFE account (including directories, clinical profile, appointments visibility, family connections, and Community) will become completely invisible and signed out for <strong>${escapeHTML(days)} days</strong>. Your account wakes up automatically once this period ends.
        </p>
        <p id="dangerModalError" style="color:#dc2626; font-size:13px; font-weight:600; margin-bottom:10px;" hidden></p>
        <div style="display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap;">
            <button type="button" class="btn-cancel-edit" onclick="closeDangerZoneModal()">Cancel</button>
            <button type="button" class="danger-btn-solid" id="confirmSleepAccountBtn" onclick="confirmSleepAccount('${escapeJsAttr(days)}')">Put Account to Sleep</button>
        </div>
    `;
    modal.style.display = 'flex';
}

async function confirmSleepAccount(days) {
    const errEl = document.getElementById('dangerModalError');
    const btn = document.getElementById('confirmSleepAccountBtn');
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }
    if (btn) btn.disabled = true;

    try {
        const fd = new FormData();
        fd.append('action', 'sleep_account');
        fd.append('days', String(days));
        const res = await fetch(API_BASE + 'users.php', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') {
            throw new Error((data && data.message) || 'Could not enable Sleep Mode.');
        }
        ['isLoggedIn', 'userUid', 'userRole', 'userName'].forEach(k => localStorage.removeItem(k));
        window.location.href = data.redirect || 'login';
    } catch (err) {
        if (errEl) { errEl.textContent = (err && err.message) || 'Could not enable Sleep Mode.'; errEl.hidden = false; }
        if (btn) btn.disabled = false;
    }
}

function openDeleteAccountModal(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    const modal = document.getElementById('dangerZoneModal');
    const title = document.getElementById('dangerModalTitle');
    const body = document.getElementById('dangerModalBody');
    if (!modal || !title || !body) return;

    title.textContent = 'Delete Account (14-Day Deactivation)';
    body.innerHTML = `
        <p style="color:var(--gray); font-size:13px; line-height:20px; margin-bottom:14px;">
            Your account will enter deactivated mode immediately for <strong>14 days</strong>. Signing in within 14 days restores your account. If you do not log in, your account is permanently deleted after 14 days, while clinical documents remain securely archived for 6 years as required under Malaysian law.
        </p>
        <form onsubmit="confirmDeleteAccount(event)">
            <div class="form-group">
                <label for="deleteAccPassword">Account Password</label>
                <input type="password" id="deleteAccPassword" class="form-input" required placeholder="Enter your password" autocomplete="current-password">
            </div>
            <div class="form-group">
                <label for="deleteAccConfirmText">Type Delete to confirm</label>
                <input type="text" id="deleteAccConfirmText" class="form-input" required placeholder="Delete">
            </div>
            <p id="dangerModalError" style="color:#dc2626; font-size:13px; font-weight:600; margin-bottom:10px;" hidden></p>
            <div style="display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap;">
                <button type="button" class="btn-cancel-edit" onclick="closeDangerZoneModal()">Cancel</button>
                <button type="submit" class="danger-btn-solid" id="confirmDeleteAccountBtn">Delete Account</button>
            </div>
        </form>
    `;
    modal.style.display = 'flex';
}

async function confirmDeleteAccount(event) {
    event.preventDefault();
    const pwd = document.getElementById('deleteAccPassword')?.value || '';
    const conf = (document.getElementById('deleteAccConfirmText')?.value || '').trim();
    const errEl = document.getElementById('dangerModalError');
    const btn = document.getElementById('confirmDeleteAccountBtn');
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }

    if (conf.toLowerCase() !== 'delete') {
        if (errEl) { errEl.textContent = 'Please type Delete to confirm.'; errEl.hidden = false; }
        return;
    }
    if (btn) btn.disabled = true;

    try {
        const fd = new FormData();
        fd.append('action', 'delete_account');
        fd.append('password', pwd);
        fd.append('confirm_text', conf);
        const res = await fetch(API_BASE + 'users.php', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') {
            throw new Error((data && data.message) || 'Could not schedule account deletion.');
        }
        ['isLoggedIn', 'userUid', 'userRole', 'userName'].forEach(k => localStorage.removeItem(k));
        window.location.href = data.redirect || 'login';
    } catch (err) {
        if (errEl) { errEl.textContent = (err && err.message) || 'Could not schedule account deletion.'; errEl.hidden = false; }
        if (btn) btn.disabled = false;
    }
}

function generateOptions(start, end, step = 1) { let ops = '';
    for(let i=start; i<=end; i+=step) {
        let val = i < 10 ? '0'+i : i;
        ops += `<option value="${val}">${val}</option>`;
    }
    return ops;
}

function toggleDay(el) { el.classList.toggle('selected'); }

function addScheduleRow() {
    const daysMap = { 'Mon':1, 'Tue':2, 'Wed':3, 'Thu':4, 'Fri':5, 'Sat':6, 'Sun':7 };
    const selectedEls = Array.from(document.querySelectorAll('.day-circle.selected'));
    
    if(selectedEls.length === 0) { alert("Select at least one day"); return; }
    
    selectedEls.sort((a,b) => daysMap[a.getAttribute('data-d')] - daysMap[b.getAttribute('data-d')]);
    const dayNames = selectedEls.map(el => el.getAttribute('data-d'));

    let dayString = dayNames.join(', ');
    if (dayNames.length > 2 && isConsecutive(selectedEls, daysMap)) {
        dayString = `${dayNames[0]} - ${dayNames[dayNames.length-1]}`;
    } else if(dayNames.length === 7) dayString = "Everyday";

    const t = {
        oh: document.getElementById('openH').value,
        om: document.getElementById('openM').value,
        oa: document.getElementById('openAmPm').value,
        ch: document.getElementById('closeH').value,
        cm: document.getElementById('closeM').value,
        ca: document.getElementById('closeAmPm').value
    };

    const timeString = `${t.oh}:${t.om} ${t.oa} - ${t.ch}:${t.cm} ${t.ca}`;
    const fullString = `${dayString}: ${timeString}`;

    const container = document.getElementById('scheduleContainer');
    document.getElementById('emptySchedMsg').style.display = 'none';

    const div = document.createElement('div');
    div.className = 'schedule-tag';
    div.innerHTML = `<span><i class="far fa-clock" style="color:var(--primary); margin-right:8px;"></i>${escapeHTML(fullString)}</span> <i class="fas fa-times" style="color:#EF4444; cursor:pointer;" onclick="removeSchedule(this)"></i>`;
    container.appendChild(div);

    selectedEls.forEach(el => el.classList.remove('selected'));
    updateHiddenInput();
}

function removeSchedule(icon) {
    icon.closest('.schedule-tag').remove();
    const container = document.getElementById('scheduleContainer');
    if(container.children.length <= 1) { // includes the hidden msg p tag
        document.getElementById('emptySchedMsg').style.display = 'block';
    }
    updateHiddenInput();
}

function updateHiddenInput() {
    const tags = document.querySelectorAll('.schedule-tag span');
    let finalVal = [];
    tags.forEach(t => finalVal.push(t.innerText.trim()));
    document.getElementById('inp_time').value = finalVal.join(' | ');
}

function addPreset247() {
    const container = document.getElementById('scheduleContainer');
    const hidden = document.getElementById('inp_time');
    if (!container || !hidden) return;
    const label = 'Everyday: Open 24 Hours';
    const current = hidden.value ? hidden.value.split(' | ').map(s => s.trim()).filter(Boolean) : [];
    if (current.includes(label)) {
        showToast('24/7 Everyday schedule is already added.');
        return;
    }
    const emptyMsg = document.getElementById('emptySchedMsg');
    if (emptyMsg) emptyMsg.style.display = 'none';
    const div = document.createElement('div');
    div.className = 'schedule-tag';
    div.innerHTML = `<span><i class="far fa-clock" style="color:var(--primary); margin-right:8px;"></i>${escapeHTML(label)}</span> <i class="fas fa-times" style="color:#EF4444; cursor:pointer;" onclick="removeSchedule(this)"></i>`;
    container.appendChild(div);
    updateHiddenInput();
}

function isConsecutive(els, map) {
    for(let i=0; i < els.length-1; i++) {
        if(map[els[i+1].getAttribute('data-d')] - map[els[i].getAttribute('data-d')] !== 1) return false;
    }
    return true;
}


// Authentication
async function logout() {
    document.body.style.transition = "opacity 0.4s ease-out";
    document.body.style.opacity = "0";

    try {
        const response = await fetch('api/logout.php', {method:'POST'});
        if (!response.ok) throw new Error('Sign out failed');
    } catch(e) {
        console.error("Logout fetch failed", e);
        document.body.style.opacity = '1';
        alert('Unable to sign out. Please check your connection and try again.');
        return;
    }

    localStorage.clear();

    setTimeout(() => {
        window.location.href = 'index';
    }, 400);
}

function showToast(msg) {
    const toastBox = document.getElementById('toast-box');
    const toastMsg = document.getElementById('toast-msg');

    if (toastBox && toastMsg) {
        toastMsg.innerText = msg;
        toastBox.classList.add('show');
        setTimeout(() => toastBox.classList.remove('show'), 3000);
    } else {
        console.log("Toast Notification: ", msg);
    }
}

function toggleSidebar() {
    const sidebar = document.querySelector('.sidebar'); 
    let overlay = document.getElementById('sidebarOverlay');

    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'sidebarOverlay';
        overlay.className = 'sidebar-overlay';
        overlay.onclick = toggleSidebar;
        document.body.appendChild(overlay);
    }

    sidebar.classList.toggle('active');
    if (sidebar.classList.contains('active')) {
        overlay.classList.add('active');
    } else {
        overlay.classList.remove('active');
    }
}


function renderVerificationUI() {
    const container = document.getElementById('verificationContainer');
    
    const isVerified = localStorage.getItem('is_verified') === '1'; 
    const status = localStorage.getItem('verification_status'); 
    const rejectReason = localStorage.getItem('rejection_reason') || 'Please review your documents and ensure they are clear and valid.';

    if (isVerified) {
        const badgeHtml = role === 'pharmacy' ? pharmacyRedPlusBadgeMarkup() : '<i class="fas fa-check-circle"></i>';
        const verifiedText = role === 'pharmacy' ? 'Your pharmacy is fully verified.' : 'Your account is fully verified.';
        container.innerHTML = `<div class="verify-status verified">${badgeHtml} ${verifiedText}</div>`;
        return;
    }

    if (status === 'pending') {
        container.innerHTML = `<div class="verify-status pending"><i class="fas fa-clock"></i> Documents submitted. Pending admin approval.</div>`;
        return;
    }

    let htmlPrefix = `<p style="font-size:0.9rem; color:var(--gray); margin-bottom:10px;">Please upload the necessary documents to verify your account.</p>`;
    
    // If rejected, replace the standard text with a bold red alert and reason
    if (status === 'rejected') {
        htmlPrefix = `
            <div class="verify-status rejected" style="margin-bottom: 15px; animation: slideIn 0.3s ease-out;">
                <i class="fas fa-times-circle" style="font-size: 1.5rem; margin-top: 2px;"></i> 
                <div>
                    <strong style="display:block; margin-bottom: 3px;">Verification Rejected</strong>
                    <span style="font-size:0.85rem; opacity: 0.9;">${escapeHTML(rejectReason)}</span>
                </div>
            </div>
            <p style="font-size:0.9rem; color:var(--gray); margin-bottom:10px;">Please upload the correct documents to re-apply.</p>
        `;
    }

    let uploadFields = '';
    
    if (role === 'doctor') {
        uploadFields = `
            <div class="doc-upload-grid">
                <div class="doc-upload-card" id="card_doc_id">
                    <i class="fas fa-id-card"></i>
                    <span class="doc-title">Govt. ID / Passport</span>
                    <span class="doc-desc">Clear photo of identity</span>
                    <input type="file" id="doc_id" accept="image/*,.pdf" onchange="markFileSelected('card_doc_id')">
                </div>
                <div class="doc-upload-card" id="card_doc_degree">
                    <i class="fas fa-user-graduate"></i>
                    <span class="doc-title">Primary Medical Degree</span>
                    <span class="doc-desc">MBBS, MD, etc.</span>
                    <input type="file" id="doc_degree" accept="image/*,.pdf" onchange="markFileSelected('card_doc_degree')">
                </div>
                <div class="doc-upload-card" id="card_doc_council">
                    <i class="fas fa-file-medical"></i>
                    <span class="doc-title">Medical Council Reg.</span>
                    <span class="doc-desc">MMC or BMDC Certificate</span>
                    <input type="file" id="doc_council" accept="image/*,.pdf" onchange="markFileSelected('card_doc_council')">
                </div>
                <div class="doc-upload-card" id="card_doc_apc">
                    <i class="fas fa-file-contract"></i>
                    <span class="doc-title">Annual Practicing Cert.</span>
                    <span class="doc-desc">Valid for current year</span>
                    <input type="file" id="doc_apc" accept="image/*,.pdf" onchange="markFileSelected('card_doc_apc')">
                </div>
            </div>
        `;
    } else if (role === 'pharmacy') {
        uploadFields = `
            <div class="doc-upload-grid">
                <div class="doc-upload-card" id="card_doc_id">
                    <i class="fas fa-id-card"></i>
                    <span class="doc-title">Govt. ID / Passport</span>
                    <span class="doc-desc">Owner or Pharmacist ID</span>
                    <input type="file" id="doc_id" accept="image/*,.pdf" onchange="markFileSelected('card_doc_id')">
                </div>
                <div class="doc-upload-card" id="card_doc_license">
                    <i class="fas fa-clinic-medical"></i>
                    <span class="doc-title">Pharmacy License</span>
                    <span class="doc-desc">Valid Board / Operating License</span>
                    <input type="file" id="doc_license" accept="image/*,.pdf" onchange="markFileSelected('card_doc_license')">
                </div>
            </div>
        `;
    } else {
        uploadFields = `
            <div class="doc-upload-grid">
                <div class="doc-upload-card" id="card_doc_id">
                    <i class="fas fa-id-card"></i>
                    <span class="doc-title">Govt. ID / Passport</span>
                    <span class="doc-desc">Required for secured platform access</span>
                    <input type="file" id="doc_id" accept="image/*,.pdf" onchange="markFileSelected('card_doc_id')">
                </div>
            </div>
        `;
    }

    container.innerHTML = `
        ${htmlPrefix}
        ${uploadFields}
        <button class="btn-verify" id="btnSubmitVerification" onclick="submitVerification()">Submit for Verification</button>
    `;
}

function markFileSelected(cardId) {
    const card = document.getElementById(cardId);
    card.classList.add('file-selected');
    card.querySelector('i').className = 'fas fa-check-circle';
}

function submitVerification() {
    const btn = document.getElementById('btnSubmitVerification');
    const docId = document.getElementById('doc_id').files[0];
    
    if(!docId) {
        showToast("Please upload your ID document at minimum.");
        return;
    }

    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Submitting...';
    btn.disabled = true;

    const fd = new FormData();
    fd.append('uid', uid);
    fd.append('role', role);
    
    // Append files if they exist
    if(document.getElementById('doc_id')?.files[0]) fd.append('doc_id', document.getElementById('doc_id').files[0]);
    if(document.getElementById('doc_degree')?.files[0]) fd.append('doc_degree', document.getElementById('doc_degree').files[0]);
    if(document.getElementById('doc_council')?.files[0]) fd.append('doc_council', document.getElementById('doc_council').files[0]);
    if(document.getElementById('doc_apc')?.files[0]) fd.append('doc_apc', document.getElementById('doc_apc').files[0]);
    if(document.getElementById('doc_license')?.files[0]) fd.append('doc_license', document.getElementById('doc_license').files[0]);

    fetch(`${API_BASE}submit_verification.php`, { method: 'POST', body: fd })
    .then(r => r.json())
    .then(data => {
        if(data.status === 'success') {
            showToast("Documents submitted successfully!");
            localStorage.setItem('verification_status', 'pending');
            renderVerificationUI(); // Refresh UI to show pending state
        } else {
            showToast(data.message);
            btn.innerHTML = 'Submit for Verification';
            btn.disabled = false;
        }
    })
    .catch(err => {
        showToast("Network error occurred.");
        btn.innerHTML = 'Submit for Verification';
        btn.disabled = false;
    });
}


// --- Accordion Toggle ---
function toggleCollapse(contentId, headerEl) {
    const content = document.getElementById(contentId);
    if (!content) return;
    if (headerEl) headerEl.classList.toggle('active');
    const expanded = content.classList.toggle('expanded');
    if (typeof window.syncUrlState === 'function') {
        const sectionByContent = {
            accSettingsContent: 'settings',
            accDocsPinContent: 'pin',
            accVerifyContent: 'verification',
            accDangerZoneContent: 'danger'
        };
        const slug = sectionByContent[contentId];
        if (slug) {
            window.syncUrlState({ tab: 'account', section: expanded ? slug : null });
        }
    }
}

// --- SPECIALTY & DEGREE TAG LOGIC ---

function handleSpecialtySelect(sel) {
    const customInput = document.getElementById('specialistCustom');
    if (sel.value === 'Other') {
        sel.style.display = 'none';
        customInput.style.display = 'block';
        customInput.focus();
    } else {
        customInput.style.display = 'none';
    }
}

function addSpecialty() {
    const sel = document.getElementById('specialistSelect');
    const customInput = document.getElementById('specialistCustom');
    let val = sel.value === 'Other' ? customInput.value.trim() : sel.value;
    
    if (!val) return;

    addTagToInput('inp_specialist', val);
    renderTagsUI('specialistTags', 'inp_specialist');
    
    // Reset UI
    sel.value = '';
    sel.style.display = 'block';
    customInput.style.display = 'none';
    customInput.value = '';
}

function addDegree() {
    const input = document.getElementById('degreeInput');
    let val = input.value.trim();
    if (!val) return;

    // Auto-uppercase degree codes (e.g., mbbs -> MBBS)
    val = val.toUpperCase(); 

    addTagToInput('inp_degrees', val);
    renderTagsUI('degreeTags', 'inp_degrees');
    input.value = '';
}

function addTagToInput(inputId, newTag) {
    const hiddenInput = document.getElementById(inputId);
    let current = hiddenInput.value ? hiddenInput.value.split(' | ') : [];
    
    // Prevent exact duplicates
    if (!current.includes(newTag)) {
        current.push(newTag);
        hiddenInput.value = current.join(' | ');
    }
}

function handleServiceSelect(sel) {
    const customInput = document.getElementById('serviceCustom');
    if (!customInput) return;
    if (sel.value === 'Other') {
        sel.style.display = 'none';
        customInput.style.display = 'block';
        customInput.focus();
    } else {
        customInput.style.display = 'none';
    }
}

function addPharmacyService() {
    const sel = document.getElementById('serviceSelect');
    const customInput = document.getElementById('serviceCustom');
    if (!sel) return;
    const val = sel.value === 'Other' ? (customInput?.value || '').trim() : sel.value;
    if (!val) return;
    addTagToInput('inp_services', val);
    renderTagsUI('serviceTags', 'inp_services');
    sel.value = '';
    sel.style.display = 'block';
    if (customInput) {
        customInput.style.display = 'none';
        customInput.value = '';
    }
}

const tagFieldMap = {
    inp_specialist: { areaId: 'specialistInputArea', containerId: 'specialistTags' },
    inp_degrees: { areaId: 'degreeInputArea', containerId: 'degreeTags' },
    inp_services: { areaId: 'serviceInputArea', containerId: 'serviceTags' },
};

function removeDataTag(inputId, tagToRemove) {
    // Prevent removal if we aren't in edit mode
    const meta = tagFieldMap[inputId];
    if (!meta || document.getElementById(meta.areaId)?.classList.contains('input-disabled-overlay')) return;

    const hiddenInput = document.getElementById(inputId);
    let current = hiddenInput.value ? hiddenInput.value.split(' | ') : [];
    
    current = current.filter(t => t !== tagToRemove);
    hiddenInput.value = current.join(' | ');
    
    renderTagsUI(meta.containerId, inputId);
}

function renderTagsUI(containerId, inputId) {
    const container = document.getElementById(containerId);
    const hiddenInput = document.getElementById(inputId);
    if (!container || !hiddenInput) return;

    container.innerHTML = '';
    let tags = hiddenInput.value ? hiddenInput.value.split(' | ').filter(Boolean) : [];
    
    // Check if we are currently editing to display the 'X' button
    const areaId = tagFieldMap[inputId]?.areaId || 'degreeInputArea';
    const isEditing = !document.getElementById(areaId)?.classList.contains('input-disabled-overlay');
    const displayStyle = isEditing ? '' : 'style="display:none;"';
    
    tags.forEach(tag => {
        const el = document.createElement('div');
        el.className = 'data-tag';
        el.innerHTML = `<span>${escapeHTML(tag)}</span> <i class="fas fa-times tag-remove-icon" ${displayStyle} onclick="removeDataTag('${inputId}', '${escapeJsAttr(tag)}')"></i>`;
        container.appendChild(el);
    });
}

// Address combiner (Doctor)
function updateDoctorAddress() {
    const inst = document.getElementById('addr_inst').value.trim();
    const road = document.getElementById('addr_road').value.trim();
    const area = document.getElementById('addr_area').value.trim();
    const combined = `${inst} | ${road} | ${area}`;
    if (document.getElementById('inp_address')) document.getElementById('inp_address').value = combined;
    if (document.getElementById('inp_chamber')) document.getElementById('inp_chamber').value = combined;
}

function refreshGpsPinStatus() {
    const latEl = document.getElementById('inp_latitude');
    const lngEl = document.getElementById('inp_longitude');
    const statusEl = document.getElementById('gpsPinStatus');
    if (!statusEl) return;
    const lat = latEl ? latEl.value.trim() : '';
    const lng = lngEl ? lngEl.value.trim() : '';
    if (lat && lng) {
        statusEl.textContent = `GPS pin set (${Number(lat).toFixed(4)}, ${Number(lng).toFixed(4)})`;
    } else {
        statusEl.textContent = role === 'patient'
            ? 'Optional GPS pin helps match nearby pharmacies & clinics.'
            : 'Optional GPS pin helps patients find you by distance.';
    }
}

function captureProfileGpsPin() {
    if (!navigator.geolocation) {
        if (typeof showToast === 'function') showToast('Geolocation is not supported in this browser.');
        return;
    }
    const statusEl = document.getElementById('gpsPinStatus');
    if (statusEl) statusEl.textContent = 'Detecting current GPS coordinates...';
    navigator.geolocation.getCurrentPosition(
        pos => {
            const lat = Number(pos.coords.latitude).toFixed(7);
            const lng = Number(pos.coords.longitude).toFixed(7);
            const latEl = document.getElementById('inp_latitude');
            const lngEl = document.getElementById('inp_longitude');
            if (latEl) latEl.value = lat;
            if (lngEl) lngEl.value = lng;
            refreshGpsPinStatus();
            if (typeof showToast === 'function') showToast('GPS pin captured. Save Changes to store.');
        },
        err => {
            refreshGpsPinStatus();
            if (typeof showToast === 'function') showToast((err && err.message) ? err.message : 'Unable to access GPS location.');
        },
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

// Dark Mode Toggle
function toggleDarkMode(checkbox) {
    if(checkbox.checked) {
        localStorage.setItem('darkMode', 'true');
        applyDarkMode(true);
    } else {
        localStorage.setItem('darkMode', 'false');
        applyDarkMode(false);
    }
}

function applyDarkMode(isDark) {
    if (isDark) {
        document.body.classList.add('dark-mode');
        const toggle = document.getElementById('darkModeToggle');
        if (toggle) toggle.checked = true;
    } else {
        document.body.classList.remove('dark-mode');
        const toggle = document.getElementById('darkModeToggle');
        if (toggle) toggle.checked = false;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    if(localStorage.getItem('darkMode') === 'true') applyDarkMode(true);
});

// --- PWA Installation Logic ---
let deferredPrompt;

window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    
    const installBtn = document.getElementById('btnInstallPWA');
    if (installBtn) installBtn.style.display = 'inline-flex';
});

window.addEventListener('appinstalled', (evt) => {
    const installBtn = document.getElementById('btnInstallPWA');
    if (installBtn) installBtn.style.display = 'none';
});

function installPWA() {
    if (deferredPrompt) {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then((choiceResult) => {
            if (choiceResult.outcome === 'accepted') {
                document.getElementById('btnInstallPWA').style.display = 'none';
            }
            deferredPrompt = null;
        });
    } else {
        if(typeof showToast === 'function') {
            showToast("App is already installed or browser does not support it.");
        }
    }
}


function goBack() {
    if (role === 'guest') {
        window.location.href = 'patient-dashboard';
    } else if(role) {
        window.location.href = role + '-dashboard';
    } else {
        window.location.href = 'index';
    }
}






