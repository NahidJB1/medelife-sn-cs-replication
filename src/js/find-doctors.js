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

// State Variables
let currentPage = 1;
const limit = 15;
let currentSearch = '';
let currentCategory = 'all';
let currentSort = 'availability';
let isLoading = false;
let hasMore = true;
let loadedDoctorsCount = 0;
let searchTimeout;
let familyBookingMembers = [];
let selectedBookingForUid = '';
let userName, storedEmail;

const specialtiesList = [
    "Allergy & Immunology", "Anesthesiology", "Cardiology", "Cardiothoracic Surgery",
    "Clinical Psychology", "Dermatology", "Emergency Medicine", "Endocrinology",
    "Endodontics", "Gastroenterology", "General Dentistry", "General Practice / Family Medicine",
    "General Surgery", "Geriatrics", "Hematology", "Infectious Disease",
    "Internal Medicine", "Neonatology", "Nephrology", "Neurology", "Neurosurgery",
    "Obstetrics & Gynecology (OB-GYN)", "Occupational Medicine", "Oncology",
    "Ophthalmology (Eye)", "Oral & Maxillofacial Surgery", "Orthodontics",
    "Orthopedic Surgery", "Otolaryngology (ENT – Ear, Nose, Throat)", "Palliative Care",
    "Pathology", "Pediatric Cardiology", "Pediatrics", "Periodontics",
    "Physical Medicine & Rehabilitation (Physiatry)", "Plastic Surgery", "Preventive Medicine",
    "Psychiatry", "Pulmonology (Respiratory Medicine)", "Radiology", "Reproductive Medicine",
    "Rheumatology", "Sports Medicine", "Urology"
];

document.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    const searchName = params.get('name');
    const highlightUid = params.get('uid');
    const qrTokenParam = (params.get('qr') || '').trim();
    const forPatientParam = (params.get('for_patient') || '').trim();

    if (qrTokenParam) {
        const dest = new URL('book-appointment', window.location.href);
        dest.searchParams.set('qr', qrTokenParam);
        if (forPatientParam) dest.searchParams.set('for_patient', forPatientParam);
        window.location.replace(dest.toString());
        return;
    }

    if (searchName) {
        const searchEl = document.getElementById('doctorSearch');
        if (searchEl) searchEl.value = searchName;
        currentSearch = searchName;
    }
    updateSearchClearVisibility();

    if (highlightUid) {
        window.highlightUid = highlightUid;
    }

    const qrModal = document.getElementById('qrScannerModal');
    if (qrModal) {
        new MutationObserver(() => {
            if (!qrModal.classList.contains('active')) stopQrCamera();
        }).observe(qrModal, { attributes: true, attributeFilter: ['class'] });
    }
    window.addEventListener('pagehide', stopQrCamera);

    // Close specialty popover when clicking outside or pressing Escape
    document.addEventListener('click', (e) => {
        const wrapper = document.getElementById('specialtyFilterWrapper');
        const collapse = document.getElementById('specialtiesCollapse');
        if (wrapper && collapse && collapse.classList.contains('expanded') && !wrapper.contains(e.target)) {
            closeSpecialtiesPopover();
        }
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeSpecialtiesPopover();
        }
    });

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
        if (user.role === 'patient') {
            await loadFamilyBookingOptions(forPatientParam);
        }
        renderCategoryChips();
        updateActiveFiltersSummary();
        loadDoctors(true);
        setupInfiniteScroll();
    });
});

// --- FAMILY BOOKING BANNER ---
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
    } catch (e) {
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
    const existing = document.getElementById('familyBookingBanner');
    const info = getBookingTargetInfo();
    if (!info.isFamily) {
        if (existing) existing.remove();
        return;
    }
    const anchor = document.querySelector('.find-doc-toolbar-card') || document.querySelector('.search-sort-container');
    if (!anchor || !anchor.parentNode) return;
    const banner = existing || document.createElement('div');
    banner.id = 'familyBookingBanner';
    banner.className = 'family-booking-banner';
    banner.innerHTML = `
        <div>
            <i class="fas fa-user-friends"></i>
            Booking appointment on behalf of family member: <strong>${escapeHTML(info.name)}</strong>
        </div>
        <div class="family-booking-banner-actions">
            <button type="button" class="btn-outline" onclick="setBookingTargetUid('')">Switch to Myself</button>
            <a href="patient-dashboard?tab=family" class="btn-outline" style="text-decoration:none;">Back to Family</a>
        </div>
    `;
    if (!existing) {
        anchor.parentNode.insertBefore(banner, anchor);
    }
}

