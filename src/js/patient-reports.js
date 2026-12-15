// --- CONFIG ---
const API_BASE = 'api/';

// --- STATE & AUTH CHECK ---
let role, email, name;
let activeTab = 'doctor';
let activeSubFilter = 'all';
let allRecords = [];
let cachedPrescriptions = [];
let pharmacyDirectoryLoaded = false;
let toastTimer = null;
let docsPinState = { hasPin: false, updatedAt: null };
let activeViewerBlobUrl = null;
let activePdfDoc = null;
let activePdfZoom = 1.2;
let activeImgZoom = 1;

const uploadedFileSignatures = new Set(JSON.parse(sessionStorage.getItem('uploadedFileSignatures') || '[]'));
function recordUploadedSignature(sig) {
    uploadedFileSignatures.add(sig);
    try {
        sessionStorage.setItem('uploadedFileSignatures', JSON.stringify([...uploadedFileSignatures]));
    } catch (_) {}
}

dashboardSession('patient').then(user => {
    if (!user) return;
    role = user.role;
    email = user.uid;
    name = user.name;

    const sideNameEl = document.getElementById('sideName');
    const sideAvatarEl = document.getElementById('sideAvatar');
    if (sideNameEl) {
        if (typeof window.renderNameWithBadge === 'function') {
            window.renderNameWithBadge(sideNameEl, name || 'Patient', role, user.is_verified);
        } else {
            sideNameEl.textContent = name || 'Patient';
        }
    }
    if (sideAvatarEl && user.profile_pic) {
        const pic = safeUrl(user.profile_pic, '');
        if (pic) sideAvatarEl.src = pic;
    }

    if (role === 'patient') {
        loadAllDocuments();
        loadPharmacyShares();
        loadDocsPinStatus();
        const urlParams = new URLSearchParams(window.location.search);
        const requestedTab = urlParams.get('tab');
        const requestedFilter = urlParams.get('filter');
        if (requestedTab === 'pharmacy') {
            switchReportTab('pharmacy');
        } else if (requestedTab === 'patient' || requestedTab === 'uploads') {
            switchReportTab('patient');
        } else if (requestedFilter === 'prescriptions' || requestedFilter === 'reports') {
            const pillBtn = document.querySelector(`#doctorSubFilters .subfilter-pill[data-subfilter="${requestedFilter}"]`);
            setDoctorSubFilter(requestedFilter, pillBtn);
        }
    } else {
        for (const id of ['list-prescriptions', 'list-doc-reports']) {
            renderEmpty(document.getElementById(id), 'Sign in with a patient account to view clinical records.');
        }
        renderEmpty(document.getElementById('list-my-uploads'), 'Create an account to store reports.');
    }
});

// --- SIDEBAR (MOBILE) ---
function toggleSidebar() {
    document.getElementById('sidebar')?.classList.toggle('active');
    document.getElementById('sidebarOverlay')?.classList.toggle('active');
}

// --- NAVIGATION TABS & FILTERS ---
function switchReportTab(type) {
    activeTab = type;
    if (typeof window.syncUrlState === 'function') {
        const updates = { tab: type === 'doctor' ? null : type };
        if (type !== 'doctor') updates.filter = null;
        window.syncUrlState(updates);
    }
    document.querySelectorAll('.report-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.tab === type);
    });
    document.querySelectorAll('.tab-content').forEach(c => {
        c.style.display = 'none';
    });

    const toolbar = document.getElementById('recordsToolbar');
    const subFilters = document.getElementById('doctorSubFilters');

    if (type === 'doctor') {
        document.getElementById('doctorDocs').style.display = 'block';
        if (toolbar) toolbar.style.display = 'flex';
        if (subFilters) subFilters.style.display = 'flex';
        renderFilteredDocuments();
    } else if (type === 'patient') {
        document.getElementById('patientDocs').style.display = 'block';
        if (toolbar) toolbar.style.display = 'flex';
        if (subFilters) subFilters.style.display = 'none';
        renderFilteredDocuments();
    } else if (type === 'pharmacy') {
        document.getElementById('pharmacyShareDocs').style.display = 'block';
        if (toolbar) toolbar.style.display = 'none';
        if (role === 'patient') {
            loadPharmacyDirectoryOptions();
            loadPharmacyShares();
        }
    }
}

function setDoctorSubFilter(filterType, pillBtn) {
    activeSubFilter = filterType;
    if (typeof window.syncUrlState === 'function') {
        window.syncUrlState({ filter: filterType === 'all' ? null : filterType });
    }
    document.querySelectorAll('#doctorSubFilters .subfilter-pill').forEach(btn => {
        btn.classList.toggle('active', btn === pillBtn || btn.dataset.subfilter === filterType);
    });
    renderFilteredDocuments();
}

