const API_BASE = 'api/';
let sessionUser = null;
let currentPage = 1;
let currentFilter = 'all';
let searchTimer = null;

const patientPharmacyHubState = {
    activeTab: 'nearby',
    typeFilter: 'all',
    locationQuery: '',
    lat: null,
    lng: null,
    barcodeData: null,
    barcodeMode: 'barcode'
};

function pharmacyRedPlusBadgeSvg() {
    return typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('pharmacy', 1) : '';
}

function goDashboard() {
    const role = sessionUser?.role || 'guest';
    if (role === 'admin') window.location.href = 'admin/admin_dashboard.php';
    else if (role === 'doctor') window.location.href = 'doctor-dashboard';
    else if (role === 'pharmacy') window.location.href = 'pharmacy-dashboard';
    else window.location.href = 'patient-dashboard';
}

function toggleSidebar() {
    document.getElementById('sidebar')?.classList.toggle('active');
}

function showToast(msg) {
    const b = document.getElementById('toast-box');
    const txt = document.getElementById('toast-msg');
    if (b && txt) {
        txt.innerText = msg;
        b.classList.add('show');
        setTimeout(() => b.classList.remove('show'), 3200);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const res = await fetch(`${API_BASE}check_session.php`);
        if (res.ok) {
            const payload = await res.json();
            sessionUser = payload.user || null;
        }
    } catch (_) {}

    if (typeof dashboardSessionLoaded !== 'undefined') {
        dashboardSessionLoaded = true;
    }

    if (sessionUser) {
        if (sessionUser.role === 'pharmacy') {
            window.location.href = 'pharmacy-dashboard';
            return;
        }
        if (sessionUser.role === 'doctor') {
            window.location.href = 'doctor-dashboard';
            return;
        }
        if (sessionUser.role === 'admin') {
            window.location.href = 'admin/admin_dashboard.php';
            return;
        }
    }

    const sideName = document.getElementById('sideName');
    const sideRole = document.getElementById('sideRole');
    const sideAvatar = document.getElementById('sideAvatar');
    const mini = document.getElementById('miniProfileCard');
    const sharesHeaderBtn = document.getElementById('manageRxSharesHeaderBtn');
    const backBtn = document.getElementById('pharmacyBackBtn');

    const isPatient = Boolean(sessionUser && sessionUser.role === 'patient');
    if (sideName) {
        if (typeof window.renderNameWithBadge === 'function' && sessionUser) {
            window.renderNameWithBadge(sideName, sessionUser.name || 'Guest Visitor', sessionUser.role, sessionUser.is_verified);
        } else {
            sideName.textContent = sessionUser?.name || 'Guest Visitor';
        }
    }
    if (sideRole) sideRole.textContent = isPatient ? 'Patient Account' : 'Guest Visitor';
    if (sessionUser?.profile_pic && sideAvatar) {
        sideAvatar.src = safeUrl(sessionUser.profile_pic, 'avatar-placeholder.svg');
    }
    if (!isPatient) {
        if (mini) mini.onclick = () => { window.location.href = 'login?mode=register'; };
        if (backBtn) backBtn.href = sessionUser?.role === 'guest' ? 'patient-dashboard' : 'index';
    } else if (sharesHeaderBtn) {
        sharesHeaderBtn.style.display = 'inline-flex';
    }

    if (isPatient) {
        patientPharmacyHubState.locationQuery = String(sessionUser.area || sessionUser.address || '').trim();
        const nearbyInput = document.getElementById('nearbyLocationInput');
        if (nearbyInput && patientPharmacyHubState.locationQuery) {
            nearbyInput.value = patientPharmacyHubState.locationQuery;
        }
    }

    const modalOverlay = document.getElementById('pharmacyDetailModal');
    if (modalOverlay) {
        modalOverlay.addEventListener('click', (e) => {
            if (e.target === modalOverlay) closePharmacyModal();
        });
    }

    const params = new URLSearchParams(window.location.search);
    const requestedTab = params.get('tab') === 'barcode' ? 'barcode' : patientPharmacyHubState.activeTab;
    if (requestedTab === 'barcode') {
        switchPatientPharmacyHubTab('barcode');
    }

    await Promise.all([
        fetchNearbyPharmaciesAndClinics(),
        loadPharmacies(true),
        loadClinicsDirectory()
    ]);

    const urlUid = params.get('uid');
    if (urlUid) {
        openPharmacyDetails(urlUid);
    }
});

function switchPatientPharmacyHubTab(tab) {
    const target = tab === 'barcode' ? 'barcode' : 'nearby';
    patientPharmacyHubState.activeTab = target;

    const btnNearby = document.getElementById('pharmHubTabBtnNearby');
    const btnBarcode = document.getElementById('pharmHubTabBtnBarcode');
    const panelNearby = document.getElementById('pharmHubPanelNearby');
    const panelBarcode = document.getElementById('pharmHubPanelBarcode');

    if (btnNearby) {
        btnNearby.classList.toggle('active', target === 'nearby');
        btnNearby.setAttribute('aria-selected', String(target === 'nearby'));
    }
    if (btnBarcode) {
        btnBarcode.classList.toggle('active', target === 'barcode');
        btnBarcode.setAttribute('aria-selected', String(target === 'barcode'));
    }
    if (panelNearby) panelNearby.style.display = target === 'nearby' ? 'flex' : 'none';
    if (panelBarcode) panelBarcode.style.display = target === 'barcode' ? 'flex' : 'none';

    if (target === 'barcode') {
        const isPatient = Boolean(sessionUser && sessionUser.role === 'patient');
        const guestGate = document.getElementById('rxBarcodeGuestGate');
        const barcodeContent = document.getElementById('rxBarcodeContent');
        if (!isPatient) {
            if (guestGate) guestGate.style.display = 'flex';
            if (barcodeContent) barcodeContent.style.display = 'none';
            return;
        }
        if (guestGate) guestGate.style.display = 'none';
        if (barcodeContent) barcodeContent.style.display = 'flex';
        if (!patientPharmacyHubState.barcodeData) {
            loadPatientRxBarcode(false);
        } else {
            renderPatientRxBarcodeVisual();
        }
    }
}