function setBookingTargetUid(uid) {
    selectedBookingForUid = uid || '';
    renderFamilyBookingBanner();
}

// --- SEARCH, SPECIALTY POPOVER & SORT ---
function updateSearchClearVisibility() {
    const input = document.getElementById('doctorSearch');
    const btn = document.getElementById('clearSearchBtn');
    if (!input || !btn) return;
    btn.classList.toggle('visible', input.value.trim().length > 0);
}

function handleDoctorSearchInput() {
    updateSearchClearVisibility();
    debounceSearch();
}

function clearDoctorSearch() {
    const input = document.getElementById('doctorSearch');
    if (!input) return;
    input.value = '';
    currentSearch = '';
    updateSearchClearVisibility();
    applyFilters();
}

function debounceSearch() {
    clearTimeout(searchTimeout);
    searchTimeout = setTimeout(() => {
        const input = document.getElementById('doctorSearch');
        currentSearch = input ? input.value.trim() : '';
        applyFilters();
    }, 350);
}

function closeSpecialtiesPopover() {
    const collapse = document.getElementById('specialtiesCollapse');
    const btn = document.getElementById('specialtyToggleBtn') || document.querySelector('.btn-filter-toggle');
    if (collapse) collapse.classList.remove('expanded');
    if (btn) {
        btn.classList.remove('active');
        btn.setAttribute('aria-expanded', 'false');
    }
}

function toggleSpecialties() {
    const collapse = document.getElementById('specialtiesCollapse');
    const btn = document.getElementById('specialtyToggleBtn') || document.querySelector('.btn-filter-toggle');
    if (!collapse || !btn) return;

    const willOpen = !collapse.classList.contains('expanded');
    collapse.classList.toggle('expanded', willOpen);
    btn.classList.toggle('active', willOpen);
    btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');

    if (willOpen) {
        const filterInput = document.getElementById('specialtyFilterInput');
        if (filterInput) {
            filterInput.value = '';
            filterSpecialtyChips();
            setTimeout(() => filterInput.focus(), 40);
        }
    }
}

function filterSpecialtyChips() {
    const filterInput = document.getElementById('specialtyFilterInput');
    const q = (filterInput ? filterInput.value : '').trim().toLowerCase();
    const chips = document.querySelectorAll('#categoryChips .chip');
    chips.forEach(chip => {
        const label = (chip.textContent || '').toLowerCase();
        const isAll = chip.dataset.category === 'all';
        chip.style.display = (!q || isAll || label.includes(q)) ? 'inline-flex' : 'none';
    });
}

function selectCategory(category, element) {
    const normalized = (category === 'All' || category === 'all') ? 'all' : category;
    document.querySelectorAll('#categoryChips .chip').forEach(chip => {
        const isMatch = chip === element || (chip.dataset.category || '') === normalized;
        chip.classList.toggle('active', isMatch);
    });

    const activeSpecEl = document.getElementById('activeSpecialtyText');
    if (activeSpecEl) {
        activeSpecEl.textContent = normalized === 'all' ? 'All' : normalized;
    }

    closeSpecialtiesPopover();
    currentCategory = normalized;
    applyFilters();
}

function resetAllFilters() {
    const searchEl = document.getElementById('doctorSearch');
    if (searchEl) searchEl.value = '';
    currentSearch = '';
    updateSearchClearVisibility();

    currentCategory = 'all';
    const activeSpecEl = document.getElementById('activeSpecialtyText');
    if (activeSpecEl) activeSpecEl.textContent = 'All';
    document.querySelectorAll('#categoryChips .chip').forEach(chip => {
        chip.classList.toggle('active', (chip.dataset.category || '') === 'all');
    });

    const sortEl = document.getElementById('doctorSort');
    if (sortEl) sortEl.value = 'availability';

    applyFilters();
}

