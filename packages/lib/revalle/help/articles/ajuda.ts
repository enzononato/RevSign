import type { HelpArticle } from '../types';

/** A própria Ajuda e a ligação dela com o Claude e o ChatGPT (v.67). */
export const AJUDA_ARTICLES: HelpArticle[] = [
  {
    id: 'usar-a-ajuda',
    title: 'Encontrar uma resposta na Ajuda',
    area: 'CONTA',
    audience: 'Qualquer pessoa com conta no RevSign.',
    summary:
      'Clique em "Ajuda" no menu e escreva a sua dúvida do seu jeito. A busca acha o artigo com o passo a passo e com o ' +
      'que não dá para fazer.',
    keywords: ['manual', 'dúvida', 'suporte', 'tutorial', 'como usar', 'como faço', 'não sei', 'buscar', 'instruções'],
    steps: [
      'No menu, clique em "Ajuda".',
      'Escreva a dúvida no campo de busca. Exemplo: "como pago com pix".',
      'Clique no artigo que responde.',
      'Siga o passo a passo. O botão no fim do artigo abre a tela certa.',
    ],
    notes: [
      'Sem escrever nada, os artigos aparecem separados por área.',
      'Alguns artigos falam de funções que pedem um perfil, como Financeiro. O artigo avisa qual é.',
    ],
    limits: [
      'A Ajuda explica como usar o RevSign. Ela não mostra os seus documentos nem as suas notas.',
      'Os artigos de administração só aparecem para administradores.',
    ],
    link: { label: 'Abrir a Ajuda', to: '/ajuda' },
  },
  {
    id: 'ajuda-no-claude-ou-chatgpt',
    title: 'Perguntar sobre o RevSign no Claude ou no ChatGPT',
    area: 'CONTA',
    audience: 'Administradores e quem tem o perfil "Usar a IA de ajuda".',
    summary:
      'Você liga o Claude ou o ChatGPT à Ajuda do RevSign e faz perguntas por lá. A IA responde lendo este manual.',
    keywords: [
      'IA',
      'inteligência artificial',
      'MCP',
      'conector',
      'conectar',
      'desconectar',
      'GPT',
      'assistente',
      'robô',
      'chat',
    ],
    steps: [
      'No menu, clique em "Ajuda" e vá até "Usar no Claude ou no ChatGPT".',
      'Clique em "Copiar endereço".',
      'No Claude ou no ChatGPT, adicione um conector personalizado e cole o endereço. O passo a passo de cada um está ' +
        'nessa parte da página.',
      'O RevSign abre a tela "Conectar à Ajuda do RevSign". Entre com a sua conta, se ele pedir.',
      'Confira o nome do aplicativo e clique em "Autorizar".',
      'Volte ao Claude ou ao ChatGPT e faça a pergunta. Exemplo: "Como envio uma nota fiscal no RevSign?".',
    ],
    notes: [
      'Para desligar, clique em "Desconectar" na mesma parte da página. Vale na hora.',
      'A ligação vale por até 180 dias. Depois disso, conecte de novo.',
      'O RevSign não guarda o texto das suas perguntas. O Claude e o ChatGPT têm as regras deles.',
      'Se você perder o perfil, a ligação para de funcionar sozinha.',
    ],
    limits: [
      'A IA só lê o manual e as Novidades. Ela não vê documentos, notas fiscais, pessoas nem configurações.',
      'A IA não faz nada por você no RevSign: não envia, não assina e não aprova.',
      'Cada pessoa liga com a própria conta. Não dá para ligar um time inteiro de uma vez.',
      'É preciso ter conta no Claude ou no ChatGPT, com um plano que aceite conector personalizado.',
    ],
    questions: [
      {
        question: 'Não vejo "Usar no Claude ou no ChatGPT" na Ajuda. Por quê?',
        answer:
          'Essa parte só aparece para administradores e para quem tem o perfil "Usar a IA de ajuda". Peça o perfil a um ' +
          'administrador.',
      },
      {
        question: 'A IA pode ver as minhas notas fiscais?',
        answer: 'Não. Ela só lê os artigos da Ajuda e as Novidades.',
      },
    ],
    link: { label: 'Abrir a Ajuda', to: '/ajuda' },
  },
  {
    id: 'admin-ia-de-ajuda',
    title: 'Dar o perfil "Usar a IA de ajuda"',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Em "Pessoas", no botão "Editar", ligue "Usar a IA de ajuda". A pessoa passa a poder ligar o Claude ou o ChatGPT ' +
      'à Ajuda do RevSign.',
    keywords: ['liberar IA', 'MCP', 'conector', 'Claude', 'ChatGPT', 'permissão', 'tirar acesso da IA'],
    steps: [
      'Abra "Admin" e depois "Pessoas", e busque a pessoa.',
      'Clique em "Editar" e vá até "Perfis".',
      'Ligue "Usar a IA de ajuda". Vale na hora, sem salvar.',
      'Avise a pessoa para abrir "Ajuda" no menu e seguir "Usar no Claude ou no ChatGPT".',
    ],
    notes: [
      'O administrador já pode usar, sem precisar do perfil.',
      'Desligar o perfil corta na hora as ligações que a pessoa tinha.',
      'Desativar a conta ou marcar "E-mail mudou de dono" também corta.',
    ],
    limits: [
      'O perfil é por pessoa. Não dá para dar a um time inteiro.',
      'Você não conecta no lugar da pessoa. Cada uma autoriza com a própria conta.',
      'Quem não é administrador não recebe os artigos de administração pela IA.',
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
];
