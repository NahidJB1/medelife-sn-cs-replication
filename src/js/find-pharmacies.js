const API_BASE = 'api/';
let sessionUser = null;
let currentPage = 1;
let currentFilter = 'all';
let searchTimer = null;

function pharmacyRedPlusBadgeSvg() {
    return `<span class="verified-badge badge-pharmacy" title="Verified Pharmacy" aria-label="Verified Pharmacy"><svg class="pharmacy-plus-svg" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="10" class="pharmacy-badge-ring"/><path d="M10.25 6.5h3.5v3.75H17.5v3.5h-3.75V17.5h-3.5v-3.75H6.5v-3.5h3.75z" class="pharmacy-badge-cross"/></svg></span>`;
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

document.addEventListener('DOMContentLoaded', async () => {
    try {
        const res = await fetch(`${API_BASE}check_session.php`);
        if (res.ok) {
            const payload = await res.json();
            sessionUser = payload.user || null;
            if (sessionUser) {
                const sideNameEl = document.getElementById('sideName');
                if (typeof window.renderNameWithBadge === 'function') {
                    window.renderNameWithBadge(sideNameEl, sessionUser.name || 'Visitor', sessionUser.role, sessionUser.is_verified);
                } else if (sideNameEl) {
                    sideNameEl.textContent = sessionUser.name || 'Visitor';
                }
                const roleLabel = sessionUser.role === 'pharmacy' ? 'Pharmacy Account'
                    : sessionUser.role === 'doctor' ? 'Doctor Account'
                    : sessionUser.role === 'guest' ? 'Guest Visitor'
                    : 'Personal Account';
                document.getElementById('sideRole').textContent = roleLabel;
                if (sessionUser.profile_pic) {
                    document.getElementById('sideAvatar').src = safeUrl(sessionUser.profile_pic, 'avatar-placeholder.svg');
                }
                if (sessionUser.role === 'guest') {
                    const mini = document.getElementById('miniProfileCard');
                    if (mini) mini.onclick = () => window.location.href = 'login?mode=register';
                }
            }
        }
    } catch (_) {}

    await loadPharmacies(true);

    const urlUid = new URLSearchParams(window.location.search).get('uid');
    if (urlUid) {
        openPharmacyDetails(urlUid);
    }
});

function debouncePharmacySearch() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => loadPharmacies(true), 250);
}

