import type { HelpArticle } from '../types';

/** Contratos e termos de equipamento, Formulários e termos, e Administração. */
export const AREAS_ARTICLES: HelpArticle[] = [
  // ---------------------------------------------------------------- CONTRATOS
  {
    id: 'acompanhar-contrato-colaboradores',
    title: 'Acompanhar um contrato para colaboradores',
    area: 'CONTRATOS',
    audience: 'Administradores e quem está num time liberado para acompanhar o contrato.',
    summary:
      'A página do contrato mostra quem recebeu, quem abriu, quem assinou e quem falta. O administrador vê todos os ' +
      'contratos; os times veem só os que foram liberados para eles.',
    keywords: [
      'quem assinou',
      'centro de custo',
      'departamento',
      'quem falta assinar',
      'situação',
      'histórico',
      'planilha',
      'CSV',
      'pausar',
      'DP',
      'termo',
    ],
    steps: [
      'No menu lateral, abra "Contratos" (para o administrador, o nome é "Contratos para colaboradores").',
      'Clique no contrato que você quer acompanhar.',
      'Veja no topo as etapas "Representante", "Envio" e "Assinaturas", com o total de quem já assinou.',
      'Em "Filtrar por situação", escolha uma situação, ou busque a pessoa por nome, e-mail ou CPF completo.',
      'Para ver só um setor, escolha em "Todos os centros de custo" o centro de custo que você quer.',
      'Na linha da pessoa, clique em "Ver histórico" para ver cada passo dela, com data e hora.',
      'Para levar a lista para o Excel, clique em "Baixar situação".',
    ],
    notes: [
      'Situações de cada pessoa: "Na fila" (ainda vai receber), "Enviado", "E-mail não saiu", "Abriu o link" (abriu e ' +
        'não assinou), "Assinado", "Recusado", "Falhou" e "Encerrado".',
      'Situações do contrato: "Aguardando representante" (falta a assinatura da empresa), "Enviando", "Pausado", ' +
        '"Concluído" (ninguém mais falta responder), "Recusado pelo representante" e "Encerrado".',
      'O centro de custo é o departamento da pessoa no Sólides, como "[JUAZEIRO] - Entrega". Vale o de hoje: se a pessoa ' +
        'mudou de setor depois do envio, aparece o setor novo.',
      'Com um centro de custo escolhido, os números de cada situação são só das pessoas dele.',
      'A opção "Sem centro de custo" só aparece quando há alguém sem departamento no Sólides.',
      'A planilha de "Baixar situação" traz sempre todas as pessoas do contrato, com o centro de custo na última coluna. ' +
        'Ela não segue a busca nem os filtros da tela.',
      'O time que acompanha também pode reenviar, trocar e-mail, pausar e retomar o envio e baixar os assinados.',
      'O time vê as pessoas de todas as revendas, não só as da revenda dele.',
      'A página se atualiza sozinha a cada 30 segundos.',
    ],
    limits: [
      'Quem não é administrador nem está num time liberado não vê o contrato.',
      'Os times não criam nem encerram contrato, não veem rascunhos e não escolhem quem acompanha.',
      'Quem está como "Falhou" não recebeu o documento e não dá para reenviar: é preciso um contrato novo para essas pessoas.',
      'O CPF aparece escondido em parte na tela e na planilha.',
    ],
    questions: [
      {
        question: 'Por que não vejo "Contratos" no meu menu?',
        answer:
          'O item só aparece para o administrador e para quem está num time que acompanha algum contrato. Peça ao ' +
          'administrador para liberar o contrato para o seu time.',
      },
      {
        question: 'Como sei se a pessoa abriu o contrato?',
        answer: 'Veja a coluna "Abriu em". Se ela está vazia, a pessoa ainda não abriu o link.',
      },
      {
        question: 'O centro de custo de uma pessoa está errado ou vazio. Onde corrijo?',
        answer: 'No Sólides, no departamento da ficha dela. O RevSign copia a mudança em até uma hora.',
      },
    ],
    link: { label: 'Abrir Contratos', to: '/contratos-colaboradores' },
  },
  {
    id: 'reenviar-contrato-ou-trocar-email',
    title: 'Reenviar o contrato ou trocar o e-mail de uma pessoa',
    area: 'CONTRATOS',
    audience: 'Administradores e quem está num time liberado para acompanhar o contrato.',
    summary:
      'Na linha da pessoa, "Reenviar" manda o convite de novo e "Trocar e-mail" corrige o endereço e manda o convite ' +
      'para o e-mail novo.',
    keywords: ['e-mail não saiu', 'não recebeu', 'e-mail errado', 'mandar de novo', 'cobrar', 'lembrete', 'convite'],
    steps: [
      'Abra o contrato em "Contratos" (ou "Contratos para colaboradores").',
      'Busque a pessoa pelo nome, e-mail ou CPF completo.',
      'Se o e-mail está certo, clique em "Reenviar".',
      'Se o e-mail está errado, clique em "Trocar e-mail".',
      'Digite o endereço certo em "E-mail novo" e clique em "Trocar e enviar".',
    ],
    notes: [
      '"E-mail não saiu" quer dizer que o servidor de e-mail ainda não aceitou o convite. O RevSign tenta de novo ' +
        'sozinho algumas vezes; quando ele para de tentar, a linha pede para usar "Reenviar".',
      'Depois da troca, o link mandado ao e-mail antigo para de funcionar.',
      'A troca fica em "Ver histórico", com o e-mail antigo, o novo e quem trocou.',
      'Depois da troca, a pessoa começa de novo pelo link novo: aceita o termo e confirma CPF e data de nascimento.',
      'Quem já tinha recebido o convite recebe o reenvio com "Lembrete" no assunto.',
      'No padrão, o RevSign também manda lembretes sozinho a quem recebeu e ainda não assinou.',
      'O reenvio renova o prazo para assinar.',
      'Se quem não recebeu foi o representante, use "Reenviar para o representante".',
      'Se o envio de e-mails do RevSign inteiro parou, os convites do contrato esperam e saem sozinhos na volta, uma vez só. Num contrato pausado, eles esperam você retomar.',
    ],
    limits: [
      'Cada pessoa pode receber um reenvio a cada 10 minutos.',
      'Não dá para reenviar nem trocar o e-mail de quem ainda está na fila, falhou, já assinou ou recusou.',
      'Não dá para reenviar para todos de uma vez: o botão fica na linha de cada pessoa.',
      'Não dá para usar um e-mail que já é de outra pessoa do mesmo contrato.',
      'Num contrato encerrado, nada disso funciona.',
    ],
    questions: [
      {
        question: 'A pessoa diz que não recebeu o contrato. O que eu faço?',
        answer:
          'Confira o e-mail na linha dela e peça para olhar o spam. Se o e-mail está certo, use "Reenviar"; se está ' +
          'errado, use "Trocar e-mail".',
      },
      {
        question: 'O que é "E-mail não saiu"?',
        answer:
          'O documento está pronto, mas o convite ainda não foi aceito pelo servidor de e-mail. O RevSign tenta de novo ' +
          'sozinho. Se ele avisar que já parou de tentar, clique em "Reenviar".',
      },
    ],
    link: { label: 'Abrir Contratos', to: '/contratos-colaboradores' },
  },
  {
    id: 'baixar-contratos-assinados',
    title: 'Ver e baixar os contratos assinados',
    area: 'CONTRATOS',
    audience: 'Administradores e quem está num time liberado para acompanhar o contrato.',
    summary:
      'Use "Ver assinado" para abrir o PDF de uma pessoa ou "Baixar assinados (.zip)" para baixar os de uma unidade ou ' +
      'de todas.',
    keywords: ['PDF assinado', 'zip', 'pasta', 'arquivo', 'imprimir', 'guardar', 'por revenda'],
    steps: [
      'Abra o contrato em "Contratos" (ou "Contratos para colaboradores").',
      'Para ver o de uma pessoa, ache a linha dela e clique em "Ver assinado". O PDF abre numa aba nova.',
      'Para baixar vários, clique em "Baixar assinados (.zip)".',
      'Em "Unidade", escolha uma unidade ou todas.',
      'Clique em "Baixar .zip" e espere o arquivo na barra de downloads do navegador.',
    ],
    notes: [
      'No .zip há uma pasta por unidade e um PDF com o nome de cada pessoa.',
      'A unidade vem do cadastro do RH. Quem não tem unidade lá fica em "Sem unidade".',
      'O PDF traz os dados completos da pessoa: guarde o arquivo com cuidado. Cada abertura e cada download ficam ' +
        'registrados.',
      'Com muitos contratos, o download pode levar alguns minutos.',
    ],
    limits: [
      'Só aparecem os documentos que a pessoa já assinou e que já foram concluídos.',
      'Quem não acompanha o contrato não abre nem baixa os assinados.',
    ],
    questions: [
      {
        question: 'Dá para baixar só os contratos da minha revenda?',
        answer: 'Sim. Em "Baixar assinados (.zip)", escolha a unidade antes de clicar em "Baixar .zip".',
      },
    ],
    link: { label: 'Abrir Contratos', to: '/contratos-colaboradores' },
  },
  {
    id: 'criar-contrato-colaboradores',
    title: 'Criar um contrato para colaboradores',
    area: 'CONTRATOS',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Suba o contrato em PDF ou Word, diga quem assina pela empresa e cole a lista de colaboradores. O representante ' +
      'assina primeiro; depois, cada pessoa recebe o documento dela.',
    keywords: ['envio em massa', 'todos os funcionários', 'planilha', 'modelo Word', 'docx', 'representante', 'termo'],
    steps: [
      'Abra "Contratos para colaboradores" e clique em "Novo contrato".',
      'Dê o título e escolha o arquivo do contrato.',
      'Arraste o quadro azul para onde o representante assina e o verde para onde o colaborador assina. Clique em ' +
        '"Continuar".',
      'Digite o e-mail do representante da empresa e clique em "Continuar".',
      'Cole a lista em "Colar da planilha" ou use "Subir arquivo". Ela precisa de nome, e-mail e CPF.',
      'Se o contrato é em Word, escolha também as planilhas com os dados de cada pessoa em "Escolher planilhas de dados".',
      'Confira as linhas prontas e as com erro. Só as prontas recebem o contrato.',
      'Em "Revisar e enviar", confira tudo, ajuste o "Nome do remetente" e clique em "Enviar para o representante".',
      'Confirme em "Enviar".',
    ],
    notes: [
      'O PDF pode ter até 10 MB e o Word (.docx) até 5 MB. A lista vai até 3.000 linhas.',
      'No Word, campos como {{NOME}} são trocados pelos dados de cada pessoa. Veja o artigo sobre contrato em Word.',
      'No PDF, dá para escrever o nome de cada pessoa no documento dela: clique em "Adicionar o nome do colaborador" e ' +
        'posicione o quadro roxo. Ele cobre o que estiver impresso embaixo.',
      'Cada quadro tem a opção de escolher a página. As setas do teclado também movem o quadro.',
      'O representante é uma pessoa só por contrato. Ele também precisa ter conta para assinar.',
      'O colaborador não precisa de conta: ele confirma CPF e data de nascimento e usa o código que chega no e-mail.',
      'Os convites saem aos poucos. A tela de revisão mostra a estimativa.',
      'O rascunho é salvo sozinho, mas a lista de pessoas não fica nele: ao voltar, cole a lista de novo.',
    ],
    limits: [
      'Depois de enviar, não dá para mudar o contrato nem a lista, nem incluir mais pessoas.',
      'Não há envio de teste. No Word, dá para abrir um exemplo em "Ver o exemplo".',
      'Não dá para escolher o público por unidade ou setor: quem recebe é quem está na lista.',
      'O representante precisa ter e-mail da empresa.',
      'Quem não está no cadastro do RH, ou está inativo lá, não recebe.',
      'PDF com senha não é aceito.',
      'Arquivos antigos .doc e .xls não são aceitos.',
      'Num celular não dá para posicionar os quadros de assinatura: use uma tela maior.',
    ],
    questions: [
      {
        question: 'Enviei e ninguém recebeu. Por quê?',
        answer:
          'O envio para os colaboradores só começa depois que o representante assina. Veja a etapa "Representante" na ' +
          'página do contrato.',
      },
      {
        question: 'O que acontece se o representante recusar?',
        answer: 'O contrato fica "Recusado pelo representante" e nada é enviado aos colaboradores.',
      },
      {
        question: 'Entrou gente nova na empresa. Como mando o contrato para ela?',
        answer:
          'Crie um contrato novo só com os novos admitidos. Eles não entram sozinhos num contrato já enviado e precisam ' +
          'estar ativos na base do RH.',
      },
      {
        question: 'Dá para apagar um contrato que ainda não enviei?',
        answer: 'Sim. Na lista de contratos, clique em "Excluir rascunho" e confirme. Nada foi enviado a ninguém.',
      },
    ],
    link: { label: 'Criar contrato', to: '/contratos-colaboradores/novo' },
  },
  {
    id: 'encerrar-contrato-colaboradores',
    title: 'Encerrar um contrato para colaboradores',
    area: 'CONTRATOS',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Encerrar faz quem ainda não assinou não poder mais assinar. Os documentos já assinados continuam guardados. Não ' +
      'dá para desfazer.',
    keywords: ['cancelar contrato', 'texto errado', 'substituir termo', 'parar envio', 'anular'],
    steps: [
      'Abra "Contratos para colaboradores" e clique no contrato.',
      'Clique em "Encerrar contrato".',
      'Veja quantos documentos ainda não assinados vão ser encerrados.',
      'Escreva o "Motivo", com até 300 letras. Quem administra ou acompanha o contrato vê esse texto; o colaborador não.',
      'Se vai mandar outro contrato, deixe marcado "Avisar que um termo novo, atualizado, vai ser enviado".',
      'Clique em "Encerrar contrato" para confirmar.',
    ],
    notes: [
      'Nenhum e-mail sai. Quem abrir o link vê o aviso de que o termo foi encerrado.',
      '"Ver assinado" e "Baixar assinados (.zip)" continuam funcionando.',
      'O topo da página passa a mostrar quem encerrou, quando e o motivo.',
      'Se você só quer dar um tempo no envio, use "Pausar envio".',
    ],
    limits: [
      'Não dá para reabrir um contrato encerrado.',
      'Depois de encerrar, não dá para reenviar, pausar, trocar e-mail nem mudar os times que acompanham.',
      'Rascunho não se encerra: use "Excluir rascunho" na lista.',
      'Os times que acompanham o contrato não podem encerrar.',
    ],
    questions: [
      {
        question: 'Mandei o contrato com o texto errado. E agora?',
        answer:
          'Encerre este contrato e crie outro com o texto certo. Quem já assinou o antigo continua com ele assinado.',
      },
    ],
    link: { label: 'Abrir Contratos para colaboradores', to: '/contratos-colaboradores' },
  },
  {
    id: 'termos-de-equipamento',
    title: 'Consultar os termos de equipamento',
    area: 'CONTRATOS',
    audience: 'Administradores e quem está num time liberado para ver a página.',
    summary:
      'A página "Termos de equipamento" mostra os termos de empréstimo e devolução que o Patrimônio manda assinar. É só ' +
      'para consulta.',
    keywords: ['patrimônio', 'notebook', 'celular', 'empréstimo', 'devolução', 'responsabilidade', 'CSV', 'planilha'],
    steps: [
      'No menu lateral, abra "Termos de equipamento".',
      'Busque por nome, e-mail ou título.',
      'Em "Filtrar por tipo", escolha "Empréstimo" ou "Devolução".',
      'Em "Filtrar por situação", escolha "Aguardando", "Assinado", "Recusado", "Vencido" ou "Cancelado".',
      'Num termo assinado, clique em "Ver assinado" para abrir o PDF.',
      'Para levar a lista para o Excel, clique em "Baixar situação". A planilha segue os filtros da tela.',
    ],
    notes: [
      'O administrador escolhe quem vê a página em "Escolher times". Quem está num time marcado, em qualquer revenda, ' +
        'vê os termos de todas as revendas.',
      '"Aguardando" é quem ainda não assinou. "Vencido" é quando o prazo para assinar acabou sem assinatura. ' +
        '"Cancelado" é o termo que o Patrimônio cancelou.',
      'Num termo recusado ou cancelado, o motivo aparece junto da situação, quando foi informado.',
      'Os termos mais novos aparecem primeiro e a página se atualiza sozinha. "Limpar busca e filtros" volta a mostrar tudo.',
      'Cada abertura de um termo assinado fica registrada.',
      'A planilha traz tipo, título, colaborador, e-mail, datas, situação e motivo. Vai até 5.000 termos.',
    ],
    limits: [
      'Só o administrador escolhe os times que veem a página.',
      'Não dá para criar, reenviar nem cancelar um termo por esta página: isso é feito no sistema do Patrimônio.',
      'O CPF não aparece na tela nem na planilha.',
    ],
    questions: [
      {
        question: 'Como reenvio um termo de equipamento?',
        answer: 'Pelo sistema do Patrimônio. No RevSign esta página só mostra a situação.',
      },
      {
        question: 'Por que não vejo "Termos de equipamento" no menu?',
        answer: 'O item só aparece para o administrador e para os times liberados por ele.',
      },
    ],
    link: { label: 'Abrir Termos de equipamento', to: '/termos-equipamento' },
  },
  {
    id: 'historico-da-pessoa-no-contrato',
    title: 'Entender o "Ver histórico" de cada pessoa no contrato',
    area: 'CONTRATOS',
    audience: 'Administradores e quem está num time liberado para acompanhar o contrato.',
    summary:
      '"Ver histórico" mostra, em ordem, tudo o que aconteceu com o documento de uma pessoa: convites, aberturas, ' +
      'confirmações, assinatura ou recusa.',
    keywords: [
      'linha do tempo',
      'abriu o link',
      'lembrete enviado',
      'link bloqueado',
      'código errado',
      'reenvios',
      'o que significa',
    ],
    steps: [
      'Abra o contrato em "Contratos" (ou "Contratos para colaboradores").',
      'Busque a pessoa pelo nome, e-mail ou CPF completo.',
      'Na linha dela, clique em "Ver histórico".',
      'Leia de cima para baixo: o mais antigo vem primeiro. A hora é a de Brasília.',
      'Clique em "Fechar" para voltar à lista.',
    ],
    notes: [
      '"Convite enviado": o primeiro e-mail com o link saiu.',
      '"Convite reenviado": alguém clicou em "Reenviar".',
      '"Lembrete enviado": o RevSign mandou um lembrete sozinho.',
      '"E-mail trocado": corrigiram o endereço. Mostra o antigo, o novo e quem trocou.',
      '"Abriu o link": a pessoa abriu o link do e-mail pela primeira vez.',
      '"Aceitou o termo": marcou "Li e concordo" antes de ver o documento.',
      '"Confirmou CPF e data de nascimento": os dados bateram com o cadastro do RH.',
      '"CPF ou data de nascimento não conferem": digitou um dado que não bate com o cadastro.',
      '"Confirmação de CPF dispensada": nesse acesso o sistema não precisou pedir o CPF.',
      '"Viu o documento": a pessoa chegou ao texto do contrato.',
      '"Abriu o documento de novo": voltou ao documento mais tarde. Visitas seguidas contam como uma.',
      '"Pediu o código": pediu o código para concluir a assinatura.',
      '"Código errado": digitou um código que não vale.',
      '"Código confirmado": o código estava certo. Se usou o app autenticador, a linha diz isso.',
      '"Assinou": concluiu a assinatura.',
      '"Recusou": não quis assinar. Se escreveu um motivo, ele aparece na linha.',
      '"Documento concluído": o PDF assinado ficou pronto.',
      '"Recebeu por e-mail o documento assinado": a cópia assinada foi enviada à pessoa.',
      '"Link bloqueado por segurança": houve muitas tentativas erradas ou o CPF está ligado a outro e-mail. A linha diz qual.',
      '"Link desbloqueado pelo administrador": a pessoa já pode tentar de novo.',
      '"O prazo para assinar venceu": o tempo do link acabou sem assinatura.',
      '"Documento cancelado": o documento foi cancelado e não vale mais.',
      '"Contrato encerrado pela empresa": o administrador encerrou o contrato antes de a pessoa assinar.',
      'Nas ações da própria pessoa, aparecem também o endereço de internet e o navegador usados.',
      '"Reenvios" soma os cliques em "Reenviar" e os lembretes automáticos.',
    ],
    limits: [
      'O histórico não mostra o CPF, o código digitado nem o desenho da assinatura.',
      'Quem ainda está na fila não tem histórico.',
      'Os passos do representante não aparecem aqui: veja a etapa "Representante" no topo da página.',
      'O histórico não pode ser editado.',
    ],
    questions: [
      {
        question: 'Aparece "Convite enviado", mas não "Abriu o link". O que faço?',
        answer:
          'O e-mail saiu, mas a pessoa não abriu. Confira o endereço e peça para olhar o spam. Depois use "Reenviar" ou ' +
          '"Trocar e-mail".',
      },
      {
        question: 'Aparece "Link bloqueado por segurança". Como a pessoa volta a assinar?',
        answer: 'Só o administrador desbloqueia. Fale com um administrador e diga o nome da pessoa e o contrato.',
      },
      {
        question: 'A pessoa viu o documento e não assinou. Dá para saber onde parou?',
        answer:
          'Sim. Veja a última linha. Se é "Pediu o código", ela pediu o código e não o confirmou: peça para olhar o ' +
          'spam e tentar de novo.',
      },
    ],
    link: { label: 'Abrir Contratos', to: '/contratos-colaboradores' },
  },
  {
    id: 'pausar-envio-contrato',
    title: 'Pausar e retomar o envio de um contrato',
    area: 'CONTRATOS',
    audience: 'Administradores e quem está num time liberado para acompanhar o contrato.',
    summary:
      '"Pausar envio" segura os convites de quem ainda está na fila. "Retomar envio" continua de onde parou. Quem já ' +
      'recebeu pode assinar normalmente.',
    keywords: ['parar', 'segurar', 'interromper', 'fila', 'continuar', 'esperar', 'suspender'],
    steps: [
      'Abra o contrato em "Contratos" (ou "Contratos para colaboradores").',
      'Clique em "Pausar envio" e confirme.',
      'Para continuar, clique em "Retomar envio" e confirme.',
    ],
    notes: [
      'Dá para pausar enquanto o representante ainda não assinou. Aí, mesmo depois da assinatura dele, o envio só ' +
        'começa quando alguém clicar em "Retomar envio".',
      'Com o envio pausado, o RevSign também não tenta de novo sozinho os convites de "E-mail não saiu".',
      'Os convites voltam a sair aos poucos, no ritmo de sempre.',
    ],
    limits: [
      'Pausar não cancela o que já foi enviado e não tira ninguém da lista.',
      'Num contrato encerrado, não dá para pausar nem retomar.',
      'Para impedir que as pessoas assinem, pausar não basta: fale com um administrador para encerrar o contrato.',
    ],
    questions: [
      {
        question: 'O contrato está na fila há muito tempo. É erro?',
        answer:
          'Quase sempre não. Os convites saem aos poucos. Veja se o contrato está "Pausado" ou "Aguardando ' +
          'representante".',
      },
    ],
    link: { label: 'Abrir Contratos', to: '/contratos-colaboradores' },
  },
  {
    id: 'assinar-contrato-colaborador',
    title: 'Assinar um contrato ou termo que a empresa mandou a você',
    area: 'CONTRATOS',
    audience: 'Colaborador que recebeu por e-mail um contrato ou termo da empresa.',
    summary:
      'Abra o link do e-mail, aceite o termo, confirme CPF e data de nascimento, leia e assine com o código que chega no ' +
      'e-mail. Não precisa de conta.',
    keywords: ['termo aditivo', 'colaborador', 'sem conta', 'DP', 'e-mail pessoal', 'termo encerrado', 'funcionário'],
    steps: [
      'Abra o e-mail e toque no link do documento.',
      'Leia o termo, marque "Li e concordo" e toque em "Continuar".',
      'Digite seu CPF e sua data de nascimento e toque em "Confirmar".',
      'Confira se é você e toque em "Sim, sou eu".',
      'Leia o documento e toque em "Concluir" e depois em "Assinar".',
      'Peça o código, digite os 6 números que chegarem no e-mail e confirme.',
    ],
    notes: [
      'O representante da empresa já assinou antes de o documento chegar a você.',
      'A página mostra "Documento enviado por" com o nome de quem assinou pela empresa.',
      'Depois que você assina, a cópia assinada chega no seu e-mail.',
      'Se ainda não assinou, você pode receber lembretes. Eles têm "Lembrete" no assunto.',
    ],
    limits: [
      'Só você pode assinar o seu documento: os dados precisam ser os seus no cadastro do RH.',
      'Depois de assinar, não dá para desfazer.',
      'Se trocaram seu e-mail, o link antigo para de funcionar: use o do e-mail novo.',
      'Se o contrato foi encerrado, não dá mais para assinar.',
    ],
    questions: [
      {
        question: 'Aparece "Termo encerrado" quando abro o link. O que é?',
        answer:
          'A empresa encerrou este termo e você não precisa mais assinar. Se houver um termo novo, a página avisa que ele ' +
          'vai chegar por e-mail.',
      },
      {
        question: 'Meu CPF e minha data estão certos, mas a página não aceita. E agora?',
        answer: 'Seu cadastro no RH pode estar errado. Não fique tentando: fale com o DP para conferir.',
      },
      {
        question: 'Não recebi o contrato. A quem peço?',
        answer: 'Olhe o spam. Se não estiver lá, peça ao DP para conferir o seu e-mail e reenviar.',
      },
    ],
    link: { label: 'Caixa de entrada', to: '/inbox' },
  },
  {
    id: 'lista-do-contrato-colaboradores',
    title: 'Montar a lista de colaboradores e corrigir as linhas com erro',
    area: 'CONTRATOS',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'A lista precisa de nome, e-mail e CPF. O RevSign confere cada linha com a base do RH e mostra o que está errado ' +
      'antes do envio.',
    keywords: ['xlsx', 'csv', 'CPF inválido', 'repetido', 'inativo no RH', 'exceções', 'novos admitidos'],
    steps: [
      'No passo "Colaboradores" do contrato, escolha "Colar da planilha" ou "Subir arquivo".',
      'Confira o resumo com quantos estão prontos, com erro e repetidos.',
      'Marque "Só as linhas com erro" para ver o que corrigir.',
      'Se quiser, clique em "Baixar as linhas com erro" e corrija na planilha.',
      'Cole ou suba a lista corrigida de novo.',
      'Clique em "Continuar".',
    ],
    notes: [
      'As colunas podem estar em qualquer ordem se houver títulos. Sem títulos, use nome, e-mail e CPF, nessa ordem.',
      'O CPF pode ter ou não pontos e traço.',
      'O e-mail da lista é o que recebe o contrato. Pode ser pessoal e não precisa ser igual ao do RH.',
      '"E-mail inválido" e "CPF inválido": o dado foi digitado errado.',
      '"CPF não está na base do RH": a pessoa não está no cadastro. "Colaborador inativo no RH": já saiu da empresa.',
      '"CPF repetido na lista" e "E-mail repetido na lista": vale a primeira linha; as outras ficam de fora.',
      '"Sem dados na planilha de dados" e "Falta" seguido do nome do campo: falta informação para o contrato em Word.',
      '"Revenda do RH sem dados da empresa": o Word usa dados da empresa e a revenda da pessoa não tem esses dados no sistema.',
      'Quem está de férias ou afastado conta como ativo.',
    ],
    limits: [
      'A lista vai até 3.000 linhas. Com mais gente, divida em mais de um contrato.',
      'O arquivo precisa ser .xlsx ou .csv, e só a primeira aba é lida.',
      'Linha com erro ou repetida não recebe o contrato.',
      'Pessoas de fora do cadastro do RH não recebem por aqui.',
      'A lista não fica guardada no rascunho.',
    ],
    questions: [
      {
        question: 'Posso enviar mesmo com linhas com erro?',
        answer:
          'Sim. Só as linhas prontas recebem. Para mandar depois a quem ficou de fora, crie outro contrato com essas pessoas.',
      },
      {
        question: 'Duas pessoas usam o mesmo e-mail. Dá para mandar?',
        answer: 'Não no mesmo contrato. Cada pessoa precisa de um e-mail só dela.',
      },
    ],
    link: { label: 'Criar contrato', to: '/contratos-colaboradores/novo' },
  },
  {
    id: 'contrato-em-word',
    title: 'Usar um contrato em Word com os dados de cada pessoa',
    area: 'CONTRATOS',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Escreva os campos entre chaves duplas no Word. O RevSign troca cada campo pelos dados da pessoa e gera um ' +
      'documento para cada uma.',
    keywords: ['docx', 'campos', 'mala direta', 'chaves', 'modelo', 'preencher automático', 'dados da empresa'],
    steps: [
      'No Word, escreva os campos entre chaves duplas, como {{NOME}}, {{CPF}} e {{RG}}. Salve como .docx.',
      'Em "Novo contrato", suba o arquivo e confira a lista em "Campos do Word".',
      'Posicione os quadros de assinatura longe do texto que muda de tamanho.',
      'No passo "Colaboradores", cole a lista de pessoas.',
      'Em "Dados para o Word", clique em "Escolher planilhas de dados" e suba uma ou mais planilhas.',
      'Espere a conferência do texto e clique em "Ver o exemplo" para abrir um documento preenchido.',
      'Se estiver certo, clique em "Continuar".',
    ],
    notes: [
      '{{NOME}} vem do RH. {{CPF}} e {{EMAIL}} vêm da lista.',
      '{{EMPRESA}}, {{CNPJ EMPRESA}}, {{ENDEREÇO EMPRESA}} e {{CIDADE EMPRESA}} vêm da revenda da pessoa no RH.',
      'Os outros campos vêm das planilhas de dados, pela coluna com o mesmo título do campo.',
      'Cada planilha de dados precisa ter uma coluna de CPF. É por ela que o RevSign acha a pessoa.',
      'Campo que pode ficar vazio leva um ponto de interrogação no fim, como {{COMPLEMENTO?}}.',
      'O exemplo usa os textos mais longos de cada campo, para mostrar o pior caso.',
      'O representante assina o modelo com os nomes dos campos aparecendo.',
    ],
    limits: [
      'O Word pode ter até 5 MB. O formato antigo .doc não é aceito.',
      'Se o texto mais longo muda o número de páginas ou entra num quadro de assinatura, não dá para continuar. Ajuste o Word.',
      'Se o Word não tem nenhum campo, todos recebem o mesmo texto.',
      'Os dados da empresa não podem ser trocados pela planilha.',
      'O quadro roxo do nome só existe no PDF. No Word, use {{NOME}}.',
    ],
    questions: [
      {
        question: 'A linha da pessoa diz "Falta" e o nome de um campo. Como resolvo?',
        answer:
          'Preencha esse dado na planilha de dados e suba de novo. Se o campo pode ficar vazio, ponha o ponto de ' +
          'interrogação no fim dele no Word.',
      },
    ],
    link: { label: 'Criar contrato', to: '/contratos-colaboradores/novo' },
  },
  {
    id: 'times-que-acompanham-contrato',
    title: 'Liberar um contrato para um time acompanhar',
    area: 'CONTRATOS',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Na página do contrato, use "Escolher times". Quem está num time marcado, em qualquer revenda, passa a ver o ' +
      'contrato e pode cobrar as pessoas.',
    keywords: ['dar acesso', 'permissão', 'DP', 'equipe', 'compartilhar contrato', 'quem vê'],
    steps: [
      'Abra "Contratos para colaboradores" e clique num contrato já enviado.',
      'Em "Times que acompanham", clique em "Escolher times".',
      'Marque os times e clique em "Salvar".',
    ],
    notes: [
      'O time vê todas as pessoas do contrato, de todas as revendas.',
      'O time pode reenviar, trocar e-mail, pausar e retomar o envio, ver o histórico, baixar a situação e baixar os assinados.',
      'Desmarcar um time tira o acesso na hora.',
      'Sem nenhum time marcado, só os administradores veem o contrato.',
    ],
    limits: [
      'Não dá para liberar um rascunho nem mudar os times de um contrato encerrado.',
      'O time não cria, não encerra e não escolhe outros times.',
      'A escolha é por time. Não dá para liberar para uma pessoa só.',
      'Não dá para limitar o time às pessoas da revenda dele.',
    ],
    questions: [
      {
        question: 'Marquei o time e a pessoa não vê o contrato. Por quê?',
        answer: 'Confira se ela faz parte mesmo desse time em alguma revenda. Ser gerente da revenda não basta.',
      },
    ],
    link: { label: 'Abrir Contratos para colaboradores', to: '/contratos-colaboradores' },
  },

  // -------------------------------------------------------------- FORMULARIOS
  {
    id: 'criar-formulario',
    title: 'Criar um formulário ou termo',
    area: 'FORMULARIOS',
    audience: 'Quem tem o perfil "Criador de formulários" e administradores.',
    profiles: ['CRIADOR_FORMULARIOS'],
    summary:
      'Em "Formulários", clique em "Novo formulário", escolha o tipo, escreva o conteúdo e diga quem responde. Depois é ' +
      'só mandar o link.',
    keywords: [
      'pesquisa',
      'questionário',
      'enquete',
      'li e concordo',
      'termo de aceite',
      'perguntas',
      'forms',
      'duplicar formulário',
    ],
    steps: [
      'No menu lateral, abra "Formulários" e clique em "Novo formulário".',
      'Escolha o tipo: "Formulário", termo "li e concordo" ou "Termo com assinatura do RevSign".',
      'Preencha o "Título" e, se quiser, a "Apresentação (opcional)".',
      'Nos termos, escreva o "Texto do termo".',
      'Para incluir perguntas, clique em "Pergunta", escreva o texto, escolha o tipo de resposta e diga se é ' +
        '"Obrigatória".',
      'Em "Quem responde", escolha o público.',
      'Se quiser, defina o "Prazo (opcional)" e os "Times que acompanham (opcional)".',
      'Clique em "Pré-visualizar" para ver como fica.',
      'Clique em "Criar formulário".',
    ],
    notes: [
      '"Formulário" tem só perguntas. O termo "li e concordo" tem um texto para aceitar e pode ter perguntas. "Termo ' +
        'com assinatura do RevSign" gera um PDF que a pessoa assina na mesma visita.',
      'Tipos de resposta: "Texto curto", "Texto longo", "Escolha única", "Múltipla escolha", "Nota de 0 a 10" e "Data".',
      '"Confirmação por e-mail" pede um código no e-mail pessoal da pessoa. Já vem ligada nos termos e desligada no ' +
        'formulário comum.',
      'Quem cria vê os próprios formulários e os que um time seu acompanha. O administrador vê todos.',
      'O formulário começa a receber respostas assim que é criado.',
    ],
    limits: [
      'Sem o perfil "Criador de formulários", não dá para criar. Quem dá o perfil é o administrador.',
      'O termo com assinatura não tem perguntas.',
      'Não há pesquisa anônima, pergunta que depende de outra, divisão em seções, imagem nem envio de anexo.',
      'Não há limite de respostas para configurar. Para parar, use o prazo ou "Encerrar".',
      'Não dá para duplicar um formulário nem salvar um rascunho. Se sair da tela sem salvar, o que escreveu se perde.',
      'Cada formulário vai até 60 perguntas.',
    ],
    questions: [
      {
        question: 'Um time inteiro pode criar formulários?',
        answer:
          'Não. O perfil "Criador de formulários" é dado a cada pessoa pelo administrador. O time pode acompanhar um ' +
          'formulário e avisar quem falta, mas não edita. Se várias pessoas precisam criar, peça o perfil para cada uma.',
      },
      {
        question: 'Eu que tenho que criar e depois mandar o acesso para o time?',
        answer:
          'Sim: quem tem o perfil cria e marca o time em "Times que acompanham". Não precisa mandar nada: o formulário ' +
          'aparece na aba "Formulários" de quem está no time.',
      },
      {
        question: 'Como consigo o perfil para criar formulários?',
        answer: 'Peça ao administrador. Ele liga "Criador de formulários" no seu cadastro e vale na hora.',
      },
    ],
    link: { label: 'Criar formulário', to: '/formularios/novo' },
  },
  {
    id: 'quem-pode-responder-formulario',
    title: 'Definir quem pode responder um formulário',
    area: 'FORMULARIOS',
    audience: 'Quem tem o perfil "Criador de formulários" e administradores.',
    profiles: ['CRIADOR_FORMULARIOS'],
    summary:
      'Em "Quem responde", escolha todos os ativos ou só algumas unidades e setores. O administrador também pode colar ' +
      'uma lista de CPFs.',
    keywords: ['público', 'revenda', 'setor', 'restringir', 'lista de CPF', 'liberar', 'participantes'],
    steps: [
      'Abra "Formulários" e crie um formulário, ou abra um que é seu e clique em "Editar".',
      'Vá até "Quem responde".',
      'Escolha "Todos os ativos" ou "Unidades e setores".',
      'Em "Unidades e setores", marque as unidades, os setores ou os dois.',
      'Salve em "Criar formulário" ou "Salvar alterações".',
    ],
    notes: [
      'Se você marca unidades e setores, responde quem está numa das unidades e também num dos setores.',
      'Unidade, setor e situação vêm do cadastro do RH.',
      'Em "Todos os ativos", a tela mostra quantas pessoas são hoje. Quem entrar depois na empresa também pode responder.',
      'Na lista de CPFs, cole um por linha, com ou sem pontos. A tela conta os válidos e mostra os inválidos.',
      'Dá para mudar o público mesmo depois de haver respostas.',
    ],
    limits: [
      'A opção "Lista de CPFs" é só do administrador.',
      'Só responde quem está ativo no cadastro do RH. Pessoas de fora da empresa não respondem.',
      'Não dá para abrir o formulário para qualquer pessoa da internet.',
    ],
    questions: [
      {
        question: 'Dá para fazer um formulário só para uma revenda?',
        answer: 'Sim. Em "Quem responde", escolha "Unidades e setores" e marque só essa unidade.',
      },
      {
        question: 'Por que não vejo a opção de lista de CPFs?',
        answer: 'Ela é só do administrador. Use "Unidades e setores" ou peça ajuda a ele.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'divulgar-formulario',
    title: 'Divulgar um formulário por link ou QR code',
    area: 'FORMULARIOS',
    audience: 'Quem criou o formulário, administradores e quem está num time que acompanha.',
    summary:
      'A página do formulário tem o link para copiar e o QR code para baixar. Mande o link por mensagem ou mostre o QR ' +
      'code na parede.',
    keywords: ['compartilhar', 'WhatsApp', 'cartaz', 'mandar', 'copiar link', 'imprimir'],
    steps: [
      'Abra "Formulários" e clique no formulário.',
      'Em "Link para responder", clique em "Copiar" e cole onde quiser.',
      'Para conferir a página de verdade, clique em "Abrir". Ela abre numa aba nova.',
      'Para usar em cartaz ou tela, clique em "Baixar QR code".',
    ],
    notes: [
      'O mesmo link serve para todos: cada pessoa se identifica ao abrir.',
      'O link e o QR code não mudam quando você edita, encerra ou reabre o formulário.',
      'Para testar sem gravar resposta, use "Pré-visualizar", não o link.',
    ],
    limits: [
      'Se o formulário está encerrado ou o prazo acabou, o link abre, mas não aceita respostas novas.',
      'Quem não está no público não consegue responder, mesmo com o link.',
    ],
    questions: [
      {
        question: 'O RevSign manda o formulário por e-mail para todo mundo?',
        answer:
          'Não ao criar. Depois, em "Quem falta", você pode usar "Avisar quem falta" para mandar o link a quem ainda não ' +
          'respondeu.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'responder-formulario',
    title: 'Responder um formulário ou termo',
    area: 'FORMULARIOS',
    audience: 'Todo colaborador que recebeu o link ou o QR code.',
    summary:
      'Abra o link, confirme CPF e data de nascimento, responda e guarde o protocolo. Não precisa ter conta no RevSign.',
    keywords: [
      'preencher',
      'protocolo',
      'código',
      'e-mail pessoal',
      'não é meu e-mail',
      'CPF',
      'nascimento',
      'aceitar',
    ],
    steps: [
      'Abra o link ou aponte a câmera para o QR code.',
      'Digite o CPF e a data de nascimento e toque em "Continuar".',
      'Se aparecer "Este e-mail é seu?", toque em "Sim, é meu" para receber o código.',
      'Se o e-mail está errado, toque em "Não é meu e-mail", digite o seu e toque em "Enviar o código".',
      'Digite o código de 6 números que chegou no e-mail e toque em "Confirmar".',
      'Responda as perguntas. Nos termos, leia o texto e marque "Li e concordo com o termo acima.".',
      'Toque em "Enviar". No termo com assinatura, toque em "Continuar para assinar" e assine.',
      'Guarde o protocolo que aparece no fim.',
    ],
    notes: [
      'O código só é pedido em alguns formulários e vale por 10 minutos. Olhe também o spam.',
      'No termo com assinatura, você pode tocar em "Baixar o termo assinado" no fim.',
      'Se você fechou a página antes de assinar, abra o link de novo, confirme os dados e toque em "Continuar para ' +
        'assinar".',
      'Se você informou outro e-mail, a resposta fica marcada e o e-mail do cadastro recebe um aviso.',
      'Quando há código, depois de responder você recebe um e-mail com o protocolo. Se não foi você, avise o DP.',
      'As perguntas com asterisco são obrigatórias.',
      'Se o envio de e-mails estiver fora do ar, a tela avisa e o código não sai. O problema não é com você: tente mais tarde pelo mesmo link.',
    ],
    limits: [
      'Cada pessoa responde uma vez só. Não dá para mudar a resposta depois de enviar.',
      'No termo com assinatura, quem recusou pode abrir o link e responder de novo enquanto o formulário estiver aberto.',
      'Não é permitido responder no lugar de outra pessoa.',
      'Só responde quem está ativo no cadastro do RH e faz parte do público.',
      'Depois de encerrado, o formulário não aceita respostas novas.',
    ],
    questions: [
      {
        question: 'Aparece "Não foi possível confirmar seus dados". O que faço?',
        answer:
          'Confira o CPF e a data de nascimento. Se estão certos, você pode não estar no público deste formulário ou seu ' +
          'cadastro pode estar desatualizado: fale com o DP.',
      },
      {
        question: 'Perdi meu protocolo. Como vejo de novo?',
        answer:
          'Abra o mesmo link e confirme seus dados. A página mostra o protocolo e a data da sua resposta, mesmo com o ' +
          'formulário encerrado.',
      },
      {
        question: 'Aparece "Sua conferência venceu". E agora?',
        answer: 'A página ficou aberta tempo demais. Abra o link de novo e confirme CPF e data de nascimento.',
      },
      {
        question: 'Aparece que o texto do formulário mudou. O que faço?',
        answer:
          'Quem criou editou o formulário enquanto você respondia. Recarregue a página, confira e responda de novo.',
      },
      {
        question: 'Preciso criar conta para responder?',
        answer: 'Não. Basta o link, o CPF e a data de nascimento. Em alguns casos, também o código do e-mail.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'acompanhar-respostas-formulario',
    title: 'Ver as respostas, a planilha e os termos assinados',
    area: 'FORMULARIOS',
    audience: 'Quem criou o formulário, administradores e quem está num time que acompanha.',
    summary:
      'Na página do formulário, "Respostas" mostra quem respondeu e "Quem falta" mostra quem ainda não. Dá para baixar a ' +
      'planilha e abrir os termos assinados.',
    keywords: ['resultado', 'Excel', 'CSV', 'quem respondeu', 'pendentes', 'relatório', 'PDF', 'exportar'],
    steps: [
      'Abra "Formulários" e clique no formulário.',
      'Em "Respostas", busque por nome ou protocolo, ou filtre por unidade, setor e cargo.',
      'Clique em "Ver respostas" para abrir o que a pessoa respondeu.',
      'No termo com assinatura, clique em "Ver assinado" para abrir o PDF.',
      'Abra "Quem falta" para ver quem está no público e ainda não respondeu.',
      'Clique em "Baixar planilha" para abrir as respostas no Excel. Ela segue os filtros da tela.',
    ],
    notes: [
      'No termo com assinatura, a situação pode ser "Falta assinar", "Assinado", "Recusado" ou "Cancelado".',
      'A marca "e-mail informado pela pessoa, não confirmado pelo RH" aparece para quem usou outro e-mail no código.',
      '"Quem falta" conta as pessoas ativas no RH hoje.',
      'A planilha traz protocolo, nome, cargo, setor, unidade, data e uma coluna por pergunta. No termo com assinatura, ' +
        'traz também a situação e a data da assinatura.',
      'Cada abertura de um termo assinado fica registrada.',
    ],
    limits: [
      'A planilha traz só quem respondeu. A lista de "Quem falta" fica na tela.',
      'Os filtros só oferecem unidades, setores e cargos que já têm resposta, também em "Quem falta". Para os outros, ' +
        'busque pelo nome.',
      'Não há gráfico nem soma das respostas na tela: use a planilha.',
      'Quem está num time que acompanha vê só as pessoas das revendas onde está nesse time.',
      '"Ver assinado" só aparece depois que a pessoa assina.',
      'O CPF aparece escondido em parte nas respostas e na planilha, e não aparece em "Quem falta".',
      'Não dá para corrigir a resposta de alguém.',
    ],
    questions: [
      {
        question: 'Por que vejo menos respostas do que a pessoa que criou?',
        answer: 'Porque o seu time acompanha o formulário: você vê só as respostas das revendas onde está nesse time.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'avisar-quem-falta-formulario',
    title: 'Avisar quem ainda não respondeu o formulário',
    area: 'FORMULARIOS',
    audience: 'Quem criou o formulário, administradores e quem está num time que acompanha.',
    summary:
      'Em "Quem falta", use "Reenviar o link" para uma pessoa ou "Avisar quem falta" para todas. O link vai para o ' +
      'e-mail pessoal do cadastro do RH.',
    keywords: ['cobrar', 'lembrete', 'lembrar', 'mandar de novo', 'pendentes', 'e-mail em massa', 'Sólides'],
    steps: [
      'Abra "Formulários", clique no formulário e abra "Quem falta".',
      'Para uma pessoa, clique em "Reenviar o link" na linha dela.',
      'Para várias, use os filtros se quiser e clique em "Avisar quem falta".',
      'Leia quantas pessoas vão receber e quanto tempo leva.',
      'Clique em "Avisar" e acompanhe o andamento na tela.',
    ],
    notes: [
      'Os e-mails do aviso para todos saem aos poucos.',
      'Quem já recebeu mostra "Avisado em" com a data.',
      'Quem responde enquanto o aviso está saindo é tirado da fila.',
      'O e-mail leva o título, o prazo, se houver, e o botão "Responder". Ele não leva o código.',
      'Se outra pessoa começou o aviso, quem só acompanha vê "Há um aviso em andamento neste formulário.", sem os números.',
    ],
    limits: [
      'Há um limite por hora para "Reenviar o link". Para muita gente, use "Avisar quem falta".',
      'O RevSign não cobra sozinho quem não respondeu: alguém precisa clicar.',
      'Depois de começar, não há botão para parar o aviso. Se o formulário é encerrado, quem está na fila não recebe.',
      'Cada pessoa recebe o link do mesmo formulário no máximo uma vez a cada 24 horas.',
      'Quem está "sem e-mail no Sólides" não recebe: mande o link por outro meio.',
      'Só um aviso para todos pode andar por vez em cada formulário.',
      'Com o formulário encerrado, os botões ficam desligados.',
      'Quem está num time que acompanha avisa só as pessoas das revendas onde está nesse time.',
    ],
    questions: [
      {
        question: 'Por que o botão "Reenviar o link" está desligado?',
        answer:
          'A pessoa não tem e-mail no cadastro, já recebeu o link nas últimas 24 horas, está na fila do aviso ou o ' +
          'formulário não está recebendo respostas.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'times-que-acompanham-formulario',
    title: 'Dar acesso a um time para acompanhar o formulário',
    area: 'FORMULARIOS',
    audience: 'Quem criou o formulário e administradores.',
    profiles: ['CRIADOR_FORMULARIOS'],
    summary:
      'Marque o time em "Times que acompanham". Quem está nele passa a ver o formulário na aba "Formulários" e pode ' +
      'avisar quem falta, mas não edita.',
    keywords: ['compartilhar respostas', 'liberar', 'equipe', 'permissão', 'DP', 'setor', 'ver junto'],
    steps: [
      'Abra "Formulários" e clique no formulário.',
      'Em "Times que acompanham", clique em "Escolher times".',
      'Marque os times que devem ver.',
      'Clique em "Salvar".',
    ],
    notes: [
      'Também dá para escolher os times ao criar ou editar o formulário.',
      'O time vê as respostas, "Quem falta", a planilha, os termos assinados, o link e o QR code. Também pode avisar ' +
        'quem falta.',
      'Cada pessoa vê só os colaboradores das revendas onde ela está nesse time.',
      'Desmarcar um time tira o acesso na hora.',
    ],
    limits: [
      'O time não edita, não encerra, não apaga e não escolhe outros times.',
      'Marcar um time não dá a ele o direito de criar formulários.',
      'Não dá para liberar para uma pessoa só: a escolha é por time.',
    ],
    questions: [
      {
        question: 'Preciso mandar algum link para o time ver as respostas?',
        answer: 'Não. Depois de salvar, o formulário aparece na aba "Formulários" de quem está no time.',
      },
      {
        question: 'Meu time pode editar o formulário comigo?',
        answer: 'Não. Só quem criou e o administrador mudam o formulário.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'editar-encerrar-formulario',
    title: 'Editar, encerrar, reabrir ou apagar um formulário',
    area: 'FORMULARIOS',
    audience: 'Quem criou o formulário e administradores.',
    profiles: ['CRIADOR_FORMULARIOS'],
    summary:
      'Na página do formulário ficam "Editar", "Encerrar" e "Reabrir". "Apagar" só aparece enquanto não há respostas.',
    keywords: ['mudar pergunta', 'corrigir', 'fechar', 'parar respostas', 'excluir', 'prorrogar', 'prazo'],
    steps: [
      'Abra "Formulários" e clique no formulário.',
      'Para mudar o conteúdo, o público ou o prazo, clique em "Editar" e depois em "Salvar alterações".',
      'Para parar de receber respostas, clique em "Encerrar".',
      'Para voltar a receber, clique em "Reabrir".',
      'Para excluir um formulário sem respostas, clique em "Apagar" e confirme.',
    ],
    notes: [
      'Com respostas, ainda dá para mudar título, apresentação, público, prazo, a confirmação por e-mail e os times ' +
        'que acompanham.',
      'Se o prazo terminou, clique em "Editar" e mude ou apague o prazo para voltar a receber respostas.',
      'Se o texto mudar enquanto alguém responde, a página pede para a pessoa recarregar.',
      '"Encerrar" vale na hora, sem pedir confirmação. Se clicou sem querer, use "Reabrir".',
      'Encerrar não apaga nada: as respostas, a planilha e os termos assinados continuam na página.',
    ],
    limits: [
      'Quem perde o perfil "Criador de formulários" deixa de poder mudar os que criou. O administrador continua podendo.',
      'Depois da primeira resposta, o tipo, o texto do termo e as perguntas não mudam mais.',
      'Não dá para apagar um formulário que já tem respostas: encerre.',
      'Quem só acompanha não vê esses botões.',
    ],
    questions: [
      {
        question: 'Errei uma pergunta e já tem gente que respondeu. O que faço?',
        answer: 'Encerre este formulário e crie outro com a pergunta certa. As respostas antigas continuam guardadas.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'tipos-de-pergunta-formulario',
    title: 'Escolher o tipo de cada pergunta do formulário',
    area: 'FORMULARIOS',
    audience: 'Quem tem o perfil "Criador de formulários" e administradores.',
    profiles: ['CRIADOR_FORMULARIOS'],
    summary:
      'Cada pergunta pode ser de texto curto, texto longo, escolha única, múltipla escolha, nota de 0 a 10 ou data.',
    keywords: ['opções', 'obrigatória', 'alternativas', 'nota', 'ordem', 'caixa de marcar', 'imagem', 'anexo'],
    steps: [
      'Ao criar ou editar o formulário, clique em "Pergunta".',
      'Escreva o texto da pergunta.',
      'Escolha o tipo de resposta.',
      'Em "Escolha única" e "Múltipla escolha", escreva as opções, uma por linha.',
      'Deixe "Obrigatória" ligada se todos precisam responder.',
      'Use as setas para mudar a ordem e a lixeira para apagar a pergunta.',
    ],
    notes: [
      '"Texto curto": uma linha, até 300 letras. Bom para nome ou número.',
      '"Texto longo": vários parágrafos, até 5.000 letras. Bom para comentário.',
      '"Escolha única": a pessoa marca só uma opção.',
      '"Múltipla escolha": a pessoa marca quantas quiser.',
      '"Nota de 0 a 10": a pessoa toca num número.',
      '"Data": a pessoa escolhe dia, mês e ano.',
      'A pergunta nova já vem obrigatória.',
    ],
    limits: [
      'As perguntas de escolha precisam de 2 a 30 opções, sem repetir. Cada opção vai até 150 letras.',
      'Não há opção "Outros" com texto livre. Se precisar, faça uma pergunta de texto logo depois.',
      'Não há pergunta com foto, arquivo ou desenho.',
      'Todas as perguntas aparecem numa página só, sem seções.',
      'Depois da primeira resposta, as perguntas não mudam mais.',
      'O "Termo com assinatura do RevSign" não tem perguntas.',
    ],
    questions: [
      {
        question: 'Como faço uma pergunta de sim ou não?',
        answer: 'Escolha "Escolha única" e escreva "Sim" numa linha e "Não" na outra.',
      },
    ],
    link: { label: 'Criar formulário', to: '/formularios/novo' },
  },
  {
    id: 'pre-visualizar-formulario',
    title: 'Pré-visualizar o formulário antes de mandar',
    area: 'FORMULARIOS',
    audience: 'Quem criou o formulário, administradores e quem está num time que acompanha.',
    summary:
      '"Pré-visualizar" abre o formulário como o colaborador vê, no celular ou na tela cheia. Nada é gravado e nenhum ' +
      'e-mail sai.',
    keywords: ['prévia', 'testar', 'conferir', 'simular', 'dados de exemplo', 'como fica'],
    steps: [
      'Na tela de criar, de editar ou na página do formulário, clique em "Pré-visualizar".',
      'Escolha "Celular" ou "Largura total".',
      'Clique em "Usar dados de exemplo" e em "Continuar".',
      'Se o formulário pede código, digite qualquer código de 6 números.',
      'Passe pelas telas até o protocolo de exemplo.',
      'Para começar de novo, clique em "Recomeçar".',
    ],
    notes: [
      'Funciona antes de salvar, mesmo com o formulário pela metade.',
      'Uma pergunta sem texto aparece como "Pergunta sem texto".',
      'No termo com assinatura, um aviso aparece no lugar da tela de assinar.',
    ],
    limits: [
      'A pré-visualização não confere os dados no RH nem o público.',
      'Ela não salva o formulário: depois, clique em "Criar formulário" ou "Salvar alterações".',
    ],
    questions: [
      {
        question: 'Posso testar pelo link de verdade?',
        answer:
          'Pode, se você faz parte do público, mas a resposta fica gravada. E, depois dela, as perguntas não mudam mais.',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },
  {
    id: 'termo-com-assinatura-formulario',
    title: 'Fazer um termo com assinatura por link',
    area: 'FORMULARIOS',
    audience: 'Quem tem o perfil "Criador de formulários" e administradores.',
    profiles: ['CRIADOR_FORMULARIOS'],
    summary:
      'Escolha "Termo com assinatura do RevSign" e escreva o texto. Cada pessoa abre o link, se identifica e assina na ' +
      'hora um PDF com os dados dela.',
    keywords: ['PDF assinado', 'coletar assinaturas', 'uniforme', 'ciência', 'política', 'li e concordo', 'recusado'],
    steps: [
      'Em "Formulários", clique em "Novo formulário".',
      'Escolha "Termo com assinatura do RevSign".',
      'Preencha o "Título" e o "Texto do termo".',
      'Escolha "Quem responde" e, se quiser, o prazo.',
      'Clique em "Criar formulário" e mande o link.',
      'Na página do formulário, veja quem já assinou e clique em "Ver assinado" para abrir o PDF.',
    ],
    notes: [
      'O PDF traz o título, o texto, o protocolo, nome, CPF, cargo, setor, unidade, data e o lugar da assinatura.',
      'Se a pessoa tem e-mail da empresa no cadastro do RH, o código para assinar e a cópia assinada vão para ele.',
      'Quem não tem e-mail da empresa baixa a cópia na própria página, em "Baixar o termo assinado".',
      '"Falta assinar": respondeu, mas não terminou. Ela abre o mesmo link e toca em "Continuar para assinar".',
      '"Recusado": não quis assinar. Se mudar de ideia, abre o link e faz de novo enquanto o formulário está aberto.',
      'Se basta a pessoa marcar que leu, use o termo "li e concordo". Ele não gera PDF assinado.',
    ],
    limits: [
      'O texto vai até 20.000 letras e não aceita imagem, tabela nem arquivo pronto.',
      'Não dá para pôr campos que mudam por pessoa no texto. Os dados dela entram sozinhos no fim.',
      'Só a pessoa assina: não há assinatura de representante da empresa.',
      'O termo com assinatura não tem perguntas.',
      'Não dá para baixar todos os PDFs de uma vez: abra um por um.',
      'Depois da primeira resposta, o texto não muda mais.',
    ],
    questions: [
      {
        question: 'Qual a diferença para o contrato para colaboradores?',
        answer:
          'No formulário, você manda um link só e cada pessoa assina quando abre. O contrato para colaboradores sai por ' +
          'e-mail para cada um, é assinado antes pelo representante da empresa e só o administrador cria.',
      },
    ],
    link: { label: 'Criar formulário', to: '/formularios/novo' },
  },
  {
    id: 'codigo-por-email-formulario',
    title: 'Pedir um código por e-mail no formulário ou termo',
    area: 'FORMULARIOS',
    audience: 'Quem tem o perfil "Criador de formulários" e administradores.',
    profiles: ['CRIADOR_FORMULARIOS'],
    summary:
      'Em "Confirmação por e-mail", ligue o pedido de um código no e-mail pessoal. Ele ajuda a mostrar que quem ' +
      'respondeu é a própria pessoa.',
    keywords: ['segurança', 'e-mail pessoal', 'Sólides', '6 dígitos', 'não é meu e-mail', 'e-mail informado'],
    steps: [
      'Ao criar ou editar o formulário, vá até "Confirmação por e-mail".',
      'Marque "Pedir um código no e-mail pessoal depois do CPF e da data de nascimento".',
      'Clique em "Criar formulário" ou "Salvar alterações".',
      'Nas respostas, veja embaixo do nome para qual e-mail o código foi.',
    ],
    notes: [
      'Nos termos, a opção já vem ligada. É melhor deixar assim.',
      'O código vai para o e-mail pessoal do Sólides, que aparece escondido em parte para a pessoa.',
      'Se o e-mail não é dela ou não existe no cadastro, a pessoa informa outro e recebe o código nele.',
      'Nesse caso, a resposta fica marcada como "e-mail informado pela pessoa, não confirmado pelo RH" e o e-mail do ' +
        'cadastro, se houver, recebe um aviso.',
      'Depois de responder, a pessoa recebe um e-mail com o protocolo e a orientação de avisar o DP se não foi ela.',
      'A mudança vale para as próximas respostas, mesmo que o formulário já tenha algumas.',
    ],
    limits: [
      'O código vale por 10 minutos. Para pedir outro, é preciso esperar o tempo que a tela mostra.',
      'Quem cria não vê o e-mail inteiro da pessoa.',
      'O código não vai por SMS nem por WhatsApp.',
      'Se o envio de e-mails estiver fora do ar, ninguém recebe o código, e a tela diz isso à pessoa. Um pedido que falhou por isso não gasta o limite dela, até 10 vezes em 15 minutos.',
    ],
    questions: [
      {
        question: 'A resposta está marcada com e-mail informado pela pessoa. Preciso fazer algo?',
        answer:
          'Confira com a pessoa se foi ela mesma e peça ao DP para corrigir o e-mail no cadastro. A resposta já está gravada.',
      },
      {
        question: 'A pessoa diz que o código não chega. O que ela faz?',
        answer:
          'Se a tela diz que o RevSign não está conseguindo enviar e-mails, é só tentar mais tarde. Senão, peça para olhar o spam e tocar em "Reenviar o código". Se o e-mail mostrado não é dela, use "Usar outro e-mail".',
      },
    ],
    link: { label: 'Abrir Formulários', to: '/formularios' },
  },

  // -------------------------------------------------------------------- ADMIN
  {
    id: 'admin-pessoas',
    title: 'Encontrar uma pessoa e mudar a revenda, o time e o papel',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Em "Admin", abra "Pessoas", busque a pessoa e clique em "Editar". Ali ficam as unidades, o time e o papel dela.',
    keywords: ['mudar de setor', 'trocar de time', 'gerente', 'membro', 'unidade principal', 'transferência', 'acesso'],
    steps: [
      'No menu lateral, abra "Admin" e depois "Pessoas".',
      'Busque por nome ou e-mail, ou use a unidade e os filtros.',
      'Na linha da pessoa, clique em "Editar".',
      'Em "Unidades", marque as revendas dela.',
      'Escolha a "Unidade principal" e o "Time".',
      'Escolha o papel: "Membro" ou "Gerente".',
      'Clique em "Salvar".',
    ],
    notes: [
      'Membro vê só o que enviou ou recebeu. Gerente vê todos os documentos do time.',
      'Para mudar só o time, escolha direto na linha: grava na hora. Quem era Gerente entra como Membro no time novo.',
      'Ao trocar de time, os documentos que a pessoa enviou vão junto, dentro de cada unidade.',
      'Se a pessoa já enviou notas por outra unidade, a tela pergunta se as notas vão para a unidade principal nova.',
      'Filtros úteis: "Sem unidade", "Sem time", "Diferenças com o RH" e "Revisar papel".',
      '"Usar o do RH", na linha, põe a pessoa na unidade do cadastro do RH e grava. Dentro de "Editar", só preenche: ' +
        'falta salvar. Não aparece para quem já escolheu a própria unidade.',
    ],
    limits: [
      'Cada pessoa fica num time só, o mesmo em todas as unidades dela.',
      'Só aparece quem já tem conta no RevSign.',
      'Quem criou uma unidade não pode ser tirado dela.',
      'Tirar alguém de uma unidade tira o acesso pelos times de lá. Os documentos que a pessoa enviou continuam no nome dela.',
      'Ninguém sai sozinho de uma unidade. Só o administrador do sistema tira.',
    ],
    questions: [
      {
        question: 'Como faço um chefe ver os documentos do setor inteiro?',
        answer: 'Em "Pessoas", clique em "Editar" na pessoa, escolha o papel "Gerente" no time e clique em "Salvar".',
      },
      {
        question: 'A pessoa mudou de revenda. O que eu mudo?',
        answer:
          'Em "Editar", marque a unidade nova, escolha-a em "Unidade principal" e desmarque a antiga se ela não ' +
          'trabalha mais lá.',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-perfis',
    title: 'Dar os perfis Financeiro, Contabilidade e Criador de formulários',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Os perfis ficam em "Pessoas", no botão "Editar" de cada pessoa. Financeiro e Contabilidade também precisam das ' +
      'unidades das notas que a pessoa acompanha.',
    keywords: ['permissão', 'liberar acesso', 'aprovar nota', 'página Perfis', 'notas que acompanha', 'forms'],
    steps: [
      'Abra "Admin", depois "Pessoas", e busque a pessoa.',
      'Clique em "Editar" e vá até "Perfis".',
      'Ligue "Financeiro" ou "Contabilidade", se for o caso.',
      'Em "Notas fiscais que acompanha", marque as unidades ou "Todas".',
      'Clique em "Salvar" para gravar esses dois perfis.',
      'Para formulários, ligue "Criador de formulários". Esse vale na hora, sem salvar.',
    ],
    notes: [
      'O Financeiro confere, corrige, aprova e cancela notas. A Contabilidade só consulta.',
      'O Criador de formulários cria formulários e vê os dele e os que um time dele acompanha. O administrador já vê todos.',
      'O filtro "Financeiro e Contabilidade" mostra quem tem esses dois perfis e as unidades de cada um.',
      'A antiga página de perfis só leva para "Pessoas".',
    ],
    limits: [
      'O perfil é dado a cada pessoa. Não dá para dar um perfil a um time inteiro.',
      'Estar no time Financeiro ou Contabilidade não dá o perfil.',
      'Sem unidades marcadas em "Notas fiscais que acompanha", a pessoa não vê as notas para conferir.',
    ],
    questions: [
      {
        question: 'A pessoa é do Financeiro e não vê nenhuma nota. Por quê?',
        answer:
          'Confira em "Editar" se o perfil "Financeiro" está ligado e se há unidades marcadas em "Notas fiscais que ' +
          'acompanha".',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-contas-sem-confirmar',
    title: 'Ajudar quem não confirmou a conta',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Em "Pessoas", o quadro "Contas sem confirmar" mostra quem criou a conta e não abriu o link do e-mail. Dali você ' +
      'manda o e-mail de novo.',
    keywords: [
      'e-mail de confirmação',
      'não recebeu',
      'cadastro',
      'ativar conta',
      'spam',
      'reenviar',
      'não consegue entrar',
    ],
    steps: [
      'Abra "Admin" e depois "Pessoas".',
      'No quadro "Contas sem confirmar", clique em "Ver contas".',
      'Na linha da pessoa, clique em "Reenviar".',
      'Para mandar a todos, clique em "Reenviar para todos" e confirme.',
      'Peça para a pessoa olhar também a caixa de spam.',
    ],
    notes: [
      'O link do e-mail vale 24 horas.',
      'O reenvio para todos sai aos poucos, e o quadro mostra o andamento.',
      'O filtro "Confirmação falhou" mostra os e-mails que o servidor não aceitou. O RevSign tenta de novo sozinho.',
      'A própria pessoa também pode se cadastrar de novo com o mesmo e-mail para receber outro link.',
    ],
    limits: [
      'É preciso esperar 2 minutos entre um e-mail e outro para a mesma pessoa.',
      '"Enviado" quer dizer que o servidor de e-mail aceitou. Não garante que chegou na caixa de entrada.',
      'O quadro some quando não há ninguém para confirmar.',
    ],
    questions: [
      {
        question: 'A pessoa confirmou o e-mail e continua sem time. O que faço?',
        answer:
          'Use o filtro "Confirmado, sem unidade ou time". Ela escolhe ao entrar, na tela "Suas unidades", ou você ' +
          'escolhe por ela na linha.',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-email-mudou-de-dono',
    title: 'Marcar que um e-mail mudou de dono',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Quando um e-mail da empresa passa para outra pessoa, marque "E-mail mudou de dono". Quem entrar depois confirma ' +
      'os próprios dados e a conta passa para o nome dela.',
    keywords: [
      'e-mail reaproveitado',
      'nome errado na conta',
      'substituição',
      'saiu da empresa',
      'CPF da pessoa antiga',
      'assinou com o nome de outra pessoa',
      'duas contas',
      'trocar o e-mail da pessoa',
    ],
    steps: [
      'Abra "Admin" e depois "Pessoas", e busque pelo e-mail.',
      'Clique em "Editar".',
      'Em "E-mail mudou de dono?", clique em "E-mail mudou de dono".',
      'Leia o que vai acontecer. Se a pessoa já tem outro e-mail no RevSign ou no RH, busque o nome dela em "Quem usa este e-mail agora?" e escolha.',
      'Clique em "Marcar".',
      'Avise a pessoa nova para criar uma senha em "Esqueci minha senha".',
      'Confira os perfis e as permissões da conta e tire o que ela não deve ter.',
    ],
    notes: [
      'A senha antiga deixa de valer e quem estava na conta sai.',
      'Documentos ainda não assinados voltam a pedir o CPF. Os já assinados não mudam.',
      'O filtro "Aguardando confirmar" mostra as contas marcadas.',
      'Se você escolheu a pessoa, só ela consegue confirmar. O CPF dela sai do e-mail antigo e passa para este.',
      'Quando a pessoa escolhida confirma, os documentos deste e-mail que tinham sido bloqueados por conflito de CPF voltam a abrir.',
      'A conta antiga dessa pessoa continua ativa, e a rotina do RH não a desativa mais. Se não for usada, desative em "Admin", "Usuários".',
      'O autenticador, as chaves de acesso e as ligações da conta com outros sistemas também são apagados.',
      'Marcou por engano? Clique em "Desfazer". O CPF será pedido de novo no próximo documento, e a senha antiga não volta.',
    ],
    limits: [
      'Não vale para conta de administrador nem para e-mail de fora da empresa. Nesses casos, o botão não aparece.',
      'Os documentos já enviados para esse e-mail continuam na conta, e a pessoa nova consegue ver.',
      'Os perfis "Financeiro", "Contabilidade" e "Criador de formulários" não saem sozinhos. Só "Usar a IA de ajuda" sai.',
    ],
    questions: [
      {
        question: 'A conta mostra o nome de quem saiu da empresa. Como corrijo?',
        answer: 'Marque "E-mail mudou de dono". O nome muda quando a pessoa nova entrar e confirmar os dados dela.',
      },
      {
        question: 'Alguém assinou e saiu o nome de outra pessoa. Por quê?',
        answer:
          'Antes da v.73, o RevSign confiava no e-mail da ficha do RH, e a ficha podia ser de quem usava a caixa antes. ' +
          'Agora ele só reconhece quem já confirmou CPF e data de nascimento. O documento já assinado não muda: se precisar, envie de novo.',
      },
      {
        question: 'A pessoa já tem conta com outro e-mail e agora vai usar este. O que faço?',
        answer:
          'Marque "E-mail mudou de dono" na conta do e-mail que ela vai usar e escolha a pessoa em "Quem usa este e-mail ' +
          'agora?". Peça também ao DP para corrigir o e-mail no Sólides.',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-desativar-reativar-conta',
    title: 'Desativar, reativar ou manter uma conta ativa',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Toda noite, o RevSign desativa as contas de quem foi desligado no RH. Em "Usuários", você reativa uma conta, ' +
      'desativa à mão ou zera o autenticador.',
    keywords: [
      'demitido',
      'desligado',
      'folha',
      'bloquear acesso',
      'voltou para a empresa',
      '2FA',
      'trocou de celular',
    ],
    steps: [
      'Abra "Admin" e depois "Usuários".',
      'Clique em "Inativados pela folha" para ver quem a rotina desativou.',
      'Clique em "Reativar" para liberar a conta.',
      'Para desativar à mão, busque a pessoa, clique em "Editar" e use "Desativar Conta".',
      'Para quem perdeu o app autenticador, abra a pessoa e use "Zerar autenticador".',
    ],
    notes: [
      'Com "Reativar", a conta fica marcada como "Mantido ativo pelo TI", e a rotina da noite não a desativa de novo.',
      'Para liberar uma conta que você desativou à mão, abra a pessoa e use "Ativar Conta". Se ela está desligada no RH, ' +
        'ligue também "Mantido ativo pelo TI".',
      'Desligue "Mantido ativo pelo TI" na página da pessoa quando ela deve voltar a seguir o RH.',
      'A conta desativada não é apagada. Os documentos enviados continuam no time.',
      'Para desativar ou zerar o autenticador, a tela pede o e-mail da pessoa como confirmação.',
      'Sem o autenticador, a pessoa volta a usar o código por e-mail para assinar.',
    ],
    limits: [
      'A rotina da noite não desativa administradores nem contas sem CPF ligado.',
      'Se o cadastro do RH não responde naquela noite, ninguém é desativado.',
      'Documentos que a pessoa desativada enviou e que ainda esperam assinatura ficam parados.',
      'As ligações da conta com outros sistemas não voltam sozinhas ao reativar.',
    ],
    questions: [
      {
        question: 'A pessoa saiu e tem documentos esperando assinatura. O que faço?',
        answer:
          'Reative a conta, termine ou cancele os documentos e depois desative à mão. Ela fica marcada como "Mantido ' +
          'ativo pelo TI" até você desligar a marca.',
      },
      {
        question: 'A conta foi desativada por engano. Como volto?',
        answer: 'Em "Usuários", clique em "Inativados pela folha" e depois em "Reativar" na linha da pessoa.',
      },
    ],
    link: { label: 'Abrir Usuários', to: '/admin/users' },
  },
  {
    id: 'admin-base-do-rh',
    title: 'Atualizar a base do RH e ver os e-mails pessoais informados',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'O RevSign copia o cadastro do Sólides a cada hora. Em "Pessoas", o botão "Atualizar agora" busca os dados na hora.',
    keywords: ['Sólides', 'sincronizar', 'recém-contratado', 'admissão', 'CPF não encontrado', 'e-mail pessoal'],
    steps: [
      'Abra "Admin" e depois "Pessoas".',
      'No quadro "Base do RH: Sólides", veja a data da última atualização.',
      'Clique em "Atualizar agora" e espere terminar.',
      'Para ver quem usou outro e-mail num termo, vá a "E-mails pessoais informados" e clique em "Ver a lista".',
      'Clique em "Baixar CSV" se quiser levar essa lista para corrigir o Sólides.',
    ],
    notes: [
      'Se uma atualização falha, o quadro mostra o motivo e continua valendo a cópia anterior.',
      'É esse cadastro que confere CPF e data de nascimento no RevSign.',
    ],
    limits: [
      'O RevSign só lê o Sólides. Nome, nascimento, setor, centro de custo (o departamento) ou e-mail errado se corrige lá.',
      'Só roda uma atualização por vez.',
    ],
    questions: [
      {
        question: 'Contratamos alguém hoje e o CPF não é reconhecido. O que faço?',
        answer:
          'Confira se a pessoa já está no Sólides com o CPF e a data de nascimento certos. Depois clique em "Atualizar ' +
          'agora" e peça para ela tentar de novo.',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-unidades-e-times',
    title: 'Organizar as unidades e os times',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Em "Unidades e times" ficam as revendas e a lista de times padrão, a mesma em todas. Para mexer nas pessoas, use ' +
      '"Pessoas".',
    keywords: ['criar time', 'nova revenda', 'filial', 'setor', 'renomear', 'juntar times', 'time antigo'],
    steps: [
      'Abra "Admin" e depois "Unidades e times".',
      'Em "Times padrão", use "Adicionar time" para criar um time em todas as unidades.',
      'Use os botões ao lado do nome para renomear ou remover um time em todas.',
      'Para abrir outra revenda, clique em "Nova unidade", dê o nome e escolha a "Unidade no RH".',
      'Para ligar uma unidade ao cadastro do RH, abra a unidade e clique em "Trocar" ao lado de "Unidade no RH".',
      'Para acabar com um time antigo, abra a unidade e use "Juntar em…" para levar tudo a um time padrão.',
    ],
    notes: [
      'Uma unidade nova já nasce com os times padrão.',
      'A "Unidade no RH" é o que faz o RH sugerir a unidade certa de cada pessoa.',
      'Na página da unidade, "Ver as pessoas de" leva à lista de pessoas dela.',
      'Renomear a unidade muda só o nome. A "Unidade no RH" continua a mesma.',
    ],
    limits: [
      'Não dá para criar um time padrão só numa unidade: ele vale para todas.',
      'Só dá para remover um time vazio em todas as unidades: sem pessoas, documentos, pastas nem ligações com outros ' +
        'sistemas.',
      'Remover um time não tem volta. A lista precisa ter pelo menos um time padrão.',
      'Não há botão para excluir uma unidade.',
      'Duas unidades não podem usar a mesma "Unidade no RH".',
      'Só o administrador do sistema cria, renomeia ou remove times das unidades.',
    ],
    questions: [
      {
        question: 'Um gerente pode criar um time ou incluir pessoas nele?',
        answer: 'Não. Nas unidades, só o administrador do sistema muda times, membros e papéis.',
      },
    ],
    link: { label: 'Abrir Unidades e times', to: '/admin/unidades' },
  },
  {
    id: 'admin-documentos',
    title: 'Ver a lista de todos os documentos',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Em "Admin", a página "Documentos" mostra os documentos de todas as revendas, com a situação, quem já assinou e ' +
      'quem falta.',
    keywords: ['achar documento', 'procurar', 'todas as revendas', 'planilha', 'CSV', 'quem enviou', 'relatório'],
    steps: [
      'Abra "Admin" e depois "Documentos".',
      'Busque pelo título, ou pelo nome ou e-mail de quem enviou ou assina.',
      'Use os filtros "Período", "Revenda", "Time", "Situação" e "Tipo".',
      'Clique no documento para ver os destinatários e o andamento.',
      'Clique em "Baixar a lista" para abrir no Excel. A planilha segue os filtros.',
    ],
    notes: [
      'Rascunhos e excluídos só aparecem quando você escolhe em "Situação".',
      'A situação "Assinado e excluído (antes da trava)" mostra os documentos assinados que alguém excluiu antes de o ' +
        'RevSign passar a impedir. É só consulta.',
      'O que uma pessoa arquiva continua nesta lista: arquivar vale só para a lista dela.',
      'Os tipos são "Nota fiscal", "Apenas assinar", "Contrato para colaboradores", "Patrimônio" e "Termo de ' +
        'formulário".',
      'O filtro "Revenda" usa a unidade por onde o documento foi enviado.',
      'A primeira página se atualiza sozinha.',
    ],
    limits: [
      'Ver a lista não dá direito de abrir o PDF: isso depende da permissão "Ver o conteúdo de todos os documentos".',
      'Não dá para restaurar documento excluído por aqui.',
      'A planilha traz até 10.000 documentos. Se precisar de mais, baixe por período.',
      'Documento comum não muda de unidade. Só a nota fiscal tem "Mudar de unidade", na página dela.',
    ],
    questions: [
      {
        question: 'Vejo o documento na lista, mas não consigo abrir o PDF. Por quê?',
        answer: 'O conteúdo só abre para quem tem a permissão "Ver o conteúdo de todos os documentos".',
      },
    ],
    link: { label: 'Abrir Documentos do Admin', to: '/admin/documents' },
  },
  {
    id: 'admin-conteudo-dos-documentos',
    title: 'Dar a permissão de ver o conteúdo e conferir os acessos',
    area: 'ADMIN',
    audience: 'Administradores que são donos da permissão de ver o conteúdo.',
    adminOnly: true,
    summary:
      'Só os donos da permissão podem dá-la a outro administrador, em "Pessoas". Quem abriu cada documento fica em ' +
      '"Acessos ao conteúdo".',
    keywords: ['ver PDF', 'sigilo', 'privacidade', 'auditoria', 'quem abriu', 'LGPD', 'registro'],
    steps: [
      'Abra "Admin" e depois "Pessoas", e busque o administrador.',
      'Clique em "Editar" e ligue "Ver o conteúdo de todos os documentos". Vale na hora.',
      'Para abrir um PDF com a permissão, vá a "Documentos" no "Admin", abra o documento e use "Ver o PDF" ou "Baixar".',
      'Para conferir quem abriu, vá a "Acessos ao conteúdo" no "Admin".',
      'Use o filtro "Pessoa" para ver uma pessoa só.',
    ],
    notes: [
      'Com a permissão, o documento abre só para leitura.',
      'Cada abertura e cada download ficam registrados, com data, pessoa, documento e endereço de rede.',
      'A permissão não vence sozinha. Ela vale até um dono desligar ou a pessoa deixar de ser administradora.',
      'Sem a permissão, o administrador continua abrindo as notas fiscais, os contratos para colaboradores, o que enviou, ' +
        'o que recebeu e o que o papel dele no time mostra.',
      '"Acessos ao conteúdo" também mostra quem deu ou tirou a permissão e as trocas de e-mail feitas por administrador.',
      'As aberturas de contratos, termos de equipamento e termos de formulários assinados também ficam lá.',
    ],
    limits: [
      'Só outro administrador do sistema pode receber a permissão.',
      'Quem não é dono não vê a página "Acessos ao conteúdo" nem a chave da permissão.',
      'A permissão dos donos não muda pela tela.',
      'O registro não pode ser apagado nem alterado pela tela.',
    ],
    questions: [
      {
        question: 'Sou administrador e não vejo "Acessos ao conteúdo". Está certo?',
        answer: 'Sim. A página só aparece para os donos da permissão de ver o conteúdo.',
      },
    ],
    link: { label: 'Abrir Pessoas', to: '/admin/pessoas' },
  },
  {
    id: 'admin-farol-mensal',
    title: 'Ver o farol mensal',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'O "Farol mensal" resume o mês: pessoas que entraram, documentos, notas fiscais, erros e as unidades que mais ' +
      'usaram, comparado com o mês anterior.',
    keywords: ['relatório', 'indicadores', 'números do mês', 'uso', 'dashboard', 'ranking', 'estatística'],
    steps: [
      'Abra "Admin" e depois "Farol mensal".',
      'Escolha o "Mês" e a "Unidade".',
      'Clique em "Ver a lista", quando aparecer, para abrir os itens daquele número.',
      'Use "Baixar planilha (.csv)" para abrir no Excel ou "Imprimir / PDF" para imprimir.',
    ],
    notes: [
      'O mês atual aparece como parcial e muda a cada abertura.',
      'No dia 1, às 6 horas, os números do mês que fechou ficam gravados.',
      '"Recalcular" conta de novo e grava os números de um mês fechado, no lugar dos anteriores. Vale só para o mês e a ' +
        'unidade escolhidos.',
    ],
    limits: [
      'O farol só mostra contagens e nomes de unidades e times, nunca de pessoas.',
      'A lista vai até 24 meses.',
      'Não dá para recalcular o mês atual, que já é contado na hora.',
    ],
    questions: [
      {
        question: 'Por que o número do mês passado não mudou depois que aprovei uma nota antiga?',
        answer:
          'Os números do mês fechado ficam gravados. A nota conta no mês em que foi aprovada, não no mês em que foi ' +
          'enviada.',
      },
    ],
    link: { label: 'Abrir Farol mensal', to: '/admin/farol-mensal' },
  },
  {
    id: 'admin-verificacoes',
    title: 'Desbloquear um link de assinatura',
    area: 'ADMIN',
    audience: 'Só administradores do sistema.',
    adminOnly: true,
    summary:
      'Quem erra muitas vezes o CPF, a data ou o código fica com o link bloqueado. Em "Verificações", clique em ' +
      '"Desbloquear" para a pessoa tentar de novo.',
    keywords: ['errou o CPF', 'link bloqueado', 'travou', 'código errado', 'vínculo de e-mail', 'liberar assinatura'],
    steps: [
      'Confirme com a pessoa que foi ela mesma quem tentou assinar.',
      'Abra "Admin" e depois "Verificações".',
      'Em "Links bloqueados", ache o documento e o e-mail da pessoa e veja o motivo.',
      'Clique em "Desbloquear".',
      'Peça para ela abrir o mesmo link e confirmar os dados com calma.',
    ],
    notes: [
      'Os motivos são "Excesso de tentativas", "Excesso de códigos errados" e "CPF ligado a outro e-mail".',
      'Se o CPF está ligado a outro e-mail, a tela mostra qual é. Se esse vínculo está errado, busque o e-mail em ' +
        '"Vínculos de e-mail", clique em "Remover vínculo" e depois desbloqueie.',
      'O desbloqueio fica no histórico do documento.',
      'Se a data de nascimento está errada no cadastro, corrija primeiro no Sólides.',
    ],
    limits: [
      'Desbloquear não pula a conferência: a pessoa ainda confirma os dados.',
      'O bloqueio não sai sozinho. Só o administrador libera.',
      'Remover um vínculo faz a pessoa confirmar CPF e data de nascimento de novo em documentos novos.',
      'Esta página cuida dos links de assinatura, não da entrada nos formulários.',
    ],
    questions: [
      {
        question: 'A pessoa errou o CPF e o link travou. O que eu faço?',
        answer: 'Abra "Verificações" no "Admin", ache o link em "Links bloqueados" e clique em "Desbloquear".',
      },
    ],
    link: { label: 'Abrir Verificações', to: '/admin/revalle-verificacoes' },
  },
];
