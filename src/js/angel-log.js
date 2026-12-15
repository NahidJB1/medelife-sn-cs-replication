function getActorUid() { return (typeof currentUserData !== "undefined" && currentUserData && currentUserData.uid) ? currentUserData.uid : (typeof uid !== "undefined" ? uid : ""); }

function switchAngelTab(viewName, el) {
    document.querySelectorAll('.a-nav-item').forEach(i => i.classList.remove('active'));
    el.classList.add('active');
    
    document.querySelectorAll('.angel-view').forEach(v => {
        v.style.display = 'none';
        v.classList.remove('active');
    });
    
    const target = document.getElementById('angelView_' + viewName);
    target.style.display = 'block';
    target.classList.add('active');
    
    loadAngels(); // Refresh data when switching tabs
}

function searchAngelUser(event) {
    if (window.checkGuestAction && window.checkGuestAction(event)) return;
    const searchEmail = document.getElementById('angelSearchEmail').value.trim();
    const resultDiv = document.getElementById('angelSearchResult');
    
    if(!searchEmail) { showToast("Enter a name to search."); return; }
    if(searchEmail.toLowerCase() === (localStorage.getItem('userName') || '').toLowerCase()) { showToast("You cannot add yourself."); return; }

    resultDiv.innerHTML = '<div style="text-align:center; color:var(--gray);"><i class="fas fa-spinner fa-spin"></i> Searching database...</div>';

    fetch(`${API_BASE}angel.php?action=search&name=${encodeURIComponent(searchEmail)}`)
    .then(r => r.json())
    .then(data => {
        if(data.status === 'error') {
            resultDiv.innerHTML = `<p style="color:#EF4444; text-align:center; font-size:0.85rem;">${escapeHTML(data.message)}</p>`;
            return;
        }

        const users = Array.isArray(data.users) && data.users.length ? data.users : (data.user ? [data.user] : []);
        if (!users.length) {
            resultDiv.innerHTML = `<p style="color:#EF4444; text-align:center; font-size:0.85rem;">No patient account found with that name.</p>`;
            return;
        }

        resultDiv.innerHTML = users.map((user, idx) => {
            const imgSrc = user.profile_pic ? user.profile_pic : 'avatar-placeholder.svg';
            const relId = idx === 0 ? 'newAngelRel' : `newAngelRel_${idx}`;
            const phoneId = idx === 0 ? 'newAngelPhone' : `newAngelPhone_${idx}`;
            return `
            <div class="angel-item" style="margin-bottom:8px;">
                <div class="angel-item-header">
                    <div style="display:flex; align-items:center; gap:12px;">
                        <img src="${imgSrc}" alt="" style="width:40px; height:40px; border-radius:50%; object-fit:cover; border:1px solid var(--border-color);">
                        <div>
                            <strong style="display:block; font-size:14px; line-height:20px;">${escapeHTML(user.name)}</strong>
                            <span style="font-size:12px; line-height:16px; color:var(--gray);">Patient</span>
                        </div>
                    </div>
                </div>
                <div style="display:grid; grid-template-columns: 1fr 1fr; gap:12px; margin-top:12px;">
                    <div>
                        <label style="font-size:12px; line-height:16px; color:var(--gray); display:block; margin-bottom:4px;">Relationship</label>
                        <select id="${relId}" class="form-input" style="padding:8px 12px;">
                            <option value="">Select Relation</option>
                            <option value="Parent">Parent</option>
                            <option value="Spouse">Spouse</option>
                            <option value="Sibling">Sibling</option>
                            <option value="Child">Child</option>
                            <option value="Friend">Friend</option>
                            <option value="Other">Other</option>
                        </select>
                    </div>
                    <div>
                        <label style="font-size:12px; line-height:16px; color:var(--gray); display:block; margin-bottom:4px;">Phone Number</label>
                        <input type="tel" id="${phoneId}" class="form-input" placeholder="+60..." style="padding:8px 12px;">
                    </div>
                </div>
                <button class="btn-save" style="margin-top:12px; width:100%;" onclick="sendAngelRequest('${escapeJsAttr(user.uid)}', this, ${idx})">Send Angel Request</button>
            </div>`;
        }).join('');
    }).catch(err => {
        resultDiv.innerHTML = `<p style="color:#EF4444; text-align:center;">Network error occurred.</p>`;
    });
}

