'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { Store } = require('../src/store');
const { receive, MENU, ADMIN_MENU } = require('../src/responses');
const { senderPhone } = require('../src/transport');

test('menu administrativo exige equipe ativa e verifica identidade a cada mensagem', t => {
  const root = fs.mkdtempSync(path.join(tmpdir(),'ctic-menus-')), store = new Store(root);
  t.after(() => { store.close(); fs.rmSync(root,{recursive:true,force:true}); });
  const config = { routes:{},clients:[{id:'sistema',destinos:['equipe']}],systems:[],publicUrl:'https://painel.example',supportUrl:'https://suporte.example' };
  store.management.initialize(config);
  const phone = '5511999990000@s.whatsapp.net', outsider='5511999990001@s.whatsapp.net', lid='123456789123@lid';
  const saved = store.management.saveRecipient({nome:'Equipe',telefone:'+5511999990000',perfil:'equipe',ativo:true,destino:'equipe',preferencias:{}});
  let n=0;
  function ask(jid,message,phoneJid) {
    const id='menu-test-'+ ++n;
    receive(store,config,{id,jid,message,phoneJid});
    return store.db.prepare('SELECT message FROM jobs WHERE event=?').get(jid+':'+id)?.message;
  }
  assert.equal(ask(phone,'menu'),ADMIN_MENU);
  assert.equal(ask(lid,'menu',phone),ADMIN_MENU);
  assert.equal(ask(lid,'menu'),MENU);
  assert.equal(ask(outsider,'menu',phone),MENU);
  assert.equal(ask(outsider,'sou admin '+phone),MENU);
  for (const option of ['5','6','7','8']) assert.equal(ask(outsider,option),MENU);
  assert.match(ask(phone,'5'),/https:\/\/painel.example/);
  assert.match(ask(phone,'6'),/Nenhum atendimento ativo/);
  assert.match(ask(phone,'7'),/Fila de notificações/);
  assert.match(ask(phone,'8'),/título, descrição, categoria e localização/);
  assert.equal(ask(phone,'9'),MENU);
  assert.equal(ask(phone,'0'),ADMIN_MENU);
  let contact=store.management.recipients().find(r=>r.id===saved.id);
  store.management.saveRecipient({...contact,ativo:false});
  assert.equal(ask(phone,'5'),MENU);
  contact=store.management.recipients().find(r=>r.id===saved.id);
  store.management.saveRecipient({...contact,ativo:true,perfil:'solicitante'});
  assert.equal(ask(lid,'menu',phone),MENU);
  assert.equal(ask('123456789@g.us','menu',phone),undefined);
});

test('identidade LID usa envelope WhatsApp ou associação do SDK e falha sem conceder acesso', async () => {
  const pn='5511999990000@s.whatsapp.net', lid='123456789123@lid';
  assert.equal(await senderPhone({}, {remoteJid:pn}),pn);
  assert.equal(await senderPhone({}, {remoteJid:lid,remoteJidAlt:pn}),pn);
  const socket={signalRepository:{lidMapping:{getPNForLID:async value=>{assert.equal(value,lid);return pn;}}}};
  assert.equal(await senderPhone(socket,{remoteJid:lid}),pn);
  assert.equal(await senderPhone({}, {remoteJid:lid}), '');
  assert.equal(await senderPhone({}, {remoteJid:'12345@g.us',remoteJidAlt:pn}), '');
  socket.signalRepository.lidMapping.getPNForLID=async()=>{throw Error('indisponivel');};
  assert.equal(await senderPhone(socket,{remoteJid:lid}), '');
  socket.signalRepository.lidMapping.getPNForLID=async()=>lid;
  assert.equal(await senderPhone(socket,{remoteJid:lid}), '');
});