function searchNearbyLocation() {
    const input = document.getElementById('nearbyLocationInput');
    patientPharmacyHubState.locationQuery = input ? input.value.trim() : '';
    fetchNearbyPharmaciesAndClinics();
}

function setNearbyProviderType(type) {
    const input = document.getElementById('nearbyLocationInput');
    if (input) patientPharmacyHubState.locationQuery = input.value.trim();
    patientPharmacyHubState.typeFilter = type || 'all';
    document.querySelectorAll('.nearby-type-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.nearbyType === patientPharmacyHubState.typeFilter);
    });
    fetchNearbyPharmaciesAndClinics();
}

function usePatientBrowserGps() {
    if (!navigator.geolocation) {
        showToast('Browser GPS is unavailable on this device.');
        return;
    }
    const input = document.getElementById('nearbyLocationInput');
    if (input) patientPharmacyHubState.locationQuery = input.value.trim();
    showToast('Detecting your location...');
    navigator.geolocation.getCurrentPosition(
        (pos) => {
            patientPharmacyHubState.lat = Number(pos.coords.latitude).toFixed(6);
            patientPharmacyHubState.lng = Number(pos.coords.longitude).toFixed(6);
            fetchNearbyPharmaciesAndClinics();
        },
        () => {
            showToast('Location permission denied. Enter an area or city instead.');
        },
        { enableHighAccuracy: false, timeout: 8000 }
    );
}

function renderNearbyProviderCard(item) {
    const isPharm = item.entity_type === 'pharmacy';
    const badge = isPharm
        ? (Number(item.is_verified) === 1 ? pharmacyRedPlusBadgeSvg() : '')
        : (Number(item.is_verified) === 1 && typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('doctor', 1) : '');
    const avatar = safeUrl(item.profile_pic || '', 'avatar-placeholder.svg');
    const distBadge = item.distance_km !== null && item.distance_km !== undefined
        ? `<span class="nearby-badge-distance"><i class="fas fa-route"></i> ${escapeHTML(String(item.distance_km))} km away</span>`
        : '';
    const subParts = [];
    if (item.services) subParts.push(item.services);
    if (item.area) subParts.push(item.area);
    const addressLine = item.address || item.area || 'Location not specified';
    const typePill = `<span class="nearby-badge-type">${isPharm ? 'Pharmacy' : 'Clinic'}</span>`;

    let actionBtn = '';
    if (isPharm) {
        const authBtn = sessionUser?.role === 'patient'
            ? `<button type="button" class="btn-pharm-auth" onclick="authorizePharmacyDirectFromHub('${escapeJsAttr(item.uid)}', '${escapeJsAttr(item.name)}', this)"><i class="fas fa-prescription-bottle-alt"></i> Authorize Rx</button>`
            : '';
        actionBtn = `${authBtn}<button type="button" class="btn-secondary-outline" onclick="openPharmacyDetails('${escapeJsAttr(item.uid)}')">View Profile</button>`;
    } else {
        actionBtn = `<button type="button" class="btn-secondary-outline" onclick="openClinicDetails('${escapeJsAttr(item.uid)}')">View Profile</button><button type="button" class="btn-pharm-auth" onclick="openBookClinicModal('${escapeJsAttr(item.uid)}', '${escapeJsAttr(item.name)}')"><i class="fas fa-calendar-check"></i> Book Clinic</button>`;
    }

    return `
        <div class="nearby-provider-card" data-entity-type="${isPharm ? 'pharmacy' : 'clinic'}">
            <div class="nearby-provider-main">
                <img class="nearby-provider-avatar" src="${escapeHTML(avatar)}" alt="${escapeHTML(item.name)}" onerror="this.src='avatar-placeholder.svg'">
                <div class="nearby-provider-meta">
                    <h4>${escapeHTML(item.name)} ${badge} ${typePill} ${distBadge}</h4>
                    ${subParts.length ? `<p>${escapeHTML(subParts.join(' · '))}</p>` : ''}
                    <p><i class="fas fa-map-marker-alt" style="color:var(--primary);"></i> ${escapeHTML(addressLine)}</p>
                    ${item.time ? `<p><i class="far fa-clock" style="color:var(--gray);"></i> ${escapeHTML(String(item.time).split(' | ').slice(0, 2).join(' · '))}</p>` : ''}
                </div>
            </div>
            <div class="nearby-provider-actions">${actionBtn}</div>
        </div>
    `;
}

let clinicDirectorySearchTimer = null;
function debounceClinicSearch() {
    clearTimeout(clinicDirectorySearchTimer);
    clinicDirectorySearchTimer = setTimeout(() => loadClinicsDirectory(), 250);
}

