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

let role, name, currentUserData;
window.dashboardReady = dashboardSession('patient').then(user => {
    if(!user)return;
    role=user.role; name=user.name; currentUserData=user;
    const sideNameEl=document.getElementById('sideName');
    const welcomeEl=document.getElementById('welcomeTitle');
    if (typeof window.renderNameWithBadge === 'function') {
        window.renderNameWithBadge(sideNameEl, name, role, user.is_verified);
        window.renderNameWithBadge(welcomeEl, name, role, user.is_verified, 'Hello, ');
    } else {
        if (sideNameEl) sideNameEl.textContent=name;
        if (welcomeEl) welcomeEl.textContent='Hello, '+name;
    }
    document.getElementById('sideRole').textContent=role==='guest'?'Guest preview':'Patient Account';
    document.getElementById('currentDate').textContent=new Date().toLocaleDateString(undefined,{weekday:'long',year:'numeric',month:'long',day:'numeric'});
    if(user.profile_pic)document.getElementById('sideAvatar').src=user.profile_pic;
    if(role==='patient') {
        startEmergencyPolling();
        if (typeof refreshFamilyPendingBadge === 'function') {
            refreshFamilyPendingBadge();
        }
        const params = new URLSearchParams(window.location.search);
        const familyQr = (params.get('family_qr') || '').trim();
        const requestedTab = (params.get('tab') || '').trim();
        const requestedSubTab = (params.get('subtab') || '').trim();
        if (familyQr) {
            const famNav = document.querySelector(".nav-item[onclick*=\"'family'\"]");
            switchMainTab(famNav, 'family');
            if (typeof resolveFamilyQrToken === 'function') {
                resolveFamilyQrToken(familyQr);
            }
        } else if (requestedTab === 'family' || requestedTab === 'angel' || requestedTab === 'log' || requestedTab === 'notifications') {
            const reqNav = document.querySelector(`.nav-item[onclick*="'${requestedTab}'"]`) || document.querySelector(`.tab-item[onclick*="'${requestedTab}'"]`);
            switchMainTab(reqNav, requestedTab);
            if (requestedTab === 'family' && requestedSubTab && typeof switchFamilySubTab === 'function') {
                switchFamilySubTab(requestedSubTab);
            }
        }
    }
});

// Badges are provided cleanly by window.getVerifiedBadge in safe-render.js.

// --- TAB SWITCHING ---
function switchMainTab(el, tabName) {
    if ((tabName === 'angel' || tabName === 'log' || tabName === 'family') && window.checkGuestAction && window.checkGuestAction(window.event)) {
        return;
    }

    document.querySelectorAll('.tab-item').forEach(t => t.classList.remove('active'));
    if (el && el.classList.contains('tab-item')) {
        el.classList.add('active');
    }

    const sideNavs = document.querySelectorAll('.nav-item');
    sideNavs.forEach(t => t.classList.remove('active'));

    const mainTabs = document.getElementById('mainTabs');
    const contentArea = document.getElementById('tabContentArea');
    const familyTab = document.getElementById('familyTab');
    const angelTab = document.getElementById('angelTab');
    const logTab = document.getElementById('logTab');

    if (familyTab) familyTab.style.display = 'none';
    if (angelTab) angelTab.style.display = 'none';
    if (logTab) logTab.style.display = 'none';

    const openSidebar = document.getElementById('sidebar');
    if (openSidebar && openSidebar.classList.contains('active') && typeof toggleSidebar === 'function') {
        toggleSidebar();
    }

    const targetSideNav = (el && el.classList && el.classList.contains('nav-item'))
        ? el
        : document.querySelector(`.nav-item[onclick*="'${tabName}'"]`);

    if (tabName === 'home') {
        if (typeof window.syncUrlState === 'function') window.syncUrlState({ tab: null, subtab: null });
        if (sideNavs[0]) sideNavs[0].classList.add('active');
        if (mainTabs) mainTabs.style.display = '';
        if (contentArea) contentArea.style.display = '';
        window.location.href = window.location.pathname;
    } else if (tabName === 'notifications') {
        if (typeof window.syncUrlState === 'function') window.syncUrlState({ tab: 'notifications', subtab: null });
        if (mainTabs) mainTabs.style.display = '';
        if (contentArea) contentArea.style.display = '';
        loadNotifications(contentArea, role);
    } else if (tabName === 'family') {
        if (typeof window.syncUrlState === 'function') window.syncUrlState({ tab: 'family' });
        if (targetSideNav) targetSideNav.classList.add('active');
        if (mainTabs) mainTabs.style.display = 'none';
        if (contentArea) contentArea.style.display = 'none';
        if (familyTab) familyTab.style.display = 'block';
        if (typeof closeFamilyWorkspace === 'function') closeFamilyWorkspace(true);
        if (typeof loadFamilyOverview === 'function') loadFamilyOverview();
    } else if (tabName === 'angel') {
        if (typeof window.syncUrlState === 'function') window.syncUrlState({ tab: 'angel', subtab: null });
        if (targetSideNav) targetSideNav.classList.add('active');
        if (mainTabs) mainTabs.style.display = 'none';
        if (contentArea) contentArea.style.display = 'none';
        if (angelTab) angelTab.style.display = 'block';
        if (typeof loadAngels === 'function') loadAngels();
    } else if (tabName === 'log') {
        if (typeof window.syncUrlState === 'function') window.syncUrlState({ tab: 'log', subtab: null });
        if (targetSideNav) targetSideNav.classList.add('active');
        if (mainTabs) mainTabs.style.display = 'none';
        if (contentArea) contentArea.style.display = 'none';
        if (logTab) logTab.style.display = 'block';
        if (typeof loadPlatformLogs === 'function') loadPlatformLogs();
    }
}

