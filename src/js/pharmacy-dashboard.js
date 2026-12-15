const API_BASE = 'api/';
let pharmacyUser = null;

function pharmacyRedPlusBadgeSvg() {
    return typeof window.getVerifiedBadge === 'function' ? window.getVerifiedBadge('pharmacy', 1) : '';
}

function toggleSidebar() {
    document.getElementById('sidebar')?.classList.toggle('active');
}

document.addEventListener('click', (event) => {
    if (window.innerWidth > 768) return;
    const sidebar = document.getElementById('sidebar');
    if (!sidebar || !sidebar.classList.contains('active')) return;
    if (!sidebar.contains(event.target) && !event.target.closest('.mobile-menu-btn')) {
        sidebar.classList.remove('active');
    }
});

// --- INIT PHARMACY DATA ---
fetch('api/check_session.php').then(async response => {
    const data = await response.json();
    if (!response.ok || data.user?.role !== 'pharmacy') {
        window.location.href = 'login';
        return;
    }
    pharmacyUser = data.user;
    renderHeaderAndSidebar(pharmacyUser);

    try {
        const profRes = await fetch(`${API_BASE}users.php?action=get&uid=${encodeURIComponent(pharmacyUser.uid)}`);
        if (profRes.ok) {
            const fullProfile = await profRes.json();
            if (fullProfile && fullProfile.uid) {
                pharmacyUser = fullProfile;
                renderHeaderAndSidebar(pharmacyUser);
            }
        }
    } catch (_) {
    }
}).catch(() => showToast('Unable to verify your session. Please reload.'));

function renderHeaderAndSidebar(u) {
    const badge = Number(u.is_verified) === 1 ? pharmacyRedPlusBadgeSvg() : '';
    const sideName = document.getElementById('sideName');
    if (sideName) sideName.innerHTML = `${escapeHTML(u.name || 'Pharmacy')} ${badge}`;
    const sideRole = document.getElementById('sideRole');
    if (sideRole) sideRole.textContent = Number(u.is_verified) === 1 ? 'Verified Pharmacy' : 'Pharmacy Account';
    const welcomeTitle = document.getElementById('welcomeTitle');
    if (welcomeTitle) welcomeTitle.innerHTML = `Hello, ${escapeHTML(u.name || 'Pharmacy')} ${badge}`;
    const sideAvatar = document.getElementById('sideAvatar');
    if (sideAvatar && u.profile_pic) sideAvatar.src = safeUrl(u.profile_pic, 'avatar-placeholder.svg');

    const banner = document.getElementById('pharmacyVerifyBanner');
    if (banner) {
        if (Number(u.is_verified) !== 1) {
            const pendingText = u.verification_status === 'pending'
                ? 'Your verification documents are under admin review. Once approved, you can view authorized patient prescriptions and appear in the Pharmacy Directory.'
                : 'Complete your pharmacy profile and submit your license documents to earn your verified Red Plus badge and look up patient-shared prescriptions.';
            banner.innerHTML = `
                <div><strong><i class="fas fa-shield-alt"></i> Verification Required:</strong> ${escapeHTML(pendingText)}</div>
                <button type="button" onclick="window.location.href='profile'">Manage Verification</button>`;
            banner.style.display = 'flex';
        } else {
            banner.style.display = 'none';
        }
    }
}

document.getElementById('currentDate').innerText = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

// --- TAB SWITCHING ---
function switchMainTab(el, tabName) {
    document.querySelectorAll('.tab-item, .nav-item').forEach(t => t.classList.remove('active'));
    if (el) el.classList.add('active');

    const contentArea = document.getElementById('tabContentArea');

    if (tabName === 'home') {
        if (window.feedInterval) clearInterval(window.feedInterval);
        contentArea.innerHTML = `
        <div class="action-section">
            <div class="section-title">Quick Actions</div>
            <div class="quick-actions" id="actionGrid">
                <div class="action-card" id="btnQuickScanBarcode" role="button" tabindex="0" onclick="openRxBarcodeScanner()" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();openRxBarcodeScanner();}"><i class="fas fa-barcode"></i><h4>Scan</h4><p>Scan Patient Rx Bar Code</p></div>
                <div class="action-card" onclick="openPatientSearch()"><i class="fas fa-search"></i><h4>Search Patient</h4><p>Lookup by Rx Access Code</p></div>
            </div>
        </div>`;
    } else if (tabName === 'community') {
        window.location.href = 'community';
    }
}

