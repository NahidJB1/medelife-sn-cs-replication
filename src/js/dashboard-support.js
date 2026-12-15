// Shared session, response validation and keyboard support for clinical pages.
let dashboardSessionLoaded = false;
async function checkedFetch(url, options) {
    const response = await fetch(url, options);
    if (!response.ok) {
        const data = await response.clone().json().catch(() => ({}));
        throw new Error(data.message || 'Unable to complete this request. Please try again.');
    }
    const data = await response.clone().json().catch(() => null);
    if (data?.status === 'error') throw new Error(data.message || 'Request failed.');
    return response;
}
async function dashboardSession(expectedRole) {
    try {
        const response = await fetch('api/check_session.php', {cache:'no-store'});
        if (response.status === 401) { location.href = 'login'; return null; }
        if (!response.ok) throw new Error('Your session could not be verified. Please reload to try again.');
        const {user} = await response.json();
        if (!user || (user.role !== expectedRole && !(expectedRole === 'patient' && user.role === 'guest'))) {
            location.href = user?.role === 'doctor' ? 'doctor-dashboard' : user?.role === 'pharmacy' ? 'pharmacy-dashboard' : 'login';
            return null;
        }
        window.MEDeLIFE_SESSION = user;
        // Keep destination pages compatible; authorization always comes from the API.
        for (const [key,value] of Object.entries({userRole:user.role,userUid:user.uid,userName:user.name})) localStorage.setItem(key,value);
        dashboardSessionLoaded = true;
        return user;
    } catch (error) {
        const area = document.getElementById('tabContentArea') || document.querySelector('main');
        if (area) { const message=document.createElement('p'); message.textContent=error.message; message.setAttribute('role','alert'); area.replaceChildren(message); }
        return null;
    }
}
function enhanceDashboard() {
    document.querySelectorAll('.action-card,.tab-item,.nav-item,.user-mini-profile').forEach(el => {
        el.setAttribute('role','button'); el.tabIndex=0;
        el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();el.click();}};
    });
}
document.addEventListener('click', e => {
    if (!dashboardSessionLoaded && e.target.closest('.action-card,.tab-item,.nav-item')) { e.preventDefault();e.stopImmediatePropagation(); }
}, true);
document.addEventListener('DOMContentLoaded', () => {
    enhanceDashboard();
    const toast=document.getElementById('toast-box');if(toast){toast.setAttribute('role','status');toast.setAttribute('aria-live','polite');}
    document.querySelectorAll('.mobile-menu-btn').forEach(el=>{el.setAttribute('aria-label','Toggle navigation');el.textContent='\u2630';});
    let opener;
    document.querySelectorAll('.modal-overlay').forEach(modal=>{
        const dialog=modal.querySelector('.dashboard-modal');if(!dialog)return;
        dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Dashboard action');dialog.tabIndex=-1;
        const close=modal.querySelector('.close-modal');if(close){close.setAttribute('role','button');close.setAttribute('aria-label','Close dialog');close.tabIndex=0;close.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();close.click();}};}
        modal.addEventListener('click',e=>{if(e.target===modal)modal.classList.remove('active');});
        new MutationObserver(()=>{if(modal.classList.contains('active')){opener=document.activeElement;dialog.focus();}else if(opener?.isConnected)opener.focus();}).observe(modal,{attributes:true,attributeFilter:['class']});
    });
    document.addEventListener('keydown',e=>{
        const modal=[...document.querySelectorAll('.modal-overlay.active')].at(-1);if(!modal)return;
        if(e.key==='Escape'){modal.classList.remove('active');return;}
        if(e.key==='Tab'){
            const elements=[...modal.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],[tabindex="0"]')].filter(n=>n.getClientRects().length);
            const first=elements[0],last=elements.at(-1);if(!first){e.preventDefault();return;}
            if(e.shiftKey&&(document.activeElement===first||document.activeElement===modal.querySelector('.dashboard-modal'))){e.preventDefault();last.focus();}
            else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
        }
    });
});
function renderDoctorVerificationNotice(container, user) {
    if (!container) return;
    const status = String((user && user.verification_status) || '').toLowerCase();
    const isPending = status === 'pending';
    const isRejected = status === 'rejected';

    const card = document.createElement('section');
    card.className = 'verification-notice-card';
    card.setAttribute('aria-label', 'Professional verification required');

    const badgeText = isPending
        ? 'Review in progress'
        : (isRejected ? 'Resubmission needed' : 'Verification required');
    const badgeClass = isPending ? 'is-pending' : (isRejected ? 'is-rejected' : 'is-unverified');

    const iconWrap = document.createElement('div');
    iconWrap.className = 'verification-notice-icon ' + badgeClass;
    const iconEl = document.createElement('i');
    iconEl.className = isPending ? 'fas fa-hourglass-half' : 'fas fa-shield-alt';
    iconEl.setAttribute('aria-hidden', 'true');
    iconWrap.append(iconEl);

    const body = document.createElement('div');
    body.className = 'verification-notice-body';

    const pill = document.createElement('span');
    pill.className = 'verification-notice-pill ' + badgeClass;
    pill.textContent = badgeText;

    const heading = document.createElement('h2');
    heading.textContent = 'Complete your professional verification';

    const desc = document.createElement('p');
    desc.textContent = 'Clinical features become available after an administrator reviews your documents.';

    const steps = document.createElement('ul');
    steps.className = 'verification-notice-steps';
    [
        'Upload your medical registration & license documents',
        'Admin review confirms your clinical credentials',
        'Unlock appointments, QR walk-ins & patient records'
    ].forEach((text) => {
        const li = document.createElement('li');
        const check = document.createElement('i');
        check.className = 'fas fa-check-circle';
        check.setAttribute('aria-hidden', 'true');
        li.append(check, document.createTextNode(' ' + text));
        steps.append(li);
    });

    const actions = document.createElement('div');
    actions.className = 'verification-notice-actions';
    const cta = document.createElement('a');
    cta.className = 'verification-cta-btn';
    cta.href = 'profile?tab=account&section=verification';
    const ctaIcon = document.createElement('i');
    ctaIcon.className = 'fas fa-file-medical';
    ctaIcon.setAttribute('aria-hidden', 'true');
    cta.append(ctaIcon, document.createTextNode(' Submit verification documents'));
    actions.append(cta);

    body.append(pill, heading, desc, steps, actions);
    card.append(iconWrap, body);
    container.replaceChildren(card);
}
