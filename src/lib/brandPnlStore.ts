/** What a dashboards-only brand's team filled for its profit and loss, read and saved (rules in brandPnl.ts). */
import { prisma } from '@/lib/prisma';
import { readInputs, type PnlInputs } from '@/lib/brandPnl';

export async function loadPnlInputs(slug: string): Promise<PnlInputs> {
  return readInputs((await prisma.brandPnlInput.findUnique({ where: { id: slug } }))?.data);
}

export async function savePnlInputs(slug: string, inputs: PnlInputs, byName: string): Promise<void> {
  const data = JSON.parse(JSON.stringify(inputs));
  await prisma.brandPnlInput.upsert({ where: { id: slug }, update: { data, byName }, create: { id: slug, data, byName } });
}