async function loadClinicsDirectory() {
    const grid = document.getElementById('clinicsDirectoryGrid');
    if (!grid) return;
    const search = document.getElementById('clinicDirectorySearch')?.value.trim() || '';
    grid.innerHTML = '<div class="pharm-empty-state">Loading verified clinics...</div>';
    try {
        const res = await checkedFetch(`${API_BASE}clinic.php?action=get_directory&search=${encodeURIComponent(search)}`);
        const data = await res.json();
        const clinics = Array.isArray(data.clinics) ? data.clinics : [];
        if (!clinics.length) {
            grid.innerHTML = '<div class="pharm-empty-state">No verified clinics available right now.</div>';
            return;
        }
        grid.innerHTML = clinics.map(c => {
            const badge = Number(c.is_verified) === 1 && typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('doctor', 1) : '';
            const addr = [c.address, c.location].filter(Boolean).join(', ') || 'Address not listed';
            const services = String(c.services || '').split(',').map(s => s.trim()).filter(Boolean);
            const servicesHtml = services.slice(0, 3).map(s => `<span class="pharm-service-pill">${escapeHTML(s)}</span>`).join('')
                + (services.length > 3 ? `<span class="pharm-service-pill">+${services.length - 3} more</span>` : '');
            return `
                <article class="pharm-card" data-clinic-uid="${escapeHTML(c.uid)}">
                    <div class="pharm-card-top">
                        <div class="clinic-emblem-avatar" aria-hidden="true"><i class="fas fa-hospital"></i></div>
                        <div class="pharm-title-wrap">
                            <h3>${escapeHTML(c.name)} ${badge}</h3>
                            <div class="pharm-meta-sub">
                                <span class="nearby-badge-type">Clinic</span>
                                ${c.location ? ` &middot; ${escapeHTML(c.location)}` : ''}
                            </div>
                        </div>
                    </div>
                    <div class="pharm-info-list">
                        <div class="pharm-info-row"><i class="fas fa-map-marker-alt"></i><span>${escapeHTML(addr)}</span></div>
                        <div class="pharm-info-row"><i class="far fa-clock"></i><span>${escapeHTML(c.operating_hours || 'Hours unavailable')}</span></div>
                        ${c.phone ? `<div class="pharm-info-row"><i class="fas fa-phone"></i><span>${escapeHTML(c.phone)}</span></div>` : ''}
                    </div>
                    ${servicesHtml ? `<div class="pharm-services-row">${servicesHtml}</div>` : ''}
                    <div class="pharm-card-footer">
                        <button type="button" class="btn-pharm-view" onclick="openClinicDetails('${escapeJsAttr(c.uid)}')">View Profile</button>
                        <button type="button" class="btn-pharm-auth" onclick="openBookClinicModal('${escapeJsAttr(c.uid)}', '${escapeJsAttr(c.name)}')">
                            <i class="fas fa-calendar-check"></i> Book Clinic
                        </button>
                    </div>
                </article>`;
        }).join('');
    } catch (err) {
        grid.innerHTML = `<div class="pharm-empty-state" style="color:#B91C1C;">${escapeHTML(err.message || 'Unable to load clinics.')}</div>`;
    }
}