function sendAngelRequest(targetUid, btnElement, idx = 0) {
    const relEl = document.getElementById(idx === 0 ? 'newAngelRel' : `newAngelRel_${idx}`) || document.getElementById('newAngelRel');
    const phoneEl = document.getElementById(idx === 0 ? 'newAngelPhone' : `newAngelPhone_${idx}`) || document.getElementById('newAngelPhone');
    const rel = relEl ? relEl.value : '';
    const phone = phoneEl ? phoneEl.value : '';
    
    if(!rel || !phone) { showToast("Please select a relationship and provide a phone number."); return; }
    
    // Disable button and show loading state
    if(btnElement) {
        btnElement.disabled = true;
        btnElement.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...';
    }

    const fd = new FormData();
    fd.append('action', 'send_request');
    fd.append('requester_uid', getActorUid());
    fd.append('target_uid', targetUid);
    fd.append('relationship', rel);
    fd.append('phone', phone);

    fetch(`${API_BASE}angel.php`, { method: 'POST', body: fd })
    .then(r => r.json())
    .then(data => {
        if(data.status === 'success') {
            // Update button to sent state
            if(btnElement) {
                btnElement.innerHTML = '<i class="fas fa-check"></i> Request Sent';
                btnElement.style.background = 'var(--secondary)';
            }
            setTimeout(() => {
                document.getElementById('angelSearchResult').innerHTML = '';
                document.getElementById('angelSearchEmail').value = '';
            }, 1500);
            showToast("Angel Request Sent!");
            loadAngels(); 
            loadPlatformLogs();
        } else {
            // Re-enable on error
            if(btnElement) {
                btnElement.disabled = false;
                btnElement.innerHTML = 'Send Angel Request';
            }
            showToast(data.message);
        }
    });
}

