import { beforeEach, describe, expect, it, vi } from 'vitest';

// v.63: quem abre e quem muda um formulário. Dono (com o perfil) e admin: tudo. Time que acompanha: só ler, com as
// respostas das revendas onde está no time (opção B). Quem não está no time: 404.

const findUser = vi.fn();
const findForm = vi.fn();
const findTeams = vi.fn();
const findStandardTeams = vi.fn();
const findFormTeam = vi.fn();
const findResponses = vi.fn();
const findRecipients = vi.fn();

vi.mock('@documenso/prisma', () => ({
  prisma: {
    user: { findUnique: findUser },
    revalleForm: { findUnique: findForm },
    team: { findMany: findTeams },
    revalleStandardTeam: { findMany: findStandardTeams },
    revalleFormTeam: { findFirst: findFormTeam },
    revalleFormResponse: { findMany: findResponses },
    recipient: { findMany: findRecipients },
  },
}));

// O "Quem falta" e o e-mail do link não entram aqui (o módulo do e-mail carrega as traduções).
vi.mock('./link-notice', () => ({ loadFormLinkState: vi.fn() }));

const { assertFormAccess, assertFormViewAccess, canSeeForms } = await import('./access');
const { getFormResults } = await import('./results');

const OWNER = 1;
const ADMIN = 2;
const DP_MEMBER = 3;
const STRANGER = 4;

const DP = 'std-dp';
const GENTE = 'std-gente';

const form = {
  id: 'form-1',
  code: 'ABCDEFGHJK',
  kind: 'FORM',
  title: 'Pesquisa',
  questions: [],
  audience: { mode: 'ALL' },
  createdById: OWNER,
  trackingTeams: [{ standardTeamId: DP }],
};

const users: Record<number, { roles: string[]; creator: boolean }> = {
  [OWNER]: { roles: ['USER'], creator: true },
  [ADMIN]: { roles: ['USER', 'ADMIN'], creator: false },
  [DP_MEMBER]: { roles: ['USER'], creator: false },
  [STRANGER]: { roles: ['USER'], creator: true },
};

// O DP_MEMBER está no "Departamento Pessoal" de Alagoinhas e na "Gente" de Serrinha; o STRANGER, só na "Gente".
const teamsOf: Record<number, Array<{ name: string; url: string; organisation: { name: string } }>> = {
  [DP_MEMBER]: [
    { name: 'Departamento Pessoal', url: 'dp-alagoinhas', organisation: { name: 'Alagoinhas' } },
    { name: 'Gente', url: 'gente-serrinha', organisation: { name: 'Serrinha' } },
    { name: 'Contratos para colaboradores', url: 'contratos-colab-3', organisation: { name: 'Juazeiro' } },
  ],
  [STRANGER]: [{ name: 'Gente', url: 'gente-juazeiro', organisation: { name: 'Juazeiro' } }],
};

const response = (id: string, unit: string | null) => ({
  id,
  protocol: `F-${id}`,
  name: `Pessoa ${id}`,
  cpf: '39053344705',
  position: 'Auxiliar',
  sector: 'Distribuição',
  unit,
  createdAt: new Date('2026-12-24T12:00:00Z'),
  answers: {},
  recipientId: null,
  codeEmail: null,
  codeEmailSource: null,
});

beforeEach(() => {
  vi.clearAllMocks();

  findUser.mockImplementation(async ({ where }: { where: { id: number } }) => {
    const user = users[where.id];

    return user
      ? { roles: user.roles, disabled: false, revalleFormCreator: user.creator ? { userId: where.id } : null }
      : null;
  });
  findForm.mockResolvedValue(form);
  findTeams.mockImplementation(
    async ({
      where,
    }: {
      where: {
        teamGroups: {
          some: {
            organisationGroup: { organisationGroupMembers: { some: { organisationMember: { userId: number } } } };
          };
        };
      };
    }) =>
      teamsOf[where.teamGroups.some.organisationGroup.organisationGroupMembers.some.organisationMember.userId] ?? [],
  );
  findStandardTeams.mockImplementation(async ({ where }: { where: { nameKey: { in: string[] } } }) =>
    [
      { id: DP, nameKey: 'departamento pessoal' },
      { id: GENTE, nameKey: 'gente' },
    ].filter((team) => where.nameKey.in.includes(team.nameKey)),
  );
  findFormTeam.mockImplementation(async ({ where }: { where: { standardTeamId: { in: string[] } } }) =>
    where.standardTeamId.in.includes(DP) ? { formId: form.id } : null,
  );
  findResponses.mockResolvedValue([
    response('al', 'Alagoinhas'),
    response('se', 'Serrinha'),
    response('jz', 'Juazeiro'),
    response('sem', null),
  ]);
  findRecipients.mockResolvedValue([]);
});

