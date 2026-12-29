import { prisma } from '@documenso/prisma';
import { insensitiveEquals } from '../../revalle/insensitive-equals';
import { env } from '../../utils/env';
import { mergeRevalleClaimFlags, REVALLE_CLAIM_LIMITS, revalleEnvelopeItemCount } from './claim-defaults';
import { getContentOwnersProblem } from './content/permission';
import { scheduleEmailProbeAfterBoot } from './email-health/state';
import { backfillLegacyLaunches } from './finance/launch-backfill';
import { checkRevalleGeoIpDatabase } from './geoip';
import { backfillLegacyInvoiceFiles, countInvoicesWithoutFileRows } from './invoice/invoice-files';
import { backfillInvoiceFileUnits } from './invoice/invoice-unit';
import { installEmailSendCounter } from './smtp-budget';
import { hasSolidesCopy, isSolidesConfigured, isSolidesCopyWithoutDepartment, syncSolides } from './solides/sync';

const toFlagsRecord = (flags: unknown): Record<string, unknown> => {
  if (typeof flags === 'object' && flags !== null && !Array.isArray(flags)) {
    return { ...flags };
  }

  return {};
};

const applyFreePlanDefaults = async () => {
  return await prisma.$transaction(async (tx) => {
    const subscriptionClaim = await tx.subscriptionClaim.findUnique({ where: { id: 'free' } });

    if (subscriptionClaim) {
      await tx.subscriptionClaim.update({
        where: { id: 'free' },
        data: {
          ...REVALLE_CLAIM_LIMITS,
          envelopeItemCount: revalleEnvelopeItemCount(subscriptionClaim.envelopeItemCount),
          flags: mergeRevalleClaimFlags(toFlagsRecord(subscriptionClaim.flags)),
        },
      });
    }

    const organisationClaims = await tx.organisationClaim.findMany({
      where: { originalSubscriptionClaimId: 'free' },
    });

    for (const organisationClaim of organisationClaims) {
      await tx.organisationClaim.update({
        where: { id: organisationClaim.id },
        data: {
          ...REVALLE_CLAIM_LIMITS,
          envelopeItemCount: revalleEnvelopeItemCount(organisationClaim.envelopeItemCount),
          flags: mergeRevalleClaimFlags(toFlagsRecord(organisationClaim.flags)),
        },
      });
    }

    return { subscriptionClaimFound: Boolean(subscriptionClaim), organisationClaims: organisationClaims.length };
  });
};

type PromoteResult = 'promoted' | 'unchanged' | 'unverified';

const promoteMainAdmin = async (email: string): Promise<PromoteResult> => {
  // Só contas com e-mail confirmado podem virar ADMIN: evita que alguém registre
  // antes o e-mail do administrador e herde o papel.
  const user = await prisma.user.findFirst({
    where: { email: insensitiveEquals(email), emailVerified: { not: null } },
    select: { id: true },
  });

  if (!user) {
    const unverified = await prisma.user.findFirst({
      where: { email: insensitiveEquals(email) },
      select: { id: true },
    });

    return unverified ? 'unverified' : 'unchanged';
  }

  // Atômico: só acrescenta ADMIN se ainda não existir.
  const { count } = await prisma.user.updateMany({
    where: { id: user.id, NOT: { roles: { has: 'ADMIN' } } },
    data: { roles: { push: 'ADMIN' } },
  });

  return count > 0 ? 'promoted' : 'unchanged';
};