function loadAngels() {
    fetch(`${API_BASE}angel.php?action=get_lists&uid=${encodeURIComponent(getActorUid())}`)
    .then(r => r.json())
    .then(data => {
        const activeList = document.getElementById('activeAngelsList');
        const toList = document.getElementById('angelToList');
        const pendingList = document.getElementById('pendingAngelsList');

        if (data.status === 'error') {
            const errorMsg = `<p style="color:#EF4444; text-align:center; font-size:0.85rem;">${escapeHTML(data.message)}</p>`;
            activeList.innerHTML = errorMsg; toList.innerHTML = errorMsg; pendingList.innerHTML = errorMsg;
            return; 
        }

        if(data.active.length === 0) {
            activeList.innerHTML = `<p style="color:var(--gray); font-size:0.85rem; text-align:center;">No active angels yet.</p>`;
        } else {
            activeList.innerHTML = data.active.map(a => `
                <div class="angel-item">
                    <div class="angel-item-header">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <img src="${escapeHTML(safeUrl(a.pic, 'avatar-placeholder.svg'))}" alt="" onerror="this.onerror=null;this.src='avatar-placeholder.svg';" style="width:30px; height:30px; border-radius:50%; object-fit:cover;">
                            <div><strong style="font-size:0.9rem;">${escapeHTML(a.name)}</strong><br><span style="font-size:0.7rem; color:var(--gray);">${escapeHTML(a.relationship)} - ${escapeHTML(a.phone_number || a.phone || '')}</span></div>
                        </div>
                    </div>
                    <button class="btn-angel-action btn-angel-remove" style="margin-top:5px;" onclick="confirmRemoveAngel('${escapeJsAttr(a.id)}', this)">Remove Angel</button>
                </div>
            `).join('');
        }

        if(data.angel_to.length === 0) {
            toList.innerHTML = `<p style="color:var(--gray); font-size:0.85rem; text-align:center;">You are not an angel for anyone yet.</p>`;
        } else {
            toList.innerHTML = data.angel_to.map(a => `
                <div class="angel-item">
                    <div class="angel-item-header">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <img src="${escapeHTML(safeUrl(a.pic, 'avatar-placeholder.svg'))}" alt="" onerror="this.onerror=null;this.src='avatar-placeholder.svg';" style="width:30px; height:30px; border-radius:50%; object-fit:cover;">
                            <div><strong style="font-size:0.9rem;">${escapeHTML(a.name)}</strong><br><span style="font-size:0.7rem; color:var(--gray);">You are their ${escapeHTML(a.relationship)}</span></div>
                        </div>
                    </div>
                    <button class="btn-angel-action btn-angel-remove" style="margin-top:5px;" onclick="manageAngelConnection('${escapeJsAttr(a.id)}', 'remove', this)">Remove Myself</button>
                </div>
            `).join('');
        }

        if(data.pending.length === 0) {
            pendingList.innerHTML = `<p style="color:var(--gray); font-size:0.85rem; text-align:center;">No pending requests.</p>`;
        } else {
            pendingList.innerHTML = data.pending.map(p => {
                const isIncoming = p.target_uid === getActorUid();
                const otherPartyName = isIncoming ? p.requester_name : p.target_name;
                const otherPartyPic = isIncoming ? (p.req_pic || p.pic) : (p.tar_pic || p.pic);
                const badge = isIncoming ? `<span class="angel-badge badge-incoming">Needs Approval</span>` : `<span class="angel-badge badge-pending">Waiting...</span>`;
                const actionBtns = isIncoming ? `
                    <div class="angel-action-btns">
                        <button class="btn-angel-action btn-angel-accept" onclick="manageAngelConnection('${escapeJsAttr(p.id)}', 'accept', this)">Accept</button>
                        <button class="btn-angel-action btn-angel-decline" onclick="manageAngelConnection('${escapeJsAttr(p.id)}', 'decline', this)">Decline</button>
                    </div>` : `
                    <div class="angel-action-btns">
                        <button class="btn-angel-action btn-angel-remove" onclick="manageAngelConnection('${escapeJsAttr(p.id)}', 'remove', this)">Cancel Request</button>
                    </div>`;

                return `
                <div class="angel-item">
                    <div class="angel-item-header">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <img src="${escapeHTML(safeUrl(otherPartyPic, 'avatar-placeholder.svg'))}" alt="" onerror="this.onerror=null;this.src='avatar-placeholder.svg';" style="width:30px; height:30px; border-radius:50%; object-fit:cover;">
                            <div><strong style="font-size:0.9rem;">${escapeHTML(otherPartyName)}</strong></div>
                        </div>
                        ${badge}
                    </div>
                    ${actionBtns}
                </div>`;
            }).join('');
        }
    });
}

function confirmRemoveAngel(connectionId, btnElement) {
    if (!window.confirm('Are you sure you want to remove this Angel connection?')) return;
    manageAngelConnection(connectionId, 'remove', btnElement);
}

function manageAngelConnection(connectionId, actionType, btnElement) {
    // Disable button while request is in flight
    if(btnElement) {
        btnElement.disabled = true;
        btnElement.innerHTML = '<i class="fas fa-spinner fa-spin"></i>...';
    }

    const fd = new FormData();
    fd.append('action', actionType);
    fd.append('connection_id', connectionId);

    fetch(`${API_BASE}angel.php`, { method: 'POST', body: fd })
    .then(r => r.json())
    .then(data => {
        if(data.status === 'success') {
            showToast(actionType === 'accept' ? "Accepted successfully." : "Removed successfully."); 
            
            // Remove the item card before refreshing list state
            if(btnElement) {
                const card = btnElement.closest('.angel-item');
                if(card) {
                    card.style.opacity = '0';
                    setTimeout(() => card.remove(), 300);
                }
            }
            // Reload silently in the background
            setTimeout(loadAngels, 300);
            loadPlatformLogs();
        } else {
            showToast(data.message || "An error occurred.");
            if(btnElement) {
                btnElement.disabled = false;
                btnElement.innerHTML = 'Try Again';
            }
        }
    })
    .catch(err => {
        console.error("Connection Error:", err);
        showToast("Network error occurred.");
        if(btnElement) {
            btnElement.disabled = false;
            btnElement.innerHTML = '<i class="fas fa-exclamation-circle"></i> Error';
        }
    });
}

