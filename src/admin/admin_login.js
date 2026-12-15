document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const btn = document.getElementById('loginBtn');
    const errorMsg = document.getElementById('errorMsg');

    btn.innerHTML = '<i class="fas fa-spinner fa-spin" aria-hidden="true"></i> Verifying...';
    btn.disabled = true;
    errorMsg.style.display = 'none';

    const fd = new FormData();
    fd.append('email', document.getElementById('adminEmail').value);
    fd.append('password', document.getElementById('adminPassword').value);

    try {
        const response = await fetch('../api/admin_auth.php', {
            method: 'POST',
            body: fd,
        });
        const result = await response.json();

        if (result.status === 'success') {
            btn.innerHTML = '<i class="fas fa-check" aria-hidden="true"></i> Access Granted';
            btn.style.background = '#111827';
            setTimeout(() => {
                window.location.href = 'admin_dashboard.php';
            }, 600);
        } else {
            errorMsg.textContent = result.message || 'Authentication failed.';
            errorMsg.style.display = 'block';
            btn.innerHTML = 'Sign In';
            btn.disabled = false;
        }
    } catch (_) {
        errorMsg.textContent = 'Network error. Server unreachable.';
        errorMsg.style.display = 'block';
        btn.innerHTML = 'Sign In';
        btn.disabled = false;
    }
});
