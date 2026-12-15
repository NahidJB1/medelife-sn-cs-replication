(() => {
    const originalFetch = window.fetch.bind(window);
    let tokenRequest;
    async function token() {
        const base = new URL(document.querySelector('meta[name="app-root"]')?.content || './', location.href);
        if (!tokenRequest) tokenRequest = originalFetch(new URL('api/csrf.php', base), {credentials:'same-origin', cache:'no-store'})
            .then(async r => { if (!r.ok) throw new Error('Unable to start a secure session.'); return (await r.json()).csrf_token; })
            .catch(e => { tokenRequest = null; throw e; });
        return tokenRequest;
    }
    window.fetch = async (input, options = {}) => {
        const url = new URL(input instanceof Request ? input.url : input, location.href);
        const method = (options.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
        if (url.origin === location.origin && !['GET','HEAD','OPTIONS'].includes(method)) {
            const headers = new Headers(options.headers || (input instanceof Request ? input.headers : undefined));
            headers.set('X-CSRF-Token', await token()); options = {...options, headers, credentials:'same-origin'};
        }
        const result = await originalFetch(input, options);
        if (/\/(admin_auth|auth|logout)\.php$/.test(url.pathname)) tokenRequest = null;
        return result;
    };
})();