let platformLogState = {
    audit: [],
    appointments: [],
    uploads: []
};

function switchLogTab(viewName, el) {
    document.querySelectorAll('.log-sub-item').forEach(item => item.classList.remove('active'));
    if (el) {
        el.classList.add('active');
    } else {
        const target = document.querySelector(`.log-sub-item[data-log-tab="${viewName}"]`);
        if (target) target.classList.add('active');
    }
    
    document.querySelectorAll('.log-view-panel').forEach(panel => {
        panel.style.display = 'none';
    });
    
    const activePanel = document.getElementById('logView_' + viewName);
    if (activePanel) activePanel.style.display = 'block';
}

function getLogCategoryMeta(cat) {
    switch (cat) {
        case 'access':
            return { label: 'Record & Profile Access', chip: 'chip-access' };
        case 'document':
            return { label: 'Document & Prescription', chip: 'chip-document' };
        case 'appointment':
            return { label: 'Appointment Activity', chip: 'chip-appointment' };
        case 'angel':
            return { label: 'Angel & Emergency Protocol', chip: 'chip-angel' };
        case 'account':
            return { label: 'Account & Profile Update', chip: 'chip-account' };
        default:
            return { label: 'Clinical Audit', chip: 'chip-access' };
    }
}

function formatActorHeader(log) {
    const actorName = log.actor_name || log.doctor_name || 'User';
    if (role === 'doctor') {
        if (log.is_self && log.patient_uid === getActorUid()) {
            return `You (Dr. ${escapeHTML(actorName)})`;
        }
        const patName = log.patient_name || log.doctor_name || 'Patient';
        return `Patient: ${escapeHTML(patName)}`;
    }
    if (log.is_self) {
        return `You (${escapeHTML(actorName)})`;
    }
    if (log.actor_role === 'patient') {
        const angelResources = new Set([
            'emergency_requested', 'emergency_approved', 'emergency_declined',
            'angel_request_sent', 'angel_accepted', 'angel_removed', 'doctor_blocked'
        ]);
        const roleLabel = angelResources.has(log.resource) ? 'Angel Caregiver' : 'Family Caregiver';
        return `${escapeHTML(actorName)} (${roleLabel})`;
    }
    return `Dr. ${escapeHTML(log.doctor_name || actorName)}`;
}

function renderAuditLogItem(log) {
    const cat = log.event_category || 'access';
    const meta = getLogCategoryMeta(cat);
    const actorTitle = formatActorHeader(log);
    const searchBlob = `${actorTitle} ${log.accessed_documents || ''} ${log.formatted_time || ''} ${meta.label} ${log.ip_address || ''}`.toLowerCase();

    return `
        <div class="angel-item log-entry-card" data-log-category="${escapeHTML(cat)}" data-log-search="${escapeHTML(searchBlob)}">
            <div class="angel-item-header">
                <div>
                    <strong style="font-size:14px; line-height:20px;">${actorTitle}</strong>
                    <div class="log-meta-row">
                        <span class="log-chip ${meta.chip}">${escapeHTML(meta.label)}</span>
                        <span style="font-size:12px; line-height:16px; color:var(--gray);">IP: ${escapeHTML(log.ip_address || 'Private')}</span>
                    </div>
                </div>
                <span class="angel-badge badge-incoming">${escapeHTML(log.formatted_time || '')}</span>
            </div>
            <div class="log-detail-box">
                <strong>Activity:</strong> ${escapeHTML(log.accessed_documents || '')}
            </div>
        </div>
    `;
}

