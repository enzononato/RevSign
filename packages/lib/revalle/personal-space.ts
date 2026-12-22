import { OrganisationType } from '@prisma/client';

import { isCollaboratorContractTeamUrl } from './collaborator-contract-team';

// REVALLE (v.27): o espaço pessoal fica escondido e travado. O Documenso cria a organização pessoal sozinho e ela não se
// apaga; o que estava nela vai para a unidade. Aqui só as regras puras (sem banco), usadas pelo servidor e pela tela.

export const PERSONAL_SPACE_LOCKED_CODE = 'PERSONAL_SPACE_LOCKED';

/** Texto exato da recusa (tela e API). */
export const PERSONAL_SPACE_LOCKED_MESSAGE = 'O espaço pessoal foi desativado. Use o time da sua unidade.';

/** Tela "Suas unidades": para onde vai a conta da empresa que ainda não escolheu as unidades. */
export const UNIT_CHOICE_PATH = '/suas-unidades';

/** REVALLE (v.52): a tela "Confirme seus dados" (conta marcada em "E-mail mudou de dono"). */
export const OWNER_CHECK_PATH = '/confirme-seus-dados';

/** Criar organização é só do administrador do sistema (texto da recusa). */
export const REVALLE_ORGANISATION_CREATE_ADMIN_ONLY_MESSAGE =
  'Só o administrador do sistema cria organizações. Para um novo time ou unidade, fale com o TI.';

/** Quem não tem time de unidade e não tem mais o que escolher (conta externa, "Meu setor não aparece") só assina. */
export const NO_UNIT_TEAM_PATH = '/inbox';

/**
 * O time está travado? Todo time de organização pessoal, menos o "Contratos para colaboradores" (v.22): ele nasce na
 * organização pessoal do admin, só o admin entra nele e o contrato cria e envia os documentos por lá. Travá-lo pararia o
 * contrato para colaboradores, que esta versão não muda.
 */
export const isLockedPersonalSpaceTeam = ({
  organisationType,
  teamUrl,
}: {
  organisationType: OrganisationType;
  teamUrl: string;
}): boolean => organisationType === OrganisationType.PERSONAL && !isCollaboratorContractTeamUrl(teamUrl);

/**
 * Organizações e times do seletor sem o espaço pessoal. A organização pessoal só continua quando sobra nela um time que
 * não é travado (o "Contratos para colaboradores" do admin).
 */
export const hidePersonalSpace = <O extends { type: OrganisationType; teams: { url: string }[] }>(
  organisations: O[],
): O[] =>
  organisations.flatMap((organisation) => {
    if (organisation.type !== OrganisationType.PERSONAL) {
      return [organisation];
    }

    const teams = organisation.teams.filter(
      (team) => !isLockedPersonalSpaceTeam({ organisationType: organisation.type, teamUrl: team.url }),
    );

    return teams.length > 0 ? [{ ...organisation, teams }] : [];
  });

const ENTITY_SECTIONS = ['documents', 'templates'] as const;

export type PersonalSpaceEntity = { section: (typeof ENTITY_SECTIONS)[number]; id: string };

export type PersonalSpaceRedirectPlan = {
  /** Caminho depois de `/t/<time>` mantido no time da unidade ('' = a página inicial do time). */
  subPath: string;
  /** Mantém a query string (só quando o caminho vai inteiro). */
  keepSearch: boolean;
  /** Documento ou modelo aberto pelo endereço: só vale ir direto a ele se já está no time da unidade. */
  entity: PersonalSpaceEntity | null;
  /** Para onde ir quando o documento ou modelo não está no time da unidade (a lista da seção). */
  fallbackSubPath: string;
};

/**
 * Para onde leva um endereço do espaço pessoal, dentro do time da unidade. As listas de documentos e modelos (e a das
 * pastas) vão com o mesmo caminho; um documento ou modelo vai com o mesmo caminho só se já está no time da unidade
 * (senão, a lista); uma pasta do pessoal, a lista; o resto (configurações, análises), a lista de documentos. Nunca leva
 * a uma página de erro.
 */
export const planPersonalSpaceRedirect = ({
  pathname,
  teamUrl,
}: {
  pathname: string;
  teamUrl: string;
}): PersonalSpaceRedirectPlan => {
  const prefix = `/t/${teamUrl}`;
  const rest = pathname === prefix || pathname.startsWith(`${prefix}/`) ? pathname.slice(prefix.length) : '';
  const segments = rest.split('/').filter(Boolean);

  const documentsOnly: PersonalSpaceRedirectPlan = {
    subPath: '/documents',
    keepSearch: false,
    entity: null,
    fallbackSubPath: '/documents',
  };

  if (segments.length === 0) {
    return { subPath: '', keepSearch: true, entity: null, fallbackSubPath: '/documents' };
  }

  const section = ENTITY_SECTIONS.find((value) => value === segments[0]);

  if (!section) {
    return documentsOnly;
  }

  const sectionPath = `/${section}`;
  const sectionOnly: PersonalSpaceRedirectPlan = {
    subPath: sectionPath,
    keepSearch: false,
    entity: null,
    fallbackSubPath: sectionPath,
  };

  if (segments.length === 1) {
    return { ...sectionOnly, keepSearch: true };
  }

  if (segments[1] === 'folders') {
    return segments.length === 2
      ? { ...sectionOnly, subPath: `${sectionPath}/folders`, keepSearch: true }
      : sectionOnly;
  }

  // Pasta do espaço pessoal (`/f/<pasta>`): a pasta não existe no time da unidade.
  if (segments[1] === 'f') {
    return sectionOnly;
  }

  return {
    subPath: `/${segments.join('/')}`,
    keepSearch: true,
    entity: { section, id: segments[1] },
    fallbackSubPath: sectionPath,
  };
};