async function openClinicDetails(clinicUid) {
    const modal = document.getElementById('pharmacyDetailModal');
    const content = document.getElementById('pharmacyModalContent');
    if (!modal || !content) return;

    content.innerHTML = '<div style="padding:28px; text-align:center; color:var(--gray);">Loading clinic profile...</div>';
    modal.classList.add('active');

    try {
        const res = await checkedFetch(`${API_BASE}clinic.php?action=get_public_profile&uid=${encodeURIComponent(clinicUid)}`);
        const data = await res.json();
        if (!res.ok || !data.clinic) throw new Error(data.message || 'Clinic profile unavailable.');

        const c = data.clinic;
        const doctors = Array.isArray(data.doctors) ? data.doctors : [];
        const badge = Number(c.is_verified) === 1 && typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('doctor', 1) : '';
        const webHref = Number(c.no_website) === 1 ? '' : safeUrl(c.website || '', '');
        const services = String(c.services || '').split(',').map(s => s.trim()).filter(Boolean);

        const doctorsHtml = doctors.length
            ? doctors.map(d => `
                <div style="display:flex; align-items:center; gap:10px; padding:10px 12px; border:1px solid var(--border-color); border-radius:10px; background:var(--body-bg);">
                    <img src="${escapeHTML(safeUrl(d.profile_pic || '', 'avatar-placeholder.svg'))}" alt="Dr. ${escapeHTML(d.name)}" style="width:38px; height:38px; border-radius:50%; object-fit:cover;" onerror="this.src='avatar-placeholder.svg'">
                    <div style="min-width:0; flex:1;">
                        <div style="font-weight:600; font-size:0.9rem;">Dr. ${escapeHTML(d.name)} ${typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('doctor', d.is_verified) : ''}</div>
                        <div style="font-size:0.78rem; color:var(--gray);">${escapeHTML([d.specialist, d.degrees].filter(Boolean).join(' · ') || 'Medical Practitioner')}</div>
                    </div>
                </div>`).join('')
            : '<div style="font-size:0.86rem; color:var(--gray);">Clinic doctor roster not listed yet.</div>';

        content.innerHTML = `
            <div class="pharm-detail-hero">
                <div class="clinic-emblem-avatar" aria-hidden="true"><i class="fas fa-hospital"></i></div>
                <div>
                    <h2 style="margin:0; font-size:1.25rem;">${escapeHTML(c.name)} ${badge}</h2>
                    <p style="margin:3px 0 0; font-size:0.84rem; color:var(--gray);">License: ${escapeHTML(c.license_no)} &middot; ${escapeHTML(c.location)}</p>
                </div>
            </div>
            <div class="pharm-detail-grid">
                <div class="pharm-detail-box"><small>Address</small><strong>${escapeHTML(c.address)}</strong></div>
                <div class="pharm-detail-box"><small>Operating Hours</small><strong>${escapeHTML(c.operating_hours)}</strong></div>
                <div class="pharm-detail-box"><small>Phone</small><strong>${escapeHTML(c.phone)}</strong></div>
                <div class="pharm-detail-box"><small>Website</small><strong>${webHref ? `<a href="${escapeHTML(webHref)}" target="_blank" rel="noopener noreferrer">${escapeHTML(c.website)}</a>` : 'No website'}</strong></div>
            </div>
            ${c.about ? `<p style="font-size:0.9rem; color:var(--dark); margin:0 0 12px;">${escapeHTML(c.about)}</p>` : ''}
            ${services.length ? `<div class="pharm-services-row" style="margin-bottom:14px;">${services.map(s => `<span class="pharm-service-pill">${escapeHTML(s)}</span>`).join('')}</div>` : ''}
            <div style="margin-bottom:16px;">
                <h4 style="margin:0 0 8px; font-size:0.92rem;">Doctors at this Clinic (${doctors.length})</h4>
                <div style="display:flex; flex-direction:column; gap:8px;">${doctorsHtml}</div>
            </div>
            <div style="display:flex; justify-content:flex-end; gap:10px;">
                <button type="button" class="btn-secondary-outline" onclick="closePharmacyModal()">Close</button>
                <button type="button" class="btn-pharm-view" style="flex:0 0 auto; padding:0 18px;" onclick="openBookClinicModal('${escapeJsAttr(c.uid)}', '${escapeJsAttr(c.name)}')">
                    <i class="fas fa-calendar-check" style="margin-right:6px;"></i> Book Clinic Appointment
                </button>
            </div>`;
    } catch (err) {
        content.innerHTML = `<div class="pharm-empty-state" style="color:#B91C1C;">${escapeHTML(err.message || 'Unable to load clinic profile.')}</div>`;
    }
}

