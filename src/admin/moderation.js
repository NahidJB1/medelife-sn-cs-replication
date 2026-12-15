(() => {
    const queue = document.getElementById('queue');
    function node(tag, text, cls) {
        const n = document.createElement(tag);
        if (text) n.textContent = text;
        if (cls) n.className = cls;
        return n;
    }

    async function load() {
        const response = await fetch('../api/moderation.php', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || 'Administrator access required.');
        queue.replaceChildren();

        if (!data.length) {
            queue.append(node('p', 'No pending community reports.', 'empty-panel'));
            return;
        }

        data.forEach(r => {
            const card = node('article', null, 'panel-card');
            card.append(
                node('h2', r.title || 'Untitled post', 'panel-card-title'),
                node('p', r.content || 'Post unavailable', 'panel-card-body'),
                node('p', 'Reason: ' + (r.reason || 'Not specified'), 'meta-line'),
                node('p', 'Author: ' + (r.author_name || 'Unavailable'), 'meta-line')
            );

            const actions = node('div', null, 'btn-row');
            for (const [action, label, cls] of [
                ['dismiss', 'Dismiss Report', 'btn-secondary'],
                ['remove', 'Remove Post', 'btn-primary-solid']
            ]) {
                const b = node('button', label, cls);
                b.type = 'button';
                b.onclick = async () => {
                    b.disabled = true;
                    try {
                        const body = new FormData();
                        body.set('action', action);
                        body.set('id', r.id);
                        const postRes = await fetch('../api/moderation.php', { method: 'POST', body });
                        const result = await postRes.json();
                        if (!postRes.ok) throw new Error(result.message || 'Action failed.');
                        await load();
                    } catch (e) {
                        queue.prepend(node('p', e.message, 'alert-banner'));
                        b.disabled = false;
                    }
                };
                actions.append(b);
            }
            card.append(actions);
            queue.append(card);
        });
    }

    load().catch(e => {
        queue.replaceChildren(node('p', e.message || 'Unable to load moderation queue.', 'alert-banner'));
    });
})();
