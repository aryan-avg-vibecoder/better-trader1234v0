// Brokers shown in the signup form. `id` is what gets stored on the account.
export const BROKERS = [
  { id: "zerodha", label: "Zerodha" },
  { id: "groww", label: "Groww" },
  { id: "angel-one", label: "Angel One" },
  { id: "upstox", label: "Upstox" },
  { id: "dhan", label: "Dhan" },
  { id: "fyers", label: "Fyers" },
  { id: "icici-direct", label: "ICICI Direct" },
  { id: "hdfc-sky", label: "HDFC Sky" },
  { id: "kotak-neo", label: "Kotak Neo" },
  { id: "other", label: "Other" },
] as const;

export type BrokerId = (typeof BROKERS)[number]["id"];

export function brokerLabel(id: string | null | undefined): string {
  return BROKERS.find((b) => b.id === id)?.label ?? "Other";
}

export function isKnownBroker(id: string): boolean {
  return BROKERS.some((b) => b.id === id);
}