// --- PATIENT SEARCH ---
function openPatientSearch() {
    const modalContent = document.getElementById('modalContent');
    modalContent.innerHTML = `
        <h2 style="text-align:center; margin-bottom:6px;">Patient Prescription Lookup</h2>
        <p style="text-align:center; font-size:0.85rem; color:var(--gray); margin-bottom:16px;">Enter the patient's <strong>Rx Access Code</strong> to view their authorized prescriptions.</p>
        <div class="rx-search-grid">
            <input type="text" id="rxCodeInput" class="rx-search-input" placeholder="Enter Rx Access Code (e.g. RX7K9M2Q)" style="text-transform:uppercase;" onkeydown="if(event.key==='Enter'){event.preventDefault();performSearch();}">
            <button type="button" class="search-btn-modern" style="margin-right:0;" onclick="performSearch()">Search</button>
        </div>
        <div id="searchResults" style="max-height:420px; overflow-y:auto; margin-top:12px;"></div>`;
    document.getElementById('dashboardModal').classList.add('active');
    setTimeout(() => document.getElementById('rxCodeInput')?.focus(), 50);
}

function performSearch() {
    const rxCode = (document.getElementById('rxCodeInput')?.value || '').trim().toUpperCase();
    const div = document.getElementById('searchResults');
    if (!rxCode) {
        showToast('Enter an Rx Access Code');
        return;
    }

    div.innerHTML = '<div style="padding:16px; color:var(--gray);">Searching authorized records...</div>';

    const params = new URLSearchParams({ action: 'search', code: rxCode });

    fetch(`${API_BASE}users.php?${params.toString()}`)
    .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Patient lookup is unavailable.');
        return data;
    })
    .then(data => {
        div.innerHTML = '';
        if (!Array.isArray(data) || data.length === 0) {
            div.innerHTML = `
                <div style="padding:18px; border:1px dashed var(--border-color); border-radius:12px; color:var(--gray); font-size:0.9rem; line-height:1.5;">
                    No patient-authorized prescription share matched. Ask the patient to share an <strong>Rx Access Code</strong> or authorize your pharmacy in <em>My Medical Records</em>.
                </div>`;
            return;
        }

        data.forEach(user => {
            const scopeBadge = user.share_scope === 'all' ? 'All Prescriptions' : 'Selected Prescriptions';
            const card = document.createElement('div');
            card.style.cssText = 'background:var(--white); border:1px solid var(--border-color); border-radius:12px; overflow:hidden; margin-bottom:15px;';
            card.innerHTML = `
                <div style="padding:14px 16px; background:var(--body-bg); border-bottom:1px solid var(--border-color); display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap;">
                    <div style="display:flex; align-items:center; gap:10px;">
                        <div style="width:40px; height:40px; background:var(--light); border-radius:50%; display:flex; align-items:center; justify-content:center;"><i class="fas fa-user"></i></div>
                        <div><strong>${escapeHTML(user.name)}</strong><br><small style="color:var(--gray);">Authorized Patient</small></div>
                    </div>
                    <span style="font-size:0.75rem; font-weight:600; padding:4px 10px; border-radius:999px; background:#ECFDF5; color:#047857;">${escapeHTML(scopeBadge)}</span>
                </div>
                <div id="records-${escapeHTML(user.uid)}" style="padding:15px;">Loading shared prescriptions...</div>`;
            div.appendChild(card);

            loadPrescriptions(user.uid, rxCode);
        });
    }).catch(error => {
        div.innerHTML = `<div style="padding:14px; border-radius:10px; background:#FEF2F2; color:#B91C1C;">${escapeHTML(error.message)}</div>`;
    });
}