async function openBookClinicModal(clinicUid, clinicName) {
    if (!sessionUser || sessionUser.role !== 'patient') {
        showToast('Sign in with a patient account to book a clinic appointment.');
        window.location.href = 'login';
        return;
    }
    const modal = document.getElementById('pharmacyDetailModal');
    const content = document.getElementById('pharmacyModalContent');
    if (!modal || !content) return;
    const tomorrow = new Date(Date.now() + 86400000);
    const defaultVal = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}T10:00`;

    let doctors = [];
    let services = [];
    try {
        const res = await checkedFetch(`${API_BASE}clinic.php?action=get_public_profile&uid=${encodeURIComponent(clinicUid)}`);
        const info = await res.json();
        doctors = Array.isArray(info.doctors) ? info.doctors : [];
        services = String(info.clinic?.services || '').split(',').map(s => s.trim()).filter(Boolean);
    } catch (_) {}

    const doctorOptions = doctors.map(d => `<option value="${escapeHTML(d.uid)}">Dr. ${escapeHTML(d.name)}${d.specialist ? ` (${escapeHTML(d.specialist)})` : ''}</option>`).join('');
    const serviceChips = services.slice(0, 5).map(s => `<button type="button" class="pharm-chip" style="padding:4px 10px; font-size:0.76rem;" onclick="document.getElementById('bookClinicServiceInput').value='${escapeJsAttr(s)}'">${escapeHTML(s)}</button>`).join('');

    content.innerHTML = `
        <h2 style="margin:0 0 6px;">Book Clinic Appointment</h2>
        <p style="color:var(--gray); margin:0 0 16px;">Request a visit with <strong>${escapeHTML(clinicName)}</strong>. Authorized clinic staff will confirm your slot.</p>
        <form onsubmit="submitBookClinic(event, '${escapeJsAttr(clinicUid)}')" style="display:flex; flex-direction:column; gap:12px;">
            <label style="font-size:0.85rem; font-weight:600;">Preferred Date &amp; Time
                <input type="datetime-local" id="bookClinicTimeInput" required class="modern-select" style="width:100%; margin-top:6px;" value="${escapeHTML(defaultVal)}">
            </label>
            <label style="font-size:0.85rem; font-weight:600;">Preferred Doctor (optional)
                <select id="bookClinicDocSelect" class="modern-select" style="width:100%; margin-top:6px;">
                    <option value="">Any Available Clinic Doctor</option>
                    ${doctorOptions}
                </select>
            </label>
            <label style="font-size:0.85rem; font-weight:600;">Service / Consultation Type (optional)
                <input type="text" id="bookClinicServiceInput" class="modern-select" style="width:100%; margin-top:6px;" placeholder="e.g. General Consultation, Blood Screening">
            </label>
            ${serviceChips ? `<div style="display:flex; flex-wrap:wrap; gap:6px;">${serviceChips}</div>` : ''}
            <label style="font-size:0.85rem; font-weight:600;">Visit Notes (optional)
                <textarea id="bookClinicNotesInput" rows="3" class="modern-select" style="width:100%; margin-top:6px; height:auto;" placeholder="Briefly mention symptoms or preferred care..."></textarea>
            </label>
            <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:6px;">
                <button type="button" class="btn-secondary-outline" onclick="closePharmacyModal()">Cancel</button>
                <button type="submit" id="btnSubmitBookClinic" class="btn-pharm-auth">Confirm Booking Request</button>
            </div>
        </form>`;
    modal.classList.add('active');
}

async function submitBookClinic(e, clinicUid) {
    e.preventDefault();
    const timeVal = document.getElementById('bookClinicTimeInput')?.value || '';
    const prefDocVal = document.getElementById('bookClinicDocSelect')?.value || '';
    const serviceVal = document.getElementById('bookClinicServiceInput')?.value.trim() || '';
    const notesVal = document.getElementById('bookClinicNotesInput')?.value.trim() || '';
    const btn = document.getElementById('btnSubmitBookClinic');
    if (btn) btn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('action', 'book_clinic');
        fd.append('clinic_uid', clinicUid);
        fd.append('preferred_time', timeVal);
        if (prefDocVal) fd.append('preferred_doctor_uid', prefDocVal);
        if (serviceVal) fd.append('service_requested', serviceVal);
        fd.append('notes', notesVal);
        const res = await checkedFetch(`${API_BASE}clinic.php`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') throw new Error(data.message || 'Unable to book clinic.');
        closePharmacyModal();
        showToast('Clinic booking request submitted!');
    } catch (err) {
        showToast(err.message);
        if (btn) btn.disabled = false;
    }
}

async function fetchNearbyPharmaciesAndClinics() {
    const resultsEl = document.getElementById('nearbyProvidersResults');
    const bannerEl = document.getElementById('nearbyReferenceBanner');
    if (!resultsEl) return;

    resultsEl.innerHTML = '<div class="pharm-empty-state">Searching nearby verified providers...</div>';

    const params = new URLSearchParams({
        action: 'get_nearby',
        type: patientPharmacyHubState.typeFilter || 'all'
    });
    if (patientPharmacyHubState.locationQuery) {
        params.set('location', patientPharmacyHubState.locationQuery);
    }
    if (patientPharmacyHubState.lat && patientPharmacyHubState.lng) {
        params.set('lat', patientPharmacyHubState.lat);
        params.set('lng', patientPharmacyHubState.lng);
    }

    try {
        const res = await checkedFetch(`${API_BASE}pharmacy.php?${params.toString()}`);
        const data = await res.json();
        const ref = data.reference || {};
        if (bannerEl) {
            if (patientPharmacyHubState.lat && patientPharmacyHubState.lng) {
                bannerEl.innerHTML = `<i class="fas fa-location-crosshairs" style="color:var(--primary);"></i> <span><strong>Sorted by distance</strong> (${escapeHTML(String(patientPharmacyHubState.lat))}, ${escapeHTML(String(patientPharmacyHubState.lng))})</span>`;
            } else if (ref.label) {
                bannerEl.innerHTML = `<i class="fas fa-compass" style="color:var(--primary);"></i> <span>Showing results near: <strong>${escapeHTML(ref.label)}</strong></span>`;
            } else {
                bannerEl.innerHTML = '<i class="fas fa-info-circle"></i> <span>Showing verified pharmacies &amp; clinics (enter an area or use GPS to rank by distance).</span>';
            }
        }
        const items = Array.isArray(data.items) ? data.items : [];
        const fallback = Array.isArray(data.fallback_items) ? data.fallback_items : [];
        if (items.length > 0) {
            resultsEl.innerHTML = items.map(renderNearbyProviderCard).join('');
            return;
        }
        if (fallback.length > 0) {
            resultsEl.innerHTML = `
                <div style="font-size:0.84rem; color:var(--gray); padding:4px 2px;">
                    No exact match found for "${escapeHTML(patientPharmacyHubState.locationQuery)}". Showing other verified providers:
                </div>
                ${fallback.map(renderNearbyProviderCard).join('')}
            `;
            return;
        }
        resultsEl.innerHTML = '<div class="pharm-empty-state">No verified pharmacies or clinics available right now.</div>';
    } catch (err) {
        resultsEl.innerHTML = `<div class="pharm-empty-state" style="color:#B91C1C;">${escapeHTML(err.message || 'Unable to load nearby pharmacies and clinics.')}</div>`;
    }
}

function debouncePharmacySearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadPharmacies(true), 250);
}

function setPharmacyFilter(el, filterValue) {
    currentFilter = filterValue;
    document.querySelectorAll('#pharmacyFilterPills .pharm-chip').forEach((btn) => btn.classList.remove('active'));
    if (el) el.classList.add('active');
    loadPharmacies(true);
}

async function loadPharmacies(reset = true) {
    const grid = document.getElementById('pharmaciesGrid');
    const loadMoreWrap = document.getElementById('pharmacyLoadMoreWrap');
    if (!grid) return;

    if (reset) {
        currentPage = 1;
        grid.innerHTML = '<div class="pharm-empty-state">Loading verified pharmacies...</div>';
    }

    const search = document.getElementById('pharmacySearch')?.value.trim() || '';
    const sort = document.getElementById('pharmacySort')?.value || 'featured';
    const limit = 12;

    const params = new URLSearchParams({
        action: 'get_directory',
        page: String(currentPage),
        limit: String(limit),
        search,
        filter: currentFilter,
        sort
    });

    try {
        const res = await checkedFetch(`${API_BASE}pharmacy.php?${params.toString()}`);
        const data = await res.json();
        const items = Array.isArray(data.pharmacies) ? data.pharmacies : [];

        if (reset) grid.innerHTML = '';

        if (items.length === 0 && currentPage === 1) {
            grid.innerHTML = '<div class="pharm-empty-state">No verified pharmacies matched your search or filter.</div>';
            if (loadMoreWrap) loadMoreWrap.style.display = 'none';
            return;
        }

        const isPatient = Boolean(sessionUser && sessionUser.role === 'patient');
        items.forEach((p) => {
            const avatar = safeUrl(p.profile_pic || '', 'avatar-placeholder.svg');
            const badge = Number(p.is_verified) === 1 ? pharmacyRedPlusBadgeSvg() : '';
            const locationLine = p.location || p.address || 'Location not listed';
            const hoursLine = p.time ? String(p.time).split(' | ').slice(0, 2).join(' · ') : 'Hours not listed';
            const services = String(p.services || '').split(' | ').map((s) => s.trim()).filter(Boolean);
            const servicesHtml = services.slice(0, 3).map((s) => `<span class="pharm-service-pill">${escapeHTML(s)}</span>`).join('')
                + (services.length > 3 ? `<span class="pharm-service-pill">+${services.length - 3} more</span>` : '');

            const card = document.createElement('div');
            card.className = 'pharm-card';
            card.innerHTML = `
                <div class="pharm-card-top">
                    <img class="pharm-avatar" src="${escapeHTML(avatar)}" alt="${escapeHTML(p.name)}">
                    <div class="pharm-title-wrap">
                        <h3>${escapeHTML(p.name)} ${badge}</h3>
                        <div class="pharm-meta-sub">
                            ${p.established_year ? `Est. ${escapeHTML(String(p.established_year))}` : 'Verified Pharmacy'}
                            ${p.reg_num ? ` · Reg: ${escapeHTML(p.reg_num)}` : ''}
                        </div>
                    </div>
                </div>
                <div class="pharm-info-list">
                    <div class="pharm-info-row"><i class="fas fa-map-marker-alt"></i><span>${escapeHTML(locationLine)}</span></div>
                    <div class="pharm-info-row"><i class="far fa-clock"></i><span>${escapeHTML(hoursLine)}</span></div>
                    ${p.phone ? `<div class="pharm-info-row"><i class="fas fa-phone"></i><span>${escapeHTML(p.phone)}</span></div>` : ''}
                </div>
                ${servicesHtml ? `<div class="pharm-services-row">${servicesHtml}</div>` : ''}
                <div class="pharm-card-footer">
                    <button type="button" class="btn-pharm-view" onclick="openPharmacyDetails('${escapeJsAttr(p.uid)}')">View Pharmacy Profile</button>
                    ${isPatient ? `<button type="button" class="btn-pharm-auth" onclick="authorizePharmacyDirectFromHub('${escapeJsAttr(p.uid)}', '${escapeJsAttr(p.name)}', this)"><i class="fas fa-prescription-bottle-alt"></i> Authorize Rx</button>` : ''}
                </div>`;
            const avatarImg = card.querySelector('.pharm-avatar');
            if (avatarImg) {
                avatarImg.addEventListener('error', () => {
                    avatarImg.src = 'avatar-placeholder.svg';
                }, { once: true });
            }
            grid.appendChild(card);
        });

        currentPage += 1;
        if (loadMoreWrap) loadMoreWrap.style.display = items.length >= limit ? 'block' : 'none';
    } catch (_) {
        if (reset) grid.innerHTML = '<div class="pharm-empty-state">Unable to load pharmacy directory right now.</div>';
    }
}

async function openPharmacyDetails(uid) {
    const modal = document.getElementById('pharmacyDetailModal');
    const content = document.getElementById('pharmacyModalContent');
    if (!modal || !content) return;

    content.innerHTML = '<div style="padding:30px; text-align:center; color:var(--gray);">Loading pharmacy profile...</div>';
    modal.classList.add('active');

    try {
        const res = await checkedFetch(`${API_BASE}pharmacy.php?action=get_public_profile&uid=${encodeURIComponent(uid)}`);
        const data = await res.json();
        if (!res.ok || !data.pharmacy) throw new Error(data.message || 'Pharmacy profile unavailable.');

        const p = data.pharmacy;
        const avatar = safeUrl(p.profile_pic || '', 'avatar-placeholder.svg');
        const badge = Number(p.is_verified) === 1 ? pharmacyRedPlusBadgeSvg() : '';
        const websiteUrl = p.website ? safeUrl(p.website, '') : '';
        const hoursTags = String(p.time || '').split(' | ').map((s) => s.trim()).filter(Boolean);
        const services = String(p.services || '').split(' | ').map((s) => s.trim()).filter(Boolean);

        const socialMeta = [
            { key: 'facebook', label: 'Facebook', icon: 'fab fa-facebook' },
            { key: 'instagram', label: 'Instagram', icon: 'fab fa-instagram' },
            { key: 'x', label: 'X', icon: 'fab fa-twitter' },
            { key: 'linkedin', label: 'LinkedIn', icon: 'fab fa-linkedin' },
            { key: 'whatsapp', label: 'WhatsApp', icon: 'fab fa-whatsapp' }
        ];
        const socialLinksObj = (p.social_links && typeof p.social_links === 'object') ? p.social_links : {};
        const socialButtons = socialMeta.map((item) => {
            const href = socialLinksObj[item.key] ? safeUrl(socialLinksObj[item.key], '') : '';
            if (!href) return '';
            return `<a class="pharm-social-btn" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer"><i class="${item.icon}"></i> ${escapeHTML(item.label)}</a>`;
        }).filter(Boolean).join('');

        const patientAuthBlock = sessionUser?.role === 'patient'
            ? `<div style="margin-top:18px; padding-top:16px; border-top:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <span style="font-size:0.85rem; color:var(--gray);">Share prescriptions directly with this pharmacy (7 days, revocable anytime).</span>
                    <button type="button" class="btn-pharm-view" style="flex:0 0 auto;" onclick="authorizePharmacyDirectFromHub('${escapeJsAttr(p.uid)}', '${escapeJsAttr(p.name)}', this)"><i class="fas fa-prescription-bottle-alt"></i> Authorize for My Rx</button>
               </div>`
            : '';

        content.innerHTML = `
            <div class="pharm-detail-hero">
                <img class="pharm-avatar" style="width:72px; height:72px;" src="${escapeHTML(avatar)}" alt="${escapeHTML(p.name)}">
                <div>
                    <h2 style="margin:0; display:flex; align-items:center; gap:8px; flex-wrap:wrap;">${escapeHTML(p.name)} ${badge}</h2>
                    <p style="margin:4px 0 0; font-size:0.88rem; color:var(--gray);">
                        ${p.established_year ? `Established ${escapeHTML(String(p.established_year))}` : 'Verified Pharmacy'}
                        ${p.reg_num ? ` · License/Reg: ${escapeHTML(p.reg_num)}` : ''}
                    </p>
                </div>
            </div>
            ${p.about ? `<p style="font-size:0.92rem; line-height:1.55; margin-bottom:16px; white-space:pre-line;">${escapeHTML(p.about)}</p>` : ''}
            <div class="pharm-detail-grid">
                <div class="pharm-detail-box">
                    <small>Location / Branch</small>
                    <strong>${escapeHTML(p.location || 'Not specified')}</strong>
                    ${p.address ? `<div style="font-size:0.84rem; color:var(--gray); margin-top:4px;">${escapeHTML(p.address)}</div>` : ''}
                </div>
                <div class="pharm-detail-box">
                    <small>Contact &amp; Website</small>
                    <div>${p.phone ? escapeHTML(p.phone) : '<span style="color:var(--gray);">No phone listed</span>'}</div>
                    ${websiteUrl ? `<div style="margin-top:6px;"><a href="${escapeHTML(websiteUrl)}" target="_blank" rel="noopener noreferrer" style="color:var(--primary); font-weight:600; font-size:0.85rem; text-decoration:none;"><i class="fas fa-globe"></i> Visit Website</a></div>` : ''}
                </div>
            </div>
            <div class="pharm-detail-box" style="margin-bottom:14px;">
                <small>Opening &amp; Closing Hours and Days</small>
                ${hoursTags.length
                    ? `<div class="pharm-services-row" style="margin-top:4px;">${hoursTags.map((t) => `<span class="pharm-service-pill">${escapeHTML(t)}</span>`).join('')}</div>`
                    : '<span style="font-size:0.86rem; color:var(--gray);">Operating hours not configured yet</span>'}
            </div>
            ${services.length ? `
                <div class="pharm-detail-box" style="margin-bottom:14px;">
                    <small>Services &amp; Facilities</small>
                    <div class="pharm-services-row" style="margin-top:4px;">${services.map((s) => `<span class="pharm-service-pill">${escapeHTML(s)}</span>`).join('')}</div>
                </div>` : ''}
            ${socialButtons ? `<div class="pharm-detail-box"><small>Social Channels</small><div class="pharm-social-links">${socialButtons}</div></div>` : ''}
            ${patientAuthBlock}`;
        const modalAvatar = content.querySelector('.pharm-avatar');
        if (modalAvatar) {
            modalAvatar.addEventListener('error', () => {
                modalAvatar.src = 'avatar-placeholder.svg';
            }, { once: true });
        }
    } catch (err) {
        content.innerHTML = `<div style="padding:20px; color:#B91C1C;">${escapeHTML(err.message)}</div>`;
    }
}

