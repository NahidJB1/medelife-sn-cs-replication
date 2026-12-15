document.documentElement.classList.add('js');

document.addEventListener('DOMContentLoaded', () => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const reveals = document.querySelectorAll('.reveal');
    const tagline = document.querySelector('.tagline-reveal');

    if (tagline) {
        const words = tagline.textContent.trim().split(/\s+/);
        tagline.replaceChildren(...words.flatMap((word, index) => {
            const span = document.createElement('span');
            span.className = 'tagline-word';
            span.textContent = word;
            return index === 0 ? [span] : [document.createTextNode(' '), span];
        }));
    }

    if (reducedMotion || !('IntersectionObserver' in window)) {
        reveals.forEach((element) => element.classList.add('active'));
        document.querySelectorAll('.tagline-word').forEach((word) => word.classList.add('is-active'));
    } else {
        const revealObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('active');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.08, rootMargin: '0px 0px -10% 0px' });

        reveals.forEach((element) => revealObserver.observe(element));

        const wordObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-active');
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.1, rootMargin: '0px 0px -45% 0px' });

        document.querySelectorAll('.tagline-word').forEach((word) => wordObserver.observe(word));
    }

    const menuToggle = document.getElementById('mobile-menu');
    const navbar = document.querySelector('.navbar');
    const navLinks = document.getElementById('primary-navigation');

    if (menuToggle && navbar && navLinks) {
        const closeMenu = () => {
            navbar.classList.remove('menu-open');
            menuToggle.setAttribute('aria-expanded', 'false');
            menuToggle.setAttribute('aria-label', 'Open menu');
            document.body.style.overflow = '';
        };

        menuToggle.addEventListener('click', () => {
            const isOpen = menuToggle.getAttribute('aria-expanded') !== 'true';
            menuToggle.setAttribute('aria-expanded', String(isOpen));
            menuToggle.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
            navbar.classList.toggle('menu-open', isOpen);
            document.body.style.overflow = isOpen ? 'hidden' : '';
        });

        navLinks.addEventListener('click', (event) => {
            if (event.target.closest('a')) closeMenu();
        });

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeMenu();
        });
    }
});

async function handleGuestCommunityLogin(event) {
    if (event) event.preventDefault();

    if (localStorage.getItem('isLoggedIn') === 'true') {
        window.location.href = 'community';
        return;
    }

    const link = event && event.currentTarget;
    const status = document.getElementById('site-status');
    if (link) link.setAttribute('aria-busy', 'true');

    try {
        const csrfResponse = await fetch('api/csrf.php', {
            credentials: 'same-origin',
            cache: 'no-store'
        });
        if (!csrfResponse.ok) throw new Error('Unable to get a session token');
        const csrf = await csrfResponse.json();
        if (typeof csrf.csrf_token !== 'string' || csrf.csrf_token.length === 0) {
            throw new Error('The session token was missing');
        }

        const formData = new FormData();
        formData.append('action', 'guest_login');
        const response = await fetch('api/auth.php', {
            method: 'POST',
            body: formData,
            credentials: 'same-origin',
            headers: { 'X-CSRF-Token': csrf.csrf_token }
        });
        if (!response.ok) throw new Error('Community sign in failed');

        const result = await response.json();
        if (result.status !== 'success' || !result.user) {
            throw new Error('Community sign in failed');
        }

        localStorage.setItem('isLoggedIn', 'true');
        localStorage.setItem('userRole', result.user.role);
        localStorage.setItem('userName', result.user.name);
        localStorage.setItem('userUid', result.user.uid);
        window.location.href = 'community';
    } catch (error) {
        console.error('Guest community login failed:', error);
        if (status) {
            status.textContent = 'Community sign in failed. Please try again.';
            status.hidden = false;
        }
    } finally {
        if (link) link.removeAttribute('aria-busy');
    }
}

async function handleLogout() {
    try {
        const csrfResponse = await fetch('api/csrf.php', { credentials: 'same-origin', cache: 'no-store' });
        const csrf = await csrfResponse.json();
        const response = await fetch('api/logout.php', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'X-CSRF-Token': csrf.csrf_token || '' }
        });
        if (!response.ok) throw new Error('Logout failed');
    } catch (error) {
        console.error('Logout error:', error);
    }
    localStorage.clear();
    window.location.href = 'login';
}
window.handleLogout = handleLogout;
