import type { HelpArticle } from '../types';

/** REVALLE (v.67): conta e acesso, assinar, enviar e acompanhar, revendas e times. */
export const BASICO_ARTICLES: HelpArticle[] = [
  {
    id: 'criar-conta',
    title: 'Criar a sua conta no RevSign',
    area: 'CONTA',
    audience: 'Colaboradores com e-mail da empresa.',
    summary:
      'Cadastre-se com o e-mail da empresa, o CPF e a data de nascimento. A conta só funciona depois que você confirma o e-mail.',
    keywords: ['cadastro', 'cadastrar', 'inscrever', 'registrar', 'primeiro acesso', 'conta nova', 'confirmar e-mail'],
    steps: [
      'Na tela de entrada, clique em "Inscreva-se".',
      'Preencha "Nome completo" e "Endereço de E-mail". Use o e-mail da empresa.',
      'Preencha "CPF" e "Data de nascimento". Eles são conferidos com o cadastro de colaboradores.',
      'Crie uma senha em "Senha".',
      'Clique em "Criar conta".',
      'Abra o e-mail de confirmação e clique no link.',
      'Na tela "Suas unidades", confira a sua unidade, escolha o time e clique em "Salvar".',
    ],
    notes: [
      'A senha precisa ter pelo menos 8 caracteres, com letra maiúscula, letra minúscula, número e símbolo.',
      'A senha não pode ter o seu nome completo nem o começo do seu e-mail.',
      'O link de confirmação vale 24 horas. Use sempre o do e-mail mais recente.',
      'Dá para pedir outro e-mail de confirmação a cada 2 minutos.',
      'Quem abre o link de um documento e ainda não tem conta cai no cadastro com o e-mail já preenchido.',
    ],
    limits: [
      'Não dá para criar conta com e-mail pessoal ou de outra empresa.',
      'Não dá para criar conta se o CPF e a data de nascimento não conferem com o cadastro de colaboradores.',
      'Cada pessoa tem uma conta só. Se o seu CPF já está em outro e-mail, a tela mostra qual é, com uma parte escondida.',
    ],
    questions: [
      {
        question: 'Não recebi o e-mail de confirmação. E agora?',
        answer:
          'Confira as pastas Spam, Lixo eletrônico e Promoções. Se não estiver lá, entre com o e-mail e a senha para pedir outro, ou cadastre-se de novo com o mesmo e-mail.',
      },
      {
        question: 'Apareceu "CPF ou data de nascimento não conferem". O que eu faço?',
        answer:
          'Confira os números e tente de novo. Se estiver tudo certo, peça para conferir os seus dados no cadastro de colaboradores.',
      },
      {
        question: 'Apareceu que eu já estou no RevSign ou no RH com outro e-mail. O que eu faço?',
        answer:
          'Use o e-mail que a tela mostra. Se você mudou de e-mail, fale com o administrador do RevSign: ele passa a sua identificação para o e-mail novo.',
      },
    ],
    link: { label: 'Criar conta', to: '/signup' },
  },
  {
    id: 'entrar-e-esqueci-a-senha',
    title: 'Entrar no RevSign e recuperar a senha',
    area: 'CONTA',
    audience: 'Quem já tem conta.',
    summary: 'Entre com o e-mail da empresa e a senha. Se esqueceu a senha, peça um link por e-mail e crie outra.',
    keywords: ['login', 'logar', 'acessar', 'senha esquecida', 'perdi a senha', 'redefinir', 'não consigo entrar'],
    steps: [
      'Na tela de entrada, preencha "E-mail" e "Senha" e clique em "Entrar".',
      'Se você usa app autenticador, digite também o código que ele mostra.',
      'Se esqueceu a senha, clique em "Esqueceu sua senha?".',
      'Digite o seu e-mail e clique em "Redefinir Senha".',
      'Abra o e-mail que chegou e clique no link.',
      'Digite a senha nova em "Senha" e em "Repetir Senha" e clique em "Redefinir Senha".',
    ],
    notes: [
      'O link para criar outra senha vale 1 hora.',
      'Depois de criar a senha nova, você precisa entrar de novo nos aparelhos em que estava conectado.',
      'Sem o celular do app autenticador, clique em "Usar Código de Backup" e digite um dos seus códigos de recuperação.',
      'Se você já criou uma passkey, clique em "Passkey" na tela de entrada e confirme no aparelho, sem digitar a senha.',
    ],
    limits: [
      'A senha nova não pode ser igual à antiga.',
      'O RevSign não mostra a senha atual: só dá para criar outra.',
      'Uma conta sem e-mail confirmado não entra. Confirme o e-mail primeiro.',
    ],
    questions: [
      {
        question: 'Apareceu que a minha conta foi desativada. O que eu faço?',
        answer: 'Fale com o TI. Uma conta desativada não entra, mesmo com a senha certa.',
      },
    ],
    link: { label: 'Entrar', to: '/signin' },
  },
  {
    id: 'trocar-senha',
    title: 'Trocar a sua senha',
    area: 'CONTA',
    audience: 'Quem já está dentro da conta e sabe a senha atual.',
    summary: 'Em Configurações, abra "Segurança", digite a senha atual e a senha nova.',
    keywords: ['mudar senha', 'alterar senha', 'atualizar senha', 'segurança'],
    steps: [
      'No menu, clique em "Configurações".',
      'Clique em "Segurança".',
      'Preencha "Senha Atual".',
      'Preencha "Nova Senha" e "Repetir Senha".',
      'Clique em "Atualizar senha".',
      'Se você usa app autenticador, digite o código que ele mostra e clique de novo em "Atualizar senha".',
    ],
    notes: [
      'Depois da troca, os outros aparelhos em que você estava conectado saem da conta. O que você está usando continua.',
      'Você recebe um e-mail avisando que a senha mudou. Se não foi você, fale com o TI.',
      'A senha precisa ter pelo menos 8 caracteres, com letra maiúscula, letra minúscula, número e símbolo.',
      'Se você não lembra a senha atual, saia da conta e use "Esqueceu sua senha?" na tela de entrada.',
    ],
    limits: ['A senha nova não pode ser igual à antiga.', 'Não dá para trocar por aqui sem saber a senha atual.'],
    link: { label: 'Segurança', to: '/settings/security' },
  },
  {
    id: 'app-autenticador',
    title: 'Usar um app autenticador',
    area: 'CONTA',
    audience: 'Quem quer mais segurança na conta ou assinar sem esperar o código por e-mail.',
    summary:
      'Ligue a autenticação de dois fatores em Configurações, "Segurança". O código do app passa a ser pedido ao entrar e também serve para concluir assinaturas.',
    keywords: [
      '2FA',
      'dois fatores',
      'duas etapas',
      'Google Authenticator',
      'Microsoft Authenticator',
      'QR code',
      'códigos de backup',
      'códigos de recuperação',
      'troquei de celular',
    ],
    steps: [
      'Instale um app autenticador no celular, como o Google Authenticator ou o Microsoft Authenticator.',
      'No RevSign, abra "Configurações" e clique em "Segurança".',
      'Em "Autenticação de dois fatores", clique em "Ativar 2FA".',
      'Leia o QR code com o app.',
      'Digite o código que o app mostra e clique em "Ativar 2FA".',
      'Clique em "Baixar" e guarde os códigos de recuperação num lugar seguro.',
    ],
    notes: [
      'Para ver os códigos de recuperação de novo, clique em "Visualizar Códigos", na mesma tela, e informe um código do app.',
      'Para desligar, clique em "Desativar 2FA" e informe um código do app ou um código de recuperação.',
      'Ao assinar com a sua conta, dá para trocar o app pelo e-mail em "Prefiro receber o código por e-mail".',
    ],
    limits: [
      'Para assinar, só vale o autenticador da conta do e-mail que recebeu o documento.',
      'Sem o app e sem os códigos de recuperação, você não consegue entrar nem desligar sozinho. Fale com o TI.',
    ],
    questions: [
      {
        question: 'Troquei de celular. O que eu faço?',
        answer:
          'Entre com um código de recuperação, clique em "Desativar 2FA" e ative de novo com o celular novo. Se não tem os códigos, fale com o TI.',
      },
      {
        question: 'Sou obrigado a usar o app autenticador?',
        answer: 'Não. Sem ele, você conclui as assinaturas com o código enviado por e-mail.',
      },
    ],
    link: { label: 'Segurança', to: '/settings/security' },
  },
  {
    id: 'suas-unidades',
    title: 'A tela "Suas unidades"',
    area: 'CONTA',
    audience: 'Colaboradores no primeiro acesso.',
    summary:
      'No primeiro acesso, você diz em que unidade trabalha e qual é o seu time. Depois de salvar, só o TI muda.',
    keywords: ['escolher revenda', 'escolher time', 'setor', 'filial', 'mudei de setor', 'mudar de unidade', 'lotação'],
    steps: [
      'Entre na sua conta. A tela "Suas unidades" abre sozinha.',
      'Confira a "Unidade principal". Ela pode vir preenchida com a do RH.',
      'Escolha o seu time na lista.',
      'Se você trabalha em mais de um lugar, marque também em "Outras unidades".',
      'Confira o resumo em "Ao salvar, você fica em:" e clique em "Salvar".',
    ],
    notes: [
      'O time é um só e vale em todas as suas unidades.',
      'Para ver o que está salvo, abra "Configurações" e "Perfil", no quadro "Suas unidades".',
      'Quando você troca de time, os documentos que enviou vão junto, dentro da mesma unidade.',
      'Quem é do Financeiro ou da Contabilidade também marca ali as unidades cujas notas fiscais acompanha.',
      'Se os times da empresa mudarem, a tela pode aparecer de novo para você escolher o seu.',
    ],
    limits: [
      'Depois de salvar, você não consegue mudar a unidade nem o time. Fale com o TI.',
      'Não dá para ficar em dois times.',
      'Quem tem conta com e-mail de fora da empresa não passa por essa tela.',
    ],
    questions: [
      {
        question: 'Escolhi o time errado. Como arrumo?',
        answer: 'Peça ao TI. Só o administrador muda a unidade e o time depois de salvos.',
      },
      {
        question: 'A tela apareceu e eu só queria assinar um documento. Preciso preencher?',
        answer: 'Não para assinar: o link do e-mail do documento e a "Caixa de entrada" abrem sem essa etapa.',
      },
    ],
    link: { label: 'Seu perfil', to: '/settings/profile' },
  },
  {
    id: 'confirme-seus-dados',
    title: 'A tela "Confirme seus dados"',
    area: 'CONTA',
    audience: 'Quem passou a usar um e-mail da empresa que era de outra pessoa.',
    summary:
      'Essa tela aparece quando o administrador avisa que o e-mail mudou de dono. Informe o seu CPF e a sua data de nascimento para a conta ficar no seu nome.',
    keywords: [
      'e-mail mudou de dono',
      'nome errado na conta',
      'nome de outra pessoa',
      'herdei o e-mail',
      'substituição',
    ],
    steps: [
      'Crie a sua senha em "Esqueceu sua senha?", na tela de entrada. A senha da pessoa anterior não vale mais.',
      'Entre com o e-mail e a senha nova. A tela "Confirme seus dados" abre sozinha.',
      'Preencha "CPF" e "Data de nascimento".',
      'Clique em "Confirmar".',
      'Na tela "Suas unidades", escolha o seu time e clique em "Salvar".',
    ],
    notes: [
      'O nome da conta passa a ser o seu, como está no RH.',
      'Se você já usava o RevSign com outro e-mail, o seu CPF passa para este quando o administrador indicou você.',
      'Os documentos já assinados antes não mudam.',
      'Se a conta não é sua, clique em "Não é você? Sair".',
    ],
    limits: [
      'Não dá para usar o RevSign com essa conta antes de confirmar os dados.',
      'Só o administrador marca que um e-mail mudou de dono.',
    ],
    questions: [
      {
        question: 'Apareceu que a conta foi indicada para outra pessoa. Por quê?',
        answer:
          'O administrador escolheu quem fica com a conta, e o CPF digitado não é dessa pessoa. Fale com o administrador.',
      },
      {
        question: 'Recebi o e-mail de um colega que saiu, e a conta está no nome dele. O que eu faço?',
        answer: 'Não assine nada ainda. Peça ao administrador para marcar que o e-mail mudou de dono.',
      },
    ],
    link: { label: 'Seu perfil', to: '/settings/profile' },
  },
  {
    id: 'novidades',
    title: 'Ver o que mudou no RevSign',
    area: 'CONTA',
    audience: 'Todos que têm conta.',
    summary: 'A página "Novidades", no menu, conta o que mudou em cada versão, da mais recente para a mais antiga.',
    keywords: ['atualização', 'versão nova', 'mudanças', 'selo novo', 'aviso no topo'],
    steps: ['No menu, clique em "Novidades".', 'Leia o que mudou. A versão mais recente vem primeiro.'],
    notes: [
      'O selo "Novo" fica no menu até você abrir a página depois de uma atualização.',
      'Depois de cada atualização, um aviso curto aparece no topo. Clique em "Ver as novidades" ou feche no X.',
    ],
    limits: ['A página é só para leitura. Para pedir uma melhoria, fale com o TI.'],
    link: { label: 'Novidades', to: '/novidades' },
  },
  {
    id: 'assinar-documento',
    title: 'Assinar um documento que você recebeu',
    area: 'ASSINAR',
    audience: 'Quem recebeu um documento para assinar ou aprovar.',
    summary:
      'Abra o link do e-mail, aceite o termo, leia o documento e conclua com um código. Com e-mail da empresa, é preciso entrar na sua conta.',
    keywords: [
      'assinatura',
      'assinar pelo celular',
      'código de 6 dígitos',
      'aprovar',
      'link do e-mail',
      'termo',
      'documento pendente',
      'carimbo',
      'selo',
    ],
    steps: [
      'Abra o link do e-mail. Se você tem conta, também pode ir em "Caixa de entrada" e clicar em "Assinar".',
      'Com e-mail da empresa, entre na sua conta. Se não tem, crie uma: depois você volta ao documento.',
      'Leia o termo, marque "Li e concordo" e clique em "Continuar".',
      'Se a tela pedir, preencha "CPF" e "Data de nascimento", clique em "Confirmar" e depois em "Sim, sou eu".',
      'Leia o documento até o fim. Não precisa desenhar nem digitar a assinatura.',
      'Clique em "Concluir" e depois em "Assinar". Para aprovar, o botão é "Aprovar".',
      'Clique em "Enviar código para meu e-mail" e digite o código de 6 dígitos que chegar.',
      'Clique em "Confirmar e concluir".',
    ],
    notes: [
      'A assinatura é igual para todos: o selo do RevSign, com a logo, o seu nome, o CPF com uma parte escondida, a data, a hora e o código de verificação. Ele entra no documento quando você conclui.',
      'Quem aprova também recebe o selo, com "Aprovado eletronicamente por".',
      'O código por e-mail vale 5 minutos. Se passar, clique em "Reenviar código".',
      'Se o botão "Próximo campo" aparecer, ainda falta preencher algo. Ele leva ao campo que falta.',
      'Com o app autenticador ligado, você digita o código do app no lugar do código por e-mail.',
      'Se o navegador pedir a sua localização, você pode recusar. É opcional.',
      'Com e-mail da empresa, o CPF e a data costumam ser pedidos só na primeira vez. Com e-mail de fora, em todo documento.',
      'Desde a v.73, o e-mail estar no RH não basta: quem ainda não confirmou o CPF no RevSign confirma uma vez, na próxima assinatura.',
      'Se o envio de e-mails estiver fora do ar, a tela avisa e o código não sai. O documento continua guardado, e você pode tentar mais tarde pelo mesmo link.',
    ],
    limits: [
      'Com e-mail da empresa, não dá para assinar sem conta nem com a conta de outra pessoa.',
      'Depois de concluir, não dá para desfazer a assinatura.',
      'Se o prazo acabou ou o documento foi cancelado, não dá mais para assinar. Fale com quem enviou.',
      'Depois de muitos erros, o link é bloqueado por segurança. Quem enviou e o TI são avisados.',
    ],
    questions: [
      {
        question: 'Preciso ter conta para assinar?',
        answer:
          'Com e-mail da empresa, sim. Com e-mail de fora, não: a pessoa assina pelo link e confirma CPF e data de nascimento.',
      },
      {
        question: 'Apareceu "Este documento é para outra conta". O que é isso?',
        answer:
          'Você está conectado com outro e-mail. Clique em "Sair e entrar com" o e-mail do documento e entre na conta certa.',
      },
      {
        question: 'Apareceu "Aguarde sua vez". Deu erro?',
        answer:
          'Não. O documento tem ordem de assinatura. Quando chegar a sua vez, você recebe um e-mail. Se quem enviou mandou só o link, é essa pessoa que avisa você.',
      },
      {
        question: 'O código não chegou. O que eu faço?',
        answer:
          'Se a tela diz que o RevSign não está conseguindo enviar e-mails agora, o problema não é seu: tente mais tarde pelo mesmo link. Sem esse aviso, olhe o Spam e o Lixo eletrônico, clique em "Reenviar código" e use o código mais novo.',
      },
      {
        question: 'Meu link foi bloqueado. Como desbloqueio?',
        answer: 'Você não desbloqueia sozinho. Fale com o TI, que confere e libera o link.',
      },
    ],
    link: { label: 'Caixa de entrada', to: '/inbox' },
  },
  {
    id: 'recusar-documento',
    title: 'Recusar um documento',
    area: 'ASSINAR',
    audience: 'Quem recebeu um documento e não concorda com ele.',
    summary:
      'Na tela de assinatura, use "Recusar documento" e conte o motivo. Se o documento veio por e-mail, quem enviou é avisado por e-mail logo depois da recusa.',
    keywords: ['rejeitar', 'não quero assinar', 'documento errado', 'não concordo', 'negar'],
    steps: [
      'Abra o documento pelo link do e-mail ou pela "Caixa de entrada".',
      'Passe pelo termo e, se a tela pedir, confirme o CPF e a data de nascimento.',
      'No computador, clique em "Recusar documento", em "Ações". No celular, toque em "Ações" e em "Recusar".',
      'Conte por que você está recusando. Isso ajuda quem enviou a corrigir.',
      'Clique em "Recusar documento".',
    ],
    notes: [
      'O motivo aparece para quem enviou, na página do documento. Escreva até 500 letras.',
      'Se o documento foi enviado por e-mail, saem três avisos: quem enviou recebe a recusa com o motivo, você recebe a confirmação, e os outros que já tinham recebido o convite são avisados de que o documento foi cancelado.',
      'Se quem enviou usou "Só gerar os links", nenhum e-mail de recusa sai. Avise a pessoa você mesmo.',
      'A recusa para o documento inteiro: os outros também não conseguem mais assinar.',
    ],
    limits: [
      'Não dá para desfazer a recusa. Se foi engano, peça a quem enviou para mandar o documento de novo.',
      'Não dá para recusar depois de já ter assinado, nem depois que o prazo acabou.',
    ],
    questions: [
      {
        question: 'Quando quem enviou fica sabendo da recusa?',
        answer:
          'Logo depois da recusa, por e-mail, se o envio foi por e-mail. Se foi "Só gerar os links", a recusa só aparece na página do documento.',
      },
      {
        question: 'O documento tem um erro. Recuso ou espero?',
        answer:
          'Fale com quem enviou. Se for mesmo preciso corrigir, a pessoa cancela ou você recusa, e ela manda outro.',
      },
    ],
    link: { label: 'Caixa de entrada', to: '/inbox' },
  },
  {
    id: 'baixar-documento-assinado',
    title: 'Baixar o documento assinado',
    area: 'ASSINAR',
    audience: 'Quem enviou, assinou ou recebeu um documento.',
    summary:
      'Quando todos assinam, o PDF final fica pronto. Baixe em "Documentos", na "Caixa de entrada" ou pelo link do e-mail.',
    keywords: ['PDF assinado', 'cópia', 'salvar', 'imprimir', 'certificado de assinatura', 'download', 'via assinada'],
    steps: [
      'Se você enviou, abra "Documentos" e clique no documento. Se você recebeu, abra a "Caixa de entrada".',
      'Clique em "Baixar".',
      'Na janela "Baixar Arquivos", clique em "Assinado" para o PDF final.',
      'Se o envio tem vários arquivos, baixe um por um.',
    ],
    notes: [
      'O botão "Original" baixa o arquivo como foi enviado, sem as assinaturas.',
      'O PDF assinado traz o carimbo de cada assinatura e, no fim, o certificado de assinatura.',
      'Se o envio foi por e-mail, o PDF assinado também chega anexado no e-mail "Assinatura concluída!".',
      'Antes de todos assinarem, quem assina já pode baixar o arquivo original em "Ações", na tela de assinatura.',
      'Quem assinou sem conta baixa pelo link do e-mail.',
      'Enquanto falta alguém, quem enviou pode baixar o "Parcial". Ele ainda não é o documento final.',
    ],
    limits: [
      'O botão "Assinado" só aparece quando o documento está concluído. Documento recusado ou cancelado só tem o "Original".',
      'A nota fiscal só fica pronta depois da aprovação do Financeiro.',
      'Se quem enviou escolheu "Só gerar os links", quem assinou não recebe o PDF final por e-mail.',
    ],
    questions: [
      {
        question: 'Já assinei e não recebi o PDF. Por quê?',
        answer:
          'O PDF final só sai depois que todos assinam. Na nota fiscal, também depois da aprovação do Financeiro.',
      },
    ],
    link: { label: 'Caixa de entrada', to: '/inbox' },
  },
  {
    id: 'verificar-documento',
    title: 'Conferir se um documento é verdadeiro',
    area: 'ASSINAR',
    audience: 'Qualquer pessoa, com ou sem conta.',
    summary:
      'Digite o código do carimbo na página "Verificar documento". Ela mostra quem assinou, quando, e se o seu PDF é igual ao assinado.',
    keywords: [
      'autenticidade',
      'validar',
      'código de verificação',
      'falso',
      'adulterado',
      'conferir assinatura',
      'prova',
    ],
    steps: [
      'No menu, clique em "Verificar documento".',
      'Digite o código que aparece no carimbo da assinatura, no formato XXXX-XXXX.',
      'Clique em "Verificar".',
      'Confira o título, a situação e os nomes em "Participantes".',
      'Para conferir o arquivo que você tem, vá em "Conferir um arquivo" e clique em "Escolher PDF".',
    ],
    notes: [
      'O arquivo não sai do seu aparelho. A conferência é feita no navegador.',
      'Se o arquivo é o certo, aparece "Este arquivo confere com a versão selada".',
      'Se aparecer "Este arquivo é diferente do documento assinado", não confie nele: peça outra cópia.',
      'O botão "Copiar link desta verificação" serve para mandar o resultado a outra pessoa.',
      'Nota fiscal cancelada pelo Financeiro continua aparecendo, com o aviso de que foi cancelada e não vale mais.',
    ],
    limits: [
      'A página não mostra o conteúdo do documento, os e-mails nem o CPF inteiro.',
      'Documento excluído ou cancelado por quem enviou aparece como "Código não encontrado".',
      '"Conferir um arquivo" só aparece quando já existe o PDF final.',
    ],
    questions: [
      {
        question: 'Onde fica o código?',
        answer:
          'No carimbo de cada assinatura, na linha "Código de verificação". Serve o de qualquer pessoa que assinou.',
      },
      {
        question: 'Alguém de fora da empresa consegue conferir?',
        answer: 'Sim. A página é pública e não pede conta.',
      },
    ],
    link: { label: 'Verificar documento', to: '/verificar' },
  },
  {
    id: 'enviar-documento',
    title: 'Enviar um documento para assinatura',
    area: 'ENVIAR',
    audience: 'Colaboradores com conta e time.',
    summary:
      'Suba o PDF em "Documentos", informe o e-mail de quem assina, ponha os campos de assinatura e clique em "Enviar Documento".',
    keywords: [
      'mandar',
      'subir arquivo',
      'pedir assinatura',
      'contrato',
      'PDF',
      'destinatário',
      'signatário',
      'link de assinatura',
      'WhatsApp',
      'ordem de assinatura',
    ],
    steps: [
      'No menu, clique em "Documentos".',
      'Clique em "Enviar Documento" e escolha o PDF, ou arraste o arquivo para a página. Ele abre no editor.',
      'Em "Destinatários", digite o e-mail de quem vai assinar. Para pôr mais gente, clique em "Adicionar Signatário".',
      'Escolha o papel de cada pessoa, como "Precisa assinar" ou "Recebe cópia".',
      'Clique em "Adicionar Campos".',
      'Em "Destinatário Selecionado", escolha a pessoa. Arraste "Assinatura" até o lugar certo da página.',
      'Repita para cada pessoa que assina e para cada arquivo.',
      'Clique em "Enviar Documento".',
      'Escolha "Apenas assinar" ou "Nota fiscal".',
      'Escolha "Enviar por e-mail (recomendado)" e clique em "Enviar", ou "Só gerar os links" e clique em "Gerar Links".',
    ],
    notes: [
      'O rascunho novo já traz você como primeiro signatário. Se você não assina, troque o e-mail ou remova a linha.',
      'Para se incluir como signatário, clique em "Adicionar a Mim Mesmo".',
      'O assunto do e-mail é montado sozinho, com o seu nome e o título do documento.',
      '"Precisa assinar" pede uma assinatura. "Precisa aprovar" pede só a aprovação.',
      '"Precisa visualizar" pede só para marcar como visto. "Recebe cópia" não precisa fazer nada.',
      'Para assinar em ordem, marque "Ativar ordem de assinatura". Cada pessoa só assina na sua vez.',
      'Com "Só gerar os links", nenhum e-mail sai: você copia o link de cada pessoa e manda como quiser.',
      'O nome de quem assina vem da conta ou do RH. Você informa só o e-mail.',
    ],
    limits: [
      'Quem está como "Precisa assinar" tem de ter um campo de assinatura em cada arquivo. Sem isso, o envio não sai.',
      'Só existe o campo de assinatura. Para escrever na página, use a caixa "Texto".',
      'Um envio aceita vários arquivos, mas há um limite. A tela avisa quando passa.',
      'Depois de enviar, não dá para trocar o arquivo. Cancele e envie outro.',
      'Quem ainda não tem time assina, mas não envia.',
    ],
    questions: [
      {
        question: 'Posso mandar o link pelo WhatsApp?',
        answer:
          'Sim. Escolha "Só gerar os links" e copie o link de cada pessoa. Cada link é pessoal: não mande o de um para o outro.',
      },
      {
        question: 'Comecei e não terminei. Perdi tudo?',
        answer: 'Não. O documento fica como "Rascunho" em "Documentos". Abra e clique em "Editar" para continuar.',
      },
      {
        question: 'Posso mandar vários arquivos juntos?',
        answer: 'Sim. Escolha todos ao subir ou acrescente outros no editor, antes de enviar.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'apenas-assinar-ou-nota-fiscal',
    title: '"Apenas assinar" ou "Nota fiscal": qual escolher no envio',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary:
      'Escolha "Nota fiscal" quando o arquivo é uma nota que o Financeiro precisa aprovar. Para o resto, escolha "Apenas assinar".',
    keywords: ['NF', 'tipo de envio', 'conta contábil', 'centro de custo', 'Financeiro', 'boleto', 'contrato'],
    steps: [
      'No editor, clique em "Enviar Documento".',
      'No alto da janela, marque "Apenas assinar" ou "Nota fiscal".',
      'Em "Nota fiscal", preencha o que a tela pede, como a conta contábil, o centro de custo e a forma de pagamento.',
      'Escolha como o convite chega e envie.',
    ],
    notes: [
      '"Apenas assinar" vai direto para quem assina e termina quando todos assinam.',
      '"Nota fiscal" passa também pela aprovação do Financeiro, que pode sair antes ou depois das assinaturas.',
      'Quem trabalha em mais de uma unidade pode usar "Trocar a unidade" no envio da nota. O rascunho vai junto.',
    ],
    limits: [
      'Nota fiscal só vai para e-mails da empresa.',
      'Nota fiscal só sai pelo time de uma unidade.',
      'O envio da nota não sai enquanto faltar algum dado obrigatório.',
    ],
    questions: [
      {
        question: 'Vou mandar um contrato. Qual eu escolho?',
        answer: '"Apenas assinar". O contrato não passa pelo Financeiro.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'caixa-de-texto',
    title: 'Escrever um texto no PDF',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary: 'No editor, arraste o botão "Texto" para a página e escreva até 96 letras. O texto sai no PDF final.',
    keywords: ['caixa de texto', 'observação', 'anotação', 'escrever no documento', 'digitar no PDF', 'comentário'],
    steps: [
      'No editor, vá para o passo "Adicionar Campos".',
      'Arraste o botão "Texto" até o lugar da página.',
      'Escreva. A linha quebra sozinha, e o contador mostra quantas letras você já usou.',
      'Para mover, arraste a caixa. Para mudar o tamanho, clique nela e puxe as alças.',
      'Para tirar, clique na caixa e depois na lixeira.',
    ],
    notes: [
      'Quem assina vê o texto na página, no mesmo lugar em que ele sai no PDF final.',
      'Se o texto for grande para a caixa, a letra diminui.',
      'Cada arquivo pode ter até 20 caixas de texto.',
    ],
    limits: [
      'Cada caixa aceita até 96 letras.',
      'Não dá para criar parágrafos: a tecla Enter termina a escrita.',
      'Depois do envio, não dá para mudar nem tirar o texto.',
      'Trocar o PDF do rascunho apaga as caixas daquele arquivo.',
      'Quem assina não escreve na caixa. Ela é só de quem envia.',
    ],
    questions: [
      {
        question: 'O texto muda o arquivo original?',
        answer: 'Não. Ele sai só no PDF final. O original fica como você enviou.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'acompanhar-documento',
    title: 'Acompanhar um documento enviado',
    area: 'ENVIAR',
    audience: 'Quem enviou o documento e quem cuida do time.',
    summary: 'Abra o documento em "Documentos". Em "Destinatários", você vê se cada pessoa recebeu, abriu e assinou.',
    keywords: [
      'quem assinou',
      'quem falta',
      'status',
      'situação',
      'comprovante de envio',
      'histórico',
      'já abriu',
      'andamento',
      'convite ainda não saiu',
      'marcou como visto',
      'abriu o link',
    ],
    steps: [
      'No menu, clique em "Documentos".',
      'Procure pelo nome em "Pesquisar documentos..." ou use os filtros "Status", "Remetente" e "Período".',
      'Clique no documento.',
      'No quadro "Destinatários", veja os passos de cada pessoa: "Enviado", "Abriu o link" e "Assinado".',
      'Em "Comprovantes de envio", clique em "Baixar comprovante" para guardar a prova do envio.',
      'Para ver tudo o que aconteceu, abra o menu de três pontos e clique em "Logs de Auditoria".',
    ],
    notes: [
      '"Enviado" quer dizer que o RevSign mandou o e-mail. "Abriu o link" quer dizer que ela abriu o documento, mas ainda pode faltar a parte dela.',
      'O documento passa por "Rascunho", "Pendente" e "Concluído". Também pode ficar "Recusado" ou "Cancelado".',
      'Se alguém recusou, passe o mouse em "Recusado" para ler o motivo. "Expirada" quer dizer que o prazo da pessoa acabou.',
      'Na nota fiscal, "Aguardando aprovação do Financeiro" quer dizer que todos já assinaram.',
      'O último passo muda com o papel: "Ainda não assinou", "Ainda não aprovou" ou "Ainda não marcou como visto". Depois, vira "Assinado", "Aprovado" ou "Marcou como visto".',
      '"Convite ainda não saiu" quer dizer que o envio de e-mails falhou. Leia a linha embaixo: ou o RevSign manda sozinho quando o envio voltar, ou pede para você usar "Reenviar" ou copiar o link.',
      '"E-mail não enviado" quer dizer que nenhum convite saiu para a pessoa.',
    ],
    limits: [
      '"Enviado" não garante que a pessoa leu o e-mail.',
      'Com "Só gerar os links", o passo "Enviado" não é marcado, porque nenhum e-mail saiu.',
      'Você só vê os documentos que o seu papel no time permite.',
    ],
    questions: [
      {
        question: 'A pessoa diz que não recebeu. Como eu provo que enviei?',
        answer: 'Abra o documento e clique em "Baixar comprovante". Ele mostra para quem e quando o e-mail saiu.',
      },
      {
        question: 'Aparece "Abriu o link" e "Ainda não marcou como visto". O que falta?',
        answer:
          'Essa pessoa recebeu só para ver, não para assinar. Falta ela abrir o documento e clicar em "Marcar como visto".',
      },
      {
        question: 'Aparece "Convite ainda não saiu". Preciso reenviar?',
        answer:
          'Se a linha diz que o RevSign manda sozinho, não: o convite sai quando o envio de e-mails voltar, uma vez só. Se tiver pressa, copie o link da pessoa e mande por outro caminho.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'reenviar-e-lembretes',
    title: 'Reenviar um documento e mandar lembretes',
    area: 'ENVIAR',
    audience: 'Quem enviou o documento, e o Gerente ou Administrador do time.',
    summary:
      'Use "Reenviar" para mandar o e-mail de novo a quem ainda não assinou. O RevSign também manda lembretes sozinho.',
    keywords: ['cobrar', 'lembrar', 'mandar de novo', 'não recebeu', 'e-mail errado', 'prazo vencido', 'copiar link'],
    steps: [
      'Em "Documentos", abra o documento.',
      'Clique no menu de três pontos e em "Reenviar".',
      'Marque as pessoas que vão receber.',
      'Clique em "Enviar lembrete".',
    ],
    notes: [
      'Os lembretes automáticos seguem o ritmo do time ou o que você escolheu nas configurações do documento.',
      'Eles param depois de 5 lembretes ou de 30 dias do envio. Um reenvio seu recomeça a contagem.',
      'O reenvio também renova o prazo para assinar, mesmo de quem já estava com o prazo vencido. O link continua o mesmo.',
      'Para mandar o link por outro caminho, use o ícone de copiar ao lado da pessoa, no quadro "Destinatários". Só quem enviou, o Gerente ou o Administrador do time vê esse ícone.',
      'Se um convite não saiu porque o RevSign não alcançou o servidor de e-mail, ele fica na fila e sai sozinho quando o envio voltar, em até 3 dias. Lembretes e avisos de conclusão também esperam a volta.',
      'Se você reenviar antes da volta e o e-mail sair, o convite da fila é descartado: a pessoa recebe um só.',
      'Se o e-mail está errado, clique no lápis "Modificar destinatários", corrija e depois reenvie.',
      'Ao trocar o e-mail de alguém, o link antigo para de funcionar.',
    ],
    limits: [
      'Só quem enviou, o Gerente ou o Administrador do time reenvia. Para quem só recebeu, o botão não aparece.',
      'Só dá para reenviar documento pendente, e só para quem ainda não assinou.',
      'Se o envio foi "Só gerar os links", o reenvio e os lembretes não mandam e-mail. Copie o link e mande você.',
      'Não dá para trocar o e-mail de quem já assinou.',
      'O convite da fila não sai se o documento não está mais pendente, se a pessoa já concluiu ou foi tirada, se o e-mail dela mudou ou se o prazo dela acabou.',
      'Depois de 3 dias na fila, ou quando não dá para saber se o e-mail chegou ao servidor, o RevSign não manda sozinho. A página do documento pede para usar "Reenviar".',
    ],
    questions: [
      {
        question: 'Mandei para o e-mail errado. Preciso cancelar?',
        answer:
          'Não, se a pessoa ainda não assinou. Troque o e-mail em "Modificar destinatários" e clique em "Reenviar".',
      },
      {
        question: 'Ao reenviar, aparece que o RevSign não está conseguindo enviar e-mails. O que eu faço?',
        answer:
          'Espere o envio voltar. O convite que ainda não saiu fica na fila e vai sozinho. Se a pessoa já tinha recebido o convite, reenvie mais tarde. Com pressa, copie o link dela e mande por outro caminho.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'pessoa-de-fora-assina',
    title: 'Mandar para um e-mail de fora da empresa',
    area: 'ENVIAR',
    audience: 'Quem envia documentos.',
    summary:
      'Dá para mandar a um e-mail pessoal, mas quem assina precisa estar no cadastro de colaboradores. Cliente ou fornecedor não consegue assinar.',
    keywords: ['e-mail pessoal', 'Gmail', 'Hotmail', 'fornecedor', 'cliente', 'terceiro', 'externo', 'sem conta'],
    steps: [
      'No editor, digite o e-mail pessoal em "Destinatários".',
      'Leia o aviso que aparece embaixo do e-mail.',
      'Ponha o campo de assinatura e envie com "Apenas assinar".',
      'Avise a pessoa: ela vai informar o CPF, a data de nascimento e o código que chega no e-mail.',
    ],
    notes: [
      'A pessoa assina pelo link, sem criar conta.',
      'O CPF e a data de nascimento são pedidos em todo documento, não só no primeiro.',
      'Quem só visualiza ou recebe cópia não passa pela conferência de CPF.',
    ],
    limits: [
      'Quem não está no cadastro de colaboradores não consegue assinar nem aprovar.',
      'Nota fiscal não vai para e-mail de fora da empresa.',
      'Não dá para criar conta com e-mail de fora da empresa.',
    ],
    questions: [
      {
        question: 'Um fornecedor pode assinar pelo RevSign?',
        answer:
          'Não, se ele não está no cadastro de colaboradores. Ele pode só receber uma cópia, com o papel "Recebe cópia".',
      },
      {
        question: 'O colaborador não tem e-mail da empresa. Ele consegue assinar?',
        answer: 'Sim. Mande para o e-mail pessoal. Ele assina pelo link, com CPF, data de nascimento e código.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'cancelar-ou-excluir-documento',
    title: 'Cancelar ou excluir um documento',
    area: 'ENVIAR',
    audience: 'Quem enviou o documento, e o Gerente ou Administrador do time.',
    summary:
      'Cancelar para as assinaturas e guarda o registro. Excluir só vale para documento que ninguém assinou. Documento assinado nunca é excluído: ele pode ser arquivado.',
    keywords: [
      'apagar',
      'deletar',
      'remover',
      'desistir',
      'enviei errado',
      'anular',
      'parar assinatura',
      'não aparece excluir',
    ],
    steps: [
      'No menu, clique em "Documentos" e ache o documento na lista.',
      'Clique no menu de três pontos, na linha dele.',
      'Para parar as assinaturas, clique em "Cancelar", escreva o motivo se quiser e clique em "Cancelar documento".',
      'Para excluir, clique em "Excluir". Se ele já foi enviado, digite "excluir" para confirmar.',
      'Clique em "Excluir" de novo.',
    ],
    notes: [
      'Pode excluir quem enviou, o Gerente e o Administrador do time do documento, e só enquanto ninguém assinou.',
      'Basta uma pessoa ter assinado, aprovado ou marcado como visto para o documento não poder mais ser excluído, mesmo que ainda esteja pendente ou tenha sido cancelado.',
      'Quando não dá para excluir, o botão "Excluir" não aparece. Use "Arquivar" para tirar o documento da sua lista.',
      'O documento cancelado continua na lista, como "Cancelado". As assinaturas já feitas ficam guardadas.',
      'Ao cancelar, quem recebeu o convite por e-mail é avisado.',
      'Ao excluir um documento pendente enviado por e-mail, quem recebeu o convite também é avisado.',
      'Para cancelar ou excluir vários de uma vez, marque as caixas na lista e use a barra que aparece.',
      '"Cancelar" fica na lista de "Documentos", não na página do documento.',
    ],
    limits: [
      'Ninguém exclui documento assinado, nem o administrador do sistema.',
      'Quem só recebeu o documento não exclui nem cancela, mesmo sendo Membro do time.',
      'Só dá para cancelar documento pendente.',
      'Não dá para desfazer o cancelamento nem a exclusão.',
      'Os termos de equipamento do Patrimônio não podem ser excluídos por aqui.',
      'Depois de excluído ou cancelado por aqui, o código do documento deixa de ser encontrado em "Verificar documento".',
    ],
    questions: [
      {
        question: 'Enviei o arquivo errado. O que eu faço?',
        answer:
          'Cancele o documento e envie outro com o arquivo certo. Depois do envio, o arquivo não pode ser trocado.',
      },
      {
        question: 'Já está todo assinado. Posso cancelar?',
        answer: 'Não. Só documento pendente pode ser cancelado. Nota fiscal tem regra própria, com o Financeiro.',
      },
      {
        question: 'Uma pessoa já assinou e o documento está errado. E agora?',
        answer:
          'Cancele, se ainda faltar assinatura, e envie outro. O documento com a assinatura fica guardado, e você pode arquivar.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'arquivar-documento',
    title: 'Arquivar um documento para tirar da sua lista',
    area: 'ENVIAR',
    audience: 'Quem tem conta e enviou, recebeu ou acompanha o documento pelo time.',
    summary:
      'Arquivar tira o documento só da sua lista. Para as outras pessoas nada muda, e você acha de novo no filtro "Arquivados".',
    keywords: [
      'esconder',
      'ocultar',
      'limpar a lista',
      'desarquivar',
      'arquivados',
      'sumir da lista',
      'guardar',
      'tirar da caixa de entrada',
    ],
    steps: [
      'Em "Documentos", clique no menu de três pontos do documento e em "Arquivar".',
      'Leia o aviso e clique em "Arquivar" de novo.',
      'Na "Caixa de entrada", use o botão com o desenho de uma caixa, na linha do documento.',
      'Para arquivar vários, marque as caixas em "Documentos" e clique em "Arquivar" na barra.',
      'Para achar de novo, abra o filtro "Status" e escolha "Arquivados".',
      'Para voltar à lista, clique em "Desarquivar".',
    ],
    notes: [
      'O documento continua igual: quem mais o vê segue vendo, e o código continua valendo em "Verificar documento".',
      'O que você arquiva também sai das suas contagens, em "Documentos" e na "Caixa de entrada".',
      'O filtro "Arquivados" de "Documentos" mostra os de todas as pastas.',
      'Nota fiscal arquivada continua em "Notas fiscais", para quem a acompanha.',
      'O que você tinha ocultado na versão anterior aparece em "Arquivados".',
    ],
    limits: [
      'Não dá para arquivar documento que ainda espera você. Assine ou recuse antes.',
      'Rascunho não é arquivado: envie ou exclua.',
      'Arquivar não cancela o documento nem para os lembretes das outras pessoas.',
      'Você não arquiva nem desarquiva pela lista de outra pessoa.',
    ],
    questions: [
      {
        question: 'Se eu arquivar, o documento some para o meu chefe ou para quem enviou?',
        answer: 'Não. Ele sai só da sua lista.',
      },
      {
        question: 'Arquivar é o mesmo que excluir?',
        answer: 'Não. Nada é apagado. Você acha o documento no filtro "Arquivados" e pode voltar atrás quando quiser.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'revendas-e-times',
    title: 'Revendas e times: o que são e como trocar',
    area: 'TIMES',
    audience: 'Todos os colaboradores com conta.',
    summary:
      'A revenda, ou unidade, é o lugar onde você trabalha. O time é o seu setor. Quem está em mais de uma revenda troca no alto de "Documentos".',
    keywords: ['unidade', 'filial', 'setor', 'mudar de revenda', 'equipe', 'organização', 'Juazeiro', 'Petrolina'],
    steps: [
      'No menu, clique em "Documentos".',
      'No alto da página, abra a lista "Revenda".',
      'Escolha a outra revenda. Abre o seu time naquela revenda, com a mesma busca, situação e período.',
      'No computador, também dá para clicar no seu nome, no menu, e escolher a unidade e o time.',
      'No celular, abra o menu, toque no seu nome, escolha a unidade e depois o cartão do time.',
    ],
    notes: [
      'As telas usam "revenda", "unidade" e, nas configurações, "organização" para a mesma coisa. "Equipe" e "time" também são a mesma coisa.',
      'Os times são os mesmos em todas as revendas, e cada pessoa fica num time só.',
      'O documento fica no time pelo qual foi enviado. Confira a revenda antes de enviar.',
    ],
    limits: [
      'A lista "Revenda" só aparece para quem está em duas ou mais revendas.',
      'A página mostra uma revenda por vez. Não junta todas na mesma lista.',
      'Você não muda o seu time nem entra em outra revenda sozinho. Fale com o TI.',
      'Só o administrador do sistema cria times e unidades.',
    ],
    questions: [
      {
        question: 'Não acho um documento que enviei. Onde ele está?',
        answer:
          'Se você trabalha em mais de uma revenda, troque a "Revenda" no alto da página. Veja também os filtros.',
      },
      {
        question: 'Estar no time Financeiro me deixa aprovar notas?',
        answer: 'Não. Aprovar notas depende do perfil Financeiro, que o administrador dá.',
      },
    ],
    link: { label: 'Documentos', to: '/dashboard' },
  },
  {
    id: 'quem-ve-o-que',
    title: 'Quem vê os documentos',
    area: 'TIMES',
    audience: 'Todos os colaboradores com conta.',
    summary: 'O Membro vê só o que enviou ou recebeu. O Gerente vê os documentos de todo o time.',
    keywords: ['permissão', 'acesso', 'privacidade', 'sigilo', 'chefe', 'colega', 'papel', 'visibilidade'],
    steps: [
      'Clique no seu nome, no menu, e no nome da unidade. O cartão do time mostra o seu papel.',
      'Se você é "Membro", a lista traz só os documentos que você enviou ou recebeu naquele time.',
      'Se você é "Gerente", a lista traz os documentos de todo o time.',
      'Para ver tudo o que mandaram para você assinar, abra a "Caixa de entrada".',
    ],
    notes: [
      'Quem é Administrador da Equipe também vê os documentos do time todo.',
      'Um documento com a visibilidade "Apenas administradores" não aparece para o Gerente, a não ser que ele tenha enviado ou recebido.',
      'O Financeiro e a Contabilidade veem as notas fiscais das unidades que acompanham.',
      'O Financeiro confere e aprova as notas. A Contabilidade só consulta.',
      'O administrador do sistema acompanha a lista de todos os documentos. Abrir o conteúdo pode depender de uma permissão.',
      'Quem recebe um documento sempre vê esse documento, mesmo sendo de outro time.',
      'Ver não é poder alterar: só quem enviou, o Gerente ou o Administrador do time muda o nome, os destinatários, os campos, as configurações, os anexos e a pasta, e também reenvia e cancela.',
      'Excluir também é só dessas pessoas, e só enquanto ninguém assinou.',
      'O documento que você arquivou sai só da sua lista. Os outros continuam vendo.',
      'O link de assinatura de cada pessoa só aparece para ela mesma e para quem enviou, o Gerente ou o Administrador do time. Quem só recebeu não vê o link dos outros.',
    ],
    limits: [
      'O Membro não vê os documentos dos colegas.',
      'Quem só recebeu um documento pode ver, assinar, recusar, baixar, duplicar e arquivar. Não pode alterar.',
      'Quem não está no time não vê os documentos do time, a não ser os que enviou ou recebeu.',
      'Só o administrador do sistema muda o papel de uma pessoa.',
    ],
    questions: [
      {
        question: 'Meu colega consegue ver o que eu enviei?',
        answer: 'Só se ele também recebeu o documento ou se é Gerente do time.',
      },
      {
        question: 'Recebi um documento com um erro. Posso corrigir?',
        answer:
          'Não. Peça a quem enviou, ou ao Gerente do time dessa pessoa. O endereço do editor mostra "Você não pode alterar este documento".',
      },
      {
        question: 'Sou chefe do setor e só vejo os meus documentos. Por quê?',
        answer: 'Você está como Membro. Peça ao TI para mudar o seu papel para Gerente do time.',
      },
      {
        question: 'Por que não vejo mais os links de assinatura de um documento que recebi?',
        answer:
          'Cada link é pessoal. Quem recebeu vê só o próprio, na "Caixa de entrada". Se alguém perdeu o link, peça a quem enviou para reenviar ou copiar.',
      },
    ],
    link: { label: 'Caixa de entrada', to: '/inbox' },
  },
];
