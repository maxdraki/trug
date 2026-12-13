export type ItemStatus = 'active' | 'checked';

export interface Item {
  id: string;
  name: string;
  note: string | null;
  icon: string | null;
  category: string | null;
  status: ItemStatus;
  source: string | null;
  added_by: string | null;
  created_at: string;
  checked_at: string | null;
  /** Drag-to-reorder position within an aisle. Ascending. */
  sort_key: number;
  /** The shop this item is for, or null for anywhere. */
  shop_id: string | null;
}

/** A standing, named view over the one list (docs/superpowers/specs/2026-12-13-shops.md). */
export interface Shop {
  id: string;
  name: string;
}

export interface CatalogEntry {
  name_norm: string;
  display_name: string;
  icon: string | null;
  category: string | null;
  times_added: number;
}

export interface ListResponse {
  active: Record<string, Item[]>;
  checked: Item[];
  /** Absent from a pre-shops server; treat as none. */
  shops?: Shop[];
}

export type OpKind = 'add' | 'check' | 'uncheck' | 'delete' | 'clear';

export interface Op {
  opId: string;
  kind: OpKind;
  /**
   * `shop_id` is tri-state on the wire: absent lets the server's sticky memory
   * decide, null means anywhere, an id means that shop. `restore` marks an undo
   * replay, which puts the shop back without rewriting the memory.
   */
  item?: { id: string; name: string; note?: string; shop_id?: string | null; restore?: boolean };
  itemId?: string;
  /**
   * `add` only: the id of the row this op actually put on screen, which is not
   * always `item.id`. When `add()` recognises the name locally it renders THAT
   * existing row and sends a fresh uuid anyway (so the server's reactivate
   * branch runs), so the rendered id — not the sent one — is what queued
   * check-offs name and what reconciliation must clean up. Persisted with the
   * op so a reload still knows which row belongs to it.
   */
  pendingId?: string;
  ts: string;
}
