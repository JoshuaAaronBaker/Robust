export type CipPeriod = { id: string; startsOn: string; endsOn: string; hours: string };
export type CipWork = { actorId: string; workDate: string; hours: string };

export function validWorkDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

export function containsDate(period: Pick<CipPeriod, 'startsOn' | 'endsOn'>, date: string) {
  return date >= period.startsOn && date <= period.endsOn;
}

export function cipUsage(period: CipPeriod, work: readonly CipWork[]) {
  const allotted = Math.round(Number(period.hours) * 100);
  const employees: Record<string, number> = {};
  let used = 0;
  for (const entry of work.filter(entry => containsDate(period, entry.workDate))) {
    const amount = Math.round(Number(entry.hours) * 100);
    used += amount;
    employees[entry.actorId] = (employees[entry.actorId] ?? 0) + amount;
  }
  const level = used > allotted ? 3 : used === allotted ? 2 : used * 100 >= allotted * 80 ? 1 : 0;
  return {
    allotted: allotted / 100, used: used / 100,
    remaining: Math.max(0, allotted - used) / 100,
    excess: Math.max(0, used - allotted) / 100,
    percent: allotted ? Math.round(used / allotted * 100) : 0,
    level,
    employees: Object.entries(employees).map(([actorId, hours]) => ({ actorId, hours: hours / 100 })),
  };
}

export function materialCostCents(quantity: string, unitCost: string) {
  const result = Math.round(Math.round(Number(quantity) * 100) * Math.round(Number(unitCost) * 100) / 100);
  if (!Number.isSafeInteger(result) || result < 0) throw new Error('Material cost is too large');
  return result;
}

export function materialCostSummary(materials: readonly { quantity: string; unitCost: string | null }[]) {
  return materials.reduce((total, item) => ({
    cents: total.cents + (item.unitCost === null ? 0 : materialCostCents(item.quantity, item.unitCost)),
    missing: total.missing + (item.unitCost === null ? 1 : 0),
  }), { cents: 0, missing: 0 });
}
