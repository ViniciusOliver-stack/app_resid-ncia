/** Divide `total` centavos proporcionalmente aos pesos, sem perder nem criar centavos. */
export function splitByWeights(
  total: number,
  parts: { userId: number; weight: number }[],
): { userId: number; amountCents: number }[] {
  const sum = parts.reduce((s, p) => s + p.weight, 0);
  if (parts.length === 0 || sum <= 0) return [];
  let assigned = 0;
  const result = parts.map((p) => {
    const amountCents = Math.floor((total * p.weight) / sum);
    assigned += amountCents;
    return { userId: p.userId, amountCents };
  });
  // Os centavos que sobram vão um a um, a partir do primeiro (só entre quem tem peso).
  let rest = total - assigned;
  for (let i = 0; rest > 0; i = (i + 1) % result.length) {
    if (parts[i]!.weight > 0) {
      result[i]!.amountCents++;
      rest--;
    }
  }
  return result;
}

export const formatBRL = (cents: number): string =>
  `R$ ${(cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
