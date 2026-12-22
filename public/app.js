'use strict';
let csrf = '', authenticated = false, refreshing = false, metadataLoaded = false, catalog, lastState, recipients = [], currentTicket, recipientDirty = false, ticketDirty = false;
const drafts = new Map(), replyIds = new Map();
const $ = id => document.getElementById(id);
const states = { pending: 'Na fila', sending: 'Enviando', sent: 'Enviada', failed: 'Falha', cancelled: 'Cancelada' };
const sourceNames = { grafana: 'Grafana', transportes: 'Transportes', sas: 'SAS · Itens', sgrp: 'SGRP · Reservas e portaria', atendimentos: 'Atendimentos do bot', assistencia: 'Menu de atendimento', equipe: 'Respostas da equipe', 'sistema-interno': 'Sistema interno (opcional)' };
const levelNames = { informacao: 'Informação', aviso: 'Aviso', critico: 'Crítico', resolvido: 'Resolvido' };
const glpiFields = ['assunto','detalhes','localizacao','requerente','entidade','equipamento','inicio','impacto','testes','esperado','evidencias','portas','protocolo','origem','destino','justificativa','tipo','categoria'];
function el(tag, text = '', className) { const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node; }
function button(label, handler, className) { const node = el('button', label, className); node.type = 'button'; node.addEventListener('click', handler); return node; }
function feedback(message = '') { $('feedback').textContent = message; }
async function api(path, value) {
  const response = await fetch(path, { method: value === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: value === undefined ? {} : { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }, body: value === undefined ? undefined : JSON.stringify(value) });
  const body = await response.json();
  if (!response.ok) { if (response.status === 401) show(false); throw new Error(body.error || 'Não foi possível concluir.'); }
  return body;
}
function show(logged) { authenticated = logged; $('login').hidden = logged; $('dashboard').hidden = !logged; $('logout').hidden = !logged; }
function tab(name) {
  for (const key of ['overview','tickets','recipients','glpi']) $('view-' + key).hidden = key !== name;
  for (const node of document.querySelectorAll('[data-tab]')) { node.classList.toggle('selected', node.dataset.tab === name); node.setAttribute('aria-pressed', String(node.dataset.tab === name)); }
  feedback();
}
for (const node of document.querySelectorAll('[data-tab]')) node.addEventListener('click', () => tab(node.dataset.tab));
function options(select, entries, selected = '') { select.replaceChildren(...entries.map(([value,label]) => { const option = el('option', label); option.value = value; return option; })); select.value = selected; }
async function loadMetadata() {
  catalog = await api('/api/admin/glpi/catalog');
  $('glpi-open').href = catalog.url;
  options($('glpi-categoria'), [['','Sugerir pelo relato'], ...catalog.categorias.map(c => [c.id,c.nome])]);
  $('glpi-locations').replaceChildren(...catalog.localizacoes.map(name => { const n = el('option'); n.value = name; return n; }));
  options($('recipient-route'), lastState.destinations.map(x => [x,x]), lastState.destinations[0]);
  metadataLoaded = true;
  resetRecipient();
}
async function refresh() {
  if (refreshing) return; refreshing = true;
  try {
    const data = await api('/api/admin/state'); lastState = data; csrf = data.csrf; show(true);
    $('connection').textContent = data.runtime.state; $('simulation').hidden = data.runtime.mode !== 'mock';
    if (!metadataLoaded) await loadMetadata();
    const counts = Object.fromEntries(data.counts.map(x => [x.status,x.total]));
    $('metrics').replaceChildren(...Object.entries(states).map(([key,label]) => { const node = el('div', '', 'metric'); node.append(el('span', label), el('strong', String(counts[key] || 0))); return node; }));
    $('jobs').replaceChildren(...data.jobs.map(job => {
      const row = el('tr');
      for (const value of [sourceNames[job.source] || job.source, states[job.status] || job.status, job.attempts, new Date(job.created_at).toLocaleString('pt-BR')]) row.append(el('td',String(value)));
      const cell = el('td');
      if (job.status === 'failed') cell.append(button('Tentar novamente', async () => { try { await api('/api/admin/retry',{id:job.id}); await refresh(); } catch(e) { feedback(e.message); } }));
      else cell.textContent = '—';
      row.append(cell); return row;
    }));
    renderTickets();
    if (!$('glpi-form').contains(document.activeElement)) {
      const selected = $('glpi-ticket').value;
      options($('glpi-ticket'), [['','Rascunho independente'], ...data.tickets.map(t => [t.id,'#' + t.id + ' · ' + t.message.slice(0,55)])], selected);
    }
    recipients = (await api('/api/admin/recipients')).destinatarios; renderRecipients();
    if (currentTicket && !ticketDirty && !$('ticket-detail').contains(document.activeElement)) await openTicket(currentTicket.id, false);
    $('updated').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR');
  } finally { refreshing = false; }
}
function renderTickets() {
  const filter = $('ticket-filter').value;
  const list = lastState.tickets.filter(t => filter === 'ativos' ? !['resolvido','encerrado'].includes(t.status) : filter === 'encerrado' ? t.status === 'encerrado' : true);
  $('tickets').replaceChildren(...(list.length ? list.map(ticket => {
    const node = button('', async () => { if (ticketDirty && !window.confirm('Descartar as alterações não salvas deste atendimento?')) return; try { await openTicket(ticket.id); } catch(e) { feedback(e.message); } }, 'ticket-choice' + (currentTicket?.id === ticket.id ? ' selected' : ''));
    node.append(el('strong','#' + ticket.id + ' · ' + ticket.status),el('span',ticket.message.slice(0,160)),el('small',ticket.responsible || 'Sem responsável')); return node;
  }) : [el('p','Nenhum atendimento neste filtro.') ]));
}
async function openTicket(id, resetDirty = true) {
  currentTicket = (await api('/api/admin/tickets/' + encodeURIComponent(id))).atendimento;
  if (resetDirty) ticketDirty = false;
  const ticket = currentTicket, root = $('ticket-detail'); root.replaceChildren();
  root.append(el('h3','Atendimento #' + ticket.id),el('p','Mensagem original: ' + ticket.message,'help'));
  const thread = el('div','','thread');
  for (const msg of ticket.messages) {
    const node = el('article','','message ' + (msg.direction === 'enviada' ? 'outgoing' : 'incoming'));
    node.append(el('strong',msg.direction === 'enviada' ? 'Equipe · ' + (states[msg.delivery] || 'Histórico') : 'Solicitante'),el('p',msg.message),el('small',new Date(msg.created_at).toLocaleString('pt-BR'))); thread.append(node);
  }
  root.append(thread);
  const metadata = el('form'), responsible = document.createElement('input'), status = document.createElement('select'), glpi = document.createElement('input');
  responsible.value = ticket.responsible; responsible.maxLength = 100; responsible.id = 'ticket-responsible';
  glpi.value = ticket.glpi_id; glpi.maxLength = 12; glpi.inputMode = 'numeric'; glpi.id = 'ticket-glpi-id';
  status.id = 'ticket-status';
  const workflowStatuses=['aberto','em atendimento','aguardando retorno','resolvido','encerrado'];
  options(status,workflowStatuses.map(x => [x,x]),workflowStatuses.includes(ticket.status)?ticket.status:'aguardando retorno');
  for (const [label,node] of [['Responsável pelo atendimento',responsible],['Situação',status],['Número do chamado no GLPI (se já criado)',glpi]]) { const l = el('label',label); l.htmlFor = node.id; metadata.append(l,node); }
  const save = el('button','Salvar acompanhamento','primary'); save.type = 'submit'; metadata.append(save);
  metadata.addEventListener('input',() => {ticketDirty=true;}); metadata.addEventListener('change',() => {ticketDirty=true;});
  metadata.addEventListener('submit', async event => {event.preventDefault();save.disabled=true;try { await api('/api/admin/tickets/update',{id:ticket.id,status:status.value,responsavel:responsible.value,glpi:glpi.value,revisao:ticket.revision});ticketDirty=false;await openTicket(ticket.id);await refresh();feedback('Acompanhamento salvo.'); }catch(e){feedback(e.message);save.disabled=false;} }); root.append(metadata);
  const form = el('form'), area = document.createElement('textarea'), label = el('label','Resposta ao solicitante'), send = el('button','Enviar pelo WhatsApp','primary');
  area.id = 'ticket-reply'; label.htmlFor = area.id; area.maxLength = 2400; area.required = true; area.rows = 4; area.value = drafts.get(ticket.id) || ''; area.disabled = ticket.status === 'encerrado'; send.disabled = area.disabled; send.type = 'submit';
  area.addEventListener('input',()=>{drafts.set(ticket.id,area.value);replyIds.delete(ticket.id);});
  form.append(label,area,send);form.addEventListener('submit',async event=>{event.preventDefault();send.disabled=true;try {const respostaId=replyIds.get(ticket.id)||crypto.randomUUID();replyIds.set(ticket.id,respostaId);await api('/api/admin/tickets/reply',{id:ticket.id,mensagem:area.value,respostaId});drafts.delete(ticket.id);replyIds.delete(ticket.id);area.blur();send.blur();await openTicket(ticket.id);await refresh();feedback('Resposta adicionada à fila. O histórico indica quando for enviada.');}catch(e){feedback(e.message);send.disabled=false;}});root.append(form);
  root.append(button('Preparar chamado GLPI',async()=>{if(ticketDirty){feedback('Salve o acompanhamento antes de preparar o rascunho.');return;}try{await selectGlpiTicket(ticket.id);tab('glpi');}catch(e){feedback(e.message);}}));
  if (ticket.glpi_id) { const link = el('a','Abrir chamado GLPI #' + ticket.glpi_id,'button-link'); const url = new URL(catalog.url); url.searchParams.set('id',ticket.glpi_id); link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';root.append(link); }
  renderTickets();
}
function renderRecipients() {
  $('recipients').replaceChildren(...(recipients.length ? recipients.map(r => {
    const node = button('',()=>{if(recipientDirty&&!window.confirm('Descartar as alterações não salvas deste destinatário?'))return;fillRecipient(r);},'recipient-choice');
    const selected = Object.entries(r.preferencias).filter(([,levels])=>levels.length).map(([source])=>sourceNames[source]||source).join(', ');
    node.append(el('strong',r.nome),el('span',r.telefone),el('small',(r.ativo?'Ativo':'Pausado')+' · '+(r.perfil==='equipe'?'Equipe interna':'Solicitante')),el('small',selected||'Sem avisos internos'));return node;
  }) : [el('p','Cadastre o primeiro destinatário para habilitar os avisos.') ]));
}
function preferences(value={}) {
  $('subscription-options').replaceChildren(...lastState.sources.map(source=>{
    const group=el('div','','subscription-row');group.append(el('strong',sourceNames[source]||source));
    for(const [level,label] of Object.entries(levelNames)){const wrapper=el('label','','check'),input=document.createElement('input');input.type='checkbox';input.dataset.source=source;input.dataset.level=level;input.checked=(value[source]||[]).includes(level);wrapper.append(input,document.createTextNode(label));group.append(wrapper);}return group;
  }));
  $('recipient-preferences').disabled=$('recipient-role').value!=='equipe';
}
function fillRecipient(r) {
  $('recipient-id').value=r.id;$('recipient-revision').value=r.revisao;$('recipient-name').value=r.nome;$('recipient-phone').value=r.telefone;$('recipient-role').value=r.perfil;$('recipient-active').checked=r.ativo;$('recipient-route').value=r.destino;preferences(r.preferencias);$('recipient-heading').textContent='Editar destinatário';recipientDirty=false;feedback();
}
function resetRecipient() {
  $('recipient-form').reset();$('recipient-id').value='';$('recipient-revision').value='';$('recipient-route').value=lastState.destinations[0]||'';preferences();$('recipient-heading').textContent='Novo destinatário';recipientDirty=false;
}
$('recipient-new').addEventListener('click',()=>{if(!recipientDirty||window.confirm('Descartar as alterações não salvas?'))resetRecipient();});
$('recipient-reset').addEventListener('click',()=>{if(!recipientDirty||window.confirm('Descartar as alterações não salvas?'))resetRecipient();});
$('recipient-form').addEventListener('input',()=>{recipientDirty=true;});
$('recipient-role').addEventListener('change',()=>{$('recipient-preferences').disabled=$('recipient-role').value!=='equipe';recipientDirty=true;});
$('recipient-form').addEventListener('submit',async event=>{
  event.preventDefault();const preferences=Object.create(null);
  if($('recipient-role').value==='equipe')for(const input of $('subscription-options').querySelectorAll('input:checked'))(preferences[input.dataset.source]??=[]).push(input.dataset.level);
  const submit=event.submitter;submit.disabled=true;
  try{const result=await api('/api/admin/recipients/save',{id:$('recipient-id').value||undefined,revisao:Number($('recipient-revision').value),nome:$('recipient-name').value,telefone:$('recipient-phone').value,perfil:$('recipient-role').value,ativo:$('recipient-active').checked,destino:$('recipient-route').value,preferencias:preferences});recipientDirty=false;await refresh();fillRecipient(recipients.find(r=>r.id===result.id));feedback('Destinatário salvo.'+(result.cancelados?' Avisos pendentes incompatíveis foram cancelados.':''));}catch(e){feedback(e.message);}finally{submit.disabled=false;}
});
function readGlpi(){return Object.fromEntries(glpiFields.map(key=>[key,$('glpi-'+key).value]));}
function displayDraft(result){$('glpi-title-output').value=result.titulo;$('glpi-output').value=result.descricao;$('glpi-summary').textContent=`${result.tipo} · ${result.entidade} · ${result.categoria||'Categoria a escolher'} · ${result.localizacao||'Localização a informar'}`;$('glpi-missing').replaceChildren(...(result.pendencias.length?result.pendencias.map(x=>el('li','Preencher: '+x)):[el('li','Campos básicos preenchidos. Revise o conteúdo no GLPI.')]));$('glpi-guidance').textContent=[result.aviso,...result.orientacoes].join(' · ');}
async function selectGlpiTicket(id){
  const ticket=(await api('/api/admin/tickets/'+encodeURIComponent(id))).atendimento;
  if(!$('glpi-ticket').querySelector('option[value="'+id+'"]'))$('glpi-ticket').append(Object.assign(el('option','#'+id),{value:id}));
  $('glpi-ticket').value=id;$('glpi-form').dataset.revision=ticket.revision;
  $('glpi-form').reset();$('glpi-ticket').value=id;
  if(ticket.glpi_draft){const saved=JSON.parse(ticket.glpi_draft);for(const key of glpiFields)if(saved.campos[key]!=null)$('glpi-'+key).value=saved.campos[key];displayDraft(saved.resultado);}
  else{$('glpi-detalhes').value=ticket.message;$('glpi-assunto').value=ticket.message.split('\n')[0].slice(0,150);$('glpi-output').value='';$('glpi-title-output').value='';$('glpi-missing').replaceChildren();}
}
$('glpi-ticket').addEventListener('change',()=>{if($('glpi-ticket').value)selectGlpiTicket($('glpi-ticket').value).catch(e=>feedback(e.message));else{$('glpi-form').reset();$('glpi-title-output').value='';$('glpi-output').value='';$('glpi-missing').replaceChildren();}});
$('glpi-categoria').addEventListener('change',()=>{const c=catalog.categorias.find(c=>c.id===$('glpi-categoria').value);$('glpi-category-help').textContent=c?[...(c.campos||[]),c.orientacao||''].filter(Boolean).join(' · '):'A sugestão será gerada a partir do relato.';});
$('glpi-form').addEventListener('submit',async event=>{event.preventDefault();try{displayDraft((await api('/api/admin/glpi/draft',readGlpi())).rascunho);feedback('Rascunho gerado para revisão. Nenhum chamado foi enviado.');}catch(e){feedback(e.message);}});
$('glpi-save').addEventListener('click',async()=>{const id=$('glpi-ticket').value;if(!id){feedback('Selecione um atendimento para guardar o rascunho.');return;}try{const data=await api('/api/admin/glpi/draft',{...readGlpi(),id,revisao:Number($('glpi-form').dataset.revision),salvar:true});displayDraft(data.rascunho);const ticket=(await api('/api/admin/tickets/'+id)).atendimento;$('glpi-form').dataset.revision=ticket.revision;if(currentTicket?.id===id&&!ticketDirty)currentTicket=ticket;feedback('Rascunho salvo no atendimento.');}catch(e){feedback(e.message);}});
async function copy(id){const value=$(id).value;if(!value){feedback('Gere o rascunho primeiro.');return;}try{await navigator.clipboard.writeText(value);feedback('Texto copiado. Revise e cole no campo correspondente do GLPI.');}catch{$(id).focus();$(id).select();feedback('Texto selecionado. Use Ctrl+C para copiar.');}}
$('glpi-copy').addEventListener('click',()=>copy('glpi-output'));$('glpi-copy-title').addEventListener('click',()=>copy('glpi-title-output'));
$('ticket-filter').addEventListener('change',renderTickets);
$('login-form').addEventListener('submit',async event=>{event.preventDefault();feedback();try{const data=await api('/api/admin/login',{token:$('token').value});$('token').value='';csrf=data.csrf;await refresh();}catch(e){feedback(e.message);}});
$('logout').addEventListener('click',async()=>{try{await api('/api/admin/logout',{});csrf='';drafts.clear();replyIds.clear();metadataLoaded=false;currentTicket=null;$('glpi-form').reset();$('glpi-output').value='';$('glpi-title-output').value='';$('ticket-detail').replaceChildren();$('recipient-form').reset();show(false);}catch(e){feedback(e.message);}});
refresh().catch(()=>show(false));setInterval(()=>{if(authenticated)refresh().catch(e=>feedback(e.message));},10000);