function loadPrescriptions(patientId, accessCode = '') {
    const div = document.getElementById(`records-${patientId}`);
    if (!div) return;

    const params = new URLSearchParams({ action: 'get_prescriptions', patient_id: patientId });
    if (accessCode) params.set('access_code', accessCode);

    fetch(`${API_BASE}reports.php?${params.toString()}`)
    .then(async r => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.message || 'Unable to load shared prescriptions.');
        return data;
    })
    .then(reports => {
        div.innerHTML = '';
        if (!Array.isArray(reports) || reports.length === 0) {
            div.innerHTML = '<small style="color:var(--gray);">No prescriptions available under this authorization.</small>';
            return;
        }

        reports.forEach(r => {
            let viewAction = '';
            if (r.is_manual == 1) {
                const safeContent = encodeURIComponent(r.content || '');
                const safeDetails = encodeURIComponent(r.doctor_details || '{}');
                viewAction = `openDocViewer('manual', decodeURIComponent('${escapeJsAttr(safeContent)}'), 'Prescription: Dr. ${escapeJsAttr(r.doctor_name || 'Physician')}', decodeURIComponent('${escapeJsAttr(safeDetails)}'), '${escapeJsAttr(r.formatted_date || '')}')`;
            } else {
                viewAction = `openDocViewer('file', '${escapeJsAttr(safeUrl(r.file_path))}', 'Prescription Document', '{}', '${escapeJsAttr(r.formatted_date || '')}')`;
            }

            div.innerHTML += `
                <div class="list-item" style="padding:12px 14px; margin-bottom:8px;">
                    <div>
                        <strong>Dr. ${escapeHTML(r.doctor_name || 'Prescribing Doctor')}</strong>
                        <br><small style="color:var(--gray);">${escapeHTML(r.doc_category || 'Prescription')} • ${escapeHTML(r.formatted_date || new Date(r.timestamp).toLocaleDateString())}</small>
                    </div>
                    <button type="button" class="list-btn btn-book" onclick="${viewAction}">View Rx</button>
                </div>`;
        });
    }).catch(error => {
        div.innerHTML = `<div style="color:#B91C1C; font-size:0.88rem;">${escapeHTML(error.message)}</div>`;
    });
}

// --- VIEWER ---
function openDocViewer(type, content, title, drDetailsStr = '{}', dateStr = '') {
    const viewerModal = document.getElementById('documentViewerModal');
    const viewerContent = document.getElementById('docViewerContent');

    const verificationUI = `
        <div id="blockchain-status" style="display:flex; align-items:center; gap:10px; padding:12px 20px; background:#F8FAFC; border:1px solid #E2E8F0; border-radius:30px; margin-bottom:20px; width: fit-content; margin-left: auto; margin-right: auto; transition: all 0.4s ease;">
            <i id="blockchain-icon" class="fas fa-spinner fa-spin" style="color:var(--primary); font-size:1.2rem;"></i>
            <span id="blockchain-text" style="font-weight:600; color:#475569; font-size:0.95rem;">Verifying prescription authorization...</span>
        </div>`;

    let html = verificationUI + '<div id="doc-main-content" style="opacity: 0.5; transition: opacity 0.5s ease;">';

    if (type === 'manual') {
        let dr = {};
        try { dr = JSON.parse(drDetailsStr || '{}') || {}; } catch (_) {}
        const clinicMeta = dr.name
            ? `<div style="font-size:0.85rem; color:var(--gray); margin-bottom:12px;">Prescribed by <strong>Dr. ${escapeHTML(dr.name)}</strong>${dr.reg_num ? ` (Reg: ${escapeHTML(dr.reg_num)})` : ''}${dateStr ? ` • ${escapeHTML(dateStr)}` : ''}</div>`
            : '';
        html += `
            <h2 style="margin-bottom: 8px; border-bottom: 2px solid var(--border-color); padding-bottom: 10px;">${escapeHTML(title)}</h2>
            ${clinicMeta}
            <div style="background: var(--body-bg); padding: 24px; border-radius: 12px; border: 1px solid var(--border-color); overflow-y: auto; max-height: 420px;">
                <pre style="white-space: pre-wrap; font-family: 'Poppins', sans-serif; font-size: 1rem; color: var(--dark); margin:0;">${escapeHTML(content)}</pre>
            </div>
            <div style="text-align:right; margin-top:12px;"><button type="button" class="list-btn btn-book" onclick="window.print()">Print</button></div>`;
    } else {
        html += `<h3 style="margin-bottom: 12px;">${escapeHTML(title)}</h3><a class="list-btn btn-book" href="${escapeHTML(safeUrl(content, '#'))}" target="_blank" rel="noopener noreferrer">Open / Download Prescription File</a>`;
    }

    html += '</div>';

    viewerContent.innerHTML = html;
    viewerModal.classList.add('active');

    setTimeout(() => {
        const statusBox = document.getElementById('blockchain-status');
        const icon = document.getElementById('blockchain-icon');
        const text = document.getElementById('blockchain-text');
        const docContent = document.getElementById('doc-main-content');

        if (statusBox) {
            statusBox.style.background = '#ECFDF5';
            statusBox.style.borderColor = '#10B981';
            icon.className = 'fas fa-link';
            icon.style.color = '#10B981';
            text.innerText = 'Access authorized by patient consent';
            text.style.color = '#065F46';
            docContent.style.opacity = '1';
        }
    }, 600);
}

