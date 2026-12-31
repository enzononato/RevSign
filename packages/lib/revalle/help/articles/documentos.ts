import type { HelpArticle } from '../types';

const DOCUMENTOS = { label: 'Documentos', to: '/dashboard' };
const CAIXA_DE_ENTRADA = { label: 'Caixa de entrada', to: '/inbox' };

/** REVALLE (v.68): lista, arquivos, pastas, opções do envio, avisos por e-mail e telas de quem assina. */
export const DOCUMENTOS_ARTICLES: HelpArticle[] = [
  {
    id: 'caixa-de-entrada',
    title: 'Usar a Caixa de entrada',
    area: 'ASSINAR',
    audience: 'Quem tem conta e recebe documentos.',
    summary:
      'A "Caixa de entrada" junta os documentos que mandaram para o seu e-mail, de qualquer time. Dali você assina, vê e baixa.',
    keywords: ['recebidos', 'pendências', 'o que falta assinar', 'documentos que me mandaram', 'convites', 'inbox'],
    steps: [
      'No menu, clique em "Caixa de entrada".',
      'Procure em "Pesquisar documentos..." ou use o filtro "Status".',
      'Escolha "Pendente" para ver o que ainda não terminou.',
      'Clique em "Assinar", "Aprovar" ou "Visualizar", na linha do documento.',
      'Quando o documento estiver concluído, clique em "Baixar".',
    ],
    notes: [
      'O filtro "Status" tem "Pendente", "Concluído", "Recusado", "Cancelado" e "Arquivados".',
      'Para tirar da lista um documento que já não espera você, clique em "Arquivar", na linha dele. Ele fica em "Arquivados".',
      'Depois que você assina, o botão vira "Visualizar" e mostra como está o documento.',
      '"Pendente" também mostra documento que você já assinou e que espera outra pessoa.',
    ],
    limits: [
      'Só aparece o que foi enviado para o e-mail da sua conta.',
      'O que você enviou fica em "Documentos", não aqui.',
      'Quem recebe cópia só tem o que baixar quando o documento termina.',
    ],
    questions: [
      {
        question: 'Onde vejo o que falta eu assinar?',
        answer: 'Aqui, com o filtro "Status" em "Pendente". Se o botão é "Assinar" ou "Aprovar", falta você.',
      },
      {
        question: 'Recebi por e-mail e não aparece aqui. Por quê?',
        answer: 'Confira se o documento foi para o mesmo e-mail da sua conta. Se foi para outro, use o link do e-mail.',
      },
      {
        question: 'Só aparece "Visualizar" para mim. Por que não consigo assinar?',
        answer:
          'Ou você já fez a sua parte, ou recebeu o documento só para ver. Quem recebeu para ver abre o documento e clica em "Marcar como visto". Se era para você assinar, fale com quem enviou.',
      },
    ],
    link: CAIXA_DE_ENTRADA,
  },
  {
    id: 'desenhar-ou-digitar-assinatura',
    title: 'O selo da assinatura no documento',
    area: 'ASSINAR',
    audience: 'Quem assina, aprova ou recebe um documento assinado.',
    summary:
      'Toda assinatura no RevSign é um selo padrão, com a logo e os dados de quem assinou. Ninguém desenha, digita nem envia imagem.',
    keywords: [
      'selo',
      'carimbo',
      'rubrica',
      'desenhar assinatura',
      'digitar assinatura',
      'imagem da assinatura',
      'foto da assinatura',
      'assinar com o dedo',
      'logo na assinatura',
    ],
    steps: [
      'Abra o documento e leia até o fim.',
      'Clique em "Concluir", depois em "Assinar", e confirme com o código de 6 dígitos.',
      'O selo entra sozinho em cada campo de assinatura seu.',
      'Para conferir, digite o código de verificação do selo na página "/verificar".',
    ],
    notes: [
      'O selo traz a logo do RevSign, "Assinado eletronicamente por", o nome, o CPF com uma parte escondida, a data, a hora, o código de verificação e o endereço para conferir.',
      'Para quem aprova, o selo diz "Aprovado eletronicamente por".',
      'A hora do selo é a de Brasília.',
      'Se você clicar no campo de assinatura, a tela só avisa que o selo entra quando você concluir.',
      'Em campo pequeno, a letra diminui. Se ainda faltar espaço, saem a logo e depois o endereço. Nome, CPF, data e código ficam sempre.',
    ],
    limits: [
      'Não dá para desenhar, digitar nem enviar uma imagem da assinatura.',
      'Não dá para mudar o texto nem a logo do selo.',
      'Documento concluído antes da v.74 continua como estava, inclusive com o desenho de quem desenhou.',
    ],
    questions: [
      {
        question: 'Eu desenhei a assinatura antes da mudança e não concluí. O desenho aparece?',
        answer: 'Não. O que vale é o momento em que você conclui: a partir da v.74, o documento recebe só o selo.',
      },
      {
        question: 'Sem desenho, a assinatura vale?',
        answer:
          'O registro é o mesmo de antes: nome, CPF, data, hora, código por e-mail e o certificado no fim do PDF. O desenho já era opcional.',
      },
    ],
    link: CAIXA_DE_ENTRADA,
  },
  {
    id: 'avisos-ao-abrir-para-assinar',
    title: 'Não consigo assinar: o que cada aviso quer dizer',
    area: 'ASSINAR',
    audience: 'Quem abriu o link e viu um aviso no lugar do documento.',
    summary:
      'O aviso na tela diz por que o documento não abre para assinar: prazo, vez de outra pessoa, recusa, cancelamento ou conta errada.',
    keywords: [
      'link expirado',
      'prazo encerrado',
      'link não abre',
      'erro ao assinar',
      'bloqueado',
      'aguarde sua vez',
      'documento cancelado',
      'nova versão',
    ],
    steps: [
      'Leia o título do aviso na tela.',
      'Em "Prazo para assinar encerrado", peça a quem enviou para reenviar o documento. O prazo é renovado.',
      'Em "Aguarde sua vez", espere: outra pessoa precisa assinar antes de você.',
      'Em "Este documento é para outra conta", saia e entre com a conta do e-mail que recebeu o documento.',
      'Em "Documento recusado" ou "Documento cancelado", não há mais o que assinar. Se precisar, fale com quem enviou.',
      'Em "Não foi possível confirmar agora", espere alguns minutos e clique em "Tentar de novo".',
    ],
    notes: [
      '"Este documento foi substituído por uma nova versão" quer dizer que existe outro documento no lugar. O convite novo chega por e-mail.',
      '"Este link foi bloqueado por segurança" precisa do TI. Quem enviou e o TI já foram avisados.',
      '"Conta do remetente desativada" quer dizer que a conta de quem enviou não está mais ativa. Peça o documento a outra pessoa do time.',
      'Depois de assinar, "Aguardando os outros assinarem" é normal: a sua parte está feita.',
      'Na nota fiscal, "Aguardando aprovação do Financeiro" quer dizer que todos já assinaram.',
      '"O RevSign não está conseguindo enviar e-mails agora": o código não saiu, e o problema não é com você. O documento continua guardado. Tente mais tarde pelo mesmo link.',
    ],
    limits: [
      'Você não renova o prazo nem passa na frente da ordem sozinho.',
      'Se o seu e-mail foi trocado ou retirado do documento, o link antigo não abre mais.',
    ],
    questions: [
      {
        question: 'O prazo venceu. Preciso de um link novo?',
        answer: 'Não. Quando quem enviou clica em "Reenviar", o prazo é renovado e o mesmo link volta a funcionar.',
      },
      {
        question: 'Já assinei e quero ver o documento. Onde?',
        answer:
          'Abra o mesmo link ou a "Caixa de entrada" e clique em "Visualizar". Use "Ver documento" para abrir o PDF.',
      },
    ],
    link: CAIXA_DE_ENTRADA,
  },
  {
    id: 'dados-guardados-na-assinatura',
    title: 'Quais dados o RevSign guarda quando você assina',
    area: 'ASSINAR',
    audience: 'Qualquer pessoa que assina.',
    summary:
      'O RevSign guarda os dados que provam quem assinou e quando. A lista completa está na página "Política de privacidade".',
    keywords: ['LGPD', 'privacidade', 'localização', 'CPF', 'endereço IP', 'dados pessoais', 'segurança', 'termo'],
    steps: [
      'Abra a página "Política de privacidade".',
      'Leia "Quais dados usamos" e "Para que usamos".',
      'Para pedir acesso ou correção dos seus dados, veja "Seus direitos" e "Contato", no fim da página.',
    ],
    notes: [
      'Ao assinar, ficam registrados nome, e-mail, CPF, cargo, setor, unidade, data e hora, endereço IP, aparelho e navegador.',
      'A localização do aparelho só é registrada se você permitir no navegador.',
      'A data de nascimento serve só para conferir com o cadastro de colaboradores.',
      'O CPF aparece incompleto no certificado e em "Verificar documento".',
      'O link da política também aparece na tela "Antes de assinar".',
    ],
    limits: ['Não dá para assinar sem aceitar o termo.', 'Recusar a localização não impede a assinatura.'],
    questions: [
      {
        question: 'Sou obrigado a liberar a minha localização?',
        answer: 'Não. Se você recusar, a assinatura vale do mesmo jeito.',
      },
    ],
    link: { label: 'Política de privacidade', to: '/privacidade' },
  },
  {
    id: 'lista-de-documentos',
    title: 'Encontrar um documento na lista',
    area: 'ENVIAR',
    audience: 'Quem tem conta e time.',
    summary: 'Em "Documentos", busque pelo título ou por quem assina e filtre por "Status", "Remetente" e "Período".',
    keywords: [
      'procurar',
      'pesquisar',
      'filtro',
      'achar',
      'sumiu',
      'rascunhos',
      'menu de três pontos',
      'documentos antigos',
    ],
    steps: [
      'No menu, clique em "Documentos".',
      'Em "Pesquisar documentos...", escreva parte do título, do nome ou do e-mail de quem assina.',
      'Em "Status", escolha a situação, como "Pendente" ou "Rascunho".',
      'Em "Remetente", escolha quem enviou.',
      'Em "Período", escolha os últimos 7, 14 ou 30 dias.',
      'Clique no título para abrir o documento, ou no menu de três pontos para ver as ações.',
      'Para voltar à lista inteira, clique em "Limpar filtros".',
    ],
    notes: [
      'A linha embaixo do título da página diz quantos documentos esperam assinaturas, quantos esperam você e quantos são rascunhos.',
      'O filtro "Status" tem "Caixa de entrada", "Pendente", "Concluído", "Cancelado", "Rascunho", "Recusado", "Expirada" e "Arquivados".',
      '"Expirada" mostra os documentos em que o prazo de alguém acabou.',
      '"Arquivados" mostra o que você tirou da sua lista. Só você deixa de ver, e dá para desarquivar.',
      'O menu de três pontos tem ações como "Editar", "Renomear", "Baixar", "Duplicar", "Mover para Pasta", "Links de Assinatura" e "Reenviar".',
      'Quem trabalha em mais de uma unidade escolhe a "Revenda" no alto da página.',
    ],
    limits: [
      'Quem é Membro do time vê só o que enviou ou recebeu. O Gerente vê os documentos do time todo.',
      'A busca não procura dentro do texto do PDF.',
      'As ações do menu mudam com a situação do documento e com o que você pode fazer.',
      '"Editar", "Renomear", "Mover para Pasta", "Reenviar", "Cancelar" e "Excluir" só aparecem para quem enviou e para o Gerente ou Administrador do time.',
      '"Links de Assinatura" também só aparece para quem enviou e para o Gerente ou Administrador do time, porque cada link é pessoal.',
    ],
    questions: [
      {
        question: 'Meu documento sumiu da lista. Onde ele está?',
        answer:
          'Clique em "Limpar filtros" e olhe dentro das pastas. Veja também o filtro "Status" em "Arquivados". Se você está em mais de uma unidade, troque a "Revenda" no alto da página.',
      },
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'arquivos-aceitos',
    title: 'Que arquivos dá para enviar',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary:
      'Envie em PDF, sem senha. Dá para subir vários arquivos no mesmo envio, clicando no botão ou arrastando para a página.',
    keywords: [
      'Word',
      'docx',
      'foto',
      'imagem',
      'tamanho máximo',
      'arrastar',
      'formato',
      'PDF com senha',
      'trocar o PDF',
      'anexar',
    ],
    steps: [
      'Em "Documentos", clique em "Enviar Documento" e escolha um ou mais arquivos. Também dá para arrastá-los para a página.',
      'No editor, use o quadro "Documentos" para acrescentar outro arquivo.',
      'Para mudar a ordem, arraste o arquivo na lista.',
      'Para mudar o nome, clique no título do arquivo.',
      'Para trocar o PDF, clique no lápis do arquivo. Para tirar, clique no "X".',
    ],
    notes: [
      'Se o arquivo é do Word, o caminho seguro é salvar em PDF antes. O RevSign só mostra o Word na escolha do arquivo quando a conversão está ligada.',
      'Os arquivos do mesmo envio seguem juntos, para as mesmas pessoas.',
      'O título do envio começa com o nome do primeiro arquivo.',
    ],
    limits: [
      'PDF com senha não é aceito. Tire a senha antes.',
      'Foto e planilha não são aceitas. Salve em PDF.',
      'Há um limite de tamanho por arquivo e de arquivos por envio. A tela avisa quando passa.',
      'Depois do envio, não dá para trocar, incluir nem tirar arquivos.',
      'Na troca do PDF pelo lápis, o arquivo novo precisa ser PDF.',
    ],
    questions: [
      {
        question: 'Posso mandar um arquivo do Word?',
        answer: 'Prefira salvar em PDF. Assim, quem assina vê a página igual à sua.',
      },
      {
        question: 'Apareceu "O arquivo não é um PDF válido ou está protegido por senha". E agora?',
        answer: 'Abra o arquivo no computador, salve ou imprima em PDF sem senha e suba de novo.',
      },
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'pastas-de-documentos',
    title: 'Organizar os documentos em pastas',
    area: 'ENVIAR',
    audience: 'Quem tem conta e time.',
    summary:
      'Em "Documentos", clique em "Criar pasta". Depois use "Mover para Pasta" no menu do documento. As pastas são do time.',
    keywords: ['subpasta', 'organizar', 'separar', 'arquivar', 'fixar', 'mover', 'renomear pasta', 'apagar pasta'],
    steps: [
      'Em "Documentos", clique em "Criar pasta", escreva o nome e clique em "Criar".',
      'Para guardar um documento, abra o menu de três pontos dele e clique em "Mover para Pasta".',
      'Escolha a pasta e clique em "Mover".',
      'Para tirar o documento da pasta, faça o mesmo e escolha "Início (Sem Pasta)".',
      'Para mudar o nome ou quem vê a pasta, abra o menu da pasta e clique em "Configurações".',
      'Para apagar a pasta, clique em "Excluir" no menu dela e digite o texto pedido.',
    ],
    notes: [
      'Para criar uma pasta dentro de outra, abra a primeira e clique em "Criar pasta".',
      'Documento enviado de dentro de uma pasta já fica nela.',
      '"Fixar" deixa a pasta no começo da lista. "Mover" leva a pasta para dentro de outra.',
      'Em "Visibilidade", escolha "Todos", "Gerentes e acima" ou "Apenas administradores".',
      'Quem vê a pasta pode guardar nela os próprios documentos e criar uma pasta dentro dela, mesmo sem ter criado a primeira.',
      'Ao apagar uma pasta, as pastas de dentro também somem, inclusive as que outra pessoa criou. Os documentos voltam para o "Início", também os assinados. Nenhum documento é apagado.',
    ],
    limits: [
      'Só quem criou a pasta, o Gerente ou o Administrador do time renomeia, move, fixa, muda quem vê ou apaga. Para os outros, o menu da pasta não aparece.',
      'Para mover um documento, é preciso ter enviado esse documento ou ser Gerente ou Administrador do time.',
      'A pasta não muda quem pode ver cada documento. Quem é Membro continua vendo só o que enviou ou recebeu.',
      'A pasta vale só no time em que foi criada.',
      'Não dá para desfazer a exclusão da pasta.',
    ],
    questions: [
      {
        question: 'Se eu criar uma pasta, o time vê?',
        answer:
          'Vê a pasta, conforme a "Visibilidade" dela. Os documentos de dentro só aparecem para quem já podia vê-los.',
      },
      {
        question: 'Por que não consigo apagar nem renomear uma pasta?',
        answer: 'Porque outra pessoa criou. Peça a ela ou ao Gerente do time.',
      },
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'acoes-em-varios-documentos',
    title: 'Mover, baixar, arquivar, cancelar ou excluir vários documentos',
    area: 'ENVIAR',
    audience: 'Quem tem conta e time.',
    summary:
      'Em "Documentos", marque as caixas dos documentos. Uma barra aparece com "Mover", "Baixar", "Arquivar", "Cancelar" e "Excluir".',
    keywords: ['em lote', 'em massa', 'selecionar tudo', 'todos de uma vez', 'marcar', 'baixar todos'],
    steps: [
      'Em "Documentos", marque a caixa de cada documento. "Selecionar tudo" marca os da página.',
      'Na barra que aparece, clique em "Mover", "Baixar", "Arquivar", "Cancelar" ou "Excluir".',
      'Em "Baixar", escolha a versão de cada documento e clique em "Baixar".',
      'Em "Cancelar", escreva o motivo se quiser e clique em "Cancelar documentos".',
      'Em "Excluir", confira a lista antes de confirmar.',
      'Para desmarcar tudo, use o "X" da barra ou a tecla Esc.',
    ],
    notes: [
      'A seleção continua quando você muda de página ou de filtro. Confira a quantidade antes de agir.',
      'Em "Excluir", o que pode é excluído. A tela diz quantos ficaram e por quê: já têm assinatura, ou você não pode excluir.',
      'Em "Mover", vão só os que você enviou, ou todos se você é Gerente ou Administrador do time. A tela diz quantos ficaram onde estavam.',
      'Em "Arquivar", ficam de fora os rascunhos e os que esperam você.',
      'No filtro "Arquivados", o botão da barra vira "Desarquivar".',
      '"Cancelar" só vale para documentos pendentes.',
      'Documento com alguma assinatura nunca é excluído. Veja o artigo "Cancelar ou excluir um documento".',
    ],
    limits: [
      'Dá para baixar até 50 documentos por vez, e mover, arquivar, cancelar ou excluir até 100.',
      'Só quem enviou, o Gerente ou o Administrador do time move, cancela ou exclui.',
      'Não dá para desfazer o cancelamento nem a exclusão.',
      'Não dá para reenviar vários documentos de uma vez. Reenvie um por um.',
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'papeis-e-ordem-de-assinatura',
    title: 'Escolher o papel de cada pessoa e a ordem de assinatura',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary:
      'No editor, cada destinatário tem um papel: assinar, aprovar, visualizar ou receber cópia. Com "Ativar ordem de assinatura", cada um age na sua vez.',
    keywords: [
      'sequência',
      'quem assina primeiro',
      'aprovador',
      'cópia',
      'visualizar',
      'signatário',
      'grupo',
      'próximo signatário',
      'várias pessoas',
    ],
    steps: [
      'No editor, vá para "Destinatários" e digite o e-mail de cada pessoa.',
      'No papel, escolha "Precisa assinar", "Precisa aprovar", "Precisa visualizar" ou "Recebe cópia".',
      'Se a ordem importa, marque "Ativar ordem de assinatura".',
      'Arraste as pessoas para a ordem certa.',
      'Para duas ou mais pessoas agirem ao mesmo tempo, solte uma sobre a outra. Elas viram um grupo.',
      'Ponha os campos de assinatura e envie.',
    ],
    notes: [
      '"Precisa assinar" e "Precisa aprovar" exigem confirmar a identidade. "Precisa visualizar" pede só para marcar como visto.',
      '"Recebe cópia" não faz nada: a pessoa recebe o documento por e-mail depois que ele termina.',
      'Sem a ordem marcada, todos recebem o convite juntos e assinam quando quiserem.',
      'Com a ordem marcada, o e-mail da próxima pessoa sai quando chega a vez dela.',
      '"Permitir que os signatários indiquem o próximo signatário" deixa quem assina informar o nome e o e-mail da pessoa seguinte.',
      'Para desfazer um grupo, clique em "Desagrupar".',
      'Na página do documento, o que falta aparece pelo papel: "Ainda não assinou", "Ainda não aprovou" ou "Ainda não marcou como visto".',
    ],
    limits: [
      'A ordem precisa de pelo menos 2 pessoas.',
      'Quem já assinou não muda de lugar nem sai da lista.',
      'Quem recebe o documento não consegue passar a assinatura para outra pessoa por conta própria.',
      'Com "Só gerar os links", ninguém é avisado da vez por e-mail. Você avisa.',
    ],
    questions: [
      {
        question: 'Quem recebe cópia precisa assinar?',
        answer: 'Não. A pessoa só recebe o documento pronto, por e-mail.',
      },
      {
        question: 'Posso passar a minha assinatura para outra pessoa?',
        answer: 'Não por conta própria. Peça a quem enviou para trocar o e-mail em "Modificar destinatários".',
      },
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'mudar-destinatario-depois-do-envio',
    title: 'Trocar, incluir ou tirar uma pessoa depois do envio',
    area: 'ENVIAR',
    audience: 'Quem enviou o documento, e o Gerente ou Administrador do time.',
    summary:
      'Enquanto o documento está pendente, use o lápis "Modificar destinatários" e depois "Reenviar Documento". Quem já assinou não muda.',
    keywords: [
      'e-mail errado',
      'pessoa errada',
      'adicionar signatário',
      'remover',
      'substituir',
      'faltou alguém',
      'corrigir destinatário',
    ],
    steps: [
      'Em "Documentos", abra o documento.',
      'No quadro "Destinatários", clique no lápis "Modificar destinatários".',
      'Corrija o e-mail, inclua a pessoa em "Adicionar Signatário" ou tire a linha.',
      'Se incluiu alguém que assina, vá para "Adicionar Campos" e ponha a assinatura dela em cada arquivo.',
      'Clique em "Reenviar Documento", marque a pessoa e clique em "Enviar lembrete".',
    ],
    notes: [
      'Ao trocar o e-mail, o link antigo para de funcionar e a pessoa nova ganha outro.',
      'Quem é tirado do documento recebe um e-mail avisando, se já tinha recebido o convite por e-mail.',
      'Cada mudança fica nos "Logs de Auditoria".',
    ],
    limits: [
      'Quem só recebeu o documento não muda os destinatários, mesmo sendo do mesmo time. O lápis não aparece. Peça a quem enviou ou ao Gerente do time.',
      'Não dá para mudar quem já assinou.',
      'Não dá para mudar destinatários de documento concluído, recusado ou cancelado.',
      'O arquivo não pode ser trocado depois do envio.',
      'Nota fiscal enviada só aceita e-mail da empresa.',
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'configuracoes-do-documento',
    title: 'Mudar o prazo, os lembretes e os avisos de um documento',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary:
      'No editor, abra "Configurações do Documento". Ali ficam a validade, os lembretes, os e-mails que saem e quem do time vê o documento.',
    keywords: [
      'validade',
      'vencimento do link',
      'expirar',
      'parar lembretes',
      'desligar e-mails',
      'visibilidade',
      'idioma',
      'nunca expira',
      'opções do envio',
    ],
    steps: [
      'Abra o rascunho no editor e clique em "Configurações do Documento".',
      'Em "Geral", mude a "Validade": use "Duração personalizada" ou "Nunca expira".',
      'Em "Lembretes", escolha quando sai o primeiro e de quanto em quanto tempo repetir, ou "Sem lembretes".',
      'Em "Notificações", marque ou desmarque os e-mails que podem sair.',
      'Em "Segurança", escolha a "Visibilidade do documento".',
      'Clique em "Atualizar".',
    ],
    notes: [
      'Se você não mudar nada, valem as regras do time.',
      'Em "Geral" também fica o idioma.',
      'A visibilidade "Gerentes e acima" ou "Apenas administradores" esconde o documento de outras pessoas do time. Quem enviou e quem recebeu continuam vendo.',
    ],
    limits: [
      'Só quem enviou, o Gerente ou o Administrador do time muda as configurações.',
      'Depois do envio, a validade, o formato de data e o fuso horário não mudam mais.',
      'Para dar mais prazo a um documento já enviado, use "Reenviar".',
      'Não há campo para mudar o assunto do e-mail nem escrever uma mensagem.',
      'A tela só deixa escolher "Gerentes e acima" quem é Gerente ou Administrador do time. "Apenas administradores" é só para o Administrador.',
    ],
    questions: [
      {
        question: 'Posso desligar o e-mail que chega a cada assinatura?',
        answer:
          'Sim. Em "Notificações", desmarque "Enviar e-mail ao proprietário quando um destinatário assinar". Vale só para esse documento.',
      },
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'anexos-do-documento',
    title: 'Pôr um link de apoio no documento',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary:
      'No editor, use "Anexos" para incluir o link de um arquivo ou página de apoio. Quem assina vê o link, mas não assina o anexo.',
    keywords: ['anexo', 'material de apoio', 'referência', 'arquivo extra', 'complemento', 'endereço'],
    steps: [
      'No editor, clique em "Anexos", no alto da tela.',
      'Clique em "Adicionar Anexo".',
      'Em "Rótulo", escreva um nome. Em "URL", cole o endereço completo.',
      'Clique em "Adicionar".',
    ],
    notes: [
      'No computador, quem assina abre o link em "Anexos", no quadro "Ações".',
      'Confira se quem assina tem acesso ao endereço do link.',
    ],
    limits: [
      'Só quem enviou, o Gerente ou o Administrador do time inclui ou tira anexos.',
      'O anexo é só um link. Para mandar um arquivo, suba o PDF no próprio envio.',
      'O anexo não entra no PDF assinado.',
      'No celular, o menu "Ações" não mostra os anexos.',
      'Não dá para incluir anexo em documento concluído ou recusado.',
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'duplicar-ou-renomear-documento',
    title: 'Duplicar ou renomear um documento',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary:
      'Use "Duplicar" para começar um envio igual, com os mesmos arquivos. Use "Renomear" para mudar o título de um documento que não terminou.',
    keywords: ['copiar documento', 'reaproveitar', 'modelo', 'mandar igual', 'mudar o nome', 'título', 'template'],
    steps: [
      'Em "Documentos", abra o menu de três pontos do documento.',
      'Para copiar, clique em "Duplicar".',
      'Deixe marcado "Incluir destinatários" e "Incluir campos", ou desmarque o que não quer levar.',
      'Clique em "Duplicar". A cópia abre no editor, como rascunho.',
      'Para mudar o título, clique em "Renomear", escreva o novo nome e confirme em "Renomear".',
    ],
    notes: [
      'A cópia leva os arquivos originais, sem as assinaturas, e as caixas de texto.',
      'A cópia é sua, mesmo que outra pessoa tenha enviado o original.',
      'O título da cópia termina com "(copy)". Mude antes de enviar.',
      'Duplicar serve para mandar de novo um documento recusado ou cancelado.',
    ],
    limits: [
      'O RevSign não tem modelos prontos. Use "Duplicar" no lugar.',
      'Só quem enviou, o Gerente ou o Administrador do time renomeia. Duplicar é para quem vê o documento.',
      'Não dá para renomear documento concluído, recusado ou cancelado.',
      'Termo de equipamento do Patrimônio não pode ser duplicado.',
      'Os campos só vão junto se os destinatários também forem.',
    ],
    questions: [
      {
        question: 'Existe modelo no RevSign, para não montar tudo de novo?',
        answer: 'Não. Guarde um documento pronto e use "Duplicar" quando precisar de outro igual.',
      },
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'certificado-e-historico-do-documento',
    title: 'Baixar o certificado e o histórico do documento',
    area: 'ENVIAR',
    audience: 'Quem enviou o documento e quem pode vê-lo no time.',
    summary:
      'Abra o documento, clique no menu de três pontos e em "Logs de Auditoria". Ali ficam "Baixar Certificado" e "Baixar Logs de Auditoria".',
    keywords: ['auditoria', 'prova', 'registro', 'quem abriu', 'horário', 'log', 'comprovar assinatura', 'jurídico'],
    steps: [
      'Em "Documentos", clique no documento.',
      'Abra o menu de três pontos e clique em "Logs de Auditoria".',
      'Veja na tabela cada ação, com quem fez e quando.',
      'Clique em "Baixar Logs de Auditoria" para guardar o histórico em PDF.',
      'Clique em "Baixar Certificado" para guardar só o certificado.',
    ],
    notes: [
      'O histórico mostra o envio, a abertura do link, a assinatura, a recusa e as mudanças de destinatário.',
      'As linhas de "Comprovante de envio" têm o link "Baixar comprovante".',
      'O PDF assinado já traz o certificado no fim.',
    ],
    limits: [
      '"Baixar Certificado" só funciona quando o documento terminou.',
      'Não dá para apagar nem editar o histórico.',
      'Quem só recebeu o documento, sem ser do time, não abre essa página.',
    ],
    link: DOCUMENTOS,
  },
  {
    id: 'emails-do-documento',
    title: 'Quais e-mails o RevSign manda, para quem e quando',
    area: 'ENVIAR',
    audience: 'Quem envia e quem assina.',
    summary:
      'No envio por e-mail, quem assina recebe o convite, os lembretes e o PDF final. Quem envia recebe aviso de assinatura, recusa, prazo vencido e conclusão.',
    keywords: [
      'notificação',
      'aviso',
      'não recebi e-mail',
      'e-mail de recusa',
      'recusou',
      'fui avisado',
      'quando chega',
      'cópia final',
      'Spam',
    ],
    steps: [
      'Ao enviar, escolha "Enviar por e-mail (recomendado)" para os avisos funcionarem.',
      'Para mudar quais e-mails saem, abra "Configurações do Documento" no editor, antes de enviar.',
      'Em "Notificações", marque ou desmarque cada aviso e clique em "Atualizar".',
      'Se um e-mail não chegou, olhe o Spam e o Lixo eletrônico.',
    ],
    notes: [
      'Quem envia recebe um e-mail quando alguém assina, quando alguém recusa, quando o prazo de alguém vence e quando tudo termina.',
      'O e-mail de recusa sai logo depois da recusa, com o motivo que a pessoa escreveu.',
      'Quem assina recebe o convite, os lembretes, o aviso de que ainda faltam outros e o PDF assinado no fim.',
      'Quem recebeu o convite é avisado se o documento é cancelado, recusado por outra pessoa ou excluído antes de terminar.',
      'Quem recebe cópia só é avisado no fim.',
      'Com ordem de assinatura, o convite de cada pessoa sai na vez dela.',
      'Se o RevSign não alcança o servidor de e-mail, o convite, o lembrete e o aviso de conclusão esperam e saem sozinhos na volta. A página do documento mostra "Convite ainda não saiu".',
    ],
    limits: [
      'Com "Só gerar os links", não saem convite, lembrete, aviso de assinatura, aviso de recusa nem cópia final para quem assina. Quem enviou ainda é avisado do prazo vencido e da conclusão.',
      'Se você desmarcar o e-mail de solicitação de assinatura em "Notificações", o aviso de recusa também não sai.',
      'O RevSign não avisa por WhatsApp nem por SMS.',
      'Os avisos de assinatura, de recusa e de cancelamento que falham durante uma queda longa do e-mail podem não sair depois. Confira a situação na página do documento.',
    ],
    questions: [
      {
        question: 'Quando chega o e-mail de que alguém recusou?',
        answer:
          'Logo depois da recusa, para quem enviou, se o documento foi mandado por e-mail. Se foi "Só gerar os links", não chega: veja "Recusado" na página do documento.',
      },
      {
        question: 'Eu assinei e fui eu que enviei. Recebo o aviso de assinatura?',
        answer: 'Não da sua própria assinatura. Você recebe o aviso das outras pessoas e o da conclusão.',
      },
    ],
    link: DOCUMENTOS,
  },
];
