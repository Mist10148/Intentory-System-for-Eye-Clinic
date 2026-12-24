import { useState, type ReactNode } from "react";
import type { Branch, Session, Stock } from "./api";

export type Params = { params: URLSearchParams };
export type Units = { productId: string; quantity: number };
export type ProductLine = Units & { sku: string; name: string };
export type PostedLine = Units & { movementId: string | null };
export type OrderInput = Units & { unitCost: number };
type DraftLine = { id: string; productId: string; quantity: string; cost: string };

export const money = (centavos: number) => new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(centavos / 100);
const time = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" });
export const timestamp = (value: string) => time.format(new Date(value));
export const today = () => new Intl.DateTimeFormat("en-CA", { dateStyle: "short", timeZone: "Asia/Manila" }).format(new Date());
export const cents = (value: FormDataEntryValue | string | null) => Math.round(Number(value) * 100);
export const stockBranches = (session: Session) => session.branches.filter((branch) => session.actor.owner || branch.roles.includes("counter"));

export function BranchOptions({ branches }: { branches: Branch[] }) {
  return <>
    <option value="">Choose a branch</option>
    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
  </>;
}

export function dataText(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}

export function useDraftLines(productId = "") {
  const blank = (product = ""): DraftLine => ({ id: crypto.randomUUID(), productId: product, quantity: "1", cost: "" });
  const [lines, setLines] = useState(() => [blank(productId)]);
  return {
    lines,
    values: (): OrderInput[] => lines.map((line) => ({
      productId: line.productId, quantity: Number(line.quantity), unitCost: cents(line.cost),
    })),
    add: () => setLines((current) => [...current, blank()]),
    change: (id: string, patch: Partial<DraftLine>) =>
      setLines((current) => current.map((line) => line.id === id ? { ...line, ...patch } : line)),
    remove: (id: string) => setLines((current) => current.filter((line) => line.id !== id)),
  };
}

export function DraftLines({ draft, products, cost, preview, onEdit }: {
  draft: ReturnType<typeof useDraftLines>; products: Stock[]; cost?: boolean;
  preview?: (line: OrderInput) => ReactNode; onEdit: () => void;
}) {
  return <div className="document-lines">
    {draft.lines.map((line, index) => <fieldset key={line.id} className="document-line">
      <legend>Item {index + 1}</legend>
      <div className="field-grid">
        <label className="full">Product<select value={line.productId} onChange={(event) =>
          draft.change(line.id, { productId: event.target.value })} required>
          <option value="">Choose a product</option>
          {products.map((product) => <option key={product.productId} value={product.productId}
            disabled={draft.lines.some((entry) => entry.id !== line.id && entry.productId === product.productId)}>
            {product.sku} · {product.name}
          </option>)}
        </select></label>
        <div className="stepper">
          <button type="button" className="secondary" aria-label="Decrease units" disabled={Number(line.quantity) <= 1}
            onClick={() => { draft.change(line.id,{quantity:String(Number(line.quantity)-1)}); onEdit(); }}>−</button>
          <label>Units<input type="number" value={line.quantity} min={1} max={999999} required
          onChange={(event) => draft.change(line.id, { quantity: event.target.value })} /></label>
          <button type="button" className="secondary" aria-label="Increase units" disabled={Number(line.quantity) >= 999999}
            onClick={() => { draft.change(line.id,{quantity:String(Number(line.quantity)+1)}); onEdit(); }}>+</button>
        </div>
        {cost && <label>Unit cost (PHP)<input type="number" value={line.cost} min={0} max="99999999.99" step=".01" required
          onChange={(event) => draft.change(line.id, { cost: event.target.value })} /></label>}
      </div>
      {preview && line.productId && preview({ productId: line.productId, quantity: Number(line.quantity), unitCost: cents(line.cost) })}
      {draft.lines.length > 1 && <button className="link" type="button" onClick={() => {
        draft.remove(line.id); onEdit();
      }}>Remove item {index + 1}</button>}
    </fieldset>)}
    <button className="secondary" type="button" disabled={draft.lines.length >= Math.min(50, products.length)}
      onClick={() => { draft.add(); onEdit(); }}>Add line</button>
  </div>;
}