function setPharmacyFilter(el, filterValue) {
    currentFilter = filterValue;
    document.querySelectorAll('#pharmacyFilterPills .pharm-chip').forEach(btn => btn.classList.remove('active'));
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
        const res = await fetch(`${API_BASE}pharmacy.php?${params.toString()}`);
        const data = await res.json();
        const items = Array.isArray(data.pharmacies) ? data.pharmacies : [];

        if (reset) grid.innerHTML = '';

        if (items.length === 0 && currentPage === 1) {
            grid.innerHTML = '<div class="pharm-empty-state">No verified pharmacies matched your search or filter.</div>';
            if (loadMoreWrap) loadMoreWrap.style.display = 'none';
            return;
        }

        items.forEach(p => {
            const avatar = safeUrl(p.profile_pic || '', 'avatar-placeholder.svg');
            const badge = Number(p.is_verified) === 1 ? pharmacyRedPlusBadgeSvg() : '';
            const locationLine = p.location || p.address || 'Location not listed';
            const hoursLine = p.time ? String(p.time).split(' | ').slice(0, 2).join(' · ') : 'Hours not listed';
            const services = String(p.services || '').split(' | ').map(s => s.trim()).filter(Boolean);
            const servicesHtml = services.slice(0, 3).map(s => `<span class="pharm-service-pill">${escapeHTML(s)}</span>`).join('')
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
    } catch (err) {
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
        const res = await fetch(`${API_BASE}pharmacy.php?action=get_public_profile&uid=${encodeURIComponent(uid)}`);
        const data = await res.json();
        if (!res.ok || !data.pharmacy) throw new Error(data.message || 'Pharmacy profile unavailable.');

        const p = data.pharmacy;
        const avatar = safeUrl(p.profile_pic || '', 'avatar-placeholder.svg');
        const badge = Number(p.is_verified) === 1 ? pharmacyRedPlusBadgeSvg() : '';
        const websiteUrl = p.website ? safeUrl(p.website, '') : '';
        const hoursTags = String(p.time || '').split(' | ').map(s => s.trim()).filter(Boolean);
        const services = String(p.services || '').split(' | ').map(s => s.trim()).filter(Boolean);

        const socialMeta = [
            { key: 'facebook', label: 'Facebook', icon: 'fab fa-facebook' },
            { key: 'instagram', label: 'Instagram', icon: 'fab fa-instagram' },
            { key: 'x', label: 'X', icon: 'fab fa-twitter' },
            { key: 'linkedin', label: 'LinkedIn', icon: 'fab fa-linkedin' },
            { key: 'whatsapp', label: 'WhatsApp', icon: 'fab fa-whatsapp' }
        ];
        const socialLinksObj = (p.social_links && typeof p.social_links === 'object') ? p.social_links : {};
        const socialButtons = socialMeta.map(item => {
            const href = socialLinksObj[item.key] ? safeUrl(socialLinksObj[item.key], '') : '';
            if (!href) return '';
            return `<a class="pharm-social-btn" href="${escapeHTML(href)}" target="_blank" rel="noopener noreferrer"><i class="${item.icon}"></i> ${escapeHTML(item.label)}</a>`;
        }).filter(Boolean).join('');

        const patientAuthBlock = sessionUser?.role === 'patient'
            ? `<div style="margin-top:18px; padding-top:16px; border-top:1px solid var(--border-color); display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                    <span style="font-size:0.85rem; color:var(--gray);">Share prescriptions directly with this pharmacy (7 days, revocable anytime).</span>
                    <button type="button" class="btn-pharm-view" style="flex:0 0 auto;" onclick="authorizePharmacyForRx('${escapeJsAttr(p.uid)}', this)"><i class="fas fa-prescription-bottle-alt"></i> Authorize for My Rx</button>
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
                    ? `<div class="pharm-services-row" style="margin-top:4px;">${hoursTags.map(t => `<span class="pharm-service-pill">${escapeHTML(t)}</span>`).join('')}</div>`
                    : '<span style="font-size:0.86rem; color:var(--gray);">Operating hours not configured yet</span>'}
            </div>
            ${services.length ? `
                <div class="pharm-detail-box" style="margin-bottom:14px;">
                    <small>Services &amp; Facilities</small>
                    <div class="pharm-services-row" style="margin-top:4px;">${services.map(s => `<span class="pharm-service-pill">${escapeHTML(s)}</span>`).join('')}</div>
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

async function authorizePharmacyForRx(pharmacyUid, btn) {
    if (btn) btn.disabled = true;
    try {
        const fd = new FormData();
        fd.append('action', 'create_rx_share');
        fd.append('mode', 'direct');
        fd.append('pharmacy_uid', pharmacyUid);
        fd.append('ttl_hours', '168');
        const res = await fetch(`${API_BASE}pharmacy.php`, { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Authorization failed.');
        if (data.status === 'success') {
            showToast('Pharmacy authorized to view your prescriptions.');
            if (btn) btn.innerHTML = '<i class="fas fa-check"></i> Authorized (Manage in My Reports)';
        } else {
            showToast(data.message || 'Authorization failed.');
            if (btn) btn.disabled = false;
        }
    } catch (err) {
        showToast(err.message || 'Unable to authorize pharmacy.');
        if (btn) btn.disabled = false;
    }
}

function closePharmacyModal() {
    document.getElementById('pharmacyDetailModal')?.classList.remove('active');
}

function showToast(msg) {
    const b = document.getElementById('toast-box');
    if (b) {
        document.getElementById('toast-msg').innerText = msg;
        b.classList.add('show');
        setTimeout(() => b.classList.remove('show'), 3000);
    }
}
