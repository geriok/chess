import { connectGithub, disconnectGithub, github } from '../githubsync.js';
import { fill, h } from '../ui.js';

/** Formular und Zustand für das Speichern auf GitHub. */
export function githubSection(reload) {
  const el = h('div.file-line');
  const status = h('p.small', { role: 'status' });
  const off = h('button.btn', { type: 'button', onclick: async () => { await disconnectGithub(); draw(); } }, 'GitHub trennen');
  let openForm = false;
  const form = () => {
    const repo = h('input', { type: 'text', id: 'gh-repo', placeholder: 'name/chess-daten', required: true, autocapitalize: 'off', spellcheck: 'false', value: github.repo || undefined });
    const token = h('input', { type: 'password', id: 'gh-token', placeholder: 'github_pat_…', required: true, autocomplete: 'off' });
    const go = async (allowPublic) => {
      status.textContent = 'Verbinde …';
      try {
        await connectGithub(repo.value, token.value, allowPublic);
        if (github.state === 'connected') reload(); else status.textContent = github.message;
      } catch (err) {
        fill(status, err.message, err.isPublic && [' ', h('button.btn', { type: 'button', onclick: () => go(true) }, 'Trotzdem verwenden')]);
      }
    };
    return h('form.gh-form', { onsubmit: (e) => { e.preventDefault(); go(false); } },
      h('ol.small.muted',
        h('li', 'Lege auf ', h('a', { href: 'https://github.com/new', target: '_blank', rel: 'noopener' }, 'github.com/new'), ' ein privates Repo an, z. B. chess-daten.'),
        h('li', 'Erstelle einen ', h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'Zugangsschlüssel'), ': „Only select repositories“, nur dieses Repo, Berechtigung „Contents: Read and write“.'),
        h('li', 'Trage beides hier ein, auf jedem Gerät einmal.')),
      h('label', { for: 'gh-repo' }, 'Repo'), repo,
      h('label', { for: 'gh-token' }, 'Zugangsschlüssel'), token,
      h('button.btn.primary', 'Verbinden'),
      h('p.small.muted', 'Der Schlüssel bleibt in diesem Browser und geht nur an GitHub.'));
  };
  const draw = () => {
    status.textContent = '';
    if (github.state === 'connected') return fill(el, h('p.small.muted', 'Speichert automatisch auf GitHub in ', h('strong', github.repo), '.'), h('div.actions', off));
    fill(el,
      github.state === 'error' && h('p.small', `GitHub: ${github.message}`),
      h('details', { open: openForm, ontoggle: (e) => { openForm = e.target.open; } }, h('summary', github.state === 'error' ? 'Neu verbinden' : 'Auf GitHub speichern, für alle Geräte'), form()),
      status, github.state === 'error' && h('div.actions', off));
  };
  draw();
  const on = () => { if (!el.isConnected) return github.removeEventListener('change', on); if (!el.contains(document.activeElement)) draw(); };
  github.addEventListener('change', on);
  return el;
}
