'use strict';
const { HttpError, text } = require('./notifications');
// Eu mantenho as orientações locais: chamado de suporte não precisa ganhar mais uma dependência paga.
const categories = [
  { id: 'equipamentos', nome: 'Microcomputadores, Dispositivos e Impressoras > Instalação, configuração e manutenção de microcomputadores, impressoras e dispositivos de TI', termos: /impressor|computador|notebook|driver|hardware|nao liga|tela/, campos: ['Equipamento, patrimônio ou número de série', 'Falha observada e testes realizados'] },
  { id: 'toner', nome: 'Microcomputadores, Dispositivos e Impressoras > Troca de toner', termos: /troca.*toner|toner.*vazio/, campos: ['Impressora e número de série', 'Localização e suprimento necessário'] },
  { id: 'suprimentos', nome: 'Fornecedores > Bradok Soluções Coorporativas > Solicitação de Suprimentos de Impressão', termos: /suprimento|cartucho|cilindro|solicitar.*toner/, campos: ['Listar as impressoras ou informar seus números de série', 'Suprimento solicitado'], orientacao: 'O formulário orienta abrir esta demanda para a empresa responsável pelo serviço de impressão.' },
  { id: 'wifi', nome: 'Rede Cabeada, WIFI, Lógica e telecomunicações > Wi-Fi: Controladora, Captive Portal (Hotspot), Acess Point', termos: /wi.?fi|wireless|access point|hotspot|unifi/, campos: ['Rede/SSID e local afetado', 'Quantidade de usuários afetados e horário da falha'] },
  { id: 'ponto-rede', nome: 'Acesso à Rede, E-mail institucional, Pastas ou Sistemas > Instalação, Realocação, Manutenção ou Remoção de Ponto de Rede', termos: /ponto.*rede|cabeamento|cabo.*rede|conector/, campos: ['Ponto e ambiente', 'Instalação, mudança, manutenção ou remoção desejada'] },
  { id: 'portas', nome: 'Acesso à Rede, E-mail institucional, Pastas ou Sistemas > Liberação de Porta para Sistema/Aplicação', termos: /libera.*porta|abrir.*porta|porta.*firewall/, campos: ['Sistema/aplicação ou equipamento', 'Portas e protocolos TCP/UDP', 'Origem e destino da comunicação', 'Justificativa da necessidade'], obrigatorios: ['equipamento', 'portas', 'protocolo', 'origem', 'destino', 'justificativa'] },
  { id: 'monitoramento', nome: 'Monitoramento e Gerenciamento > Manutenção corretiva', termos: /grafana|zabbix|monitoramento|alerta/, campos: ['Serviço ou equipamento monitorado', 'Valor observado, horário e evidências da coleta'] },
  { id: 'implantacao-monitoramento', nome: 'Monitoramento e Gerenciamento > Implantação Zabbix / Grafana / etc', termos: /implanta.*grafana|implanta.*zabbix/, campos: ['Escopo de monitoramento', 'Equipamentos, métricas e resultado esperado'] },
  { id: 'documentacao', nome: 'Acesso à Rede, E-mail institucional, Pastas ou Sistemas > Documentação e Controle', termos: /documenta|diagrama|inventario/, campos: ['Documentação ou inventário afetado', 'Atualização solicitada e referência existente'], orientacao: 'Execuções práticas devem ser registradas nas categorias de instalação ou manutenção correspondentes.' },
  { id: 'sistema', nome: 'Acesso à Rede, E-mail institucional, Pastas ou Sistemas > Atualizar código de sistema em produção', termos: /sistema|aplicacao|codigo|versao|deploy/, campos: ['Sistema e versão', 'Comportamento atual e esperado', 'Justificativa e janela proposta'] },
  { id: 'vm', nome: 'Atualização de código da aplicação em VM', termos: /maquina virtual|\bvm\b/, campos: ['Aplicação e VM', 'Mudança proposta, teste e retorno esperado'] },
  { id: 'conta', nome: 'Acesso à Rede, E-mail institucional, Pastas ou Sistemas > Criação de Conta Institucional para Novo Colaborador', termos: /nova conta|novo colaborador|cria.*email|cria.*conta/, campos: ['Identificação funcional e setor', 'Aprovação da chefia imediata'], orientacao: 'A descrição da categoria exige abertura pela chefia imediata. Não solicitar nem registrar a senha do colaborador.' },
  { id: 'rede', nome: 'Rede Cabeada, WIFI, Lógica e telecomunicações > Configuração de equipamentos ativos', termos: /switch|roteador|vlan|firewall|pfsense|nat/, campos: ['Equipamentos e parâmetros afetados', 'Evidências, justificativa e referências da configuração'] },
];
const locations = ['Prédio 1 > Bloco 1 > CTIC','Prédio 1 > Bloco 1 > Direção','Prédio 1 > Bloco 1 > Secretaria Acadêmica','Prédio 1 > Bloco 1 > Secretaria Administrativa','Prédio 1 > Bloco 2 > Laboratório de Design','Prédio 1 > Bloco 2 > Laboratório de Informática I','Prédio 1 > Bloco 2 > Laboratório de Informática II','Prédio 1 > Bloco 2 > Sala dos Professores','Prédio 1 > Bloco 3 > Biblioteca','Prédio 1 > Bloco 3 > Laboratório Maker','Prédio 1 > Bloco 4 > Almoxarifado'];
function catalog(supportUrl) {
  return { observadoEm: '22/12/2026', entidade: 'UEA > CESIT', obrigatorios: ['Título','Descrição','Categoria','Localização'], anexos: 'Até 200 MB por arquivo, conforme o formulário observado.',
    categorias: categories.map(({ termos, ...c }) => c), localizacoes: locations,
    url: new URL('front/ticket.form.php', supportUrl.endsWith('/') ? supportUrl : supportUrl + '/').href,
    aviso: 'Rascunho para revisão e cópia. A equipe abre e acompanha o chamado no GLPI; o assistente não envia formulários nem consulta chamados reais.' };
}
const labels = { assunto: 'Assunto', detalhes: 'Detalhes da solicitação', localizacao: 'Localização', requerente: 'Requerente', entidade: 'Entidade', equipamento: 'Equipamento ou sistema', inicio: 'Início ou frequência', impacto: 'Impacto observado', testes: 'Testes e resultados', esperado: 'Resultado esperado', evidencias: 'Evidências e anexos', portas: 'Portas', protocolo: 'Protocolos', origem: 'Origem da comunicação', destino: 'Destino da comunicação', justificativa: 'Justificativa' };
/** Gera sugestão local a partir de campos permitidos; não consulta nem grava dados no GLPI. */
function draft(input) {
  const fields = {};
  for (const key of Object.keys(labels)) fields[key] = input[key] == null || input[key] === '' ? '' : text(input[key], labels[key], key === 'detalhes' ? 2400 : 500);
  const normalized = (fields.assunto + ' ' + fields.detalhes).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  let category = categories.find(c => c.id === input.categoria);
  if (input.categoria && !category) throw new HttpError(400, 'Categoria de orientação inválida.');
  if (!category) category = ['portas','conta','suprimentos','toner','implantacao-monitoramento','wifi','ponto-rede','vm','documentacao','monitoramento','rede','sistema','equipamentos'].map(id => categories.find(c => c.id === id)).find(c => c.termos.test(normalized));
  const type = input.tipo || (/nao funciona|indisponiv|falha|erro|parou|offline/.test(normalized) ? 'Incidente' : 'Requisição');
  if (!['Incidente','Requisição'].includes(type)) throw new HttpError(400, 'Tipo de chamado inválido.');
  const missing = [];
  if (!fields.detalhes) missing.push('Descrição da solicitação');
  if (!fields.localizacao) missing.push('Localização');
  if (!category) missing.push('Categoria: escolher no GLPI');
  for (const key of category?.obrigatorios || []) if (!fields[key]) missing.push(labels[key]);
  const title = (fields.assunto || fields.detalhes.split(/[\n.!?]/)[0] || '').slice(0, 150);
  if (!title) missing.push('Título');
  const parts = [fields.detalhes || '[Descrever em detalhes o incidente ou a requisição.]'];
  for (const key of ['localizacao','equipamento','inicio','impacto','testes','esperado','portas','protocolo','origem','destino','justificativa','evidencias']) {
    if (fields[key]) parts.push(labels[key] + ': ' + fields[key]);
  }
  return { campos: { ...fields, tipo: type, categoria: category?.id || '' }, titulo: title, descricao: 'Detalhes da solicitação:\n' + parts.join('\n\n'), tipo: type, categoria: category?.nome || '', categoriaId: category?.id || '', localizacao: fields.localizacao,
    entidade: fields.entidade || 'UEA > CESIT', requerente: fields.requerente, pendencias: missing, orientacoes: category?.campos || ['Selecionar a categoria adequada ao serviço no GLPI.'], aviso: category?.orientacao || 'Conferir categoria, localização, requerente e atribuição no GLPI antes de adicionar o chamado.' };
}
module.exports = { catalog, draft };
