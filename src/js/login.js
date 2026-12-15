document.addEventListener('DOMContentLoaded', () => {
    const consentToggle = document.getElementById('privacyConsent');
    const registerBtn = document.getElementById('btnRegister');

    // Listen for the toggle switch being clicked
    if (consentToggle && registerBtn) {
        consentToggle.addEventListener('change', function() {
            // Enable the button if checked, disable if unchecked
            registerBtn.disabled = !this.checked;
        });
    }
});

async function fetchWithCsrf(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        return fetch(url, options);
    }

    const tokenResponse = await fetch('api/csrf.php', {
        credentials: 'same-origin',
        cache: 'no-store'
    });

    if (!tokenResponse.ok) {
        throw new Error('Unable to start a secure session.');
    }

    const { csrf_token } = await tokenResponse.json();
    const headers = new Headers(options.headers || {});
    headers.set('X-CSRF-Token', csrf_token);

    return fetch(url, {
        ...options,
        headers,
        credentials: 'same-origin'
    });
}

// UI Switching
function switchMode(mode) {
    const container = document.getElementById('toggleContainer');
    const loginBtn = document.getElementById('loginBtn');
    const regBtn = document.getElementById('registerBtn');
    const loginForm = document.getElementById('loginForm');
    const regForm = document.getElementById('registerForm');
    const title = document.getElementById('headerTitle');
    const sub = document.getElementById('headerSubtitle');

    if (mode === 'register') {
        container.classList.add('register-mode');
        loginBtn.classList.remove('active');
        regBtn.classList.add('active');
        loginForm.classList.add('hidden');
        regForm.classList.remove('hidden');
        title.innerText = "Join MEDeLIFE";
        sub.innerText = "Create a new account.";
    } else {
        container.classList.remove('register-mode');
        regBtn.classList.remove('active');
        loginBtn.classList.add('active');
        regForm.classList.add('hidden');
        loginForm.classList.remove('hidden');
        title.innerText = "Welcome Back";
        sub.innerText = "Enter your details to access your records.";
    }
}

function toggleRoleFields() {
    const role = document.getElementById('regRole').value;
    const docField = document.getElementById('doctorField');
    const pharmField = document.getElementById('pharmacyField');

    // Hide both initially
    docField.classList.add('hidden');
    pharmField.classList.add('hidden');

    if (role === 'doctor') {
        docField.classList.remove('hidden');
        docField.style.animation = "fadeIn 0.5s";
    } else if (role === 'pharmacy') {
        pharmField.classList.remove('hidden');
        pharmField.style.animation = "fadeIn 0.5s";
    }
}

// Authentication
async function handleRegister(event) {
    event.preventDefault();
    const btn = document.getElementById('btnRegister');
    const originalText = btn.innerText;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Creating...';

    const formData = new FormData();
    formData.append('action', 'register');
    formData.append('name', document.getElementById('regName').value);
    formData.append('email', document.getElementById('regEmail').value);
    formData.append('password', document.getElementById('regPassword').value);
    formData.append('role', document.getElementById('regRole').value);
    formData.append('privacy_consent', document.getElementById('privacyConsent').checked ? 'true' : 'false');
    
    // Optional fields
    formData.append('phone', document.getElementById('regPhone').value);

    try {
        const response = await fetchWithCsrf('api/auth.php', { method: 'POST', body: formData });
        const result = await response.json();

        if (result.status === 'success') {
            const role = document.getElementById('regRole').value;
            localStorage.setItem('isLoggedIn', 'true');
            localStorage.setItem('userRole', role);
            localStorage.setItem('userName', document.getElementById('regName').value);
            localStorage.setItem('userUid', result.user.uid);
            showSuccessAnimation(role);
        } else {
            alert(result.message || "Registration failed");
            btn.disabled = false;
            btn.innerText = originalText;
        }
    } catch (error) {
        console.error('Error:', error);
        alert("Server error. Check console.");
        btn.disabled = false;
        btn.innerText = originalText;
    }
}

async function handleLogin(event) {
    event.preventDefault();
    const btn = document.getElementById('btnSignIn');
    const originalText = btn.innerText;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Signing In...';

    const formData = new FormData();
    formData.append('action', 'login');
    formData.append('email', document.getElementById('loginEmail').value);
    formData.append('password', document.getElementById('loginPassword').value);

    try {
        const response = await fetchWithCsrf('api/auth.php', { method: 'POST', body: formData });
        const result = await response.json();

        if (result.status === 'success') {
            const u = result.user;
            localStorage.setItem('isLoggedIn', 'true');
            localStorage.setItem('userRole', u.role);
            localStorage.setItem('userName', u.name);
            localStorage.setItem('userUid', u.uid);

            redirectToDashboard(u.role);
        } else {
            alert(result.message || result.error || "Invalid credentials");
            btn.disabled = false;
            btn.innerText = originalText;
        }
    } catch (error) {
        console.error(error);
        alert("Login error. Check console.");
        btn.disabled = false;
        btn.innerText = originalText;
    }
}

function showSuccessAnimation(role) {
    document.getElementById('registerForm').classList.add('hidden');
    const overlay = document.getElementById('successOverlay');
    overlay.classList.add('active');

    setTimeout(() => {
        if (role) {
            redirectToDashboard(role);
        } else {
            // Fallback routing if role is missing
            overlay.classList.remove('active');
            switchMode('login');
        }
    }, 2000);
}

function redirectToDashboard(role) {
    if (role === 'doctor') {
        window.location.href = 'doctor-dashboard';
    } else if (role === 'pharmacy') {
        window.location.href = 'pharmacy-dashboard';
    } else if (role === 'admin') {
        window.location.href = 'admin/admin_dashboard.php';
    } else {
        window.location.href = 'patient-dashboard';
    }
}

function showGuestModal() {
    document.getElementById('guestModal').style.display = 'flex';
}

async function handleGuestLogin() {
    const btn = document.getElementById('btnGuestConfirm');
    const originalText = btn.innerText;
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Loading...';

    const formData = new FormData();
    formData.append('action', 'guest_login');

    try {
        const response = await fetchWithCsrf('api/auth.php', { method: 'POST', body: formData });
        const result = await response.json();

        if (result.status === 'success') {
            const u = result.user;
            localStorage.setItem('isLoggedIn', 'true');
            localStorage.setItem('userRole', u.role);
            localStorage.setItem('userName', u.name);
            localStorage.setItem('userUid', u.uid);
            window.location.href = 'patient-dashboard';
        } else {
            alert(result.message || "Guest login failed");
            btn.disabled = false;
            btn.innerText = originalText;
        }
    } catch (error) {
        console.error(error);
        alert("Error during guest login.");
        btn.disabled = false;
        btn.innerText = originalText;
    }
}

// Password visibility toggle
function togglePassword(inputId, icon) {
    const input = document.getElementById(inputId);
    if (input.type === "password") {
        input.type = "text";
        icon.classList.remove('fa-eye');
        icon.classList.add('fa-eye-slash');
    } else {
        input.type = "password";
        icon.classList.remove('fa-eye-slash');
        icon.classList.add('fa-eye');
    }
}