const status = async (promise: Promise<unknown>) => {
  try {
    await promise;

    return 200;
  } catch (error) {
    return (error as { statusCode?: number }).statusCode ?? 500;
  }
};

describe('v.63: acesso ao formulário', () => {
  it('o dono (com o perfil) lê e muda, sem consultar times', async () => {
    expect(await assertFormViewAccess(OWNER, form.id)).toMatchObject({ access: 'OWNER', scope: { all: true } });
    expect(await status(assertFormAccess(OWNER, form.id))).toBe(200);
    expect(findTeams).not.toHaveBeenCalled();
  });

  it('o admin lê e muda tudo', async () => {
    expect(await assertFormViewAccess(ADMIN, form.id)).toMatchObject({ access: 'ADMIN', scope: { all: true } });
    expect(await status(assertFormAccess(ADMIN, form.id))).toBe(200);
  });

  it('quem está num time que acompanha lê (só as revendas dele nesse time) e não muda (403)', async () => {
    expect(await assertFormViewAccess(DP_MEMBER, form.id)).toMatchObject({
      access: 'TRACKER',
      scope: { all: false, units: ['Alagoinhas'] },
    });
    expect(await status(assertFormAccess(DP_MEMBER, form.id))).toBe(403);
  });

  it('para "está no time" conta só o grupo INTERNAL_TEAM (não o ADMIN/MANAGER da organização)', async () => {
    await assertFormViewAccess(DP_MEMBER, form.id);

    const where = findTeams.mock.calls[0][0].where;

    expect(where.teamGroups.some.organisationGroup.type).toBe('INTERNAL_TEAM');
    expect(where.organisation).toMatchObject({ type: 'ORGANISATION', revalleUnit: { isNot: null } });
  });

  it('quem não está num time do formulário recebe 404 (lendo e mudando), mesmo com o perfil', async () => {
    expect(await status(assertFormViewAccess(STRANGER, form.id))).toBe(404);
    expect(await status(assertFormAccess(STRANGER, form.id))).toBe(404);
  });

  it('o dono sem o perfil deixa de ver (como na v.57)', async () => {
    users[OWNER].creator = false;

    try {
      expect(await status(assertFormViewAccess(OWNER, form.id))).toBe(404);
    } finally {
      users[OWNER].creator = true;
    }
  });

  it('formulário sem times: só dono e admin', async () => {
    findForm.mockResolvedValue({ ...form, trackingTeams: [] });

    expect(await status(assertFormViewAccess(DP_MEMBER, form.id))).toBe(404);
    expect(findTeams).not.toHaveBeenCalled();
  });

  it('a aba aparece para quem acompanha ao menos um formulário', async () => {
    expect(await canSeeForms(DP_MEMBER)).toBe(true);
    expect(await canSeeForms(STRANGER)).toBe(true); // tem o perfil
    users[STRANGER].creator = false;

    try {
      expect(await canSeeForms(STRANGER)).toBe(false);
    } finally {
      users[STRANGER].creator = true;
    }
  });
});

describe('v.63: opção B nas respostas', () => {
  it('quem acompanha vê só as respostas das revendas dele no time (sem revenda ligada fica fora)', async () => {
    const results = await getFormResults({ userId: DP_MEMBER, formId: form.id });

    expect(results.rows.map((row) => row.id)).toEqual(['al']);
    expect(results.total).toBe(1);
    expect(results.facets.units).toEqual(['Alagoinhas']);
  });

  it('o dono e o admin veem todas', async () => {
    expect((await getFormResults({ userId: OWNER, formId: form.id })).total).toBe(4);
    expect((await getFormResults({ userId: ADMIN, formId: form.id })).total).toBe(4);
  });

  it('com os dois times no formulário, as revendas dos dois', async () => {
    findForm.mockResolvedValue({ ...form, trackingTeams: [{ standardTeamId: DP }, { standardTeamId: GENTE }] });

    const results = await getFormResults({ userId: DP_MEMBER, formId: form.id });

    expect(results.rows.map((row) => row.id).sort()).toEqual(['al', 'se']);
  });
});
