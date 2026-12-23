// REVALLE (v.57/v.58): uma célula do CSV dos formulários (separador ";"). Começo que o Excel ou o LibreOffice leria
// como fórmula ("=", "+", "-", "@", e também tabulação e retorno de carro, v.58) vira texto com um apóstrofo na frente.
export const formCsvCell = (value: string): string => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;

  return /[";\n\r\t]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
