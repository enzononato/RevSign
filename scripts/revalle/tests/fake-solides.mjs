// Servidor FALSO da API do Sólides Gestão para os testes do RevSign (v.55). Node puro, sem dependências.
//
// Por que existe: a base do RH vem da API do Sólides, com dados pessoais de verdade. Os testes de integração nunca usam o
// token real: este servidor fica na FRONTEIRA DE REDE, no lugar do Sólides, e responde no mesmo formato de
// `GET /colaboradores` (uma página por vez; página vazia = fim). O app não sabe que é falso: só muda
// `NEXT_PRIVATE_REVALLE_SOLIDES_URL`. Pessoas e CPFs fictícios. Ver CHANGES.md, checklist "Base do RH pelo Sólides".
//
// Rotas:
//   GET  /pt-BR/api/v1/colaboradores?page=N&page_size=M   a lista programada, fatiada em páginas
//   POST /__program { mode?, people? }
//        modos: ok | empty (lista vazia) | unauthorized (HTTP 401) | error (HTTP 500)
//        `people`: a lista inteira que a API devolve (no formato do Sólides); sem a chave, fica a que estava
//   POST /__reset                                          volta ao modo ok, à lista padrão e apaga as chamadas
//   GET  /__calls                                          chamadas recebidas: página, tamanho e se o token bateu (nunca o token)
//   GET  /__health
//
// Uso: node scripts/revalle/tests/fake-solides.mjs   (porta: FAKE_SOLIDES_PORT, padrão 8798)
// Token esperado no cabeçalho `Authorization: Token token=<token>`: FAKE_SOLIDES_TOKEN (padrão fake-solides-token);
// outro token recebe 401.

import { createServer } from 'node:http';

const PORT = Number(process.env.FAKE_SOLIDES_PORT ?? 8798);
const TOKEN = process.env.FAKE_SOLIDES_TOKEN ?? 'fake-solides-token';
const LIST_PATH = '/pt-BR/api/v1/colaboradores';
const MODES = new Set(['ok', 'empty', 'unauthorized', 'error']);

// Lista padrão (fictícia). Os testes trocam por /__program quando precisam de outra.
const DEFAULT_PEOPLE = [
  {
    id: 9001,
    name: 'Sólides Ativa Teste',
    idNumber: '901.234.567-70',
    birthDate: '14/05/1992',
    email: 'solides.ativa.pessoal@gmail.com',
    active: true,
    dateAdmission: '01/02/2020',
    dateDismissal: null,
    registration: 'S9001',
    unity: { id: 1, name: 'Juazeiro' },
    department: { id: 11, name: '[JUAZEIRO] - Entrega' },
    position: { id: 21, name: 'Motorista' },
  },
  {
    id: 9002,
    name: 'Sólides Empresa Teste',
    idNumber: '90234567856',
    birthDate: '22/08/1988',
    email: 'solides.empresa.teste@revalle.com.br',
    active: true,
    dateAdmission: '10/03/2019',
    dateDismissal: null,
    registration: 'S9002',
    unity: { id: 2, name: 'Senhor do Bonfim' },
    department: { id: 12, name: '[BONFIM] - Marketing e Cultura' },
    position: { id: 22, name: 'Analista' },
  },
  {
    id: 9003,
    name: 'Sólides Desligada Teste',
    idNumber: '90345678931',
    birthDate: '03/12/1985',
    email: null,
    active: false,
    dateAdmission: '05/05/2015',
    dateDismissal: '30/06/2024',
    registration: 'S9003',
    unity: { id: 1, name: 'Juazeiro' },
    department: { id: 13, name: '[JUAZEIRO] - Armazém' },
    position: { id: 23, name: 'Conferente' },
  },
  // Recontratada: o registro antigo (desligado) e o novo (ativo) com o mesmo CPF viram uma pessoa ativa.
  {
    id: 9004,
    name: 'Sólides Recontratada Teste',
    idNumber: '90456789189',
    birthDate: '09/09/1990',
    email: null,
    active: false,
    dateAdmission: '01/01/2018',
    dateDismissal: '31/12/2021',
    registration: 'S9004-A',
    unity: { id: 3, name: 'Pernambuco' },
    department: { id: 14, name: '[PETROLINA] - Vendas' },
    position: { id: 24, name: 'Vendedora' },
  },
  {
    id: 9005,
    name: 'Sólides Recontratada Teste',
    idNumber: '90456789189',
    birthDate: '09/09/1990',
    email: null,
    active: true,
    dateAdmission: '01/03/2023',
    dateDismissal: null,
    registration: 'S9004-B',
    unity: { id: 3, name: 'Pernambuco' },
    department: { id: 14, name: '[PETROLINA] - Vendas' },
    position: { id: 24, name: 'Vendedora' },
  },
  // CPF inválido: fica de fora da cópia (conta em "ignorados").
  {
    id: 9006,
    name: 'Registro Sem CPF Válido',
    idNumber: '12345678900',
    birthDate: '01/01/1990',
    email: null,
    active: true,
    unity: { id: 1, name: 'Juazeiro' },
  },
];

let mode = 'ok';
let people = structuredClone(DEFAULT_PEOPLE);
let calls = [];

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};

const readJson = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';

    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
  });

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (req.method === 'GET' && url.pathname === '/__health') {
    return send(res, 200, { ok: true });
  }

  if (req.method === 'GET' && url.pathname === '/__calls') {
    return send(res, 200, calls);
  }

  if (req.method === 'POST' && url.pathname === '/__reset') {
    mode = 'ok';
    people = structuredClone(DEFAULT_PEOPLE);
    calls = [];

    return send(res, 200, { ok: true });
  }

  if (req.method === 'POST' && url.pathname === '/__program') {
    let body;

    try {
      body = await readJson(req);
    } catch {
      return send(res, 400, { error: 'json inválido' });
    }

    if (body.mode !== undefined && !MODES.has(body.mode)) {
      return send(res, 400, { error: `modo desconhecido: ${body.mode}` });
    }

    if (body.people !== undefined && !Array.isArray(body.people)) {
      return send(res, 400, { error: 'people precisa ser uma lista' });
    }

    mode = body.mode ?? mode;
    people = body.people ?? people;

    return send(res, 200, { ok: true, mode, count: people.length });
  }

  if (req.method === 'GET' && url.pathname === LIST_PATH) {
    const page = Math.max(1, Number(url.searchParams.get('page') ?? 1) || 1);
    const pageSize = Math.max(1, Number(url.searchParams.get('page_size') ?? 100) || 100);
    const tokenOk = req.headers.authorization === `Token token=${TOKEN}`;

    calls.push({ page, pageSize, status: url.searchParams.get('status'), tokenOk, mode });

    if (!tokenOk || mode === 'unauthorized') {
      return send(res, 401, { error: 'unauthorized' });
    }

    if (mode === 'error') {
      return send(res, 500, { error: 'erro interno' });
    }

    const list = mode === 'empty' ? [] : people;

    return send(res, 200, list.slice((page - 1) * pageSize, page * pageSize));
  }

  return send(res, 404, { error: 'not found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`fake-solides ouvindo na porta ${PORT}`);
});