function renderAppointmentLogItem(app) {
    const statusRaw = String(app.status || 'pending').toLowerCase();
    const statusBadge = statusRaw === 'accepted' ? 'badge-accepted' : (statusRaw === 'declined' ? 'badge-declined' : 'badge-pending');
    const isEmergency = app.preferred_time === 'Emergency Access';
    const schedText = app.scheduled_time
        ? `Confirmed: ${escapeHTML(app.scheduled_time)} (Requested: ${escapeHTML(app.preferred_time || '')})`
        : (app.booking_date
            ? `${escapeHTML(app.booking_date)}${app.booking_time ? ' at ' + escapeHTML(app.booking_time) : ''}`
            : escapeHTML(app.preferred_time || 'Not specified'));
    const counterparty = role === 'doctor'
        ? `Consultation with ${escapeHTML(app.patient_name || 'Patient')}`
        : `Consult with Dr. ${escapeHTML(app.doctor_name || '')}`;
    const sharedBadge = app.share_documents || Number(app.share_docs) === 1
        ? `<span class="log-chip chip-document">Records Shared</span>`
        : `<span class="log-chip">Records Private</span>`;
    const emergencyBadge = isEmergency
        ? `<span class="log-chip chip-angel">Emergency Access</span>`
        : `<span class="log-chip chip-appointment">Appointment</span>`;
    const reqDate = app.request_date ? escapeHTML(String(app.request_date).slice(0, 16)) : '';
    const searchBlob = `${counterparty} ${schedText} ${statusRaw} ${reqDate}`.toLowerCase();

    return `
        <div class="angel-item log-entry-card" data-log-category="appointment" data-log-search="${escapeHTML(searchBlob)}">
            <div class="angel-item-header">
                <div>
                    <strong style="font-size:14px; line-height:20px;">${counterparty}</strong>
                    <p style="font-size:12px; line-height:16px; color:var(--gray); margin-top:4px;">Schedule: <strong>${schedText}</strong>${reqDate ? ` · Logged: ${reqDate}` : ''}</p>
                    <div class="log-meta-row">
                        ${emergencyBadge}
                        ${sharedBadge}
                    </div>
                </div>
                <span class="angel-badge ${statusBadge}">${escapeHTML(statusRaw.toUpperCase())}</span>
            </div>
        </div>
    `;
}

function renderUploadLogItem(doc) {
    const uploaderText = doc.uploaded_by === 'doctor'
        ? `Issued by Dr. ${escapeHTML(doc.doctor_name || 'Clinician')}`
        : `Uploaded by ${escapeHTML(doc.uploaded_by || 'patient')}`;
    const formatChip = Number(doc.is_manual) === 1
        ? `<span class="log-chip chip-account">Digital Prescription</span>`
        : `<span class="log-chip chip-document">Medical Attachment</span>`;
    const searchBlob = `${doc.report_type || ''} ${doc.doc_category || ''} ${uploaderText} ${doc.formatted_date || ''}`.toLowerCase();

    return `
        <div class="angel-item log-entry-card" data-log-category="document" data-log-search="${escapeHTML(searchBlob)}">
            <div class="angel-item-header">
                <div>
                    <strong style="font-size:14px; line-height:20px;">${escapeHTML(doc.report_type || 'Document')} · ${escapeHTML(doc.doc_category || 'General')}</strong>
                    <p style="font-size:12px; line-height:16px; color:var(--gray); margin-top:4px;">Origin: ${uploaderText}</p>
                    <div class="log-meta-row">
                        ${formatChip}
                    </div>
                </div>
                <span class="angel-badge badge-incoming">${escapeHTML(doc.formatted_date || '')}</span>
            </div>
        </div>
    `;
}

