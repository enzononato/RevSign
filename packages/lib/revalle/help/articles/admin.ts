import type { HelpArticle } from '../types';

const ADMIN_AUDIENCE = 'Só administradores do sistema.';

/** Administração: tarefas de cada tela do menu Admin que não estão em `areas.ts`. */
export const ADMIN_ARTICLES: HelpArticle[] = [
  // ------------------------------------------------------------------ Pessoas
  {
    id: 'admin-filtros-de-pessoas',
    title: 'Entender os filtros, os selos e os avisos de Pessoas',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Os filtros de "Pessoas" separam quem está com alguma pendência: sem unidade, sem time, diferente do RH ou sem ' +
      'confirmar a conta. Os selos ao lado do nome mostram o mesmo na lista.',
    keywords: [
      'pendência',
      'conta duplicada',
      'Conferir identidade',
      'Revisar papel',
      'Diferenças com o RH',
      'Sem unidade',
      'etiqueta',
      'Origem',
      'lista',
    ],
    steps: [
      'Abra "Admin" e depois "Pessoas".',
      'Leia primeiro os quadros do topo: eles avisam o que precisa de atenção.',
      'Escolha uma unidade ou deixe "Todas as unidades".',
      'Clique num filtro. O número ao lado mostra quantas pessoas estão nele.',
      'Resolva na própria linha, escolhendo o time, ou clique em "Editar".',
      'Para mostrar a mesma lista a outro administrador, copie o endereço da página: os filtros vão junto.',
    ],
    notes: [
      '"Falta o time padrão": quem ainda não está num dos times padrão. Só aparece depois que eles foram criados.',
      '"Sem unidade" e "Sem time": quem ainda não foi colocado em nenhuma unidade ou em nenhum time.',
      '"Diferenças com o RH": a unidade principal não é a do RH, falta o time na principal ou há nota enviada por ' +
        'outra unidade.',
      '"Escolhido pela pessoa": quem escolheu as próprias unidades na tela "Suas unidades".',
      '"Revisar papel": quem via o time todo antes de mudar de time. Abra "Editar", confira se é "Membro" ou "Gerente" ' +
        'e salve. Escolher o time na linha não tira a pessoa deste filtro.',
      '"Aguardando confirmar": contas em que o e-mail mudou de dono e a pessoa nova ainda não confirmou os dados.',
      '"Conferir identidade": no RH, o e-mail ou o CPF da conta é de outra pessoa, ou há duas contas com o mesmo nome ou CPF. ' +
        'Em "Editar" aparecem o motivo e o que fazer.',
      '"Sem confirmar" e "Confirmação falhou": contas que não abriram o e-mail de confirmação ou para as quais o ' +
        'e-mail não saiu.',
      'O selo "Conta de fora: só assina" marca quem não é da empresa. "Conta desativada" marca quem não consegue entrar.',
      'A coluna "Origem" diz se a unidade foi escolhida pela pessoa, ajustada pelo TI ou posta pelo RH.',
    ],
    limits: [
      'Não dá para baixar a lista de pessoas em planilha. Só o quadro "E-mails pessoais informados" tem "Baixar CSV".',
      'Não dá para marcar várias pessoas e mudar todas de uma vez.',
      'Se a base do RH não responde, as diferenças com o RH não aparecem naquele momento.',
    ],
    questions: [
      {
        question: 'Como vejo quem ainda está sem time?',
        answer: 'Em "Pessoas", clique no filtro "Sem time". Escolha o time na linha de cada pessoa: grava na hora.',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-pessoa-trocou-de-unidade',
    title: 'O que acontece com os documentos e as notas quando a pessoa troca de unidade',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Os documentos comuns ficam na unidade em que foram enviados. As notas fiscais só vão para a unidade nova se você ' +
      'responder "Sim, levar as notas" ao salvar.',
    keywords: [
      'transferência',
      'mudou de revenda',
      'levar notas',
      'histórico',
      'unidade principal',
      'documento antigo',
    ],
    steps: [
      'Abra "Admin", depois "Pessoas", e clique em "Editar" na pessoa.',
      'Marque a unidade nova e escolha-a em "Unidade principal".',
      'Desmarque a unidade antiga, se a pessoa não trabalha mais lá.',
      'Confira o "Time" e o papel.',
      'Se a tela perguntar pelas notas já enviadas, escolha "Sim, levar as notas" ou "Não, deixar onde estão".',
      'Clique em "Salvar" e leia o resumo que aparece.',
    ],
    notes: [
      'Se você não mexer na pergunta, as notas ficam onde estão.',
      'Levar as notas muda quem as confere: passa a ver o Financeiro da unidade nova, e o da antiga deixa de ver.',
      'Ao trocar só de time, na mesma unidade, os documentos que a pessoa enviou acompanham o time novo.',
      'O que estava no espaço pessoal dela vai para o time da unidade principal.',
      'Mesmo fora da unidade antiga, a pessoa continua vendo o que ela enviou ou recebeu.',
    ],
    limits: [
      'Contratos e outros documentos comuns não mudam de unidade junto com a pessoa.',
      'Não há como escolher nota por nota nessa pergunta. Para uma nota só, use "Mudar de unidade" na página da nota.',
      'Quem sai de uma unidade deixa de ver os documentos dos colegas de lá.',
    ],
    questions: [
      {
        question: 'Apareceu que um documento ficou no time antigo. O que faço?',
        answer:
          'No topo de "Pessoas", use "Levar os documentos para o time de cada pessoa". Ele tenta de novo os que ' +
          'ficaram para trás.',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-organizar-pelo-rh',
    title: 'Usar "Organizar pelo RH"',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'O botão põe na unidade do RH quem tem conta e ainda está sem unidade, e leva os documentos do espaço pessoal para ' +
      'o time certo. Mostra uma prévia antes de gravar.',
    keywords: ['colocar todos nas unidades', 'em lote', 'Sólides', 'espaço pessoal', 'automático', 'prévia', 'massa'],
    steps: [
      'Abra "Admin" e depois "Pessoas".',
      'Clique em "Organizar pelo RH" no topo.',
      'Leia a prévia: quantas pessoas entram em unidades e quantos documentos vão.',
      'Veja em "Ficam de fora" quem não será organizado e o motivo.',
      'Clique em "Organizar".',
      'Coloque à mão, na lista, quem ficou de fora.',
    ],
    notes: [
      'Abrir a prévia não muda nada.',
      'Pode usar de novo sempre que houver gente nova sem unidade.',
      'Quem já está em unidades, mas sem unidade principal, ganha uma.',
      'O time só é preenchido quando o setor do RH tem o mesmo nome de um time padrão.',
      'Os motivos mais comuns para ficar de fora são CPF não ligado à conta e unidade do RH que não existe no RevSign.',
    ],
    limits: [
      'Não muda a unidade nem o time de quem já escolheu. Só completa o que falta.',
      'Não tem botão de desfazer. Para corrigir uma pessoa, use "Editar".',
      'Não funciona enquanto a base do RH não responde.',
      'Os documentos do sistema, como os contratos para colaboradores, ficam onde estão.',
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-levar-documentos',
    title: 'Usar "Levar os documentos para o time de cada pessoa"',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'O botão junta no time atual de cada pessoa os documentos dela que ficaram em outro lugar. Use depois de arrumar os ' +
      'times ou quando uma troca deixou documentos para trás.',
    keywords: ['documento no time antigo', 'mover em lote', 'arrumar', 'pasta', 'prévia', 'ficou para trás'],
    steps: [
      'Abra "Admin" e depois "Pessoas".',
      'Clique em "Levar os documentos para o time de cada pessoa".',
      'Leia a prévia: quantos documentos vão e quem ainda está sem time.',
      'Confira o aviso de notas que mudam de unidade, porque muda o Financeiro que vê essas notas.',
      'Clique em "Levar".',
    ],
    notes: [
      'Abrir a prévia não muda nada. Pode usar mais de uma vez.',
      'Um documento que estava numa pasta sai dela, porque a pasta é do time. O histórico guarda o nome da pasta.',
      'As notas que você mudou à mão com "Mudar de unidade" ficam onde você colocou.',
      'A lista "Ficam onde estão de propósito" não é erro.',
    ],
    limits: [
      'Não tem botão de desfazer.',
      'Não leva os documentos de quem está sem time. Escolha o time da pessoa e use de novo.',
      'Fica bloqueado enquanto houver algo para devolver em "Reparar a mudança de 01/12".',
      'Se algo mudar depois da prévia, a tela pede para conferir outra vez.',
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-reparar-mudanca',
    title: 'Para que serve "Reparar a mudança de 01/12"',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'É um conserto de uso único. Devolve ao espaço pessoal do dono os documentos que foram para a unidade errada numa ' +
      'mudança antiga, de 1º de dezembro.',
    keywords: ['conserto', 'botão antigo', 'documento na unidade errada', 'devolver', 'correção', 'uso único'],
    steps: [
      'Abra "Admin" e depois "Pessoas".',
      'Clique em "Reparar a mudança de 01/12".',
      'Se aparecer "Nada a reparar.", feche: não há o que fazer.',
      'Se houver documentos, veja onde estão agora e de quem são.',
      'Clique em "Reparar".',
      'Depois clique em "Organizar pelo RH agora", para levar cada documento ao time certo.',
    ],
    notes: [
      'Abrir a prévia não muda nada. Rodar de novo não estraga o que já foi reparado.',
      'Documento que alguém mudou de unidade à mão depois fica onde está.',
      'Enquanto houver algo para devolver, "Levar os documentos" e "Juntar em…" ficam bloqueados.',
    ],
    limits: [
      'Não tem botão de desfazer.',
      'Só cuida daquela mudança. Não serve para consertar outras trocas.',
      'Não é uma tarefa do dia a dia.',
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },

  // --------------------------------------------------------- Unidades e times
  {
    id: 'admin-criar-times-padrao',
    title: 'Criar as unidades e os times padrão pela primeira vez',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Em "Unidades e times" há botões de montagem inicial: "Criar as 7 unidades" e "Criar os times padrão". Depois de ' +
      'usados, eles só servem para completar o que falta.',
    keywords: ['montagem inicial', 'Criar os que faltam', 'começar', 'implantação', 'configurar revendas', 'setores'],
    steps: [
      'Abra "Admin" e depois "Unidades e times".',
      'Se não houver unidades, clique em "Criar as 7 unidades". Se faltar alguma, use "Criar as que faltam".',
      'No quadro "Times padrão", clique em "Criar os times padrão".',
      'Leia a prévia e confirme.',
      'Se aparecer "Faltam times padrão em", clique em "Criar os que faltam".',
    ],
    notes: [
      'Um time que já existe com o mesmo nome é aproveitado, sem criar outro igual.',
      'Pessoas e documentos não mudam de lugar ao criar os times.',
      'Com os times criados em todas as unidades, as pessoas veem a tela "Suas unidades" no próximo acesso e escolhem o time.',
      'Enquanto falta time em alguma unidade, quem já confirmou as unidades não vê essa tela.',
    ],
    limits: [
      'Não há botão para desfazer a criação. Um time padrão vazio pode ser removido na lista.',
      'Não há botão para excluir uma unidade nessa página.',
      'Os botões não recriam o que já existe.',
    ],
    link: { label: 'Abrir Unidades e times', to: '/admin/unidades' },
  },
  {
    id: 'admin-juntar-time-antigo',
    title: 'Juntar um time antigo a um time padrão',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Na página da unidade, "Juntar em…" leva as pessoas, os documentos, os modelos e as pastas de um time antigo para um ' +
      'time padrão da mesma unidade.',
    keywords: ['acabar com time', 'unir setores', 'fundir', 'Times antigos', 'remover time', 'token', 'webhook'],
    steps: [
      'Abra "Admin", depois "Unidades e times", e clique na unidade.',
      'Em "Times antigos", clique em "Juntar em…" ao lado do time.',
      'Escolha o "Time padrão" que vai receber tudo.',
      'Leia a prévia e clique em "Juntar".',
      'Com o time antigo vazio, clique em "Remover".',
    ],
    notes: [
      'Cada pessoa leva o papel que tinha. Quem era Gerente passa a ver todos os documentos do time novo.',
      'Quem já tem outro time padrão fica nele e só sai do time antigo.',
      'Se o time tem "tokens e webhooks", ele está ligado a outro sistema. Fale com quem cuida dessa ligação antes de ' +
        'usar "Tirar todos": o outro sistema para de funcionar com o RevSign.',
    ],
    limits: [
      'Não dá para desfazer a junção nem o "Tirar todos".',
      'Só junta com um time padrão da mesma unidade.',
      'As ligações com outros sistemas não vão junto. É preciso criar de novo no time padrão.',
      'O time antigo só pode ser removido quando estiver vazio e sem ligações.',
    ],
    link: { label: 'Abrir Unidades e times', to: '/admin/unidades' },
  },

  // ----------------------------------------------------------------- Usuários
  {
    id: 'admin-criar-usuario',
    title: 'Criar a conta de uma pessoa',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Em "Usuários", clique em "Criar usuário" e informe o nome e o e-mail. A pessoa recebe um link para definir a senha.',
    keywords: ['novo usuário', 'cadastrar', 'adicionar colaborador', 'abrir conta', 'boas-vindas', 'recém-contratado'],
    steps: [
      'Abra "Admin" e depois "Usuários".',
      'Clique em "Criar usuário".',
      'Preencha o e-mail e o nome e clique em "Criar".',
      'Avise a pessoa para abrir o e-mail e definir a senha.',
      'Vá a "Pessoas", ache a conta e escolha a unidade e o time dela.',
    ],
    notes: [
      'O link para definir a senha vale 24 horas. Se vencer, a pessoa usa "Esqueci minha senha" na tela de entrada.',
      'A conta criada assim não precisa confirmar o e-mail. Por isso, confira o endereço antes de criar.',
      'A pessoa também pode criar a própria conta na tela de entrada, sem depender de você.',
    ],
    limits: [
      'Não dá para criar várias contas de uma vez.',
      'Não dá para usar um e-mail que já tem conta.',
      'Você não define nem vê a senha da pessoa.',
      'A conta nasce sem unidade, sem time e sem perfis.',
    ],
    link: { label: 'Abrir Usuários', to: '/admin/users' },
  },
  {
    id: 'admin-corrigir-conta',
    title: 'Corrigir nome e e-mail ou tornar alguém administrador',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Em "Usuários", abra a pessoa em "Editar". Ali você muda o nome, o e-mail e as "Funções", que dizem se ela é ' +
      'administradora do sistema.',
    keywords: ['trocar e-mail', 'nome errado', 'virar admin', 'dar acesso de administrador', 'Funções', 'casou'],
    steps: [
      'Abra "Admin" e depois "Usuários".',
      'Busque a pessoa e clique em "Editar".',
      'Corrija o "Nome" ou o "E-mail".',
      'Para tornar a pessoa administradora, inclua "ADMIN" em "Funções". Para tirar, desmarque.',
      'Clique em "Atualizar usuário".',
    ],
    notes: [
      'O administrador do sistema abre todo o "Admin" e muda pessoas, unidades e contas. Dê a poucas pessoas.',
      'Se o e-mail passou para outra pessoa, não troque só o nome: use "E-mail mudou de dono", em "Pessoas".',
      'Quem deixa de ser administrador perde também a permissão de ver o conteúdo dos documentos.',
    ],
    limits: [
      'Unidade, time, papel e perfis não ficam aqui: use "Pessoas".',
      'Só um dono da permissão de ver o conteúdo pode mudar o e-mail ou tirar a administração de outro dono.',
      'Trocar o e-mail da conta não troca o e-mail nos documentos já enviados.',
      'Você não vê nem define a senha da pessoa.',
    ],
    link: { label: 'Abrir Usuários', to: '/admin/users' },
  },
  {
    id: 'admin-excluir-conta',
    title: 'Excluir uma conta de vez',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Na página da pessoa, "Excluir Conta" apaga o cadastro para sempre. Para quem saiu da empresa, prefira "Desativar ' +
      'Conta", que tem volta.',
    keywords: ['apagar usuário', 'remover cadastro', 'conta duplicada', 'conta de teste', 'irreversível'],
    steps: [
      'Confirme que não basta desativar a conta.',
      'Abra "Admin", depois "Usuários", e clique em "Editar" na pessoa.',
      'Desça até "Excluir Conta" e clique no botão.',
      'Digite o e-mail da pessoa para confirmar.',
      'Clique em "Excluir conta".',
    ],
    notes: [
      'Os documentos que a pessoa enviou pelas unidades não são apagados: passam para o dono da unidade.',
      'Quem está numa unidade não exclui a própria conta: o pedido chega ao TI.',
      'Se o espaço pessoal dela tem documento assinado, a exclusão é recusada, e a mensagem diz quantos são. Desative a ' +
        'conta em vez de excluir.',
      'Documento do espaço pessoal que ninguém assinou não fica com a unidade. Se importa, coloque a pessoa numa unidade ' +
        'antes, para ele ir ao time dela.',
    ],
    limits: [
      'Não dá para desfazer.',
      'Não dá para excluir quem criou uma unidade que tem documentos, modelos ou pastas.',
      'Não dá para excluir conta que tem documento assinado em organização própria.',
      'Só um dono da permissão de ver o conteúdo pode excluir a conta de outro dono.',
    ],
    questions: [
      {
        question: 'Desativar ou excluir: qual eu uso?',
        answer:
          'Desative. A pessoa perde o acesso, os documentos continuam no lugar e dá para reativar depois. Excluir é só ' +
          'para conta criada por engano.',
      },
    ],
    link: { label: 'Abrir Usuários', to: '/admin/users' },
  },

  // --------------------------------------------------------------- Documentos
  {
    id: 'admin-corrigir-destinatario',
    title: 'Corrigir ou tirar um destinatário de um documento de outra pessoa',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Em "Admin", na página do documento, abra a linha do destinatário. Ali você corrige o nome e o e-mail ou tira quem ' +
      'não precisa mais assinar.',
    keywords: ['e-mail errado', 'trocar assinante', 'remover assinante', 'saiu da empresa', 'documento parado'],
    steps: [
      'Abra "Admin", depois "Documentos", e clique no documento.',
      'Em "Destinatários", abra a linha da pessoa.',
      'Para corrigir, mude o nome ou o e-mail e clique em "Atualizar Destinatário".',
      'Para tirar, clique em "Remover destinatário", escreva o motivo e clique em "Remover".',
      'Se trocou o e-mail, peça a quem enviou para reenviar o documento.',
    ],
    notes: [
      'Ao tirar alguém, quem enviou o documento é avisado e vê o motivo no registro.',
      'Se faltava só essa pessoa, o documento segue para a conclusão sem ela.',
      '"Logs de Auditoria" mostra tudo o que aconteceu no documento, e "Baixar Logs de Auditoria" gera o arquivo.',
    ],
    limits: [
      'Não dá para mudar nem tirar quem já assinou.',
      'Não dá para tirar destinatário de documento concluído.',
      'Trocar o e-mail não manda o convite sozinho para o endereço novo.',
    ],
    questions: [
      {
        question: 'Quem falta assinar saiu da empresa. O que faço?',
        answer:
          'Combine com quem enviou. Se a assinatura não é mais necessária, tire a pessoa em "Remover destinatário". Se ' +
          'outra pessoa vai assinar, corrija o nome e o e-mail e peça o reenvio.',
      },
    ],
    link: { label: 'Abrir Documentos do Admin', to: '/admin/documents' },
  },
  {
    id: 'admin-excluir-documento',
    title: 'Excluir pelo Admin um documento que ninguém assinou',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'No fim da página do documento, em "Admin", "Excluir Documento" apaga para sempre um documento que ninguém assinou. ' +
      'Com alguma assinatura, o botão não aparece: nem o administrador exclui.',
    keywords: [
      'apagar documento',
      'remover arquivo',
      'documento enviado por engano',
      'irreversível',
      'motivo',
      'documento assinado não é excluído',
    ],
    steps: [
      'Peça primeiro para quem enviou cancelar ou excluir pela tela normal.',
      'Se não for possível, abra "Admin", depois "Documentos", e clique no documento.',
      'Desça até "Excluir Documento" e clique no botão.',
      'Escreva o motivo e confirme em "Excluir documento".',
    ],
    notes: [
      'Se alguém já assinou, aprovou ou marcou como visto, aparece o aviso "Documento assinado não é excluído" no lugar do ' +
        'botão.',
      'O documento assinado que ainda está pendente e não vale mais pode ser cancelado por quem enviou ou por um Gerente do ' +
        'time.',
      'Quem enviou recebe um e-mail com o motivo.',
      'Se o documento ainda esperava assinatura, quem já tinha recebido o convite é avisado do cancelamento.',
      'Na dúvida, baixe uma cópia antes.',
    ],
    limits: [
      'Não dá para excluir documento assinado. Não existe exceção na tela.',
      'Não dá para desfazer: o documento e os arquivos são apagados.',
      'Não dá para excluir termo do Patrimônio.',
      'A tela só deixa excluir depois que você escreve o motivo.',
    ],
    questions: [
      {
        question: 'Preciso apagar um documento assinado. Como faço?',
        answer:
          'Pelo sistema não dá, para ninguém. Quem não quer mais ver o documento pode arquivar. Se houver uma ordem legal, ' +
          'fale com o suporte técnico.',
      },
    ],
    link: { label: 'Abrir Documentos do Admin', to: '/admin/documents' },
  },
  {
    id: 'admin-documentos-nao-selados',
    title: 'Resolver um documento que todos assinaram e não concluiu',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      '"Documentos não selados" lista o que já tem todas as assinaturas, mas não virou o arquivo final. Clique em "Selar ' +
      'novamente" para o RevSign tentar outra vez.',
    keywords: ['travado', 'pendente', 'selagem', 'Selar novamente', 'não finaliza', 'parado', 'PDF final'],
    steps: [
      'Abra "Admin" e depois "Documentos não selados".',
      'Veja há quanto tempo o documento está parado.',
      'Confira se ele tem a marca "Aguardando o Financeiro" ou "Versão substituída". Se tiver, não mexa: é o esperado.',
      'Sem essas marcas, clique em "Selar novamente".',
      'Espere um pouco e atualize a página. O documento sai da lista quando conclui.',
    ],
    notes: [
      'Selar é gerar o PDF final, com as assinaturas e o certificado.',
      'O RevSign tenta sozinho a cada 15 minutos. Depois de 6 horas parado, só pelo botão.',
      'A página do documento, no "Admin", tem o mesmo botão em "Ações de Admin". O andamento fica em "Trabalhos em ' +
        'Segundo Plano".',
    ],
    limits: [
      'O botão não substitui a assinatura de quem falta nem a aprovação do Financeiro.',
      'Se continuar parado depois de tentar de novo, é preciso chamar o suporte técnico.',
    ],
    questions: [
      {
        question: 'Todo mundo assinou a nota e ela continua pendente. É defeito?',
        answer: 'Se a marca é "Aguardando o Financeiro", não. A nota só conclui depois da aprovação do Financeiro.',
      },
    ],
    link: { label: 'Abrir Documentos não selados', to: '/admin/unsealed-documents' },
  },

  // ---------------------------------------------------- Configurações do Site
  {
    id: 'admin-aviso-no-topo',
    title: 'Mostrar um aviso no topo do RevSign para todos',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Em "Configurações do Site", use "Banner do Site" para escrever uma faixa que aparece no topo para quem está dentro ' +
      'do RevSign.',
    keywords: ['banner', 'comunicado', 'faixa', 'manutenção', 'recado', 'avisar todo mundo', 'mensagem'],
    steps: [
      'Abra "Admin" e depois "Configurações do Site".',
      'Em "Banner do Site", ligue "Ativado".',
      'Escolha a "Cor de Fundo" e a "Cor do Texto".',
      'Escreva o recado em "Conteúdo".',
      'Clique em "Atualizar Banner".',
      'Quando o aviso não valer mais, desligue "Ativado" e clique em "Atualizar Banner" de novo.',
    ],
    notes: [
      'Use cores bem diferentes no fundo e no texto, para dar para ler.',
      'Quem já está com a página aberta vê o aviso quando ela carregar de novo.',
      'O campo aceita código de página. Não cole ali nada que você não conheça.',
    ],
    limits: [
      'O aviso é um só, igual para todos. Não dá para escolher unidade, time ou pessoa.',
      'Não tem data para sair sozinho.',
      'Não aparece para quem só abre o link de assinatura, sem entrar no RevSign.',
      'Não manda e-mail.',
    ],
    link: { label: 'Abrir Configurações do Site', to: '/admin/site-settings' },
  },
  {
    id: 'admin-bloquear-dominio',
    title: 'Impedir contas novas de um domínio de e-mail',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Em "Configurações do Site", a "Lista de bloqueio de e-mails" impede que endereços de certos domínios criem conta.',
    keywords: ['bloqueio', 'cadastro indevido', 'spam', 'e-mail descartável', 'lista negra', 'barrar cadastro'],
    steps: [
      'Abra "Admin" e depois "Configurações do Site".',
      'Em "Lista de bloqueio de e-mails", ligue "Ativado".',
      'Em "Domínios bloqueados", escreva os domínios separados por vírgula. O domínio é a parte depois do arroba.',
      'Clique em "Atualizar lista de bloqueio".',
    ],
    notes: [
      'Bloquear um domínio bloqueia também os endereços que terminam com ele.',
      'Para liberar, apague o domínio da lista e atualize.',
      'Não bloqueie um provedor comum, como o que as pessoas usam no dia a dia.',
    ],
    limits: [
      'Só vale para contas novas. Quem já tem conta continua entrando: para barrar, desative a conta.',
      'Não bloqueia um endereço só, apenas o domínio inteiro.',
    ],
    link: { label: 'Abrir Configurações do Site', to: '/admin/site-settings' },
  },

  // ----------------------------------------------------------- Telas técnicas
  {
    id: 'admin-servidores-de-email',
    title: 'Para que servem os servidores de e-mail do Admin',
    area: 'ADMIN',
    audience: 'Administradores do sistema com apoio do suporte técnico.',
    adminOnly: true,
    summary:
      '"Servidores de e-mail" guarda caminhos extras para o envio dos convites. O RevSign já tem um servidor padrão, então ' +
      'no dia a dia não é preciso mexer aqui.',
    keywords: ['remetente', 'envio de convites', 'e-mail não sai', 'configuração técnica', 'enviar teste', 'disparo'],
    steps: [
      'Abra "Admin" e depois "Servidores de e-mail".',
      'Se a lista estiver vazia, está tudo certo: vale o servidor padrão.',
      'Para conferir um servidor da lista, abra o menu dele e clique em "Enviar teste".',
      'Informe um endereço seu e clique em "Enviar".',
      'Antes de adicionar, editar ou excluir, fale com o suporte técnico.',
    ],
    notes: [
      'Adicionar um servidor não muda nada sozinho: ele só passa a valer quando é ligado a uma organização ou a um pacote.',
      'Ao excluir, a tela avisa quem está usando aquele servidor.',
      'Se o envio padrão parar, aparece um aviso no topo de todas as telas. Veja o artigo "O que fazer quando o envio de e-mails para".',
      'O aviso vigia só o servidor padrão, não os desta lista.',
      'Para ver se os e-mails de confirmação de conta estão falhando, use o quadro "Contas sem confirmar", em "Pessoas".',
    ],
    limits: [
      'Uma configuração errada pode parar os convites e avisos de quem usa aquele servidor.',
      'O tipo do servidor não muda depois de criado.',
      'O servidor padrão não aparece nem muda por essa tela.',
      'Senhas e chaves salvas não aparecem de novo.',
    ],
    link: { label: 'Abrir Servidores de e-mail', to: '/admin/email-transports' },
  },
  {
    id: 'admin-email-fora-do-ar',
    title: 'O que fazer quando o envio de e-mails para',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Quando o RevSign não consegue enviar e-mails, um aviso vermelho aparece no topo de todas as telas, só para o ' +
      'administrador. Ele diz desde quando, quantos envios falharam e o que conferir.',
    keywords: [
      'e-mail parou',
      'e-mail não sai',
      'servidor de e-mail',
      'fora do ar',
      'senha do e-mail',
      'firewall',
      'aviso vermelho',
      'testar agora',
      'fila de convites',
    ],
    steps: [
      'Leia o aviso no topo: ele diz se o problema é de conexão ou de senha.',
      'Se é de conexão, confira se o servidor de e-mail está no ar e se o firewall dele não bloqueou o endereço do RevSign.',
      'Se é de senha, confira o usuário e a senha do e-mail nas variáveis do serviço, no EasyPanel, e faça o deploy.',
      'Clique em "Testar agora". Se voltou, o aviso some.',
      'Espere a fila sair: os convites vão sozinhos, até 5 por minuto.',
      'Veja no seu e-mail o resumo da queda e resolva o que ficou para reenviar à mão.',
    ],
    notes: [
      'O aviso só acende depois de 3 falhas de conexão seguidas em pelo menos 2 minutos. Um tropeço isolado não acende.',
      'Com senha recusada, acende na segunda falha. O RevSign não tenta de novo sozinho, para o provedor não bloquear a conta. Ele testa uma vez quando reinicia.',
      'Sem conexão, o RevSign tenta sozinho depois de 2, 5, 10 e 15 minutos, e daí em diante a cada 15.',
      'Endereço de um destinatário recusado pelo servidor não é queda e não acende o aviso.',
      'Convites, lembretes e avisos de conclusão que não saíram vão na volta, uma vez só.',
      'O convite da fila é descartado se o documento foi cancelado, se a pessoa já concluiu ou saiu do documento, ou se alguém já reenviou.',
      'Enquanto o aviso está aceso, quem pede um código lê na hora que o e-mail está fora do ar, sem esperar.',
      'Quem não é administrador do sistema não vê o aviso.',
    ],
    limits: [
      '"Testar agora" funciona uma vez por minuto.',
      'A fila guarda cada e-mail por até 3 dias. Depois disso, quem enviou precisa usar "Reenviar".',
      'Se a conexão caiu no meio do envio, não dá para saber se o e-mail chegou. Nesse caso, só reenvio à mão.',
      'Se o e-mail da pessoa mudou durante a queda, o convite não vai sozinho para o endereço novo.',
      'Outros avisos, como os de recusa, de cancelamento e os do Financeiro, não entram na fila.',
      'O aviso não mostra o servidor, o usuário nem a senha.',
      'Um servidor próprio de uma organização, em "Servidores de e-mail", não entra nesta regra.',
    ],
    questions: [
      {
        question: 'Preciso reenviar os convites que falharam?',
        answer:
          'Quase nunca. Eles saem sozinhos na volta. Só reenvie os que mostram, na página do documento, que o RevSign não ' +
          'vai mandar sozinho.',
      },
      {
        question: 'O documento é urgente e o e-mail está fora. O que dá para fazer?',
        answer:
          'Quem enviou copia o link da pessoa na página do documento e manda por outro caminho. Mas o código para ' +
          'concluir também vai por e-mail: sem ele, só conclui quem usa o app autenticador.',
      },
    ],
    link: { label: 'Abrir Admin', to: '/admin' },
  },
  {
    id: 'admin-organizacoes',
    title: 'Para que serve a tela Organizações e quando não usar',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      'Cada unidade é uma organização por dentro do sistema. A tela "Organizações" serve para consulta. Para mudar pessoas, ' +
      'times e unidades, use "Pessoas" e "Unidades e times".',
    keywords: ['espaço pessoal', 'dono da unidade', 'membros', 'equipes', 'Reivindicações', 'pacote', 'plano', 'cotas'],
    steps: [
      'Abra "Admin" e depois "Organizações".',
      'Busque pelo nome ou pelo e-mail do dono.',
      'No menu da linha, clique em "Gerenciar" para ver membros, equipes e uso.',
      'Feche sem salvar se era só consulta.',
      'Para mudar alguém de unidade ou de time, vá a "Pessoas".',
    ],
    notes: [
      'A lista mistura as unidades e o espaço pessoal de cada pessoa.',
      'Nessas telas, "equipe" é o mesmo que "time".',
      '"Reivindicações" são os pacotes de limites e recursos. O RevSign ajusta o pacote padrão sozinho quando reinicia.',
      'Os botões de assinatura de plano e cobrança não têm uso no RevSign.',
    ],
    limits: [
      'Não tire membros por aqui. Os documentos que a pessoa enviou passam para o dono da organização, o que não acontece ' +
        'em "Pessoas". A janela "Remover membro" diz antes para quem eles vão.',
      'Excluir uma organização não tem volta. Uma unidade com documentos, ou uma organização com documento assinado, não ' +
        'pode ser excluída.',
      'Mudanças de limite no pacote padrão não duram: voltam ao normal quando o sistema reinicia.',
    ],
    questions: [
      {
        question: 'Preciso mexer em "Reivindicações"?',
        answer:
          'Não. É uma parte técnica do sistema, com limites e recursos por pacote. Mexer sem orientação pode tirar ' +
          'recursos das unidades.',
      },
    ],
    link: { label: 'Abrir Organizações', to: '/admin/organisations' },
  },
  {
    id: 'admin-estatisticas',
    title: 'Ver as estatísticas de uso do sistema',
    area: 'ADMIN',
    audience: ADMIN_AUDIENCE,
    adminOnly: true,
    summary:
      '"Estatísticas" mostra os totais desde o começo. "Insights da Organização" e "Estatísticas da organização" separam o ' +
      'uso por unidade. Para o resumo do mês, use o "Farol mensal".',
    keywords: ['números', 'quantos usuários', 'total de documentos', 'gráfico', 'versão do sistema', 'uso por revenda'],
    steps: [
      'Abra "Admin" e depois "Estatísticas" para ver totais de usuários, documentos e destinatários.',
      'Abra "Insights da Organização" para comparar quantos documentos concluídos cada unidade tem.',
      'Escolha o período e clique na unidade para ver equipes, usuários e documentos.',
      'Abra "Estatísticas da organização" para ver documentos e e-mails por mês.',
    ],
    notes: [
      'A versão do sistema também aparece em "Estatísticas".',
      'O quadro de licença, em "Estatísticas", fala do programa em que o RevSign foi feito, não das contas das pessoas.',
      'Os números de "Estatísticas da organização" contam tentativas, então podem passar do que foi mesmo enviado.',
    ],
    limits: [
      'Essas telas contam também o espaço pessoal das pessoas, não só as unidades.',
      'Os números podem não bater com os do "Farol mensal", porque cada tela conta de um jeito.',
      'Não dá para baixar esses números em planilha. O "Farol mensal" tem planilha.',
    ],
    link: { label: 'Abrir Estatísticas', to: '/admin/stats' },
  },
];
