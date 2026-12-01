import { trpc } from '@documenso/trpc/react';
import type { TUnitsGetResponse } from '@documenso/trpc/server/revalle-router/units/schema';
import { Button } from '@documenso/ui/primitives/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@documenso/ui/primitives/tooltip';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  DatabaseIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  UsersRoundIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';

import { UnitsConfirmDialog } from '~/components/revalle/admin-units/confirm-dialog';
import { HrUnitDialog } from '~/components/revalle/admin-units/hr-unit-dialog';
import { UnitsNameDialog } from '~/components/revalle/admin-units/name-dialog';
import { useUnitsErrorToast } from '~/components/revalle/admin-units/use-units-error';
import { appMetaTags } from '~/utils/meta';

export function meta() {
  return appMetaTags(msg`Unidades e times`);
}

type Team = TUnitsGetResponse['teams'][number];

export default function AdminUnidadePage() {
  const { id = '' } = useParams();
  const { t } = useLingui();
  const { toast } = useToast();
  const showError = useUnitsErrorToast();

  const [isRenameUnitOpen, setIsRenameUnitOpen] = useState(false);
  // REVALLE (v.28): trocar a "Unidade no RH".
  const [isHrUnitOpen, setIsHrUnitOpen] = useState(false);
  const [isNewTeamOpen, setIsNewTeamOpen] = useState(false);
  const [teamToRename, setTeamToRename] = useState<Team | null>(null);
  const [teamToDelete, setTeamToDelete] = useState<Team | null>(null);

  const { data, isPending, isError, error, refetch } = trpc.revalle.units.get.useQuery(
    { organisationId: id },
    { enabled: id.length > 0 },
  );
  const utils = trpc.useUtils();

  const renameUnit = trpc.revalle.units.rename.useMutation();
  const setHrUnitName = trpc.revalle.units.setHrUnitName.useMutation();
  const createTeamsFromHr = trpc.revalle.units.createTeamsFromHr.useMutation();
  const createTeam = trpc.revalle.units.createTeam.useMutation();
  const renameTeam = trpc.revalle.units.renameTeam.useMutation();
  const deleteTeam = trpc.revalle.units.deleteTeam.useMutation();

  const refresh = async () => {
    await Promise.all([refetch(), utils.revalle.units.list.invalidate()]);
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

  const { unit, teams } = data;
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
      toast({
        title: t`Unidade no RH: ${value}.`,
        description: t`Agora clique em "Criar times a partir dos setores do RH" para criar os times que faltam.`,
      });
      setIsHrUnitOpen(false);
      await Promise.all([refresh(), utils.revalle.units.hrUnits.invalidate()]);
    } catch (err) {
      showError(err);
    }
  };

  const onCreateTeamsFromHr = async () => {
    try {
      const result = await createTeamsFromHr.mutateAsync({ organisationId: unit.organisationId });
      const createdCount = result.created.length;
      const setorCount = result.setorCount;

      if (!result.hrAvailable) {
        toast({
          title: t`A base do RH não respondeu. Nada foi criado; tente de novo mais tarde.`,
          variant: 'destructive',
        });
      } else if (setorCount === 0) {
        toast({ title: t`A base do RH não tem setores para ${unitName}. Confira a Unidade no RH.` });
      } else if (createdCount === 0) {
        toast({ title: t`Todos os setores do RH já têm time (${setorCount}).` });
      } else {
        toast({ title: t`Times criados a partir do RH: ${createdCount}.` });
      }

      await refresh();
    } catch (err) {
      showError(err);
    }
  };

  const onCreateTeam = async (name: string) => {
    try {
      await createTeam.mutateAsync({ organisationId: unit.organisationId, name });
      toast({ title: t`Time ${name} criado.` });
      setIsNewTeamOpen(false);
      await refresh();
    } catch (err) {
      showError(err);
    }
  };

  const onRenameTeam = async (name: string) => {
    if (!teamToRename) {
      return;
    }

    try {
      await renameTeam.mutateAsync({ teamId: teamToRename.id, name });
      toast({ title: t`Time renomeado para ${name}.` });
      setTeamToRename(null);
      await refresh();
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

      {/* Times */}
      <section className="mt-8" aria-labelledby="unit-teams-title">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <h3 id="unit-teams-title" className="font-bold font-display text-xl tracking-[-0.02em]">
            <Trans>Times</Trans>
          </h3>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" loading={createTeamsFromHr.isPending} onClick={() => void onCreateTeamsFromHr()}>
              <DatabaseIcon className="mr-2 h-4 w-4" />
              <Trans>Criar times a partir dos setores do RH</Trans>
            </Button>
            <Button onClick={() => setIsNewTeamOpen(true)}>
              <PlusIcon className="mr-2 h-4 w-4" />
              <Trans>Novo time</Trans>
            </Button>
          </div>
        </div>

        {teams.length === 0 ? (
          <div className="mt-4 rounded-lg border border-dashed p-6 text-center text-muted-foreground text-sm">
            <Trans>Nenhum time ainda. Crie a partir dos setores do RH ou um por um em "Novo time".</Trans>
          </div>
        ) : (
          <ul className="mt-4 divide-y rounded-lg border">
            {teams.map((team) => {
              const memberCount = team.memberCount;
              const envelopeCount = team.envelopeCount;
              const hasDocuments = envelopeCount > 0;

              return (
                <li key={team.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{team.name}</p>
                    <p className="text-muted-foreground text-xs">
                      <Trans>
                        Pessoas: {memberCount} · Documentos: {envelopeCount}
                      </Trans>
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setTeamToRename(team)}>
                      <PencilIcon className="mr-1.5 h-4 w-4" />
                      <Trans>Renomear</Trans>
                    </Button>
                    {hasDocuments ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span>
                            <Button variant="ghost" size="sm" disabled>
                              <Trash2Icon className="mr-1.5 h-4 w-4" />
                              <Trans>Remover</Trans>
                            </Button>
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          <Trans>Time com documentos não pode ser removido.</Trans>
                        </TooltipContent>
                      </Tooltip>
                    ) : (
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
        )}
      </section>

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

      <UnitsNameDialog
        open={isNewTeamOpen}
        onOpenChange={setIsNewTeamOpen}
        title={<Trans>Novo time em {unitName}</Trans>}
        label={<Trans>Nome do time</Trans>}
        maxLength={60}
        submitLabel={<Trans>Criar time</Trans>}
        loading={createTeam.isPending}
        onSubmit={onCreateTeam}
      />

      <UnitsNameDialog
        open={teamToRename !== null}
        onOpenChange={(open) => !open && setTeamToRename(null)}
        title={<Trans>Renomear time</Trans>}
        description={<Trans>O endereço do time continua o mesmo.</Trans>}
        label={<Trans>Nome do time</Trans>}
        initialValue={teamToRename?.name ?? ''}
        maxLength={60}
        submitLabel={<Trans>Salvar</Trans>}
        loading={renameTeam.isPending}
        onSubmit={onRenameTeam}
      />

      <UnitsConfirmDialog
        open={teamToDelete !== null}
        onOpenChange={(open) => !open && setTeamToDelete(null)}
        title={<Trans>Remover o time {teamToDeleteName}?</Trans>}
        description={
          <Trans>
            O time não tem documentos. As pessoas saem dele, mas continuam na unidade, e recebem um e-mail avisando. Não
            dá para desfazer.
          </Trans>
        }
        confirmLabel={<Trans>Remover time</Trans>}
        loading={deleteTeam.isPending}
        onConfirm={onDeleteTeam}
      />
    </div>
  );
}