function updateLogSummaryAndUnifiedFeed() {
    const auditCount = platformLogState.audit.length;
    const apptCount = platformLogState.appointments.length;
    const uploadCount = platformLogState.uploads.length;
    const totalCount = auditCount + apptCount + uploadCount;

    const setElText = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
    };
    setElText('logStatTotal', totalCount);
    setElText('logStatViews', auditCount);
    setElText('logStatAppointments', apptCount);
    setElText('logStatUploads', uploadCount);

    setElText('badgeCountViewed', auditCount);
    setElText('badgeCountAll', totalCount);
    setElText('badgeCountAppointment', apptCount);
    setElText('badgeCountUpload', uploadCount);

    const allContainer = document.getElementById('allLogList');
    if (!allContainer) return;

    const combined = [
        ...platformLogState.audit.map(item => ({
            ts: Date.parse(item.created_at || item.formatted_time || '') || 0,
            html: renderAuditLogItem(item)
        })),
        ...platformLogState.appointments.map(item => ({
            ts: Date.parse(item.request_date || item.scheduled_time || item.preferred_time || '') || 0,
            html: renderAppointmentLogItem(item)
        })),
        ...platformLogState.uploads.map(item => ({
            ts: Date.parse(item.timestamp || item.formatted_date || '') || 0,
            html: renderUploadLogItem(item)
        }))
    ].sort((a, b) => b.ts - a.ts);

    if (combined.length === 0) {
        allContainer.innerHTML = `<p class="empty-list-msg">No platform activities recorded yet.</p>`;
    } else {
        allContainer.innerHTML = combined.map(entry => entry.html).join('');
    }

    filterLogs();
}

function filterLogs() {
    const query = (document.getElementById('logSearchInput')?.value || '').trim().toLowerCase();
    const cat = document.getElementById('logCategoryFilter')?.value || 'all';

    ['viewedLogList', 'allLogList', 'appointmentLogList', 'uploadLogList'].forEach(listId => {
        const container = document.getElementById(listId);
        if (!container) return;
        const cards = container.querySelectorAll('.log-entry-card');
        if (!cards.length) return;

        let visibleCount = 0;
        cards.forEach(card => {
            const cardCat = card.getAttribute('data-log-category') || 'all';
            const cardSearch = (card.getAttribute('data-log-search') || card.textContent || '').toLowerCase();
            const matchesCat = (cat === 'all') || (cardCat === cat);
            const matchesQuery = !query || cardSearch.includes(query);
            if (matchesCat && matchesQuery) {
                card.style.display = 'flex';
                visibleCount++;
            } else {
                card.style.display = 'none';
            }
        });

        let emptyFilterMsg = container.querySelector('.log-filter-empty');
        if (visibleCount === 0) {
            if (!emptyFilterMsg) {
                emptyFilterMsg = document.createElement('p');
                emptyFilterMsg.className = 'log-filter-empty empty-list-msg';
                emptyFilterMsg.textContent = 'No log entries match your current filter.';
                container.appendChild(emptyFilterMsg);
            }
            emptyFilterMsg.style.display = 'block';
        } else if (emptyFilterMsg) {
            emptyFilterMsg.style.display = 'none';
        }
    });
}

