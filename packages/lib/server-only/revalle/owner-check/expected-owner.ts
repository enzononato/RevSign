import { prisma } from '@documenso/prisma';
import { isInactiveSituacao } from '../../../revalle/collaborator-rows';
import type { Colaborador } from '../colaboradores/repository';
import { getColaboradoresRepository } from '../colaboradores/repository';
import { logRevalleBaseUnavailable } from '../gate/get-gate-state';
import { ownerCpfKey } from './state';

/**
 * REVALLE (v.73): o admin escolhe, na base do RH, de quem a conta passa a ser. A tela recebe e devolve uma chave (HMAC do
 * CPF) com o nome: o CPF nunca sai do servidor.
 */
export type ExpectedOwnerInput = { key: string; name: string };

export type OwnerCandidate = {
  key: string;
  name: string;
  position: string | null;
  unit: string | null;
  /** O e-mail a que a pessoa já está ligada no RevSign (deixa de estar quando ela confirmar aqui). */
  linkedEmail: string | null;
};

const SEARCH_LIMIT = 8;
// Homônimos: a chave decide entre eles.
const LOOKUP_LIMIT = 50;

const searchActive = async (name: string, limit: number): Promise<Colaborador[]> => {
  const repository = getColaboradoresRepository();

  if (!repository) {
    logRevalleBaseUnavailable();

    return [];
  }

  const people = await repository.searchByName(name, limit);

  return people.filter((person) => !isInactiveSituacao(person.situacao));
};

export const searchOwnerCandidates = async (query: string): Promise<OwnerCandidate[]> => {
  const people = (await searchActive(query, LOOKUP_LIMIT)).slice(0, SEARCH_LIMIT);
  const links = await prisma.revalleEmailLink.findMany({
    where: { cpf: { in: people.map((person) => person.cpf) } },
    select: { cpf: true, email: true },
  });
  const emailByCpf = new Map(links.map((link) => [link.cpf, link.email]));

  return people.map((person) => ({
    key: ownerCpfKey(person.cpf),
    name: person.nome.trim(),
    position: person.cargo,
    unit: person.unidade,
    linkedEmail: emailByCpf.get(person.cpf) ?? null,
  }));
};

/** A pessoa escolhida existe mesmo no RH, ativa, com esse nome e essa chave? */
export const findExpectedOwner = async ({ key, name }: ExpectedOwnerInput): Promise<ExpectedOwnerInput | null> => {
  const people = await searchActive(name, LOOKUP_LIMIT);
  const person = people.find((row) => ownerCpfKey(row.cpf) === key);

  return person ? { key, name: person.nome.trim() } : null;
};