function closePharmacyModal() {
    document.getElementById('pharmacyDetailModal')?.classList.remove('active');
}

function authorizePharmacyDirectFromHub(pharmacyUid, pharmacyName, btnEl) {
    if (!sessionUser || sessionUser.role !== 'patient') {
        showToast('Please log in with a patient account to authorize a pharmacy.');
        return;
    }
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.innerText = 'Authorizing...';
    }
    const fd = new FormData();
    fd.append('action', 'create_rx_share');
    fd.append('mode', 'direct');
    fd.append('pharmacy_uid', pharmacyUid);
    fd.append('ttl_hours', '168');

    checkedFetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd })
        .then((r) => r.json())
        .then((data) => {
            if (data.status === 'success') {
                showToast(`${pharmacyName} can now view your doctor prescriptions.`);
                if (btnEl) {
                    btnEl.innerHTML = '<i class="fas fa-check"></i> Authorized';
                }
            } else {
                showToast(data.message || 'Unable to authorize pharmacy.');
                if (btnEl) {
                    btnEl.disabled = false;
                    btnEl.innerHTML = '<i class="fas fa-prescription-bottle-alt"></i> Authorize Rx';
                }
            }
        })
        .catch((err) => {
            showToast(err.message || 'Unable to authorize pharmacy.');
            if (btnEl) {
                btnEl.disabled = false;
                btnEl.innerHTML = '<i class="fas fa-prescription-bottle-alt"></i> Authorize Rx';
            }
        });
}

