// Context-specific output encoders for UI templates.
window.escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Only for values inside an existing quoted JS string in an HTML event attribute.
// Unicode escapes keep both the HTML attribute and JavaScript string boundaries intact.
window.escapeJsAttr = value => String(value ?? '').replace(/[&<>"'\\`$\r\n\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
// Validate same-origin relative URLs and https URLs before rendering into href/src.
window.safeUrl = (value, fallback = '') => {
    const raw = String(value ?? '').trim();
    if (!raw) return fallback;
    if (/^(?:javascript|data|vbscript|file):/i.test(raw.replace(/[\u0000-\u0020]+/g, ''))) return fallback;
    try {
        const parsed = new URL(raw, location.href);
        if (parsed.origin === location.origin || parsed.protocol === 'https:') return raw;
    } catch (_) {}
    return fallback;
};

window.MEDELIFE_VERIFIED_SVG_PATH = 'm12 2 3 2 4 1 1 4 2 3-2 3-1 4-4 1-3 2-3-2-4-1-1-4-2-3 2-3 1-4 4-1Z M8 12l3 3 5-6';

window.getVerifiedBadge = (role, isVerified) => {
    if (isVerified != 1 && isVerified !== '1' && isVerified !== true) return '';
    const r = String(role || '').toLowerCase();
    const svgAttrs = 'width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    if (r === 'doctor') {
        return `<span class="verified verified--doctor verified-badge badge-pro" style="color:var(--primary,#c43b35);display:inline-flex;align-items:center;vertical-align:middle;margin-left:5px;" title="Verified Medical Professional" aria-label="Verified doctor"><svg class="icon" ${svgAttrs}><path d="${window.MEDELIFE_VERIFIED_SVG_PATH}"/></svg></span>`;
    }
    if (r === 'pharmacy') {
        return '<span class="verified verified--pharmacy verified-badge badge-pharmacy" style="color:#dc2626;display:inline-flex;align-items:center;vertical-align:middle;margin-left:5px;" title="Verified Pharmacy" aria-label="Verified Pharmacy"><svg class="icon pharmacy-plus-svg" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" class="pharmacy-badge-ring" fill="#fee2e2" stroke="currentColor" stroke-width="1.75"/><path d="M10.25 6.5h3.5v3.75H17.5v3.5h-3.75V17.5h-3.5v-3.75H6.5v-3.5h3.75z" class="pharmacy-badge-cross" fill="currentColor" stroke="none"/></svg></span>';
    }
    return `<span class="verified verified--patient verified-badge badge-patient" style="color:var(--secondary,#258354);display:inline-flex;align-items:center;vertical-align:middle;margin-left:5px;" title="Identity verified" aria-label="Identity verified"><svg class="icon" ${svgAttrs}><path d="${window.MEDELIFE_VERIFIED_SVG_PATH}"/></svg></span>`;
};

window.renderNameWithBadge = (el, name, role, isVerified, prefixText = '') => {
    if (!el) return;
    const label = String(prefixText || '') + String(name ?? '');
    const badgeHtml = window.getVerifiedBadge(role, isVerified);
    if (!badgeHtml) {
        el.textContent = label;
        return;
    }
    el.innerHTML = `${window.escapeHTML(label)}${badgeHtml}`;
};

window.syncUrlState = (updates = {}) => {
    try {
        const url = new URL(window.location.href);
        let changed = false;
        Object.entries(updates).forEach(([key, val]) => {
            if (val === null || val === undefined || val === '') {
                if (url.searchParams.has(key)) {
                    url.searchParams.delete(key);
                    changed = true;
                }
            } else {
                const strVal = String(val);
                if (url.searchParams.get(key) !== strVal) {
                    url.searchParams.set(key, strVal);
                    changed = true;
                }
            }
        });
        if (changed) {
            window.history.replaceState(null, '', url.pathname + url.search + url.hash);
        }
    } catch (_) {}
};
