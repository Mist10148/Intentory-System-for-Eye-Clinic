import type { Pool, PoolClient } from "pg";

// Shared by the API and the sale screen, so both show the same centavos.
export type TaxRate = { basisPoints: number; included: boolean };
export const noTax: TaxRate = { basisPoints: 0, included: false };

// Tax on one line, rounded half up. When prices already include tax this is the part inside the price.
export function lineTax(net: number, { basisPoints, included }: TaxRate) {
  const divisor = BigInt(included ? 10000 + basisPoints : 10000);
  return Number((BigInt(net) * BigInt(basisPoints) * 2n + divisor) / (divisor * 2n));
}

export const addedTax = (tax: number, { included }: TaxRate) => included ? 0 : tax;
export const taxLabel = ({ basisPoints, included }: TaxRate) => `${included ? "Includes tax" : "Tax"} ${basisPoints / 100}%`;

export async function currentTax(db: Pool | PoolClient, branchId: string) {
  const { rows: [rate] } = await db.query<TaxRate>(`SELECT basis_points AS "basisPoints",included FROM ops.tax_rates
    WHERE branch_id=$1 AND effective_from<=(clock_timestamp() AT TIME ZONE 'Asia/Manila')::date
    ORDER BY effective_from DESC,created_at DESC LIMIT 1`, [branchId]);
  return rate?.basisPoints ? rate : noTax;
}
