'use strict';
let csrf = '', authenticated = false, refreshing = false;
const drafts = new Map();
const $ = id => document.getElementById(id);
const states = { pending: 'Na fila', sending: 'Enviando', sent: 'Enviada', failed: 'Falha' };
function el(tag, text, className) { const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node; }
function feedback(message = '') { $('feedback').textContent = message; }
async function api(path, value) {
  const response = await fetch(path, { method: value === undefined ? 'GET' : 'POST', credentials: 'same-origin',
    headers: value === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: value === undefined ? undefined : JSON.stringify(value) });
  const body = await response.json();
  if (!response.ok) { if (response.status === 401) show(false); throw new Error(body.error || 'Não foi possível concluir.'); }
  return body;
}
function show(logged) { authenticated = logged; $('login').hidden = logged; $('dashboard').hidden = !logged; $('logout').hidden = !logged; }
async function refresh() {
  if (refreshing) return; refreshing = true;
  try {
    const data = await api('/api/admin/state'); csrf = data.csrf; show(true);
    $('connection').textContent = data.runtime.state; $('simulation').hidden = data.runtime.mode !== 'mock';
    const counts = Object.fromEntries(data.counts.map(x => [x.status, x.total]));
    $('metrics').replaceChildren(...['pending', 'sending', 'sent', 'failed'].map(state => {
      const node = el('div', '', 'metric'); node.append(el('span', states[state]), el('strong', String(counts[state] || 0))); return node;
    }));
    $('jobs').replaceChildren(...data.jobs.map(job => {
      const row = el('tr', '');
      for (const value of [job.source, states[job.status], job.attempts, new Date(job.created_at).toLocaleString('pt-BR')]) row.append(el('td', String(value)));
      const cell = el('td', '');
      if (job.status === 'failed') {
        const button = el('button', 'Tentar novamente'); button.addEventListener('click', async () => { button.disabled = true; try { await api('/api/admin/retry', { id: job.id }); await refresh(); } catch (e) { feedback(e.message); button.disabled = false; } }); cell.append(button);
      } else cell.textContent = '—';
      row.append(cell); return row;
    }));
    const active = document.activeElement;
    // Não apago uma resposta que o atendente está digitando durante a atualização.
    if (!$('tickets').contains(active)) $('tickets').replaceChildren(...(data.tickets.length ? data.tickets.map(ticket => {
      const node = el('article', '', 'ticket'); node.append(el('strong', `#${ticket.id} · ${ticket.status}`), el('p', ticket.message), el('small', new Date(ticket.created_at).toLocaleString('pt-BR')));
      if (ticket.status === 'aberto') {
        const form = document.createElement('form'), area = document.createElement('textarea'), button = el('button', 'Enviar resposta', 'primary');
        area.required = true; area.maxLength = 2400; area.setAttribute('aria-label', `Resposta ao atendimento ${ticket.id}`); button.type = 'submit'; form.append(area, button);
        area.value = drafts.get(ticket.id) || ''; area.addEventListener('input', () => drafts.set(ticket.id, area.value));
        form.addEventListener('submit', async event => { event.preventDefault(); button.disabled = true; try { await api('/api/admin/tickets/reply', { id: ticket.id, mensagem: area.value }); feedback('Resposta adicionada à fila.'); drafts.delete(ticket.id); area.value = ''; area.blur(); button.blur(); await refresh(); } catch (e) { feedback(e.message); button.disabled = false; } }); node.append(form);
      } else if (ticket.reply) node.append(el('p', `Resposta: ${ticket.reply}`));
      return node;
    }) : [el('p', 'Nenhum atendimento recebido pelo menu.') ]));
    $('updated').textContent = `Atualizado às ${new Date().toLocaleTimeString('pt-BR')}`;
  } finally { refreshing = false; }
}
$('login-form').addEventListener('submit', async event => {
  event.preventDefault(); feedback(); const token = $('token').value;
  try { const data = await api('/api/admin/login', { token }); $('token').value = ''; csrf = data.csrf; await refresh(); } catch (e) { feedback(e.message); }
});
$('logout').addEventListener('click', async () => { try { await api('/api/admin/logout', {}); csrf = ''; drafts.clear(); show(false); } catch (e) { feedback(e.message); } });
refresh().catch(() => show(false));
setInterval(() => { if (authenticated) refresh().catch(e => feedback(e.message)); }, 10000);