export const runRevalleBootstrap = async () => {
  // v.56: conta os e-mails que saem (para o limite NEXT_PRIVATE_REVALLE_SMTP_PER_HOUR). v.71: e recusa na hora com o e-mail fora.
  installEmailSendCounter();

  // v.71: e-mail fora do ar por senha recusada: corrigir a variável reinicia o app, e a subida tenta uma vez.
  await scheduleEmailProbeAfterBoot();

  try {
    const result = await applyFreePlanDefaults();

    console.log(
      `[RevSign] bootstrap: plano free ${result.subscriptionClaimFound ? 'ajustado' : 'não encontrado'}, ${result.organisationClaims} organização(ões) ajustada(s)`,
    );

    const adminEmail = env('NEXT_PRIVATE_REVALLE_ADMIN_EMAIL');

    if (adminEmail) {
      const promoted = await promoteMainAdmin(adminEmail);

      if (promoted === 'unverified') {
        console.log('[RevSign] bootstrap: conta admin ainda não confirmada; confirme o e-mail e reinicie');
      } else {
        console.log(
          `[RevSign] bootstrap: admin ${adminEmail} ${promoted === 'promoted' ? 'promovido' : 'sem alteração'}`,
        );
      }
    }
  } catch (err) {
    console.error('[RevSign] bootstrap falhou', err);
  }

  // v.33: donos da permissão de ver o conteúdo mal escritos: a proteção vale, mas ninguém (ou nem todos) é dono. Sem o valor.
  try {
    const problem = await getContentOwnersProblem();

    if (problem) {
      console.warn(`[RevSign] bootstrap: confira NEXT_PRIVATE_REVALLE_CONTENT_OWNERS (${problem})`);
    }
  } catch (err) {
    console.error('[RevSign] bootstrap: falha ao conferir os donos', err instanceof Error ? err.name : 'unknown');
  }

  // Fase 9: envio NF já enviado, de antes da Fase 9 e com mais de um arquivo, ganha as linhas por arquivo (a migração só
  // cria a dos envios de um arquivo). Falhar aqui não impede a subida: a primeira leitura do envio refaz.
  try {
    const rebuilt = await backfillLegacyInvoiceFiles();

    if (rebuilt > 0) {
      console.log(`[RevSign] bootstrap: ${rebuilt} nota(s) fiscal(is) antiga(s) com as linhas por arquivo refeitas`);
    }
  } catch (err) {
    console.error('[RevSign] bootstrap: falha ao refazer as linhas por arquivo das notas antigas', err);
  }

  // Só a contagem (sem ids nem dados): o que sobrou sem linha por arquivo some da lista e das filas até ser refeito.
  try {
    console.log(`[RevSign] notas sem linha por arquivo: ${await countInvoicesWithoutFileRows()}`);
  } catch (err) {
    console.error(
      '[RevSign] bootstrap: falha ao contar as notas sem linha por arquivo',
      err instanceof Error ? err.name : 'unknown',
    );
  }

  // v.50: as notas de envios com 2+ notas ganham a unidade pelo CNPJ nelas (as de várias revendas no mesmo envio). Depois
  // das linhas por arquivo (acima). Só contagens no log. Falhar aqui não impede a subida.
  try {
    const units = await backfillInvoiceFileUnits();

    if (units.envelopes > 0) {
      console.log(
        `[RevSign] bootstrap: unidade das notas: ${units.envelopes} envio(s), ${units.read} nota(s) lida(s), ${units.filled} com unidade, ${units.failed} falha(s)`,
      );
    }
  } catch (err) {
    console.error(
      '[RevSign] bootstrap: falha ao achar a unidade das notas',
      err instanceof Error ? err.name : 'unknown',
    );
  }

  // v.61: as notas já aprovadas antes da v.61 viram "Lançada (antes da v.61)". Uma vez só (a linha da marcação segura);
  // só a contagem no log. Falhar aqui não impede a subida: a próxima subida tenta de novo.
  try {
    const marked = await backfillLegacyLaunches();

    if (marked !== null) {
      console.log(`[RevSign] bootstrap: ${marked} nota(s) aprovada(s) antes da v.61 marcada(s) como lançada(s)`);
    }
  } catch (err) {
    console.error(
      '[RevSign] bootstrap: falha ao marcar as notas antigas como lançadas',
      err instanceof Error ? err.name : 'unknown',
    );
  }

  // v.55: base do RH no Sólides. Sem cópia local ainda (primeira subida com o token), sincroniza em segundo plano, sem
  // segurar a subida; até terminar, o portão e o cadastro respondem como base fora do ar. Depois, o job de hora em hora.
  try {
    if (isSolidesConfigured() && !(await hasSolidesCopy())) {
      console.log('[RevSign] bootstrap: Sólides sem cópia local; primeira sincronização em segundo plano');
      void syncSolides().catch(() => console.error('[RevSign] bootstrap: primeira sincronização do Sólides falhou'));
    } else if (isSolidesConfigured() && (await isSolidesCopyWithoutDepartment())) {
      // v.72: a cópia da versão anterior não tem o departamento ("Centro de custo" dos contratos).
      console.log('[RevSign] bootstrap: cópia do Sólides sem o departamento; sincronização em segundo plano');
      void syncSolides().catch(() => console.error('[RevSign] bootstrap: sincronização do Sólides falhou'));
    }
  } catch (err) {
    console.error(
      '[RevSign] bootstrap: falha ao conferir a cópia do Sólides',
      err instanceof Error ? err.name : 'unknown',
    );
  }

  // Fora do try acima: a base GeoIP não depende do banco. Base ausente ou vazia gera um aviso no log.
  await checkRevalleGeoIpDatabase().catch(() => undefined);
};