// --- UTILS ---
function closeDocViewer() { document.getElementById('documentViewerModal').classList.remove('active'); }
function closeModal() { document.getElementById('dashboardModal').classList.remove('active'); }
function showToast(msg) { const b = document.getElementById('toast-box'); if (b) { document.getElementById('toast-msg').innerText = msg; b.classList.add('show'); setTimeout(() => b.classList.remove('show'), 3000); } }
async function logout() {
    try {
        const response = await fetch('api/logout.php', { method: 'POST' });
        if (!response.ok) throw new Error('Sign out failed');
        localStorage.clear();
        window.location.href = 'index.html';
    } catch {
        showToast('Unable to sign out. Please check your connection and try again.');
    }
}

// --- PATIENT RX BARCODE SCANNER (FROM DOCTOR PRESCRIPTIONS ONLY) ---
const rxScannerState = {
    stream: null,
    facingMode: 'environment',
    scanTimer: null,
    detecting: false,
    active: false,
    detector: null,
};
const scannedPrescriptionsById = {};

function requireVerifiedPharmacyForScan() {
    if (!pharmacyUser || Number(pharmacyUser.is_verified) !== 1) {
        showToast('Verify your pharmacy account before scanning patient prescription barcodes.');
        return false;
    }
    return true;
}

function getRxBarcodeDetector() {
    if (!rxScannerState.detector && 'BarcodeDetector' in window) {
        try {
            rxScannerState.detector = new BarcodeDetector({ formats: ['code_128', 'qr_code'] });
        } catch (_) {
            try { rxScannerState.detector = new BarcodeDetector(); } catch (_2) {}
        }
    }
    return rxScannerState.detector;
}

function extractRxCodeCandidate(raw) {
    const cleaned = String(raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^RX[A-Z0-9]{4,20}$/.test(cleaned)) return cleaned;
    return String(raw || '').trim();
}

async function decodeRxCodeFromCanvas(canvas, ctx) {
    if (!canvas || !canvas.width || !canvas.height) return '';
    if (window.MEDeLIFECode128 && typeof window.MEDeLIFECode128.decodeCanvas === 'function') {
        const c128 = window.MEDeLIFECode128.decodeCanvas(canvas, canvas.width, canvas.height);
        if (c128) return extractRxCodeCandidate(c128);
    }
    if (typeof jsQR === 'function' && ctx) {
        try {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const qr = jsQR(imgData.data, canvas.width, canvas.height, { inversionAttempts: 'dontInvert' });
            if (qr && qr.data) return extractRxCodeCandidate(qr.data);
        } catch (_) {}
    }
    const detector = getRxBarcodeDetector();
    if (detector) {
        try {
            const found = await detector.detect(canvas);
            if (Array.isArray(found) && found.length && found[0].rawValue) {
                return extractRxCodeCandidate(found[0].rawValue);
            }
        } catch (_) {}
    }
    return '';
}