function updateActiveFiltersSummary() {
    const countLabel = document.getElementById('directoryCountLabel');
    const pillsEl = document.getElementById('activeFilterPills');

    if (countLabel) {
        if (isLoading && loadedDoctorsCount === 0) {
            countLabel.textContent = 'Loading doctors…';
        } else {
            countLabel.textContent = loadedDoctorsCount === 1
                ? 'Showing 1 doctor'
                : `Showing ${loadedDoctorsCount} doctor${loadedDoctorsCount === 0 ? 's' : 's'}`;
        }
    }

    if (!pillsEl) return;
    const pills = [];
    if (currentSearch) {
        pills.push(
            `<button type="button" class="active-filter-pill" onclick="clearDoctorSearch()" title="Clear search filter">
                <span>Search: ${escapeHTML(currentSearch)}</span>
                <i class="fas fa-times" aria-hidden="true"></i>
            </button>`
        );
    }
    if (currentCategory && currentCategory !== 'all') {
        pills.push(
            `<button type="button" class="active-filter-pill" onclick="selectCategory('all')" title="Clear specialty filter">
                <span>Specialty: ${escapeHTML(currentCategory)}</span>
                <i class="fas fa-times" aria-hidden="true"></i>
            </button>`
        );
    }
    if (pills.length > 0) {
        pills.push(`<button type="button" class="specialty-popover-reset" onclick="resetAllFilters()">Clear all</button>`);
    }
    pillsEl.innerHTML = pills.join('');
}

function applyFilters() {
    const sortEl = document.getElementById('doctorSort');
    currentSort = sortEl ? sortEl.value : 'availability';
    currentPage = 1;
    hasMore = true;
    loadedDoctorsCount = 0;
    loadDoctors(true);
}

// --- DIRECTORY FETCH & RENDER ---
function getSpinnerElement() {
    return document.getElementById('scrollSpinner') || document.getElementById('scrollAnchor');
}

function loadDoctors(reset = false) {
    const grid = document.getElementById('doctorsGrid');
    const spinner = getSpinnerElement();

    if (window.MEDeLIFE_SESSION?.role === 'guest') {
        if (grid) {
            grid.innerHTML = '<div style="grid-column: 1 / -1; text-align: center; padding: 50px; background: var(--white); border: 1px solid var(--border-color); border-radius: 16px; margin-top: 8px;"><i class="fas fa-user-lock" style="font-size: 46px; color: var(--primary); margin-bottom: 18px;"></i><h3 style="color: var(--dark); margin-bottom: 12px;">Account Required</h3><p style="color: var(--gray); margin-bottom: 20px;">You must be a registered patient to browse our network of doctors and book appointments.</p><button class="btn-primary" style="margin-top: 10px; width: auto; padding: 12px 30px;" onclick="window.location.href=\'login?mode=register\'">Create Account</button></div>';
        }
        if (spinner) spinner.style.display = 'none';
        loadedDoctorsCount = 0;
        updateActiveFiltersSummary();
        return;
    }

    if (isLoading || !hasMore) return;

    isLoading = true;
    if (spinner) spinner.style.display = 'block';

    if (reset && grid) {
        grid.innerHTML = '';
        loadedDoctorsCount = 0;
    }
    updateActiveFiltersSummary();

    const params = new URLSearchParams({
        action: 'get_directory',
        page: currentPage,
        limit: limit,
        search: currentSearch,
        category: currentCategory,
        sort: currentSort
    });

    checkedFetch(`${API_BASE}doctors.php?${params.toString()}`)
        .then(response => response.json())
        .then(data => {
            if (data.doctors && data.doctors.length > 0) {
                renderDoctors(data.doctors);
                loadedDoctorsCount += data.doctors.length;
                currentPage++;

                if (data.doctors.length < limit) {
                    hasMore = false;
                    if (spinner) spinner.style.display = 'none';
                }
            } else {
                hasMore = false;
                if (spinner) spinner.style.display = 'none';
                if (reset && grid) {
                    grid.innerHTML = `
                        <div class="booking-empty-card" style="grid-column: 1 / -1;">
                            <i class="fas fa-user-md" style="font-size: 2rem; color: var(--gray); margin-bottom: 10px;"></i>
                            <h3 style="margin: 0 0 6px; color: var(--dark);">No doctors found</h3>
                            <p style="color: var(--gray); margin: 0 0 16px;">Try a different search term or specialty filter.</p>
                            <button type="button" class="btn-secondary-outline" onclick="resetAllFilters()">Show All Doctors</button>
                        </div>
                    `;
                }
            }
        })
        .catch(error => {
            console.error("Error fetching doctors:", error);
            showToast("Failed to load doctors. Please try again.");
        })
        .finally(() => {
            isLoading = false;
            updateActiveFiltersSummary();
        });
}