function loadPatientRxBarcode(regenerate = false) {
    const codeEl = document.getElementById('patientRxCodeText');
    const metaEl = document.getElementById('patientRxBarcodeMeta');
    if (codeEl) codeEl.innerText = regenerate ? 'Regenerating...' : 'Loading...';
    if (metaEl) metaEl.innerText = 'Preparing your Rx bar code...';

    const fd = new FormData();
    fd.append('action', 'get_or_create_rx_barcode');
    if (regenerate) fd.append('regenerate', '1');

    checkedFetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd })
        .then((r) => r.json())
        .then((data) => {
            if (data.status !== 'success') {
                throw new Error(data.message || 'Unable to generate Rx bar code.');
            }
            patientPharmacyHubState.barcodeData = data;
            renderPatientRxBarcodeVisual();
            if (regenerate) showToast('New Rx Bar Code generated.');
        })
        .catch((err) => {
            if (codeEl) codeEl.innerText = 'Unavailable';
            if (metaEl) metaEl.innerText = err.message || 'Unable to generate Rx bar code.';
            showToast(err.message || 'Unable to generate Rx bar code.');
        });
}

function togglePatientRxBarcodeMode() {
    patientPharmacyHubState.barcodeMode = patientPharmacyHubState.barcodeMode === 'barcode' ? 'qr' : 'barcode';
    renderPatientRxBarcodeVisual();
}