function openRxBarcodeScanner() {
    if (!requireVerifiedPharmacyForScan()) return;
    const modal = document.getElementById('rxScannerModal');
    const manualInput = document.getElementById('manualRxBarcodeInput');
    const fileInput = document.getElementById('rxBarcodeImageInput');
    const statusEl = document.getElementById('rxScannerStatus');
    if (!modal) return;

    if (manualInput) manualInput.value = '';
    if (fileInput) fileInput.value = '';
    if (statusEl) statusEl.textContent = 'Align the Code-128 Rx barcode inside the frame';

    modal.classList.add('active');
    rxScannerState.active = true;
    startRxBarcodeCamera();
}

function stopRxBarcodeCamera() {
    if (rxScannerState.scanTimer) {
        clearInterval(rxScannerState.scanTimer);
        rxScannerState.scanTimer = null;
    }
    rxScannerState.detecting = false;
    if (rxScannerState.stream) {
        try { rxScannerState.stream.getTracks().forEach(t => t.stop()); } catch (_) {}
        rxScannerState.stream = null;
    }
    const video = document.getElementById('rxScannerVideo');
    if (video) video.srcObject = null;
}

function closeRxBarcodeScanner() {
    rxScannerState.active = false;
    stopRxBarcodeCamera();
    const modal = document.getElementById('rxScannerModal');
    if (modal) modal.classList.remove('active');
}

async function startRxBarcodeCamera() {
    stopRxBarcodeCamera();
    const overlay = document.getElementById('rxScannerOverlay');
    const overlayMsg = document.getElementById('rxScannerOverlayMsg');
    const video = document.getElementById('rxScannerVideo');
    if (overlay) overlay.style.display = 'flex';
    if (overlayMsg) overlayMsg.textContent = 'Starting camera...';

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (overlayMsg) overlayMsg.textContent = 'Camera unavailable. Upload a barcode image or enter the code below.';
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: rxScannerState.facingMode }, width: { ideal: 960 }, height: { ideal: 540 } },
            audio: false,
        });
        if (!rxScannerState.active) {
            stream.getTracks().forEach(t => t.stop());
            return;
        }
        rxScannerState.stream = stream;
        if (video) {
            video.srcObject = stream;
            await video.play().catch(() => {});
        }
        if (overlay) overlay.style.display = 'none';
        rxScannerState.scanTimer = setInterval(scanRxVideoFrame, 160);
    } catch (_) {
        if (overlayMsg) overlayMsg.textContent = 'Unable to open camera. Upload a barcode image or type the Rx code below.';
    }
}

function switchRxScannerCamera() {
    rxScannerState.facingMode = rxScannerState.facingMode === 'environment' ? 'user' : 'environment';
    startRxBarcodeCamera();
}