function jumpToRecordFilter(filterType) {
    if (activeTab !== 'doctor') {
        switchReportTab('doctor');
    }
    const targetBtn = document.querySelector(`#doctorSubFilters .subfilter-pill[data-subfilter="${filterType}"]`);
    setDoctorSubFilter(filterType, targetBtn);

    if (filterType === 'prescriptions') {
        document.getElementById('prescriptionsSection')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (filterType === 'reports') {
        document.getElementById('docReportsSection')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function filterRecordsBySearch() {
    const input = document.getElementById('recordsSearchInput');
    const clearBtn = document.getElementById('recordsSearchClear');
    if (clearBtn && input) {
        clearBtn.classList.toggle('visible', input.value.trim().length > 0);
    }
    renderFilteredDocuments();
}

function clearRecordsSearch() {
    const input = document.getElementById('recordsSearchInput');
    if (input) input.value = '';
    filterRecordsBySearch();
}

// --- LOAD & RENDER DOCUMENTS ---
function loadAllDocuments() {
    // Pass &viewer=patient so the API enforces doctor privacy rules
    checkedFetch(`${API_BASE}reports.php?patient_id=${encodeURIComponent(email)}&viewer=patient`)
        .then(res => res.json())
        .then(data => {
            allRecords = Array.isArray(data) ? data : [];
            cachedPrescriptions = allRecords.filter(
                doc => doc.uploaded_by === 'doctor' && doc.report_type === 'Prescription'
            );

            updateRecordMetrics();
            populateShareScopeSelects();
            renderFilteredDocuments();
        })
        .catch(err => {
            for (const id of ['list-prescriptions', 'list-doc-reports', 'list-my-uploads']) {
                const el = document.getElementById(id);
                if (el) el.textContent = err.message;
            }
        });
}

function updateRecordMetrics() {
    let presTotal = 0;
    let repTotal = 0;
    let uploadTotal = 0;

    allRecords.forEach(doc => {
        if (doc.uploaded_by === 'doctor') {
            if (doc.report_type === 'Prescription') presTotal++;
            else repTotal++;
        } else {
            uploadTotal++;
        }
    });

    const total = presTotal + repTotal + uploadTotal;
    const setText = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
    };

    setText('kpiTotalCount', total);
    setText('kpiPrescCount', presTotal);
    setText('kpiReportCount', repTotal);
    setText('kpiUploadCount', uploadTotal);
    setText('tabCountDoctor', presTotal + repTotal);
    setText('tabCountUploads', uploadTotal);
}

function matchesSearch(doc, query) {
    if (!query) return true;
    const haystack = [
        doc.doc_category,
        doc.report_type,
        doc.doctor_name,
        doc.formatted_date,
        doc.content
    ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
    return haystack.includes(query);
}

function renderFilteredDocuments() {
    const presList = document.getElementById('list-prescriptions');
    const repList = document.getElementById('list-doc-reports');
    const myUploads = document.getElementById('list-my-uploads');
    const presSection = document.getElementById('prescriptionsSection');
    const repSection = document.getElementById('docReportsSection');
    if (!presList || !repList || !myUploads) return;

    if (presSection) {
        presSection.style.display = activeSubFilter === 'reports' ? 'none' : 'block';
    }
    if (repSection) {
        repSection.style.display = activeSubFilter === 'prescriptions' ? 'none' : 'block';
    }

    if (role !== 'patient') return;

    const query = (document.getElementById('recordsSearchInput')?.value || '').trim().toLowerCase();
    const doctorPrescriptions = [];
    const doctorReports = [];
    const patientUploads = [];

    allRecords.forEach(doc => {
        if (!matchesSearch(doc, query)) return;
        if (doc.uploaded_by === 'doctor') {
            if (doc.report_type === 'Prescription') doctorPrescriptions.push(doc);
            else doctorReports.push(doc);
        } else {
            patientUploads.push(doc);
        }
    });

    const formatCount = n => `${n} ${n === 1 ? 'item' : 'items'}`;
    const presCountEl = document.getElementById('prescriptionsSectionCount');
    const repCountEl = document.getElementById('docReportsSectionCount');
    const upCountEl = document.getElementById('uploadsSectionCount');
    if (presCountEl) presCountEl.textContent = formatCount(doctorPrescriptions.length);
    if (repCountEl) repCountEl.textContent = formatCount(doctorReports.length);
    if (upCountEl) upCountEl.textContent = formatCount(patientUploads.length);

    if (doctorPrescriptions.length === 0) {
        renderEmpty(
            presList,
            query ? `No prescriptions matching "${query}".` : 'No prescriptions found.'
        );
    } else {
        presList.innerHTML = doctorPrescriptions.map(doc => createDocCard(doc, false)).join('');
    }

    if (doctorReports.length === 0) {
        renderEmpty(
            repList,
            query ? `No medical reports matching "${query}".` : 'No medical reports found.'
        );
    } else {
        repList.innerHTML = doctorReports.map(doc => createDocCard(doc, false)).join('');
    }

    if (patientUploads.length === 0) {
        renderEmpty(
            myUploads,
            query
                ? `No uploads matching "${query}".`
                : 'No uploads yet. Click "Upload Document" to add Blood Tests, X-Rays, or Prescriptions.'
        );
    } else {
        myUploads.innerHTML = patientUploads.map(doc => createDocCard(doc, true)).join('');
    }
}

function renderEmpty(container, msg) {
    if (!container) return;
    container.innerHTML = `<div class="empty-state">${escapeHTML(msg)}</div>`;
}

function createDocCard(data, canDelete) {
    const dateStr = data.formatted_date || 'Unknown Date';
    const isRx = data.report_type === 'Prescription';
    const docName = data.doctor_name ? `Dr. ${data.doctor_name}` : 'Me';
    const title = data.doc_category || data.report_type || 'Medical Document';

    let typeClass = 'type-report';
    let icon = 'fa-vial';
    let pillHtml = `<span class="doc-format-pill doctor">${data.is_manual == 1 ? 'Clinical Note' : 'Lab / Report File'}</span>`;

    if (canDelete) {
        typeClass = 'type-upload';
        icon = 'fa-file-medical';
        pillHtml = '<span class="doc-format-pill patient">My Upload</span>';
    } else if (isRx) {
        typeClass = 'type-rx';
        icon = 'fa-file-prescription';
        const rxFormat = data.is_manual == 1 ? 'Digital Rx' : 'Rx File';
        const includesRxWord = /prescription/i.test(title);
        pillHtml = `<span class="doc-format-pill rx">${includesRxWord ? rxFormat : `Prescription • ${rxFormat}`}</span>`;
    }

    let viewAction = '';
    if (data.is_manual == 1) {
        const safeContent = encodeURIComponent(data.content || '');
        const safeDetails = encodeURIComponent(data.doctor_details || '{}');
        viewAction = `openDocViewer('manual', decodeURIComponent('${escapeJsAttr(safeContent)}'), '${escapeJsAttr(title)}', '${escapeJsAttr(data.doctor_name)}', '${escapeJsAttr(name)}', '${escapeJsAttr(dateStr)}', decodeURIComponent('${safeDetails}'))`;
    } else {
        const filePath = data.file_path || '';
        const authorLabel = data.doctor_name ? `Dr. ${data.doctor_name}` : 'Personal Upload';
        viewAction = `openDocViewer('file', '${escapeJsAttr(filePath)}', '${escapeJsAttr(title)}', '${escapeJsAttr(authorLabel)}', '${escapeJsAttr(name)}', '${escapeJsAttr(dateStr)}', '')`;
    }

    return `
    <div class="doc-card ${typeClass}">
        <div class="doc-info">
            <div class="doc-icon"><i class="fas ${icon}"></i></div>
            <div class="doc-details">
                <div class="doc-title-row">
                    <h4>${escapeHTML(title)}</h4>
                    ${pillHtml}
                </div>
                <p>
                    <span><i class="far fa-calendar-alt"></i> ${escapeHTML(dateStr)}</span>
                    <span><i class="fas ${data.doctor_name ? 'fa-user-md' : 'fa-user'}"></i> By ${escapeHTML(docName)}</span>
                </p>
            </div>
        </div>
        <div class="doc-actions">
            <button type="button" class="btn-view" onclick="${viewAction}"><i class="fas fa-eye"></i> View</button>
            ${isRx && role === 'patient' ? `<button type="button" class="btn-share-rx" onclick="quickSharePrescription(${Number(data.id)})"><i class="fas fa-share-alt"></i> Share Rx</button>` : ''}
            ${canDelete ? `<button type="button" class="btn-delete" onclick="deletePatientReport('${escapeJsAttr(data.id)}')"><i class="fas fa-trash"></i> Delete</button>` : ''}
        </div>
    </div>`;
}

function deletePatientReport(reportId) {
    if (!window.confirm('Are you sure you want to delete this uploaded document?')) return;
    const fd = new FormData();
    fd.append('action', 'delete_report');
    fd.append('report_id', reportId);
    checkedFetch(`${API_BASE}reports.php`, { method: 'POST', body: fd })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'success') {
                showToast('Document deleted.');
                loadAllDocuments();
            } else {
                showToast('Error: ' + (data.message || 'Delete failed'));
            }
        })
        .catch(() => showToast('Network Error during delete'));
}