function renderDoctors(doctors) {
    const grid = document.getElementById('doctorsGrid');
    if (!grid) return;

    doctors.forEach((doc, index) => {
        const card = document.createElement('div');
        card.className = 'doctor-card';
        card.style.animationDelay = `${Math.min(index, 12) * 0.04}s`;

        const avatar = escapeHTML(safeUrl(doc.profile_pic, 'avatar-placeholder.svg'));
        const verifiedIcon = doc.is_verified == 1
            ? (typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('doctor', 1) : '')
            : '';
        const clinicLabel = doc.clinic_name
            ? `${doc.clinic_name}${doc.clinic_address ? ' (' + doc.clinic_address + ')' : ''}`
            : (doc.chamber || doc.address || 'Chamber details unavailable');
        const hoursLabel = doc.time || 'Schedule available on booking';

        const cleanName = String(doc.name || '').replace(/^(?:Dr\.?|Doctor)\s+/i, '');
        const docDisplayName = 'Dr. ' + (cleanName || 'Doctor');
        card.innerHTML = `
            <div>
                <div class="doc-info">
                    <img src="${avatar}" alt="${escapeHTML(docDisplayName)}" class="doc-avatar">
                    <div class="doc-details">
                        <h4>${escapeHTML(docDisplayName)} ${verifiedIcon}</h4>
                        <span class="doc-spec-badge">${escapeHTML(doc.specialist || 'General Practitioner')}</span>
                    </div>
                </div>
                <div class="doc-meta-list" style="margin-top: 12px;">
                    <div class="doc-meta-item" title="${escapeHTML(clinicLabel)}">
                        <i class="fas fa-map-marker-alt" aria-hidden="true"></i>
                        <span>${escapeHTML(clinicLabel)}</span>
                    </div>
                    <div class="doc-meta-item" title="${escapeHTML(hoursLabel)}">
                        <i class="far fa-clock" aria-hidden="true"></i>
                        <span>${escapeHTML(hoursLabel)}</span>
                    </div>
                </div>
            </div>
            <button type="button" class="book-btn" onclick="bookAppointment('${escapeJsAttr(doc.uid)}')">
                <i class="fas fa-calendar-plus" aria-hidden="true"></i> Book Appointment
            </button>
        `;

        if (window.highlightUid && doc.uid === window.highlightUid) {
            card.style.border = '2px solid var(--secondary)';
            card.style.boxShadow = '0 0 20px rgba(16, 185, 129, 0.35)';
            setTimeout(() => {
                card.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 250);
            window.highlightUid = null;
        }

        const avatarImg = card.querySelector('.doc-avatar');
        if (avatarImg) {
            avatarImg.addEventListener('error', () => {
                avatarImg.src = 'avatar-placeholder.svg';
            }, { once: true });
        }

        grid.appendChild(card);
    });
}

function setupInfiniteScroll() {
    const spinner = getSpinnerElement();
    if (!spinner || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
        if (entries[0].isIntersecting && !isLoading && hasMore) {
            loadDoctors();
        }
    }, { rootMargin: '120px' });
    observer.observe(spinner);
}

// --- NAVIGATION TO DEDICATED BOOKING PAGE ---
function buildBookAppointmentUrl(extraParams) {
    const url = new URL('book-appointment', window.location.href);
    Object.entries(extraParams || {}).forEach(([k, v]) => {
        if (v) url.searchParams.set(k, v);
    });
    if (selectedBookingForUid && selectedBookingForUid !== storedEmail) {
        url.searchParams.set('for_patient', selectedBookingForUid);
    }
    return url.toString();
}