window.switchToFamilyTab = function(subTab) {
    const famNav = document.querySelector(".nav-item[onclick*=\"'family'\"]");
    switchMainTab(famNav, 'family');
    if (subTab && typeof switchFamilySubTab === 'function') {
        const subEl = document.querySelector(`.family-sub-item[data-family-tab="${subTab}"]`);
        switchFamilySubTab(subTab, subEl);
    }
};

// --- FILE UPLOAD ---

// Prevent duplicate file uploads within the same session
const uploadedFileSignatures = new Set(JSON.parse(sessionStorage.getItem('uploadedFileSignatures') || '[]'));
function recordUploadedSignature(sig) {
    uploadedFileSignatures.add(sig);
    try { sessionStorage.setItem('uploadedFileSignatures', JSON.stringify([...uploadedFileSignatures])); } catch (e) {}
}

function openUploadModal(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    
    const modalContent = document.getElementById('modalContent');
    modalContent.innerHTML = `
        <div class="modal-header-custom">
            <div class="icon-circle"><i class="fas fa-file-medical"></i></div>
            <h2 style="margin: 0; font-size: 1.4rem;">Upload Document</h2>
            <p style="color: var(--gray); font-size: 0.9rem; margin-top: 5px;">Securely add records to your digital wallet</p>
        </div>
        
        <div class="modal-form" style="margin-top: 20px;">
            <div class="modern-select-container">
                <label style="font-weight:600; display:block; margin-bottom:8px;">Document Type</label>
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
            
            <div id="otherTypeContainer" style="display: none; margin-bottom: 15px; animation: slideDown 0.3s ease;">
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
                <i class="fas fa-check-circle" style="color: var(--secondary);"></i> <span class="file-name-display" id="fNameText" style="font-weight: 500; color: #166534;"></span>
            </div>
            
            <button id="submitUploadBtn" class="list-btn btn-book" style="width:100%; padding:15px; margin-top:20px; font-size:1rem; border-radius:30px; box-shadow:0 4px 15px rgba(239,68,68,0.3);" onclick="submitReport()"><i class="fas fa-arrow-up"></i> Secure Upload</button>
        </div>`;
    document.getElementById('dashboardModal').classList.add('active');
}

function toggleOtherInput(selectEl) {
    const otherContainer = document.getElementById('otherTypeContainer');
    if (selectEl.value === 'Other') {
        otherContainer.style.display = 'block';
        document.getElementById('otherReportType').focus();
    } else {
        otherContainer.style.display = 'none';
    }
}

function updateFileDisplay(input) {
    if(input.files && input.files[0]) {
        document.getElementById('fNameText').innerText = input.files[0].name;
        document.getElementById('fileSelectedName').style.display = 'block';
    }
}