// --- VIEWER MODAL ---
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

async function openDocViewer(type, content, title, docName, patName, dateStr, drDetailsStr) {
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
        let drDetails = {};
        try {
            drDetails = JSON.parse(drDetailsStr || '{}');
        } catch (_) {}

        viewerContent.innerHTML = statusBar + `
            <div class="rx-paper" id="doc-main-content" style="opacity:0.5; transition:opacity 0.35s ease;">
                <div style="border-bottom:2px solid #000; padding-bottom:15px; margin-bottom:20px;">
                    <h2 style="font-size:1.4rem; margin:0;">Dr. ${escapeHTML(docName)}</h2>
                    <p style="color:#EF4444; font-weight:600; font-size:0.9rem;">${escapeHTML(drDetails.specialist || drDetails.spec || 'Medical Professional')}</p>
                </div>
                <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:20px; font-size:0.9rem;">
                    <span><strong>Patient:</strong> ${escapeHTML(patName)}</span>
                    <span><strong>Date:</strong> ${escapeHTML(dateStr)}</span>
                </div>
                <div class="rx-body-bg">
                    <div style="white-space:pre-wrap; font-family:'Poppins', sans-serif;">${escapeHTML(content)}</div>
                </div>
            </div>`;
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
                    <p class="viewer-file-sub">${escapeHTML(docName || '')}${docName && dateStr ? ' · ' : ''}${escapeHTML(dateStr || '')}</p>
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
        if (stage) stage.innerHTML = '<p class="viewer-error-msg">Document path is unavailable.</p>';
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
            stage.innerHTML = '<div id="viewerPdfPages" class="viewer-pdf-pages"></div>';
            await renderPdfPagesIntoContainer(pdfDoc, document.getElementById('viewerPdfPages'), activePdfZoom);
        } else {
            stage.innerHTML = '<p class="viewer-error-msg">Inline preview is available for PDF, JPG, PNG, and WebP clinical documents.</p>';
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

function closeDocViewer() {
    revokeActiveViewerBlob();
    document.getElementById('documentViewerModal')?.classList.remove('active');
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
        closeDocViewer();
        closeModal();
    }
});

