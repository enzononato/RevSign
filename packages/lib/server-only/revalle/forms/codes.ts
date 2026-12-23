import { randomInt } from 'node:crypto';

// REVALLE (v.57): protocolo das respostas e código do endereço público.

// Sem 0/O e 1/I, para ditar pelo telefone sem confusão.
const PROTOCOL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const randomChunk = (size: number) =>
  Array.from({ length: size }, () => PROTOCOL_ALPHABET[randomInt(PROTOCOL_ALPHABET.length)]).join('');

/** Protocolo de uma resposta: `F-XXXX-XXXX`. */
export const makeFormProtocol = (): string => `F-${randomChunk(4)}-${randomChunk(4)}`;

/** Código do endereço público `/f/<código>`: 10 letras e números minúsculos. */
export const makeFormCode = (): string => randomChunk(10).toLowerCase();
