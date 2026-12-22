'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { Store } = require('../src/store');
const { createServer } = require('../src/panel');
const { receive } = require('../src/responses');
const glpi = require('../src/glpi');
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(tmpdir(),'ctic-management-')), store = new Store(root);
  const config = { root, adminToken:'A'.repeat(64), publicUrl:'http://127.0.0.1', routes:{equipe:'5592999999999@s.whatsapp.net'}, clients:[{id:'transportes',tipo:'sistema',destinos:['equipe'],token:'S'.repeat(64)},{id:'grafana',tipo:'grafana',destinos:['equipe'],token:'G'.repeat(64)}], supportUrl:'https://suporte.example/glpi/', systems:[] };
  const server = createServer(config,store,{status:()=>({connected:true,mode:'mock'})});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;config.publicUrl=base;
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));store.close();fs.rmSync(root,{recursive:true,force:true});});
  async function request(url,value,headers={}) {const r=await fetch(base+url,{method:value===undefined?'GET':'POST',headers:{...(value===undefined?{}:{'Content-Type':'application/json'}),...headers},body:value===undefined?undefined:JSON.stringify(value)});return {status:r.status,data:await r.json()};}
  const login=await fetch(base+'/api/admin/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:config.adminToken})});
  const auth={Cookie:login.headers.get('set-cookie').split(';')[0],'X-CSRF-Token':(await login.json()).csrf,Origin:base};
  const admin=(url,value)=>request('/api/admin/'+url,value,auth);
  const notify=value=>request('/api/notificacoes',value,{Authorization:'Bearer '+'S'.repeat(64)});
  return {store,config,request,admin,notify,auth};
}
test('destinatários: distribuição por origem/nível, deduplicação por pessoa e pausa de pendências',async t=>{
  const f=await fixture(t);assert.equal((await f.request('/api/admin/recipients')).status,401);
  const contact={nome:'Equipe de teste',telefone:'(11) 99999-0000',perfil:'equipe',ativo:true,destino:'equipe',preferencias:{transportes:['aviso']}};
  const saved=await f.admin('recipients/save',contact);assert.equal(saved.status,200);
  assert.equal((await f.admin('recipients/save',{...contact,nome:'Duplicado'})).status,409);
  assert.equal((await f.admin('recipients/save',{...contact,telefone:'11999990001',perfil:'solicitante'})).status,400);
  assert.equal((await f.admin('recipients/save',{...contact,telefone:'11999990002',preferencias:{origem_inexistente:['aviso']}})).status,400);
  const event={eventId:'evento-info',titulo:'Teste',mensagem:'Teste autorizado',destino:'equipe'};
  assert.equal((await f.notify(event)).data.jobs.length,1);
  const first=await f.notify({...event,eventId:'evento-aviso',nivel:'aviso'});assert.equal(first.data.jobs.length,2);
  const repeat=await f.notify({...event,eventId:'evento-aviso',nivel:'aviso'});assert.ok(repeat.data.jobs.every(j=>j.duplicate));
  let contacts=(await f.admin('recipients')).data.destinatarios;
  const row=contacts.find(r=>r.id===saved.data.id);
  assert.equal((await f.admin('recipients/save',{...row,ativo:false})).data.cancelados,1);
  assert.equal((await f.admin('recipients/save',{...row,ativo:true})).status,409,'edição concorrente usa revisão');
  assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM jobs WHERE status='cancelled'").get().n,1);
  contacts=(await f.admin('recipients')).data.destinatarios;
  for(const r of contacts.filter(c=>c.ativo))assert.equal((await f.admin('recipients/save',{...r,ativo:false})).status,200);
  const suppressed=await f.notify({...event,eventId:'sem-destino'});assert.equal(suppressed.status,202);assert.equal(suppressed.data.semDestinatarios,true);assert.deepEqual(suppressed.data.jobs,[]);
  assert.equal(f.store.retry(first.data.jobs.find(j=>f.store.db.prepare('SELECT status FROM jobs WHERE id=?').get(j.id).status==='cancelled').id),false);
});
test('distribuição de um evento é atômica se a fila ficar cheia no segundo destinatário',async t=>{
  const f=await fixture(t);
  await f.admin('recipients/save',{nome:'Segundo',telefone:'11999990000',perfil:'equipe',ativo:true,preferencias:{transportes:['informacao']}});
  f.store.db.exec("WITH RECURSIVE seq(n) AS(SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<4999) INSERT INTO jobs(id,source,event,jid,message,next_at,created_at) SELECT 'carga-'||n,'teste','carga-'||n,'5511999990000@s.whatsapp.net','Teste',0,0 FROM seq");
  const r=await f.notify({eventId:'lote-atomico',titulo:'Teste',mensagem:'Não aceitar parcialmente.'});
  assert.equal(r.status,503);assert.equal(f.store.db.prepare("SELECT count(*) AS n FROM jobs WHERE event='lote-atomico'").get().n,0);
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM jobs').get().n,4999);
});
test('atendimento: respostas sucessivas idempotentes, histórico e isolamento do retorno WhatsApp',async t=>{
  const f=await fixture(t),jid='5511999990000@s.whatsapp.net';
  receive(f.store,f.config,{jid,id:'inicio',message:'4'});receive(f.store,f.config,{jid,id:'relato',message:'Impressora não imprime.'});
  const id=f.store.snapshot().tickets[0].id;
  const response={id,mensagem:'Vamos verificar.',respostaId:randomUUID()};
  assert.equal((await f.admin('tickets/reply',response)).status,202);
  assert.equal((await f.admin('tickets/reply',response)).data.job.duplicate,true);
  assert.equal((await f.admin('tickets/reply',{...response,mensagem:'Texto alterado'})).status,409);
  assert.equal((await f.admin('tickets/reply',{id,mensagem:'Informe o setor.',respostaId:randomUUID()})).status,202);
  let detail=(await f.admin('tickets/'+id)).data.atendimento;assert.equal(detail.messages.length,3);
  receive(f.store,f.config,{jid:'5511999990001@s.whatsapp.net',id:'invasor',message:'responder '+id+' Texto de outro contato'});
  assert.equal((await f.admin('tickets/'+id)).data.atendimento.messages.length,3);
  receive(f.store,f.config,{jid,id:'retorno',message:'responder '+id+' Secretaria.'});
  detail=(await f.admin('tickets/'+id)).data.atendimento;assert.equal(detail.messages.length,4);assert.equal(detail.status,'aberto');
  assert.equal((await f.admin('tickets/update',{id,status:'encerrado',responsavel:'Equipe',glpi:'123',revisao:detail.revision})).status,200);
  assert.equal((await f.admin('tickets/reply',{id,mensagem:'Não enviar.',respostaId:randomUUID()})).status,409);
  assert.equal((await f.admin('tickets/update',{id,status:'aberto',revisao:detail.revision})).status,409);
});
test('GLPI: campos observados, categoria específica, pendências e rascunho sem envio externo',async t=>{
  const f=await fixture(t),catalog=(await f.admin('glpi/catalog')).data;
  assert.deepEqual(catalog.obrigatorios,['Título','Descrição','Categoria','Localização']);assert.match(catalog.url,/\/glpi\/front\/ticket.form.php$/);
  const result=glpi.draft({assunto:'Liberar porta no firewall',detalhes:'Solicitação para um sistema.'});
  assert.equal(result.categoriaId,'portas');assert.ok(result.pendencias.includes('Protocolos'));assert.ok(result.pendencias.includes('Localização'));
  assert.equal(glpi.draft({detalhes:'Troca de toner da impressora'}).categoriaId,'toner');
  receive(f.store,f.config,{jid:'5511999990000@s.whatsapp.net',id:'a',message:'4'});receive(f.store,f.config,{jid:'5511999990000@s.whatsapp.net',id:'b',message:'Rede indisponível.'});
  const ticket=f.store.snapshot().tickets[0],before=f.store.db.prepare('SELECT count(*) AS n FROM jobs').get().n;
  const saved=await f.admin('glpi/draft',{id:ticket.id,revisao:ticket.revision,salvar:true,detalhes:ticket.message,localizacao:'CTIC',categoria:'wifi',segredo_indevido:'NAO_GUARDAR'});
  assert.equal(saved.status,200);assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM jobs').get().n,before);
  const detail=(await f.admin('tickets/'+ticket.id)).data.atendimento;
  assert.ok(!detail.glpi_draft.includes('NAO_GUARDAR'));assert.equal(JSON.parse(detail.glpi_draft).campos.localizacao,'CTIC');
});
test('migração preserva IDs antigos e preferências não são reativadas após reinício',t=>{
  const root=fs.mkdtempSync(path.join(tmpdir(),'ctic-legacy-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const old=new DatabaseSync(path.join(root,'ctic.sqlite'));
  old.exec("CREATE TABLE jobs(id TEXT PRIMARY KEY,source TEXT NOT NULL,event TEXT NOT NULL,jid TEXT NOT NULL,message TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL,created_at INTEGER NOT NULL,sent_at INTEGER,error TEXT,UNIQUE(source,event)); INSERT INTO jobs(id,source,event,jid,message,next_at,created_at) VALUES('original','transportes','antigo','5592999999999@s.whatsapp.net','Aviso',0,0)");old.close();
  const config={routes:{equipe:'5592999999999@s.whatsapp.net'},clients:[{id:'transportes',destinos:['equipe']}],publicUrl:'http://localhost'};
  let store=new Store(root);store.management.initialize(config);
  assert.equal(store.snapshot().jobs[0].id,'original');
  const row=store.management.recipients()[0];store.management.saveRecipient({...row,ativo:false});
  assert.equal(store.snapshot().jobs[0].status,'cancelled');store.close();
  store=new Store(root);try{store.management.initialize(config);assert.equal(store.management.recipients()[0].ativo,false);assert.equal(store.management.recipients().length,1);}finally{store.close();}
});