// --- DOCS PRIVACY PIN ---
function loadDocsPinStatus() {
    if (role !== 'patient') return Promise.resolve();
    return checkedFetch(`${API_BASE}users.php?action=get&uid=${encodeURIComponent(email)}`)
        .then(r => r.json())
        .then(data => {
            docsPinState = {
                hasPin: Boolean(data && data.has_docs_pin),
                updatedAt: (data && data.docs_pin_updated_at) || null,
                loaded: true
            };
            const badge = document.getElementById('docsPinBadge');
            if (badge) badge.hidden = !docsPinState.hasPin;
        })
        .catch(() => {});
}

async function openDocsPinModal() {
    if (role !== 'patient') return;
    if (!docsPinState.loaded) {
        await loadDocsPinStatus();
    }
    const modalContent = document.getElementById('modalContent');
    if (!modalContent) return;
    const statusText = docsPinState.hasPin
        ? `Emergency PIN is active${docsPinState.updatedAt ? ' (updated ' + escapeHTML(docsPinState.updatedAt) + ' UTC)' : ''}.`
        : 'No emergency PIN set yet.';

    modalContent.innerHTML = `
        <div class="modal-header-custom">
            <h3><i class="fas fa-key" style="color:var(--primary);"></i> Docs Privacy PIN</h3>
            <p class="section-subtitle" style="margin-top:4px;">If your documents were kept private and you could not unlock them before visiting your doctor, share this PIN in person for temporary 24-hour clinic access.</p>
        </div>
        <div class="pin-status-banner ${docsPinState.hasPin ? 'active' : ''}">
            <i class="fas ${docsPinState.hasPin ? 'fa-shield-alt' : 'fa-info-circle'}"></i>
            <span>${statusText}</span>
        </div>
        <form id="docsPinForm" class="modal-form" style="margin-top:16px;" onsubmit="submitDocsPinForm(event)">
            <label for="docsPinInput">PIN (numbers only, max 6 digits, e.g. 787898)</label>
            <input type="password" id="docsPinInput" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" placeholder="Enter 4–6 digit PIN" required
                   oninput="this.value=this.value.replace(/\\D/g,'').slice(0,6)">
            <label for="docsPinConfirmInput">Confirm PIN</label>
            <input type="password" id="docsPinConfirmInput" inputmode="numeric" maxlength="6" pattern="[0-9]{4,6}" placeholder="Re-enter PIN" required
                   oninput="this.value=this.value.replace(/\\D/g,'').slice(0,6)">
            <p id="docsPinError" class="pin-form-error" role="alert" hidden></p>
            <div style="display:flex; gap:10px; justify-content:flex-end; flex-wrap:wrap; margin-top:14px;">
                ${docsPinState.hasPin ? '<button type="button" class="btn-delete" id="btnRemoveDocsPin" onclick="clearDocsPinSetting()"><i class="fas fa-trash-alt"></i> Remove PIN</button>' : ''}
                <button type="button" class="btn-secondary-outline" onclick="closeModal()">Cancel</button>
                <button type="submit" class="btn-upload-primary" id="btnSaveDocsPin"><i class="fas fa-check"></i> Save Privacy PIN</button>
            </div>
        </form>
    `;
    document.getElementById('dashboardModal').classList.add('active');
}