function submitReport() {
    const fileInput = document.getElementById('reportFile');
    const file = fileInput.files[0];
    if(!file) { showToast("Please select a file first."); return; }
    
    if(file.size>8*1024*1024 || !['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)){showToast('Choose a PDF, JPG, PNG or WebP file smaller than 8 MB.');return;}
    // Prevent duplicate uploads
    const fileSignature = file.name + "_" + file.size;
    if (uploadedFileSignatures.has(fileSignature)) {
        showToast("You have already uploaded this exact file.");
        return;
    }

    // Determine Document Type
    let docType = document.getElementById('reportType').value;
    if (docType === 'Other') {
        docType = document.getElementById('otherReportType').value.trim();
        if (!docType) { showToast("Please specify the document type."); return; }
    }

    const submitBtn = document.getElementById('submitUploadBtn');
    const originalBtnHtml = submitBtn.innerHTML;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Uploading document...';
    submitBtn.disabled=true;
    submitBtn.style.pointerEvents = 'none';
    submitBtn.style.opacity = '0.7';

    const fd = new FormData();
    fd.append('action', 'upload');
    fd.append('file', file);
    fd.append('patientId', currentUserData.uid);
    fd.append('patientName', currentUserData.name);
    fd.append('reportType', 'Patient Upload');
    fd.append('docCategory', docType);
    fd.append('uploadedBy', 'patient');

    checkedFetch(`${API_BASE}reports.php`, { method: 'POST', body: fd })
    .then(r => r.json())
    .then(data => {
        if (data.status === 'success') {
            recordUploadedSignature(fileSignature); // Register file to prevent duplicates

            const uploadUi = document.getElementById('uploadContentUi');
            uploadUi.innerHTML = `
                <i class="fas fa-check-circle" style="font-size: 3.5rem; color: var(--secondary); margin-bottom: 10px; animation: popIn 0.4s ease;"></i>
                <h3 style="color: var(--dark); margin:0;">Upload Successful!</h3>
                <p style="color: var(--gray); font-size: 0.9rem; margin-top:5px;">Your document is now securely stored.</p>
            `;
            document.getElementById('fileSelectedName').style.display = 'none';
            submitBtn.style.display = 'none'; // Hide the button
            
            showToast("Document Uploaded!");
            
            // Auto-close modal after 2 seconds
            setTimeout(() => { closeModal(); }, 2000);
        } else {
            // Restore button if upload fails on server side
            submitBtn.innerHTML = originalBtnHtml;
            submitBtn.disabled=false;
            submitBtn.style.pointerEvents = 'auto';
            submitBtn.style.opacity = '1';
            showToast("Error: " + (data.message || "Upload failed"));
        }
    }).catch(err => {
        submitBtn.innerHTML = originalBtnHtml;
        submitBtn.disabled=false;
            submitBtn.style.pointerEvents = 'auto';
        submitBtn.style.opacity = '1';
        showToast(err.message || "Network error during upload.");
    });
}

// --- SCHEDULE & ACCESS REQUESTS ---
function openPatientSchedule() {
    if (window.checkGuestAction()) return;
    window.location.href = 'my-schedule';
}

// --- UTILS ---
function closeModal() { document.getElementById('dashboardModal').classList.remove('active'); }
function showToast(msg) { const b = document.getElementById('toast-box'); document.getElementById('toast-msg').innerText = msg; b.classList.add('show'); setTimeout(()=>b.classList.remove('show'),3000); }

// --- MOBILE SIDEBAR TOGGLE ---
function toggleSidebar() {
    const sidebar = document.getElementById('sidebar');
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

// --- NOTIFICATIONS SYSTEM ---
function getNotifStorageKey(prefix) {
    return `${prefix}_${currentUserData?.uid || 'guest'}`;
}

function getStoredNotifSet(prefix) {
    try { return new Set(JSON.parse(localStorage.getItem(getNotifStorageKey(prefix)) || '[]')); } catch (e) { return new Set(); }
}

function saveStoredNotifSet(prefix, setObj) {
    try { localStorage.setItem(getNotifStorageKey(prefix), JSON.stringify([...setObj])); } catch (e) {}
}

function updateNotificationTabBadge(unreadCount) {
    const tabBtns = document.querySelectorAll('.dashboard-tabs .tab-item');
    const notifTab = tabBtns[1];
    if (!notifTab) return;
    notifTab.setAttribute('aria-label', 'Notifications');
    let badge = notifTab.querySelector('.notif-unread-badge');
    if (unreadCount > 0) {
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'notif-unread-badge';
            badge.setAttribute('aria-hidden', 'true');
            badge.style.cssText = 'background:#EF4444; color:#fff; border-radius:999px; padding:1px 7px; font-size:0.7rem; margin-left:6px; font-weight:700;';
            notifTab.appendChild(badge);
        }
        badge.textContent = String(unreadCount);
    } else if (badge) {
        badge.remove();
    }
}

function handleNotificationClick(notifKey, isAngel, notifType) {
    const readSet = getStoredNotifSet('readNotifs');
    readSet.add(notifKey);
    saveStoredNotifSet('readNotifs', readSet);
    if (notifType === 'family_request' || notifType === 'family_accepted') {
        if (typeof window.switchToFamilyTab === 'function') {
            window.switchToFamilyTab(notifType === 'family_request' ? 'pending' : 'managing');
        }
    } else if (isAngel) {
        window.location.href = 'profile?tab=angel';
    } else if (typeof openPatientSchedule === 'function') {
        openPatientSchedule();
    }
}

function dismissNotification(notifKey, event) {
    if (event) { event.stopPropagation(); event.preventDefault(); }
    const dismissed = getStoredNotifSet('dismissedNotifs');
    dismissed.add(notifKey);
    saveStoredNotifSet('dismissedNotifs', dismissed);
    const card = document.querySelector(`[data-notif-key="${CSS.escape(notifKey)}"]`);
    if (card) card.remove();
    const remaining = document.querySelectorAll('#notificationsStream .notification-card');
    if (remaining.length === 0) {
        const feed = document.getElementById('notificationsStream');
        if (feed) feed.innerHTML = `<div style="text-align:center; padding: 30px; background: white; border-radius: 12px; border: 1px dashed #ccc; color: var(--gray);">No recent notifications found.</div>`;
    }
    const readSet = getStoredNotifSet('readNotifs');
    const unread = [...remaining].filter(el => !readSet.has(el.getAttribute('data-notif-key'))).length;
    updateNotificationTabBadge(unread);
}

function markAllNotificationsRead() {
    const readSet = getStoredNotifSet('readNotifs');
    document.querySelectorAll('#notificationsStream .notification-card').forEach(card => {
        const key = card.getAttribute('data-notif-key');
        if (key) readSet.add(key);
        card.style.opacity = '0.75';
    });
    saveStoredNotifSet('readNotifs', readSet);
    updateNotificationTabBadge(0);
    showToast('All notifications marked as read');
}

function loadNotifications(container, userType) {
    container.innerHTML = `
        <div class="action-section">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:15px;">
                <div class="section-title" style="margin-bottom:0;">Recent Notifications</div>
                <button type="button" class="list-btn" style="background:#F3F4F6; color:#374151; font-size:0.8rem;" onclick="markAllNotificationsRead()"><i class="fas fa-check-double"></i> Mark all as read</button>
            </div>
            <div id="notificationsStream">
                <div style="text-align:center; padding: 20px; color: var(--gray);">Loading notifications... <i class="fas fa-spinner fa-spin"></i></div>
            </div>
        </div>`;
        
    const queryParam = userType === 'doctor' ? `doctor_id=${currentUserData.uid}` : `patient_id=${currentUserData.uid}`;
    
    // Fetch from appointments, angel, and family endpoints concurrently
    Promise.all([
        checkedFetch(`${API_BASE}appointments.php?${queryParam}`).then(r => r.json()).catch(() => []),
        checkedFetch(`${API_BASE}angel.php?action=get_notifications&uid=${currentUserData.uid}`).then(r => r.json()).catch(() => []),
        userType === 'patient'
            ? checkedFetch(`${API_BASE}family.php?action=get_notifications`).then(r => r.json()).catch(() => [])
            : Promise.resolve([])
    ])
    .then(([appointmentsData, angelData, familyData]) => {
        const feed = document.getElementById('notificationsStream');
        feed.innerHTML = '';
        
        const dismissedSet = getStoredNotifSet('dismissedNotifs');
        const readSet = getStoredNotifSet('readNotifs');

        const aptList = Array.isArray(appointmentsData) ? appointmentsData : [];
        const angelList = Array.isArray(angelData) ? angelData : [];
        const familyList = Array.isArray(familyData) ? familyData : [];

        // Merge arrays and sort by date (newest first)
        let data = [...aptList, ...angelList, ...familyList].filter(apt => {
            const key = `${apt.type || 'apt'}_${apt.id}_${apt.status || ''}`;
            return !dismissedSet.has(key);
        });
        data.sort((a, b) => new Date(b.request_date) - new Date(a.request_date));
        
        if(data.length === 0) {
            updateNotificationTabBadge(0);
            feed.innerHTML = `<div style="text-align:center; padding: 30px; background: white; border-radius: 12px; border: 1px dashed #ccc; color: var(--gray);">No recent notifications found.</div>`;
            return;
        }

        let unreadCount = 0;

        data.forEach((apt, index) => {
            let icon = 'fa-bell';
            let iconBg = '#F3F4F6';
            let iconColor = 'var(--gray)';
            let title = '';
            let msg = '';
            const isAngel = apt.type === 'angel_request' || apt.type === 'angel_accepted';
            const isFamily = apt.type === 'family_request' || apt.type === 'family_accepted';
            const notifKey = `${apt.type || 'apt'}_${apt.id}_${apt.status || ''}`;
            const isRead = readSet.has(notifKey);
            if (!isRead) unreadCount++;

            if (apt.type === 'angel_request') {
                icon = 'fa-user-shield'; iconColor = '#0284C7'; iconBg = '#E0F2FE';
                title = 'New Angel Request';
                msg = `<strong>${escapeHTML(apt.requester_name)}</strong> wants to add you as their emergency Angel.`;
            } else if (apt.type === 'angel_accepted') {
                icon = 'fa-shield-alt'; iconColor = 'var(--secondary)'; iconBg = '#DCFCE7';
                title = 'Angel Request Accepted';
                msg = `<strong>${escapeHTML(apt.angel_name)}</strong> has accepted your Angel request.`;
            } else if (apt.type === 'family_request') {
                const requestedPerms = [];
                if (Number(apt.perm_appointment) === 1) requestedPerms.push('Appointments & Schedule');
                if (Number(apt.perm_history) === 1) requestedPerms.push('View History');
                if (Number(apt.perm_upload_report) === 1) requestedPerms.push('Upload Report');
                if (Number(apt.perm_view_log) === 1) requestedPerms.push('View Log');
                if (Number(apt.perm_angel_protocol) === 1) requestedPerms.push('Angel Protocol');
                icon = 'fa-user-friends'; iconColor = '#0284C7'; iconBg = '#E0F2FE';
                title = 'New Family Care Request';
                msg = `<strong>${escapeHTML(apt.requester_name)}</strong> wants to manage: ${escapeHTML(requestedPerms.join(', ') || 'Selected permissions')}.`;
            } else if (apt.type === 'family_accepted') {
                icon = 'fa-user-check'; iconColor = 'var(--secondary)'; iconBg = '#DCFCE7';
                title = 'Family Request Approved';
                msg = `<strong>${escapeHTML(apt.member_name)}</strong> approved your family care permissions.`;
            }
            
            const animDelay = `${index * 0.1}s`;

            // Leave angel and family notification fields intact
            if (!isAngel && !isFamily) {
                if (userType === 'doctor') {
                    const patBadge = getVerifiedBadge('patient', apt.patient_verified);
                    if (apt.status === 'pending') {
                        icon = 'fa-calendar-plus'; iconColor = '#F59E0B'; iconBg = '#FEF3C7';
                        title = 'New Appointment Request';
                        msg = `Patient <strong>${escapeHTML(apt.patient_name)}</strong>${patBadge} requested an appointment on ${escapeHTML(apt.preferred_time || 'a preferred time')}.`;
                    } else if (apt.status === 'accepted') {
                        icon = 'fa-calendar-check'; iconColor = 'var(--secondary)'; iconBg = '#DCFCE7';
                        title = 'Appointment Booked';
                        msg = `You accepted an appointment with <strong>${escapeHTML(apt.patient_name)}</strong>${patBadge}.`;
                    } else {
                        icon = 'fa-calendar-times'; iconColor = '#EF4444'; iconBg = '#FEE2E2';
                        title = 'Appointment Cancelled';
                        msg = `Appointment with <strong>${escapeHTML(apt.patient_name)}</strong>${patBadge} was declined or cancelled.`;
                    }
                } else {
                    const docBadge = getVerifiedBadge('doctor', apt.doctor_verified);
                    if (apt.status === 'accepted') {
                        icon = 'fa-check-circle'; iconColor = 'var(--secondary)'; iconBg = '#DCFCE7';
                        title = 'Request Approved';
                        msg = `Dr. <strong>${escapeHTML(apt.doctor_name)}</strong>${docBadge} approved your request. ${apt.scheduled_time ? `<br><span style="color:var(--primary); font-weight:600;">Time set to: ${escapeHTML(apt.scheduled_time)}</span>` : ''}`;
                    } else if (apt.status === 'pending') {
                        icon = 'fa-clock'; iconColor = '#F59E0B'; iconBg = '#FEF3C7';
                        title = 'Request Pending';
                        msg = `Your request to Dr. <strong>${escapeHTML(apt.doctor_name)}</strong>${docBadge} is awaiting approval.`;
                    } else {
                        icon = 'fa-times-circle'; iconColor = '#EF4444'; iconBg = '#FEE2E2';
                        title = 'Request Declined';
                        msg = `Your request to Dr. <strong>${escapeHTML(apt.doctor_name)}</strong>${docBadge} was cancelled or declined.`;
                    }
                }
            }

            feed.innerHTML += `
                <div class="notification-card" data-notif-key="${escapeHTML(notifKey)}" style="animation-delay: ${animDelay}; border-left-color: ${iconColor}; cursor: pointer; ${isRead ? 'opacity: 0.75;' : ''}" onclick="handleNotificationClick('${escapeJsAttr(notifKey)}', ${isAngel}, '${escapeJsAttr(apt.type || 'apt')}')">
                    <div class="notif-icon" style="color: ${iconColor}; background: ${iconBg};">
                        <i class="fas ${icon}"></i>
                    </div>
                    <div class="notif-content" style="flex: 1;">
                        <h4>${escapeHTML(title)}</h4>
                        <p>${msg}</p>
                        <div class="notif-time"><i class="far fa-clock"></i> ${new Date(apt.request_date).toLocaleDateString()}</div>
                    </div>
                    <button type="button" class="list-btn" aria-label="Dismiss notification" style="background:transparent; color:var(--gray); font-size:0.85rem; padding:4px 8px;" onclick="dismissNotification('${escapeJsAttr(notifKey)}', event)" title="Dismiss">&times;</button>
                </div>`;
        });
        updateNotificationTabBadge(unreadCount);
    }).catch(err => {
        document.getElementById('notificationsStream').innerHTML = `<p style="color: red; text-align: center;">Failed to load notifications.</p>`;
    });
}


// --- ANGEL DASHBOARD EMERGENCY LISTENER ---
function startEmergencyPolling() {
    // Only patients can act as Angels
    if (currentUserData.role !== 'patient') return;

    function checkEmergencyRequests() {
        checkedFetch(`${API_BASE}angel.php?action=check_emergency&uid=${currentUserData.uid}`)
        .then(r => r.json())
        .then(data => {
            if(data.status === 'success' && data.requests.length > 0) {
                showEmergencyModal(data.requests[0]); // Show the first active request
            }
        }).catch(e => console.log("Polling paused."));
    }
    
    // Check immediately, then every 8 seconds
    setTimeout(checkEmergencyRequests, 2000);
    setInterval(checkEmergencyRequests, 8000);
}

function showEmergencyModal(req) {
    if(document.getElementById('emModal-' + req.id)) return; // Prevent duplicates
    
    const html = `
        <div class="emergency-modal-overlay active" id="emModal-${escapeHTML(req.id)}">
            <div class="emergency-modal-card pulse-red">
                <div class="em-header">
                    <i class="fas fa-exclamation-triangle" style="font-size:3rem; color:white; margin-bottom:10px;"></i>
                    <h2 style="color:white; margin:0; font-size:1.4rem;">EMERGENCY ACCESS REQUEST</h2>
                </div>
                <div class="em-body">
                    <p style="font-size:1.1rem; text-align:center; margin-bottom:25px; color:#1F2937;">
                        <strong>Dr. ${escapeHTML(req.doctor_name)}</strong> is requesting immediate access to <strong>${escapeHTML(req.patient_name)}</strong>'s medical records.
                    </p>
                    <div style="display:flex; gap:10px; justify-content:center; margin-bottom:10px;" id="em-actions-${escapeHTML(req.id)}">
                        <button class="list-btn" style="background:#10B981; color:white; font-size:1.1rem; padding:15px; flex:1; border-radius:8px;" onclick="resolveEmergency(${escapeJsAttr(req.id)}, 'approved', '${escapeJsAttr(req.doctor_uid)}', '${escapeJsAttr(req.patient_uid)}')"><i class="fas fa-check-circle"></i> Approve</button>
                        <button class="list-btn" style="background:#F3F4F6; color:#DC2626; font-size:1.1rem; padding:15px; flex:1; border-radius:8px; border:2px solid #FECACA;" onclick="handleEmergencyDecline(${escapeJsAttr(req.id)}, '${escapeJsAttr(req.doctor_uid)}', '${escapeJsAttr(req.patient_uid)}')"><i class="fas fa-times"></i> Decline</button>
                    </div>
                    
                    <div id="em-fake-${escapeHTML(req.id)}" style="display:none; background:#F9FAFB; padding:20px; border-radius:12px; text-align:center; border:1px solid #E5E7EB; margin-top:20px; animation:fadeIn 0.3s;">
                        <p style="font-weight:600; color:#374151; margin-bottom:15px;">Fake Request Detected?</p>
                        <div style="display:flex; flex-direction:column; gap:10px;">
                            <button class="list-btn" style="background:var(--dark); color:white; padding:12px; border-radius:8px;" onclick="blockEmergencyDoctor('${escapeJsAttr(req.doctor_uid)}', '${escapeJsAttr(req.patient_uid)}', ${escapeJsAttr(req.id)})"><i class="fas fa-ban"></i> Block Doctor Permanently</button>
                            <button class="list-btn" style="background:#EF4444; color:white; padding:12px; border-radius:8px;" onclick="reportEmergencyDoctor(${escapeJsAttr(req.id)})"><i class="fas fa-flag"></i> Report to Admin</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', html);
}

function resolveEmergency(reqId, status, docUid, patUid, close = true) {
    const fd = new FormData();
    fd.append('action', 'resolve_emergency');
    fd.append('req_id', reqId);
    fd.append('status', status);
    fd.append('doctor_uid', docUid);
    fd.append('patient_uid', patUid);

    return checkedFetch(`${API_BASE}angel.php`, { method: 'POST', body: fd })
    .then(() => {
        if(close) {
            document.getElementById(`emModal-${reqId}`).remove();
            showToast(`Request ${status.toUpperCase()}`);
        }
        return true;
    }).catch(e=>{showToast(e.message);return false;});
}

async function handleEmergencyDecline(reqId, docUid, patUid) {
    if(!await resolveEmergency(reqId, 'declined', docUid, patUid, false))return; 
    document.getElementById(`em-actions-${reqId}`).style.display = 'none';
    document.getElementById(`em-fake-${reqId}`).style.display = 'block';
}

function blockEmergencyDoctor(docUid, patUid, reqId) {
    const fd = new FormData();
    fd.append('action', 'block_doctor');
    fd.append('doctor_uid', docUid);
    fd.append('patient_uid', patUid);

    checkedFetch(`${API_BASE}angel.php`, { method: 'POST', body: fd })
    .then(() => {
        document.getElementById(`emModal-${reqId}`).remove();
        showToast('Doctor Blocked Successfully');
    }).catch(e=>showToast(e.message));
}

function reportEmergencyDoctor(reqId) {
    document.getElementById(`emModal-${reqId}`).remove();
    showToast('Contact MEDeLIFE support through your profile to report this request.');
}