async function scanRxVideoFrame() {
    if (!rxScannerState.active || rxScannerState.detecting) return;
    const video = document.getElementById('rxScannerVideo');
    const canvas = document.getElementById('rxScannerHiddenCanvas');
    if (!video || !canvas || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

    rxScannerState.detecting = true;
    try {
        const scale = video.videoWidth > 960 ? (960 / video.videoWidth) : 1;
        canvas.width = Math.max(120, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(60, Math.round(video.videoHeight * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

        const decoded = await decodeRxCodeFromCanvas(canvas, ctx);
        if (decoded && rxScannerState.active) {
            const statusEl = document.getElementById('rxScannerStatus');
            if (statusEl) statusEl.textContent = `Detected ${decoded}. Loading prescriptions...`;
            closeRxBarcodeScanner();
            await resolveScannedRxBarcode(decoded);
        }
    } finally {
        rxScannerState.detecting = false;
    }
}

async function handleRxBarcodeImageUpload(input) {
    const file = input?.files?.[0];
    if (!file) return;
    const statusEl = document.getElementById('rxScannerStatus');
    if (statusEl) statusEl.textContent = 'Reading barcode image...';

    try {
        const imgUrl = URL.createObjectURL(file);
        const img = new Image();
        await new Promise((resolve, reject) => {
            img.onload = resolve;
            img.onerror = () => reject(new Error('Invalid image file.'));
            img.src = imgUrl;
        });

        const canvas = document.getElementById('rxScannerHiddenCanvas');
        const naturalW = img.naturalWidth || img.width || 400;
        const naturalH = img.naturalHeight || img.height || 160;
        const scale = naturalW > 1200 ? (1200 / naturalW) : 1;
        canvas.width = Math.round(naturalW * scale);
        canvas.height = Math.round(naturalH * scale);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(imgUrl);

        const decoded = await decodeRxCodeFromCanvas(canvas, ctx);
        if (!decoded) {
            if (statusEl) statusEl.textContent = 'Could not read a valid Code-128 Rx barcode from that image.';
            showToast('Barcode could not be decoded from the uploaded image.');
            return;
        }
        closeRxBarcodeScanner();
        await resolveScannedRxBarcode(decoded);
    } catch (err) {
        if (statusEl) statusEl.textContent = err.message || 'Failed to inspect image.';
        showToast(err.message || 'Failed to inspect image.');
    }
}

function submitManualRxBarcode() {
    const input = document.getElementById('manualRxBarcodeInput');
    const code = input ? input.value.trim().toUpperCase() : '';
    if (!code) {
        showToast('Enter an Rx barcode code.');
        return;
    }
    closeRxBarcodeScanner();
    resolveScannedRxBarcode(code);
}

async function resolveScannedRxBarcode(rawCode) {
    const code = extractRxCodeCandidate(rawCode);
    const modal = document.getElementById('dashboardModal');
    const content = document.getElementById('modalContent');
    if (!modal || !content) return;

    content.innerHTML = `
        <div class="modal-header-custom">
            <div class="icon-circle"><i class="fas fa-prescription"></i></div>
            <h2 style="margin:0;">Verifying Rx Bar Code...</h2>
            <p style="color:var(--gray); margin-top:4px;">Loading From Doctor prescriptions for ${escapeHTML(code)}</p>
        </div>
    `;
    modal.classList.add('active');

    const fd = new FormData();
    fd.append('action', 'resolve_barcode');
    fd.append('code', code);

    try {
        const res = await fetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.status !== 'success') {
            throw new Error(data.message || 'Barcode could not be verified.');
        }
        renderScannedPatientPrescriptions(data, code);
    } catch (err) {
        content.innerHTML = `
            <div class="modal-header-custom">
                <div class="icon-circle" style="background:#FEE2E2; color:#DC2626;"><i class="fas fa-exclamation-triangle"></i></div>
                <h2 style="margin:0;">Barcode Rejected</h2>
                <p style="color:#DC2626; margin-top:8px;">${escapeHTML(err.message || 'Invalid, revoked, or expired prescription barcode.')}</p>
            </div>
            <div style="text-align:center; margin-top:18px;">
                <button type="button" class="list-btn btn-book" onclick="closeModal(); openRxBarcodeScanner();"><i class="fas fa-barcode"></i> Try Another Scan</button>
            </div>
        `;
    }
}

function viewScannedPrescription(reportId) {
    const d = scannedPrescriptionsById[String(reportId)];
    if (!d) return;
    const title = d.doc_category || d.report_type || 'Prescription';
    if (Number(d.is_manual) === 1) {
        openDocViewer('manual', d.content || '', title, d.doctor_details || '{}', d.formatted_date || '');
    } else {
        openDocViewer('file', d._scoped_file_url || d.file_path || '', title, d.doctor_details || '{}', d.formatted_date || '');
    }
}

function renderScannedPatientPrescriptions(data, usedAccessCode) {
    const content = document.getElementById('modalContent');
    if (!content) return;
    const patient = data.patient || {};
    const prescriptions = Array.isArray(data.prescriptions) ? data.prescriptions : [];
    let patPic = safeUrl(patient.profile_pic, 'avatar-placeholder.svg');
    if (usedAccessCode && patPic && patPic !== 'avatar-placeholder.svg' && !patPic.startsWith('http') && !patPic.startsWith('data:')) {
        patPic = patPic.includes('file.php')
            ? `${patPic}${patPic.includes('?') ? '&' : '?'}access_code=${encodeURIComponent(usedAccessCode)}`
            : `api/file.php?path=${encodeURIComponent(patPic)}&access_code=${encodeURIComponent(usedAccessCode)}`;
    }

    prescriptions.forEach(p => {
        const rawPath = String(p.file_path || '');
        if (usedAccessCode && rawPath) {
            if (rawPath.includes('file.php')) {
                p._scoped_file_url = `${rawPath}${rawPath.includes('?') ? '&' : '?'}access_code=${encodeURIComponent(usedAccessCode)}`;
            } else if (!rawPath.startsWith('http')) {
                p._scoped_file_url = `api/file.php?path=${encodeURIComponent(rawPath)}&access_code=${encodeURIComponent(usedAccessCode)}`;
            }
        }
        scannedPrescriptionsById[String(p.id)] = p;
    });

    const listHtml = prescriptions.length === 0
        ? '<p style="text-align:center; color:var(--gray); padding:20px;">No From Doctor prescriptions available for this patient.</p>'
        : prescriptions.map(d => {
            const title = d.doc_category || d.report_type || 'Prescription';
            const docName = d.doctor_name ? `Dr. ${d.doctor_name}` : 'Doctor';
            const dateStr = d.formatted_date || 'N/A';
            return `
                <div class="list-item" style="border-left:4px solid #10B981;">
                    <div style="display:flex; gap:15px; align-items:center;">
                        <div style="width:45px; height:45px; background:#ECFDF5; color:#10B981; border-radius:10px; display:flex; align-items:center; justify-content:center; font-size:1.3rem;">
                            <i class="fas fa-prescription"></i>
                        </div>
                        <div>
                            <div style="font-weight:700; color:var(--dark); font-size:1rem;">${escapeHTML(title)}</div>
                            <div style="font-size:0.84rem; color:var(--gray);">From ${escapeHTML(docName)} • ${escapeHTML(dateStr)}</div>
                        </div>
                    </div>
                    <button type="button" class="list-btn btn-book" onclick="viewScannedPrescription(${Number(d.id)})"><i class="fas fa-eye"></i> View Rx</button>
                </div>
            `;
        }).join('');

    content.innerHTML = `
        <div class="modal-header-custom">
            <div class="icon-circle"><i class="fas fa-prescription-bottle-alt"></i></div>
            <h2 style="margin:0;">Patient Prescriptions</h2>
            <p style="color:var(--gray); font-size:0.86rem; margin-top:4px;">Verified via Rx Bar Code</p>
        </div>
        <div class="rx-patient-banner" style="margin-top:14px;">
            <img src="${escapeHTML(patPic)}" alt="${escapeHTML(patient.name || 'Patient')}" onerror="this.onerror=null;this.src='avatar-placeholder.svg';">
            <div>
                <div style="font-weight:700; color:var(--dark);">${escapeHTML(patient.name || 'Patient')}</div>
                <div style="font-size:0.82rem; color:var(--gray);">${prescriptions.length} From Doctor Prescription${prescriptions.length === 1 ? '' : 's'}</div>
            </div>
        </div>
        <div class="rx-scan-scope-banner">
            <i class="fas fa-user-shield"></i>
            <span><strong>Scope:</strong> From Doctor — Prescriptions only (Medical Reports &amp; Lab Results are restricted).</span>
        </div>
        <div>${listHtml}</div>
        <div style="display:flex; justify-content:space-between; gap:10px; margin-top:16px; flex-wrap:wrap;">
            <button type="button" class="list-btn btn-view" onclick="closeModal(); openRxBarcodeScanner();"><i class="fas fa-barcode"></i> Scan Another Bar Code</button>
            <button type="button" class="list-btn btn-cancel" onclick="closeModal()">Close</button>
        </div>
    `;
}