async function submitDocsPinForm(event) {
    event.preventDefault();
    const pin = (document.getElementById('docsPinInput')?.value || '').trim();
    const confirm = (document.getElementById('docsPinConfirmInput')?.value || '').trim();
    const errEl = document.getElementById('docsPinError');
    const saveBtn = document.getElementById('btnSaveDocsPin');
    if (errEl) { errEl.hidden = true; errEl.textContent = ''; }

    if (!/^\d{4,6}$/.test(pin)) {
        if (errEl) { errEl.textContent = 'PIN must be 4 to 6 numeric digits (e.g. 787898).'; errEl.hidden = false; }
        return;
    }
    if (pin !== confirm) {
        if (errEl) { errEl.textContent = 'PIN and confirmation PIN do not match.'; errEl.hidden = false; }
        return;
    }
    if (saveBtn) saveBtn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('action', 'set_docs_pin');
        fd.append('pin', pin);
        fd.append('confirm_pin', confirm);
        const res = await checkedFetch(`${API_BASE}users.php`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') throw new Error((data && data.message) || 'Failed to save PIN.');
        docsPinState = { hasPin: true, updatedAt: data.docs_pin_updated_at || null };
        const badge = document.getElementById('docsPinBadge');
        if (badge) badge.hidden = false;
        closeModal();
        showToast('Privacy PIN saved.');
    } catch (err) {
        if (errEl) { errEl.textContent = (err && err.message) || 'Failed to save PIN.'; errEl.hidden = false; }
        if (saveBtn) saveBtn.disabled = false;
    }
}

async function clearDocsPinSetting() {
    const errEl = document.getElementById('docsPinError');
    const rmBtn = document.getElementById('btnRemoveDocsPin');
    if (rmBtn) rmBtn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('action', 'clear_docs_pin');
        const res = await checkedFetch(`${API_BASE}users.php`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok || data.status !== 'success') throw new Error((data && data.message) || 'Could not remove PIN.');
        docsPinState = { hasPin: false, updatedAt: null };
        const badge = document.getElementById('docsPinBadge');
        if (badge) badge.hidden = true;
        closeModal();
        showToast('Privacy PIN removed.');
    } catch (err) {
        if (errEl) { errEl.textContent = (err && err.message) || 'Could not remove PIN.'; errEl.hidden = false; }
        if (rmBtn) rmBtn.disabled = false;
    }
}

// Upload modal
function openUploadModal(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    if (role !== 'patient') {
        showToast('Create a patient account to upload reports.');
        return;
    }

    const modalContent = document.getElementById('modalContent');
    modalContent.innerHTML = `
        <div class="modal-header-custom">
            <div class="icon-circle"><i class="fas fa-file-medical"></i></div>
            <h2 style="margin: 0; font-size: 1.4rem;">Upload Document</h2>
            <p style="color: var(--gray); font-size: 0.9rem; margin-top: 5px;">Securely add records to your digital wallet</p>
        </div>

        <div class="modal-form" style="margin-top: 20px;">
            <div class="modern-select-container">
                <label for="reportType" style="font-weight:600; display:block; margin-bottom:8px;">Document Type</label>
                <div class="modern-select-wrapper">
                    <select id="reportType" class="modern-select" onchange="toggleOtherInput(this)">
                        <option value="Blood Test">Blood / Lab Test</option>
                        <option value="X-Ray">X-Ray / Scan</option>
                        <option value="MRI">MRI / CT Scan</option>
                        <option value="ECG">ECG / EKG Report</option>
                        <option value="Prescription">Prescription</option>
                        <option value="Vaccination">Vaccination Record</option>
                        <option value="Other">Other (Specify)</option>
                    </select>
                    <i class="fas fa-chevron-down select-icon"></i>
                </div>
            </div>

            <div id="otherTypeContainer" style="display: none; margin-bottom: 15px;">
                <input type="text" id="otherReportType" class="modern-input" placeholder="E.g., Dental Record, Physiotherapy...">
            </div>

            <div class="modern-upload-box" onclick="document.getElementById('reportFile').click()">
                <input type="file" id="reportFile" style="display:none;" accept="image/jpeg,image/png,image/webp,application/pdf" onchange="updateFileDisplay(this)">
                <div id="uploadContentUi" style="display:flex; flex-direction:column; align-items:center; gap:10px;">
                    <i class="fas fa-cloud-upload-alt" style="font-size: 2.5rem; color: var(--primary);"></i>
                    <p style="font-weight: 500; color: var(--dark); margin:0;">Tap to select a file</p>
                    <span style="font-size: 0.8rem; color: var(--gray);">Supports PDF, JPG, PNG, WebP (Max 8 MB)</span>
                </div>
            </div>

            <div id="fileSelectedName" style="text-align:center; margin-top:15px; display:none; padding: 10px; background: #F0FDF4; border-radius: 8px; border: 1px solid #BBF7D0;">
                <i class="fas fa-check-circle" style="color: var(--secondary);"></i>
                <span class="file-name-display" id="fNameText" style="font-weight: 500; color: #166534;"></span>
            </div>

            <button type="button" id="submitUploadBtn" class="list-btn btn-book"
                    style="width:100%; padding:15px; margin-top:20px; font-size:1rem; border-radius:30px; box-shadow:0 4px 15px rgba(239,68,68,0.3);"
                    onclick="submitReport()"><i class="fas fa-arrow-up"></i> Secure Upload</button>
        </div>`;

    document.getElementById('dashboardModal').classList.add('active');
}