function loadPlatformLogs(showFeedback = false) {
    if (role === 'pharmacy') {
        const viewed = document.getElementById('viewedLogList');
        const appt = document.getElementById('appointmentLogList');
        const upload = document.getElementById('uploadLogList');
        const all = document.getElementById('allLogList');
        if (viewed) viewed.innerHTML = `<p class="empty-list-msg">Clinical access logs are specific to patient and doctor accounts.</p>`;
        if (appt) appt.innerHTML = `<p class="empty-list-msg">Appointment logs are specific to patient and doctor accounts.</p>`;
        if (upload) upload.innerHTML = `<p class="empty-list-msg">Document upload logs are specific to patient accounts.</p>`;
        if (all) all.innerHTML = `<p class="empty-list-msg">Activity logs are specific to patient and doctor accounts.</p>`;
        return;
    }

    const refreshBtn = document.getElementById('btnRefreshLogs');
    if (showFeedback && refreshBtn) {
        refreshBtn.textContent = 'Refreshing...';
    }

    // Fetch clinical audit and activity logs
    const auditPromise = fetch(`${API_BASE}clinical_logs.php?action=get_views&patient_uid=${encodeURIComponent(getActorUid())}`)
        .then(r => r.json())
        .then(data => {
            const container = document.getElementById('viewedLogList');
            platformLogState.audit = Array.isArray(data) ? data : [];
            if (!container) return;
            if (platformLogState.audit.length === 0) {
                container.innerHTML = `<p class="empty-list-msg">No clinical access or audit events recorded yet.</p>`;
                return;
            }
            container.innerHTML = platformLogState.audit.map(renderAuditLogItem).join('');
        }).catch(() => {
            platformLogState.audit = [];
            const container = document.getElementById('viewedLogList');
            if (container) container.innerHTML = `<p class="empty-list-msg">Unable to load access logs.</p>`;
        });

    // Fetch appointment history
    const apptParam = role === 'doctor' ? `doctor_id=${encodeURIComponent(getActorUid())}` : `patient_uid=${encodeURIComponent(getActorUid())}`;
    const apptPromise = fetch(`${API_BASE}appointments.php?action=my_logs&${apptParam}`)
        .then(r => r.json())
        .then(data => {
            const container = document.getElementById('appointmentLogList');
            platformLogState.appointments = Array.isArray(data) ? data : [];
            if (!container) return;
            if (platformLogState.appointments.length === 0) {
                container.innerHTML = `<p class="empty-list-msg">No appointment requests found.</p>`;
                return;
            }
            container.innerHTML = platformLogState.appointments.map(renderAppointmentLogItem).join('');
        }).catch(() => {
            platformLogState.appointments = [];
            const container = document.getElementById('appointmentLogList');
            if (container) container.innerHTML = `<p class="empty-list-msg">Unable to load appointment logs.</p>`;
        });

    // Fetch upload history
    let uploadPromise = Promise.resolve();
    if (role !== 'patient') {
        const container = document.getElementById('uploadLogList');
        platformLogState.uploads = [];
        if (container) {
            uploadPromise = auditPromise.then(() => {
                const docUploadEvents = platformLogState.audit.filter(l => l.event_category === 'document');
                if (docUploadEvents.length > 0) {
                    container.innerHTML = docUploadEvents.map(renderAuditLogItem).join('');
                } else {
                    container.innerHTML = `<p class="empty-list-msg">Issued prescriptions and uploaded reports will appear here.</p>`;
                }
            });
        }
    } else {
        uploadPromise = fetch(`${API_BASE}reports.php?patient_id=${encodeURIComponent(getActorUid())}&viewer=patient`)
            .then(r => r.json())
            .then(data => {
                const container = document.getElementById('uploadLogList');
                platformLogState.uploads = Array.isArray(data) ? data : [];
                if (!container) return;
                if (platformLogState.uploads.length === 0) {
                    container.innerHTML = `<p class="empty-list-msg">No uploaded health metrics records found.</p>`;
                    return;
                }
                container.innerHTML = platformLogState.uploads.map(renderUploadLogItem).join('');
            }).catch(() => {
                platformLogState.uploads = [];
                const container = document.getElementById('uploadLogList');
                if (container) container.innerHTML = `<p class="empty-list-msg">Unable to track upload history logs.</p>`;
            });
    }

    Promise.allSettled([auditPromise, apptPromise, uploadPromise]).then(() => {
        updateLogSummaryAndUnifiedFeed();
        if (showFeedback && refreshBtn) {
            refreshBtn.textContent = 'Refresh Log';
            showToast("Activity log refreshed");
        }
    });
}