function renderPatientRxBarcodeVisual() {
    const canvas = document.getElementById('patientRxBarcodeCanvas');
    const codeEl = document.getElementById('patientRxCodeText');
    const metaEl = document.getElementById('patientRxBarcodeMeta');
    const toggleBtn = document.getElementById('btnTogglePatientBarcodeMode');
    const data = patientPharmacyHubState.barcodeData;
    if (!canvas || !data || !data.access_code) return;

    const isBarcode = patientPharmacyHubState.barcodeMode !== 'qr';
    if (toggleBtn) {
        toggleBtn.innerHTML = isBarcode
            ? '<i class="fas fa-qrcode"></i> Show QR'
            : '<i class="fas fa-barcode"></i> Show Bar Code';
    }

    if (isBarcode) {
        if (window.MEDeLIFECode128 && typeof window.MEDeLIFECode128.renderToCanvas === 'function') {
            window.MEDeLIFECode128.renderToCanvas(canvas, data.access_code, { moduleWidth: 3, barHeight: 110, quietModules: 14, showText: false });
        }
    } else if (typeof qrcode === 'function') {
        const qr = qrcode(0, 'M');
        qr.addData(data.access_code);
        qr.make();
        const count = qr.getModuleCount();
        const size = 216;
        const cell = Math.max(4, Math.floor((size - 24) / count));
        const total = count * cell + 24;
        canvas.width = total;
        canvas.height = total;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, total, total);
        ctx.fillStyle = '#0F172A';
        for (let r = 0; r < count; r++) {
            for (let c = 0; c < count; c++) {
                if (qr.isDark(r, c)) {
                    ctx.fillRect(12 + c * cell, 12 + r * cell, cell, cell);
                }
            }
        }
    }

    if (codeEl) codeEl.innerText = data.access_code;
    if (metaEl) {
        const rxCount = Number(data.rx_count || 0);
        const expText = data.expires_at ? String(data.expires_at).slice(0, 16).replace('T', ' ') : '7 days';
        metaEl.innerText = `Covers ${rxCount} doctor prescription${rxCount === 1 ? '' : 's'} · Expires ${expText}`;
    }
}

function downloadPatientRxBarcode() {
    const canvas = document.getElementById('patientRxBarcodeCanvas');
    const code = patientPharmacyHubState.barcodeData?.access_code || 'rx';
    if (!canvas) return;
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `medelife-${code.toLowerCase()}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
}

function revokePatientRxBarcode() {
    const fd = new FormData();
    fd.append('action', 'revoke_rx_barcode');
    checkedFetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd })
        .then((r) => r.json())
        .then((data) => {
            if (data.status === 'success') {
                patientPharmacyHubState.barcodeData = null;
                const codeEl = document.getElementById('patientRxCodeText');
                const metaEl = document.getElementById('patientRxBarcodeMeta');
                const canvas = document.getElementById('patientRxBarcodeCanvas');
                if (codeEl) codeEl.innerText = 'Revoked';
                if (metaEl) metaEl.innerText = 'Previous Rx Bar Code revoked. Click "New Bar Code" anytime to generate a new one.';
                if (canvas) {
                    const ctx = canvas.getContext('2d');
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                }
                showToast('Rx Bar Code revoked.');
            } else {
                showToast(data.message || 'Unable to revoke Rx bar code.');
            }
        })
        .catch((err) => showToast(err.message || 'Unable to revoke Rx bar code.'));
}
