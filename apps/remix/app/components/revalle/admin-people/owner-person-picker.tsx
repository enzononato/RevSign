import { useDebouncedValue } from '@documenso/lib/client-only/hooks/use-debounced-value';
import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { Input } from '@documenso/ui/primitives/input';
import { Label } from '@documenso/ui/primitives/label';
import { Trans, useLingui } from '@lingui/react/macro';
import { useState } from 'react';

export type OwnerCandidate = {
  key: string;
  name: string;
  position: string | null;
  unit: string | null;
  linkedEmail: string | null;
};

/**
 * REVALLE (v.73): em "E-mail mudou de dono", quem usa a conta agora (opcional). Escolhida, só essa pessoa confirma, e o
 * vínculo dela com o e-mail antigo passa para este. O CPF não aparece.
 */
export const OwnerPersonPicker = ({
  value,
  onChange,
}: {
  value: OwnerCandidate | null;
  onChange: (person: OwnerCandidate | null) => void;
}) => {
  const { t } = useLingui();
  const [query, setQuery] = useState('');
  const search = useDebouncedValue(query.trim(), 400);
  const enabled = !value && search.length >= 3;

  const { data, isFetching, isError } = trpc.revalle.ownerCheck.searchPeople.useQuery({ query: search }, { enabled });

  if (value) {
    return (
      <div className="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm" data-testid="owner-chosen">
        <div>
          <p>
            <Trans>
              Passa a ser de <strong>{value.name}</strong>. Só essa pessoa consegue confirmar.
            </Trans>
          </p>
          {value.linkedEmail && (
            <p className="mt-1 text-muted-foreground text-xs">
              <Trans>
                Hoje o CPF dela está ligado a {value.linkedEmail}. Quando ela confirmar, passa para este e-mail. A conta
                antiga continua ativa: se não for mais usada, desative em Admin → Usuários.
              </Trans>
            </p>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
          <Trans>Trocar</Trans>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="owner-person">
        <Trans>Quem usa este e-mail agora? (opcional)</Trans>
      </Label>
      <Input
        id="owner-person"
        autoComplete="off"
        placeholder={t`Busque pelo nome no RH`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <p className="text-muted-foreground text-xs">
        <Trans>Escolha quando a pessoa já tem outro e-mail no RevSign ou no RH. Sem isso, o CPF dela é recusado.</Trans>
      </p>
      {enabled && (
        <div className="max-h-44 overflow-y-auto rounded-lg border" aria-live="polite">
          {isError ? (
            <p className="p-3 text-destructive text-sm">
              <Trans>Não foi possível buscar agora. Tente de novo.</Trans>
            </p>
          ) : !data ? (
            <p className="p-3 text-muted-foreground text-sm">{isFetching && <Trans>Buscando...</Trans>}</p>
          ) : data.length === 0 ? (
            <p className="p-3 text-muted-foreground text-sm">
              <Trans>Ninguém ativo no RH com esse nome.</Trans>
            </p>
          ) : (
            <ul>
              {data.map((person) => (
                <li key={person.key} className="border-b last:border-b-0">
                  <button
                    type="button"
                    className="w-full px-3 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    onClick={() => onChange(person)}
                  >
                    <span className="font-semibold">{person.name}</span>
                    <span className="block text-muted-foreground text-xs">
                      {[person.position, person.unit, person.linkedEmail].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
