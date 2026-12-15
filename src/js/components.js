window.MEDeLIFE_SESSION = null;

async function loadGlobalUI() {
    try {
        const sessionRes = await fetch('api/check_session.php');
        const currentPage = window.location.pathname.split('/').pop().replace('.html', '') || 'index';
        const isAuthPage = currentPage === 'login' || currentPage === 'index' || currentPage === '';

        if (!sessionRes.ok) {
            if (!isAuthPage) window.location.href = 'login';
            return;
        }

        const sessionData = await sessionRes.json();
        window.MEDeLIFE_SESSION = sessionData.user;

        localStorage.setItem('isLoggedIn', 'true');
        localStorage.setItem('userRole', sessionData.user.role);
        localStorage.setItem('userName', sessionData.user.name);
        localStorage.setItem('userUid', sessionData.user.uid);

        const role = window.MEDeLIFE_SESSION.role;
        let correctDashboard = 'patient-dashboard';
        if (role === 'doctor') correctDashboard = 'doctor-dashboard';
        else if (role === 'pharmacy') correctDashboard = 'pharmacy-dashboard';
        else if (role === 'admin') correctDashboard = 'admin/admin_dashboard.php';

        if (currentPage.includes('-dashboard')) {
            if (role === 'guest' && currentPage !== 'patient-dashboard') {
                window.location.href = 'patient-dashboard';
                return;
            } else if (role !== 'guest' && !currentPage.includes(role)) {
                window.location.href = correctDashboard;
                return;
            }
        }

        document.dispatchEvent(new Event('uiComponentsLoaded'));
    } catch (error) {
        console.error('Failed to validate session layer:', error);
    }
}

document.addEventListener('DOMContentLoaded', loadGlobalUI);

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