function bookAppointment(docId) {
    if (!docId) return;
    window.location.href = buildBookAppointmentUrl({ uid: docId });
}

// --- QR SCANNER & QUICK APPOINTMENT REDIRECT ---
let qrMediaStream = null;
let qrScanInterval = null;
let qrCameraFacing = 'environment';
let isResolvingQr = false;
let lastInvalidQrAt = 0;
let qrScanCanvas = null;
let qrBarcodeDetector = null;

function closeQrScannerModal() {
    stopQrCamera();
    const modal = document.getElementById('qrScannerModal');
    if (modal) modal.classList.remove('active');
}

function stopQrCamera() {
    if (qrScanInterval) {
        clearInterval(qrScanInterval);
        qrScanInterval = null;
    }
    if (qrMediaStream) {
        qrMediaStream.getTracks().forEach(track => {
            try { track.stop(); } catch (_) {}
        });
        qrMediaStream = null;
    }
    const video = document.getElementById('qrCameraVideo');
    if (video) video.srcObject = null;
}

function setQrScanStatus(message) {
    const el = document.getElementById('qrScanStatus');
    if (el) el.textContent = message;
}

function showQrCameraFallback(message) {
    const box = document.getElementById('qrCameraFallback');
    const msg = document.getElementById('qrFallbackMsg');
    if (msg) msg.textContent = message;
    if (box) box.classList.add('visible');
    setQrScanStatus(message);
}

function hideQrCameraFallback() {
    const box = document.getElementById('qrCameraFallback');
    if (box) box.classList.remove('visible');
}

function openQrScannerModal(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    const modal = document.getElementById('qrScannerModal');
    if (!modal) return;
    isResolvingQr = false;
    lastInvalidQrAt = 0;
    hideQrCameraFallback();
    modal.classList.add('active');
    startQrCamera();
}

async function flipQrCamera() {
    qrCameraFacing = qrCameraFacing === 'environment' ? 'user' : 'environment';
    await startQrCamera();
}

async function startQrCamera() {
    stopQrCamera();
    hideQrCameraFallback();
    setQrScanStatus('Starting camera…');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        showQrCameraFallback('Camera access requires a supported browser and HTTPS. You can upload a QR image below.');
        return;
    }

    try {
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { ideal: qrCameraFacing }, width: { ideal: 1280 }, height: { ideal: 720 } },
                audio: false
            });
        } catch (err) {
            if (err && (err.name === 'OverconstrainedError' || err.name === 'ConstraintNotSatisfiedError')) {
                stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            } else {
                throw err;
            }
        }

        const modal = document.getElementById('qrScannerModal');
        if (!modal || !modal.classList.contains('active')) {
            stream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
            return;
        }

        qrMediaStream = stream;
        const video = document.getElementById('qrCameraVideo');
        if (!video) {
            stopQrCamera();
            return;
        }
        video.srcObject = stream;
        await video.play();
        setQrScanStatus("Point your camera at the doctor's QR code.");

        if (navigator.mediaDevices.enumerateDevices) {
            navigator.mediaDevices.enumerateDevices().then(devices => {
                const cameras = devices.filter(d => d.kind === 'videoinput');
                const flipBtn = document.getElementById('flipQrCameraBtn');
                if (flipBtn) flipBtn.style.display = cameras.length > 1 ? 'inline-flex' : 'none';
            }).catch(() => {});
        }

        startQrFrameLoop();
    } catch (err) {
        const msg = err && err.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access or upload a QR image below.'
            : 'Camera not available on this device. Upload a QR code image below.';
        showQrCameraFallback(msg);
    }
}

function decodeQrFromCanvas(canvas, width, height) {
    if (typeof window.jsQR === 'function') {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const imgData = ctx.getImageData(0, 0, width, height);
        const code = window.jsQR(imgData.data, width, height, { inversionAttempts: 'attemptBoth' });
        if (code && code.data) return code.data;
    }
    return null;
}

