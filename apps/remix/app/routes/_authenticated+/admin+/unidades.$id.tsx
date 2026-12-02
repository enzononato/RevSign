import { trpc } from '@documenso/trpc/react';
import type { TUnitsGetResponse } from '@documenso/trpc/server/revalle-router/units/schema';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { msg, plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  KeyRoundIcon,
  MergeIcon,
  PencilIcon,
  Trash2Icon,
  UsersRoundIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';

import { UnitsConfirmDialog } from '~/components/revalle/admin-units/confirm-dialog';
import { HrUnitDialog } from '~/components/revalle/admin-units/hr-unit-dialog';
import { MergeTeamDialog } from '~/components/revalle/admin-units/merge-team-dialog';
import { UnitsNameDialog } from '~/components/revalle/admin-units/name-dialog';
import { OldTeamTokensDialog } from '~/components/revalle/admin-units/old-team-tokens-dialog';
import { useUnitsErrorToast } from '~/components/revalle/admin-units/use-units-error';
import { appMetaTags } from '~/utils/meta';

export function meta() {
  return appMetaTags(msg`Unidades e times`);
}

type Team = TUnitsGetResponse['teams'][number];

const TeamSummary = ({ team }: { team: Team }) => {
  const { memberCount, envelopeCount } = team;

  return (
    <div className="min-w-0">
      <p className="truncate font-medium">{team.name}</p>
      <p className="text-muted-foreground text-xs">
        <Trans>
          Pessoas: {memberCount} · Documentos: {envelopeCount}
        </Trans>
      </p>
    </div>
  );
};

export default function AdminUnidadePage() {
  const { id = '' } = useParams();
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();

  const [isRenameUnitOpen, setIsRenameUnitOpen] = useState(false);
  // REVALLE (v.28): trocar a "Unidade no RH".
  const [isHrUnitOpen, setIsHrUnitOpen] = useState(false);
  const [teamToDelete, setTeamToDelete] = useState<Team | null>(null);
  // REVALLE (v.32): "Juntar em…" e os tokens de API de um time antigo.
  const [teamToMerge, setTeamToMerge] = useState<Team | null>(null);
  const [teamWithTokens, setTeamWithTokens] = useState<Team | null>(null);

  const { data, isPending, isError, error, refetch } = trpc.revalle.units.get.useQuery(
    { organisationId: id },
    { enabled: id.length > 0 },
  );
  const utils = trpc.useUtils();

  const renameUnit = trpc.revalle.units.rename.useMutation();
  const setHrUnitName = trpc.revalle.units.setHrUnitName.useMutation();
  const deleteTeam = trpc.revalle.units.deleteTeam.useMutation();

  const refresh = async () => {
    await Promise.all([
      refetch(),
      utils.revalle.units.list.invalidate(),
      utils.revalle.units.standardTeams.overview.invalidate(),
    ]);
  };

  if (isError && error?.data?.code === 'NOT_FOUND') {
    return (
      <div className="flex flex-col items-start gap-3">
        <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">
          <Trans>Unidade não encontrada</Trans>
        </h2>
        <p className="text-muted-foreground text-sm">
          <Trans>Ela pode ter sido apagada. Volte para a lista de unidades.</Trans>
        </p>
        <Button asChild variant="outline">
          <Link to="/admin/unidades">
            <ArrowLeftIcon className="mr-2 h-4 w-4" />
            <Trans>Unidades e times</Trans>
          </Link>
        </Button>
      </div>
    );
  }

  if (isPending || !data) {
    return (
      <div aria-hidden className="flex flex-col gap-4">
        <div className="h-8 w-64 animate-pulse rounded bg-muted" />
        <div className="h-40 animate-pulse rounded-lg bg-muted" />
        <div className="h-40 animate-pulse rounded-lg bg-muted" />
        {isError && (
          <Button variant="outline" size="sm" className="w-fit" onClick={() => void refetch()}>
            <Trans>Tentar de novo</Trans>
          </Button>
        )}
      </div>
    );
  }

  const { unit, teams, standardTeamsActive } = data;
  const mainTeams = standardTeamsActive ? teams.filter((team) => team.isStandard) : teams;
  const oldTeams = standardTeamsActive ? teams.filter((team) => !team.isStandard) : [];
  const unitName = unit.name;
  const hrUnitName = unit.hrUnitName;

  const onRenameUnit = async (name: string) => {
    try {
      await renameUnit.mutateAsync({ organisationId: unit.organisationId, name });
      toast({ title: t`Unidade renomeada para ${name}.` });
      setIsRenameUnitOpen(false);
      await refresh();
    } catch (err) {
      showError(err);
    }
  };

  const onSetHrUnitName = async (value: string) => {
    try {
      await setHrUnitName.mutateAsync({ organisationId: unit.organisationId, hrUnitName: value });
      toast({ title: t`Unidade no RH: ${value}.` });
      setIsHrUnitOpen(false);
      await Promise.all([refresh(), utils.revalle.units.hrUnits.invalidate()]);
    } catch (err) {
      showError(err);
    }
  };

  const onDeleteTeam = async () => {
    if (!teamToDelete) {
      return;
    }

    const teamName = teamToDelete.name;

    try {
      await deleteTeam.mutateAsync({ teamId: teamToDelete.id });
      toast({ title: t`Time ${teamName} removido.` });
      setTeamToDelete(null);
      await refresh();
    } catch (err) {
      showError(err);
    }
  };

  const teamToDeleteName = teamToDelete?.name ?? '';

  return (
    <div>
      <Link
        to="/admin/unidades"
        className="inline-flex items-center gap-1 text-muted-foreground text-sm hover:text-foreground"
      >
        <ArrowLeftIcon className="h-4 w-4" />
        <Trans>Unidades e times</Trans>
      </Link>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h2 className="font-black font-display text-[26px] leading-tight tracking-[-0.03em]">{unitName}</h2>
        <Button variant="ghost" size="sm" aria-label={t`Renomear unidade`} onClick={() => setIsRenameUnitOpen(true)}>
          <PencilIcon className="h-4 w-4" />
        </Button>
      </div>
      {/* REVALLE (v.28): a unidade é ligada ao valor de unidade da base do RH (o código, ex.: "RV-JZ"). */}
      <div className="mt-1 flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
        <span>
          <Trans>Unidade no RH: {hrUnitName}</Trans>
        </span>
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setIsHrUnitOpen(true)}>
          <Trans>Trocar</Trans>
        </Button>
      </div>

      {/* REVALLE (v.32): os times padrão mudam na lista central, em todas as unidades de uma vez. */}
      <section className="mt-8" aria-labelledby="unit-teams-title">
        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
          <h3 id="unit-teams-title" className="font-bold font-display text-xl tracking-[-0.02em]">
            {standardTeamsActive ? <Trans>Times padrão</Trans> : <Trans>Times</Trans>}
          </h3>
          <p className="text-muted-foreground text-sm">
            <Trans>Para criar, renomear ou remover em todas as unidades, use</Trans>{' '}
            <Link to="/admin/unidades" className="font-medium text-brand-text underline-offset-4 hover:underline">
              <Trans>Times padrão</Trans>
            </Link>
            .
          </p>
        </div>

        {mainTeams.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
            <Trans>Nenhum time ainda. Crie os times padrão em Unidades e times.</Trans>
          </div>
        ) : (
          <ul className="mt-4 grid overflow-hidden rounded-lg border sm:grid-cols-2">
            {mainTeams.map((team) => (
              <li
                key={team.id}
                className="border-b px-4 py-2.5 last:border-b-0 sm:odd:border-r sm:[&:nth-last-child(2):nth-child(odd)]:border-b-0"
              >
                <TeamSummary team={team} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {oldTeams.length > 0 && (
        <section className="mt-8" aria-labelledby="unit-old-teams-title" data-testid="unit-old-teams">
          <h3 id="unit-old-teams-title" className="font-bold font-display text-xl tracking-[-0.02em]">
            <Trans>Times antigos</Trans>
          </h3>
          <p className="mt-1 max-w-2xl text-muted-foreground text-sm">
            <Trans>
              Fora da lista dos times padrão. "Juntar em…" leva as pessoas e os documentos que sobraram para um time
              padrão desta unidade. O time vazio pode ser removido.
            </Trans>
          </p>
          <ul className="mt-4 divide-y rounded-lg border">
            {oldTeams.map((team) => {
              const isEmpty = team.memberCount + team.envelopeCount + team.folderCount === 0;
              // Tokens de API e webhooks: um sistema pode depender deles.
              const tokenCount = team.apiTokenCount + team.webhookCount;

              return (
                <li key={team.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <TeamSummary team={team} />
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {!isEmpty && (
                      <Button variant="outline" size="sm" onClick={() => setTeamToMerge(team)}>
                        <MergeIcon className="mr-1.5 h-4 w-4" />
                        <Trans>Juntar em…</Trans>
                      </Button>
                    )}
                    {tokenCount > 0 && (
                      <Button variant="outline" size="sm" onClick={() => setTeamWithTokens(team)}>
                        <KeyRoundIcon className="mr-1.5 h-4 w-4" />
                        {t`${plural(tokenCount, { one: '# token ou webhook', other: '# tokens e webhooks' })}`}
                      </Button>
                    )}
                    {isEmpty && tokenCount === 0 && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => setTeamToDelete(team)}
                      >
                        <Trash2Icon className="mr-1.5 h-4 w-4" />
                        <Trans>Remover</Trans>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* REVALLE (v.27): as pessoas da unidade ficam na página Pessoas (unidade, time, papel e perfis num lugar só). */}
      <section
        className="mt-10 flex flex-col gap-4 rounded-lg border bg-card p-4 md:flex-row md:items-center md:justify-between"
        aria-labelledby="unit-people-title"
      >
        <div className="flex items-start gap-3">
          <UsersRoundIcon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
          <div>
            <h3 id="unit-people-title" className="font-bold font-display text-lg tracking-[-0.02em]">
              <Trans>Pessoas</Trans>
            </h3>
            <p className="mt-1 max-w-2xl text-muted-foreground text-sm">
              <Trans>
                Para pôr ou tirar alguém de {unitName}, mudar o time ou o papel (Membro ou Gerente), use a página
                Pessoas.
              </Trans>
            </p>
          </div>
        </div>
        <Button asChild variant="outline" className="w-fit shrink-0">
          <Link to={`/admin/pessoas?unidade=${encodeURIComponent(unit.organisationId)}`}>
            <Trans>Ver as pessoas de {unitName}</Trans>
            <ArrowRightIcon className="ml-2 h-4 w-4" />
          </Link>
        </Button>
      </section>

      <UnitsNameDialog
        open={isRenameUnitOpen}
        onOpenChange={setIsRenameUnitOpen}
        title={<Trans>Renomear unidade</Trans>}
        description={<Trans>Muda só o nome que aparece. A Unidade no RH continua a mesma.</Trans>}
        label={<Trans>Nome da unidade</Trans>}
        initialValue={unitName}
        maxLength={80}
        submitLabel={<Trans>Salvar</Trans>}
        loading={renameUnit.isPending}
        onSubmit={onRenameUnit}
      />

      <HrUnitDialog
        open={isHrUnitOpen}
        onOpenChange={setIsHrUnitOpen}
        organisationId={unit.organisationId}
        unitName={unitName}
        initialValue={hrUnitName}
        loading={setHrUnitName.isPending}
        onSubmit={onSetHrUnitName}
      />

      <MergeTeamDialog
        team={teamToMerge}
        targets={mainTeams}
        onOpenChange={(open) => !open && setTeamToMerge(null)}
        onMerged={refresh}
      />

      <OldTeamTokensDialog
        team={teamWithTokens}
        onOpenChange={(open) => !open && setTeamWithTokens(null)}
        onRevoked={refresh}
      />

      <UnitsConfirmDialog
        open={teamToDelete !== null}
        onOpenChange={(open) => !open && setTeamToDelete(null)}
        title={<Trans>Remover o time {teamToDeleteName}?</Trans>}
        description={<Trans>O time não tem pessoas nem documentos. Não dá para desfazer.</Trans>}
        confirmLabel={<Trans>Remover time</Trans>}
        loading={deleteTeam.isPending}
        onConfirm={onDeleteTeam}
      />
    </div>
  );
}