function closeModal() {
    document.getElementById('dashboardModal')?.classList.remove('active');
}

function toggleOtherInput(selectEl) {
    const otherContainer = document.getElementById('otherTypeContainer');
    if (!otherContainer) return;
    if (selectEl.value === 'Other') {
        otherContainer.style.display = 'block';
        document.getElementById('otherReportType')?.focus();
    } else {
        otherContainer.style.display = 'none';
    }
}

function updateFileDisplay(input) {
    if (input.files && input.files[0]) {
        const fNameEl = document.getElementById('fNameText');
        const boxEl = document.getElementById('fileSelectedName');
        if (fNameEl) fNameEl.innerText = input.files[0].name;
        if (boxEl) boxEl.style.display = 'block';
    }
}

function submitReport() {
    const fileInput = document.getElementById('reportFile');
    const file = fileInput?.files?.[0];
    if (!file) {
        showToast('Please select a file first.');
        return;
    }

    if (
        file.size > 8 * 1024 * 1024 ||
        (file.type && !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.type))
    ) {
        showToast('Choose a PDF, JPG, PNG or WebP file smaller than 8 MB.');
        return;
    }

    const fileSignature = `${file.name}_${file.size}`;
    if (uploadedFileSignatures.has(fileSignature)) {
        showToast('You have already uploaded this exact file.');
        return;
    }

    let docType = document.getElementById('reportType')?.value || 'Blood Test';
    if (docType === 'Other') {
        docType = (document.getElementById('otherReportType')?.value || '').trim();
        if (!docType) {
            showToast('Please specify the document type.');
            return;
        }
    }

    const submitBtn = document.getElementById('submitUploadBtn');
    const originalBtnHtml = submitBtn.innerHTML;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading document...';
    submitBtn.disabled = true;

    const fd = new FormData();
    fd.append('action', 'upload');
    fd.append('file', file);
    fd.append('patientId', email);
    fd.append('patientName', name || '');
    fd.append('reportType', 'Patient Upload');
    fd.append('docCategory', docType);
    fd.append('uploadedBy', 'patient');

    checkedFetch(`${API_BASE}reports.php`, { method: 'POST', body: fd })
        .then(r => r.json())
        .then(data => {
            if (data.status === 'success') {
                recordUploadedSignature(fileSignature);
                const uploadUi = document.getElementById('uploadContentUi');
                if (uploadUi) {
                    uploadUi.innerHTML = `
                        <i class="fas fa-check-circle" style="font-size: 3.5rem; color: var(--secondary); margin-bottom: 10px;"></i>
                        <h3 style="color: var(--dark); margin:0;">Upload Successful!</h3>
                        <p style="color: var(--gray); font-size: 0.9rem; margin-top:5px;">Your document is now securely stored.</p>
                    `;
                }
                const selectedBox = document.getElementById('fileSelectedName');
                if (selectedBox) selectedBox.style.display = 'none';
                submitBtn.style.display = 'none';

                showToast('Document Uploaded!');
                loadAllDocuments();
                if (activeTab !== 'patient') switchReportTab('patient');

                setTimeout(() => {
                    closeModal();
                }, 1400);
            } else {
                submitBtn.innerHTML = originalBtnHtml;
                submitBtn.disabled = false;
                showToast('Error: ' + (data.message || 'Upload failed'));
            }
        })
        .catch(() => {
            submitBtn.innerHTML = originalBtnHtml;
            submitBtn.disabled = false;
            showToast('Network Error. Please try again.');
        });
}

// --- TOAST ---
function showToast(message) {
    const toast = document.getElementById('toast-box');
    const msgSpan = document.getElementById('toast-msg');
    if (toast && msgSpan) {
        msgSpan.innerText = message;
        toast.classList.add('show');
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.remove('show');
            toast.classList.remove('active');
        }, 3000);
    }
}