function startQrFrameLoop() {
    if (qrScanInterval) clearInterval(qrScanInterval);
    if (!qrScanCanvas) qrScanCanvas = document.createElement('canvas');
    if (!qrBarcodeDetector && 'BarcodeDetector' in window) {
        try {
            qrBarcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (_) {
            qrBarcodeDetector = null;
        }
    }

    let frameBusy = false;
    qrScanInterval = setInterval(async () => {
        if (frameBusy || isResolvingQr) return;
        const video = document.getElementById('qrCameraVideo');
        const modal = document.getElementById('qrScannerModal');
        if (!video || !modal || !modal.classList.contains('active') || video.readyState < 2 || !video.videoWidth) {
            return;
        }
        frameBusy = true;
        try {
            const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
            const w = Math.max(1, Math.round(video.videoWidth * scale));
            const h = Math.max(1, Math.round(video.videoHeight * scale));
            qrScanCanvas.width = w;
            qrScanCanvas.height = h;
            const ctx = qrScanCanvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(video, 0, 0, w, h);

            let raw = decodeQrFromCanvas(qrScanCanvas, w, h);
            if (!raw && qrBarcodeDetector) {
                const detected = await qrBarcodeDetector.detect(qrScanCanvas);
                if (detected && detected.length && detected[0].rawValue) {
                    raw = detected[0].rawValue;
                }
            }
            if (raw) {
                await handleScannedQrText(raw);
            }
        } catch (_) {
        } finally {
            frameBusy = false;
        }
    }, 150);
}

async function scanQrFromFile(input) {
    const file = input && input.files && input.files[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = () => reject(new Error('Could not read the selected image.'));
            img.src = url;
        });
        const canvas = document.createElement('canvas');
        const maxSide = 1024;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
        const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);

        let raw = decodeQrFromCanvas(canvas, w, h);
        if (!raw && 'BarcodeDetector' in window) {
            try {
                const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
                const found = await detector.detect(canvas);
                if (found && found.length && found[0].rawValue) raw = found[0].rawValue;
            } catch (_) {}
        }
        if (!raw) {
            showToast('No QR code found in the selected image.');
            setQrScanStatus('No QR code detected. Try a clearer image or use camera.');
            return;
        }
        await handleScannedQrText(raw);
    } catch (err) {
        showToast(err.message || 'Unable to scan image.');
    } finally {
        URL.revokeObjectURL(url);
        input.value = '';
    }
}

function extractDoctorQrToken(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return null;
    try {
        const parsed = new URL(text, window.location.href);
        const token = parsed.searchParams.get('qr');
        if (token && /(find-doctors|book-appointment)(?:\.html)?$/i.test(parsed.pathname)) {
            return token.trim();
        }
    } catch (_) {}
    if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(text)) {
        return text;
    }
    return null;
}

async function handleScannedQrText(rawText) {
    if (isResolvingQr) return;
    const token = extractDoctorQrToken(rawText);
    if (!token) {
        const now = Date.now();
        if (now - lastInvalidQrAt > 2000) {
            lastInvalidQrAt = now;
            setQrScanStatus("Not a MEDeLIFE doctor QR code. Point at the doctor's clinic QR.");
            showToast('Invalid MEDeLIFE doctor QR code.');
        }
        return;
    }
    await resolveDoctorQrToken(token);
}

async function resolveDoctorQrToken(token) {
    if (isResolvingQr) return;
    isResolvingQr = true;
    setQrScanStatus('Verifying doctor QR…');
    try {
        const res = await checkedFetch(`${API_BASE}doctors.php?action=resolve_qr&token=${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!data || !data.doctor) {
            throw new Error('Doctor is currently unavailable.');
        }
        closeQrScannerModal();
        window.location.href = buildBookAppointmentUrl({ qr: data.qr_token || token });
    } catch (err) {
        lastInvalidQrAt = Date.now();
        setQrScanStatus(err.message || 'Unable to verify QR code.');
        showToast(err.message || 'Unable to verify QR code.');
    } finally {
        isResolvingQr = false;
    }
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

function renderCategoryChips() {
    const container = document.getElementById('categoryChips');
    if (!container) return;

    let html = `<button type="button" class="chip active" data-category="all" onclick="selectCategory('all', this)">All</button>`;
    specialtiesList.forEach(spec => {
        html += `<button type="button" class="chip" data-category="${escapeHTML(spec)}" onclick="selectCategory('${escapeJsAttr(spec)}', this)">${escapeHTML(spec)}</button>`;
    });
    container.innerHTML = html;
}