// --- AI SMART SUMMARY ---
function generateSmartSummary() {
    const modal = document.getElementById('aiModal');
    const contentDiv = document.getElementById('aiSummaryContent');

    modal.classList.add('active');
    contentDiv.innerHTML = `
        <div class="ai-loading-container">
            <i class="fas fa-brain ai-brain-icon"></i>
            <p class="ai-loading-text">Analyzing medical records...</p>
            <div class="ai-loading-bar"></div>
        </div>
    `;

    checkedFetch(`${API_BASE}ai_summary.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patientId: email })
    })
        .then(async res => {
            const data = await res.json().catch(() => null);
            if (!data || (!res.ok && !data.error && data.status !== 'error')) {
                throw new Error('Unable to generate summary.');
            }
            return data;
        })
        .then(data => {
            if (data.status === 'error' || data.error) {
                const errSource = data.message || data.error;
                const errorText =
                    typeof errSource === 'object' ? errSource.message || JSON.stringify(errSource) : errSource;
                contentDiv.innerHTML = `<p style="color:#EF4444; text-align:center;"><i class="fas fa-exclamation-triangle"></i> ${escapeHTML(errorText)}</p>`;
                return;
            }

            try {
                const summaryText = data.candidates[0].content.parts[0].text;
                contentDiv.textContent = summaryText;
                contentDiv.style.whiteSpace = 'pre-wrap';
            } catch (e) {
                console.error('Gemini Parsing Error:', e, data);
                contentDiv.innerHTML = `<p style="color:#EF4444; text-align:center;">Received an unexpected format from the AI.</p>`;
            }
        })
        .catch(err => {
            console.error('Network error:', err);
            contentDiv.innerHTML = `<p style="color:#EF4444; text-align:center;">Failed to connect to the AI service. Please try again.</p>`;
        });
}

// --- PHARMACY RX SHARING ---
function populateShareScopeSelects() {
    for (const id of ['shareCodeReportSelect', 'shareDirectReportSelect']) {
        const sel = document.getElementById(id);
        if (!sel) continue;
        const previous = sel.value;
        sel.innerHTML = '<option value="">All My Prescriptions</option>';
        cachedPrescriptions.forEach(rx => {
            const label = `${rx.doc_category || 'Prescription'} — Dr. ${rx.doctor_name || 'Physician'} (${rx.formatted_date || ''})`;
            const opt = document.createElement('option');
            opt.value = String(rx.id);
            opt.textContent = label;
            sel.appendChild(opt);
        });
        if (previous) sel.value = previous;
    }
}

function quickSharePrescription(reportId) {
    switchReportTab('pharmacy');
    const codeSel = document.getElementById('shareCodeReportSelect');
    const dirSel = document.getElementById('shareDirectReportSelect');
    if (codeSel) codeSel.value = String(reportId);
    if (dirSel) dirSel.value = String(reportId);
}

function loadPharmacyDirectoryOptions() {
    if (pharmacyDirectoryLoaded) return;
    const sel = document.getElementById('sharePharmacySelect');
    if (!sel) return;
    checkedFetch(`${API_BASE}pharmacy.php?action=get_directory&limit=50`)
        .then(res => res.json())
        .then(data => {
            const list = Array.isArray(data.pharmacies) ? data.pharmacies : [];
            sel.innerHTML = '<option value="">Select a verified pharmacy...</option>';
            list.forEach(p => {
                const opt = document.createElement('option');
                opt.value = p.uid;
                opt.textContent = `${p.name}${p.location ? ' — ' + p.location : p.address ? ' — ' + p.address : ''}`;
                sel.appendChild(opt);
            });
            if (!list.length) {
                sel.innerHTML = '<option value="">No verified pharmacies registered yet</option>';
            }
            pharmacyDirectoryLoaded = true;
        })
        .catch(() => {
            sel.innerHTML = '<option value="">Unable to load pharmacies</option>';
        });
}

function loadPharmacyShares() {
    const container = document.getElementById('list-pharmacy-shares');
    if (!container) return;
    checkedFetch(`${API_BASE}pharmacy.php?action=list_rx_shares`)
        .then(res => res.json())
        .then(data => {
            const shares = Array.isArray(data.shares) ? data.shares : [];
            const activeCount = shares.filter(s => s.effective_status === 'active').length;
            const badgeEl = document.getElementById('tabCountPharmacy');
            if (badgeEl) badgeEl.textContent = String(activeCount);

            if (!shares.length) {
                renderEmpty(container, 'No pharmacy authorizations created yet.');
                return;
            }
            container.innerHTML = '';
            shares.forEach(s => {
                const isCode = Boolean(s.access_code);
                const statusClass = s.effective_status === 'active' ? 'rx-status-active' : 'rx-status-inactive';
                const statusLabel =
                    s.effective_status === 'active'
                        ? 'Active'
                        : s.effective_status === 'expired'
                          ? 'Expired'
                          : 'Revoked';
                const scopeLabel = s.report_id ? s.report_title || 'Selected Prescription' : 'All Prescriptions';
                const targetLabel = s.pharmacy_name
                    ? `${escapeHTML(s.pharmacy_name)}${s.pharmacy_location ? ' (' + escapeHTML(s.pharmacy_location) + ')' : ''}`
                    : 'Any Verified Pharmacy with Code';
                const expText = s.expires_at ? new Date(s.expires_at.replace(' ', 'T') + 'Z').toLocaleString() : 'No expiry';

                const card = document.createElement('div');
                card.className = `doc-card ${isCode ? 'type-rx' : 'type-upload'}`;
                card.innerHTML = `
                    <div class="doc-info">
                        <div class="doc-icon" style="background:${isCode ? '#ECFDF5' : '#FEF2F2'}; color:${isCode ? '#059669' : '#DC2626'};">
                            <i class="fas ${isCode ? 'fa-key' : 'fa-clinic-medical'}"></i>
                        </div>
                        <div class="doc-details">
                            <div class="doc-title-row">
                                <h4>
                                    ${isCode ? `<span class="rx-code-chip">${escapeHTML(s.access_code)}</span>` : targetLabel}
                                    <span class="rx-status-pill ${statusClass}">${escapeHTML(statusLabel)}</span>
                                </h4>
                            </div>
                            <p>${escapeHTML(scopeLabel)} • ${isCode ? 'Code share' : 'Direct authorization'} • Expires: ${escapeHTML(expText)}</p>
                        </div>
                    </div>
                    <div class="doc-actions">
                        ${isCode && s.effective_status === 'active' ? `<button type="button" class="btn-view" onclick="copyRxCode('${escapeJsAttr(s.access_code)}')"><i class="fas fa-copy"></i> Copy</button>` : ''}
                        ${s.effective_status === 'active' ? `<button type="button" class="btn-delete" onclick="revokeRxShare(${Number(s.id)})"><i class="fas fa-ban"></i> Revoke</button>` : ''}
                    </div>`;
                container.appendChild(card);
            });
        })
        .catch(err => {
            container.innerHTML = `<div class="empty-state">${escapeHTML(err.message || 'Unable to load shares.')}</div>`;
        });
}

function createRxCodeShare() {
    const reportId = document.getElementById('shareCodeReportSelect')?.value || '';
    const ttl = document.getElementById('shareCodeTtlSelect')?.value || '24';
    const fd = new FormData();
    fd.append('action', 'create_rx_share');
    fd.append('mode', 'code');
    fd.append('ttl_hours', ttl);
    if (reportId) fd.append('report_id', reportId);

    checkedFetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'success' && data.share?.access_code) {
                const banner = document.getElementById('generatedRxCodeBanner');
                if (banner) {
                    banner.innerHTML = `
                        <div>
                            <small>Ready to share at pharmacy counter</small>
                            <strong>${escapeHTML(data.share.access_code)}</strong>
                        </div>
                        <button type="button" class="btn-view" onclick="copyRxCode('${escapeJsAttr(data.share.access_code)}')"><i class="fas fa-copy"></i> Copy Code</button>`;
                    banner.style.display = 'flex';
                }
                showToast('Rx Access Code generated.');
                loadPharmacyShares();
            } else {
                showToast(data.message || 'Could not generate Rx Access Code.');
            }
        })
        .catch(err => showToast(err.message || 'Unable to create share.'));
}

function createDirectPharmacyShare() {
    const pharmacyUid = document.getElementById('sharePharmacySelect')?.value || '';
    const reportId = document.getElementById('shareDirectReportSelect')?.value || '';
    const ttl = document.getElementById('shareDirectTtlSelect')?.value || '168';
    if (!pharmacyUid) {
        showToast('Please select a verified pharmacy.');
        return;
    }
    const fd = new FormData();
    fd.append('action', 'create_rx_share');
    fd.append('mode', 'direct');
    fd.append('pharmacy_uid', pharmacyUid);
    fd.append('ttl_hours', ttl);
    if (reportId) fd.append('report_id', reportId);

    checkedFetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'success') {
                showToast('Pharmacy authorized to view selected prescriptions.');
                loadPharmacyShares();
            } else {
                showToast(data.message || 'Could not authorize pharmacy.');
            }
        })
        .catch(err => showToast(err.message || 'Unable to authorize pharmacy.'));
}

function copyRxCode(code) {
    if (navigator.clipboard?.writeText) {
        navigator.clipboard
            .writeText(code)
            .then(() => showToast(`Copied ${code}`))
            .catch(() => showToast(`Rx Code: ${code}`));
    } else {
        showToast(`Rx Code: ${code}`);
    }
}

function revokeRxShare(shareId) {
    const fd = new FormData();
    fd.append('action', 'revoke_rx_share');
    fd.append('share_id', String(shareId));
    checkedFetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd })
        .then(res => res.json())
        .then(data => {
            if (data.status === 'success') {
                showToast('Pharmacy access revoked.');
                loadPharmacyShares();
            } else {
                showToast(data.message || 'Unable to revoke authorization.');
            }
        })
        .catch(err => showToast(err.message || 'Unable to revoke authorization.'));
}
